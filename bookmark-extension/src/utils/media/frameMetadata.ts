import type { VideoPageMetadata } from './pageMetadataUtils';

// Chrome serializes this function to run inside a frame. All runtime helpers
// must be declared inside it, otherwise they are absent in the isolated world.
export async function readFrameMetadata(): Promise<VideoPageMetadata | null> {
  const firstVideo = (value: unknown): Record<string, unknown> | undefined => {
    const pending = [value];
    while (pending.length > 0) {
      const current = pending.pop();
      if (Array.isArray(current)) {
        for (let index = current.length - 1; index >= 0; index -= 1) {
          pending.push(current[index]);
        }
        continue;
      }
      if (!current || typeof current !== 'object') continue;

      const record = current as Record<string, unknown>;
      const type = record['@type'];
      if (
        (typeof type === 'string' &&
          type.toLowerCase() === 'videoobject') ||
        (Array.isArray(type) &&
          type.some(
            (item) =>
              typeof item === 'string' &&
              item.toLowerCase() === 'videoobject',
          ))
      ) {
        return record;
      }
      const values = Object.values(record);
      for (let index = values.length - 1; index >= 0; index -= 1) {
        pending.push(values[index]);
      }
    }
  };

  const structuredData = new Map<string, Record<string, unknown> | undefined>();
  function findStructuredVideo() {
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      const text = script.textContent;
      if (!text) continue;
      if (!structuredData.has(text)) {
        try {
          structuredData.set(text, firstVideo(JSON.parse(text)));
        } catch {
          structuredData.set(text, undefined);
        }
      }
      const result = structuredData.get(text);
      if (result) return result;
    }
  }

  const parseDuration = (value: unknown): number | null => {
    if (typeof value === 'number') {
      return Number.isFinite(value) && value > 0 ? value : null;
    }
    if (typeof value !== 'string') return null;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const iso = value.match(
      /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i,
    );
    if (!iso) return null;
    return (
      Number(iso[1] || 0) * 3600 +
      Number(iso[2] || 0) * 60 +
      Number(iso[3] || 0)
    );
  };

  const parseDimension = (value: unknown): number | null => {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  };

  const readMetadata = () => {
    const video = Array.from(document.querySelectorAll('video')).find(
      (element) => element.readyState >= 1,
    );
    const readMeta = (property: string) =>
      document.querySelector<HTMLMetaElement>(
        `meta[property="${property}"], meta[name="${property}"], meta[itemprop="${property}"]`,
      )?.content ?? null;

    const structured = findStructuredVideo();
    const structuredThumbnail = structured?.thumbnailUrl;
    const thumbnailUrl =
      typeof structuredThumbnail === 'string'
        ? structuredThumbnail
        : Array.isArray(structuredThumbnail) &&
            typeof structuredThumbnail[0] === 'string'
          ? structuredThumbnail[0]
          : null;
    const duration =
      video && Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : parseDuration(
            readMeta('video:duration') ??
              readMeta('og:video:duration') ??
              structured?.duration ??
              structured?.contentDuration,
          );
    const width =
      video?.videoWidth ||
      parseDimension(
        readMeta('og:video:width') ?? structured?.width,
      );
    const height =
      video?.videoHeight ||
      parseDimension(
        readMeta('og:video:height') ?? structured?.height,
      );
    const rawThumbnail =
      readMeta('og:image') ??
      thumbnailUrl ??
      (typeof structured?.thumbnailUrl === 'object' &&
      structured.thumbnailUrl !== null &&
      'url' in structured.thumbnailUrl
        ? String(structured.thumbnailUrl.url)
        : null);

    if (duration === null && width === null && height === null) {
      return null;
    }

    return {
      title:
        readMeta('og:title') ??
        (typeof structured?.name === 'string'
          ? structured.name
          : document.title || null),
      duration,
      thumbnail: rawThumbnail
        ? new URL(rawThumbnail, location.href).href
        : null,
      width,
      height,
    };
  };

  const deadline = Date.now() + 5000;
  let metadata = readMetadata();
  while (!metadata && Date.now() < deadline) {
    await new Promise<void>((resolve) =>
      window.setTimeout(resolve, 250),
    );
    metadata = readMetadata();
  }
  return metadata;

}
