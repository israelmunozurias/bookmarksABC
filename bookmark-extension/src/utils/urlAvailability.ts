export type UrlAvailability = 'available' | 'unavailable' | 'unknown';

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
  const timeout = window.setTimeout(() => controller.abort(), 8000);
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
    window.clearTimeout(timeout);
    controller.abort();
  }
};

const classifyStatus = (status: number | null): UrlAvailability => {
  if (status === null || [401, 403, 429, 405, 501].includes(status)) {
    return 'unknown';
  }
  return status >= 200 && status < 400 ? 'available' : 'unavailable';
};

export const checkUrlAvailability = async (
  url: string,
): Promise<UrlAvailability> => {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return 'unavailable';
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return 'unknown';
  }

  let headStatus: number | null;
  try {
    headStatus = await requestStatus(parsedUrl.href, 'HEAD');
  } catch {
    try {
      return classifyStatus(await requestStatus(parsedUrl.href, 'GET'));
    } catch {
      return 'unavailable';
    }
  }

  if (headStatus === 405 || headStatus === 501 || headStatus === null) {
    try {
      return classifyStatus(await requestStatus(parsedUrl.href, 'GET'));
    } catch {
      return 'unavailable';
    }
  }

  return classifyStatus(headStatus);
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
