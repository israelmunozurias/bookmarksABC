import { readResponsePrefix } from './responseBody';

export type UrlAvailability = 'available' | 'unavailable' | 'unknown';

const REQUEST_TIMEOUT_MS = 5_000;
const HTML_LIMIT = 256 * 1024;

export const runWithConcurrency = async <T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> => {
  if (items.length === 0) return;
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex++;
        await worker(items[index], index);
      }
    }),
  );
};

const SOFT_404_PATTERN =
  /\b(?:not found|not available|does not exist|doesn't exist|no longer available|has been deleted|has been removed|was deleted|was removed|is unavailable|p[aá]gina no encontrada|ya no est[aá] disponible|ha sido eliminad[oa])\b/i;

const isSoft404Page = (html: string): boolean => {
  const source = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, ' ')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ');
  const matches = (text: string) => SOFT_404_PATTERN.test(text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' '));

  for (const match of source.matchAll(/<(title|h1|h2)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (matches(match[2])) return true;
  }
  // Bound each error message to its own element. Never match unrelated text later on.
  const errorRegion = /<([a-z][\w-]*)\b[^>]*\s(?:id|class)\s*=\s*["'][^"']*(?:error|not.?found|deleted|removed|unavailable)[^"']*["'][^>]*>([\s\S]{0,4096}?)<\/\1>/gi;
  for (const match of source.matchAll(errorRegion)) {
    if (matches(match[2])) return true;
  }
  return false;
};

// One deadline for the whole check, including redirects, body and any fallback.
async function withDeadline(
  signal: AbortSignal | undefined,
  check: (signal: AbortSignal) => Promise<UrlAvailability>,
): Promise<UrlAvailability> {
  if (signal?.aborted) return 'unknown';
  const controller = new AbortController();
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const timeout = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await check(combined);
  } catch {
    return 'unknown';
  } finally {
    globalThis.clearTimeout(timeout);
    controller.abort(); // Discard unread bytes, including large media files.
  }
}

const request = (url: string, signal: AbortSignal, method: 'GET' | 'HEAD') =>
  fetch(url, { method, credentials: 'omit', cache: 'no-store', signal });

export const checkUrlAvailability = (
  url: string,
  signal: AbortSignal,
): Promise<UrlAvailability> => withDeadline(signal, async (deadline) => {
  // A successful HEAD cannot detect a soft 404. Avoid doubling requests for
  // timeouts, access restrictions and rate limits.
  let response = await request(url, deadline, 'GET');
  if (response.status === 405 || response.status === 501) {
    void response.body?.cancel().catch(() => {});
    response = await request(url, deadline, 'HEAD');
    return response.status === 404 || response.status === 410 ? 'unavailable' : 'unknown';
  }
  if (response.status === 404 || response.status === 410) return 'unavailable';
  if (!response.ok) return 'unknown';
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (type && !/text\/html|application\/xhtml\+xml|text\/plain/.test(type)) {
    return 'available';
  }
  return isSoft404Page(await readResponsePrefix(response, HTML_LIMIT)) ? 'unavailable' : 'available';
});

export const checkDomainAvailability = (url: string): Promise<UrlAvailability> =>
  withDeadline(undefined, async (deadline) => {
    let response: Response | undefined;
    try {
      response = await request(url, deadline, 'HEAD');
    } catch {
      if (deadline.aborted) return 'unknown';
    }
    if (!response || [0, 405, 501].includes(response.status)) {
      response = await request(url, deadline, 'GET');
    }
    if (response.status === 0) return 'unknown';
    return response.status < 500 ? 'available' : 'unavailable';
  });
