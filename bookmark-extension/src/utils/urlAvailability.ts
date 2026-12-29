export type UrlAvailability = 'available' | 'unavailable' | 'unknown';
export type UrlAvailabilityMethod = 'GET' | 'HEAD';

export interface UrlAvailabilityCheck {
  availability: UrlAvailability;
  method: UrlAvailabilityMethod | null;
}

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

const requestStatus = async (
  url: string,
  method: 'HEAD' | 'GET',
): Promise<number | null> => {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method,
      headers: method === 'GET' ? { Range: 'bytes=0-0' } : undefined,
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    });
    return response.type === 'opaque' ? null : response.status;
  } finally {
    globalThis.clearTimeout(timeout);
    controller.abort();
  }
};

const classifyStatus = (status: number | null): UrlAvailability => {
  if (status === null || [401, 403, 429, 405, 501].includes(status)) {
    return 'unknown';
  }
  return status >= 200 && status < 400 ? 'available' : 'unavailable';
};

const SOFT_404_PATTERN =
  /\b(?:not found|not available|does not exist|doesn't exist|no longer available|has been deleted|has been removed|was deleted|was removed|is unavailable)\b/i;

const isSoft404Page = (html: string): boolean => {
  const source = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const signals: string[] = [];
  const headingPattern = /<(title|h1|h2)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const match of source.matchAll(headingPattern)) {
    signals.push(match[2]);
  }
  const errorRegionPattern =
    /<[a-z][\w-]*\b[^>]*(?:id|class)\s*=\s*["'][^"']*(?:error|not.?found|deleted|removed|unavailable)[^"']*["'][^>]*>([\s\S]{0,4096}?)/gi;
  for (const match of source.matchAll(errorRegionPattern)) {
    signals.push(match[1]);
  }
  const normalizedText = signals
    .join(' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ');
  return SOFT_404_PATTERN.test(normalizedText);
};

const readResponsePrefix = async (
  response: Response,
  maxBytes = 256 * 1024,
): Promise<string> => {
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  try {
    while (bytesRead < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - bytesRead;
      const chunk = value.length > remaining ? value.slice(0, remaining) : value;
      chunks.push(chunk);
      bytesRead += chunk.length;
    }
  } finally {
    reader.releaseLock();
  }
  const prefix = new Uint8Array(bytesRead);
  let offset = 0;
  for (const chunk of chunks) {
    prefix.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(prefix);
};

const checkPageAvailability = async (url: URL): Promise<UrlAvailability> => {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url.href, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.type === 'opaque') return 'unknown';
    const status = classifyStatus(response.status);
    if (status !== 'available') return status;

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml') &&
      !contentType.includes('text/plain')
    ) {
      return 'available';
    }

    return isSoft404Page(await readResponsePrefix(response))
      ? 'unavailable'
      : 'available';
  } catch {
    return 'unknown';
  } finally {
    globalThis.clearTimeout(timeout);
    controller.abort();
  }
};

export const checkUrlAvailability = async (
  url: string,
  preferredMethod: UrlAvailabilityMethod = 'GET',
): Promise<UrlAvailabilityCheck> => {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return { availability: 'unavailable', method: null };
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return { availability: 'unknown', method: null };
  }

  if (preferredMethod === 'HEAD') {
    try {
      const status = await requestStatus(parsedUrl.href, 'HEAD');
      if (status === 404 || status === 410) {
        return { availability: 'unavailable', method: 'HEAD' };
      }
    } catch {
      // Fall back to GET when HEAD is unsupported or unavailable.
    }
  }

  const availability = await checkPageAvailability(parsedUrl);
  if (availability !== 'unknown') {
    return { availability, method: 'GET' };
  }

  if (preferredMethod !== 'HEAD') {
    try {
      const status = await requestStatus(parsedUrl.href, 'HEAD');
      if (status === 404 || status === 410) {
        return { availability: 'unavailable', method: 'HEAD' };
      }
    } catch {
      // Both methods failed; leave the bookmark unverified.
    }
  }

  return { availability: 'unknown', method: null };
};

export const checkDomainAvailability = async (
  url: string,
): Promise<UrlAvailability> => {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return 'unknown';
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return 'unknown';
  }

  let status: number | null;
  try {
    status = await requestStatus(parsedUrl.href, 'HEAD');
  } catch {
    try {
      status = await requestStatus(parsedUrl.href, 'GET');
    } catch {
      return 'unknown';
    }
  }

  if (status === 405 || status === 501 || status === null) {
    try {
      status = await requestStatus(parsedUrl.href, 'GET');
    } catch {
      return 'unknown';
    }
  }

  if (status === null) return 'unknown';
  if (status >= 200 && status < 500) return 'available';
  return 'unavailable';
};
