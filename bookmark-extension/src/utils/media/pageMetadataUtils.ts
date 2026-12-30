import { readResponsePrefix } from "../responseBody";

export interface VideoPageMetadata {
  title: string | null;
  duration: number | null;
  thumbnail: string | null;
  width: number | null;
  height: number | null;
}

const getMetaContent = (document: Document, properties: string[]): string | null => {
  for (const property of properties) {
    const content = document
      .querySelector<HTMLMetaElement>(`meta[property="${property}"], meta[name="${property}"], meta[itemprop="${property}"]`)
      ?.content.trim();
    if (content) return content;
  }
  return null;
};

const parsePositiveInteger = (value: string | null): number | null => {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const normalizeImageUrl = (source: string | null, baseUrl: URL): string | null => {
  if (!source?.trim() || source.trim().startsWith("data:")) return null;
  try {
    const imageUrl = new URL(source.trim(), baseUrl);
    return imageUrl.protocol === "http:" || imageUrl.protocol === "https:" ? imageUrl.href : null;
  } catch {
    return null;
  }
};

const collectStructuredImages = (value: unknown, images: string[]): void => {
  const stack: { value: unknown; key?: string }[] = [{ value }];
  const imageKeys = new Set([
    "image",
    "thumbnailurl",
    "primaryimageofpage",
    "contenturl",
  ]);

  while (stack.length > 0) {
    const entry = stack.pop();
    if (!entry) continue;
    const { value: current, key } = entry;
    if (key && imageKeys.has(key.toLowerCase())) {
      if (typeof current === "string") {
        images.push(current);
      } else if (Array.isArray(current)) {
        for (const item of current) {
          if (typeof item === "string") {
            images.push(item);
          } else if (item && typeof item === "object") {
            const imageObject = item as Record<string, unknown>;
            if (typeof imageObject.url === "string") images.push(imageObject.url);
            if (typeof imageObject.contentUrl === "string") {
              images.push(imageObject.contentUrl);
            }
          }
        }
      } else if (current && typeof current === "object") {
        const imageObject = current as Record<string, unknown>;
        if (typeof imageObject.url === "string") images.push(imageObject.url);
        if (typeof imageObject.contentUrl === "string") {
          images.push(imageObject.contentUrl);
        }
      }
      continue;
    }

    if (Array.isArray(current)) {
      for (let index = current.length - 1; index >= 0; index -= 1) {
        stack.push({ value: current[index] });
      }
    } else if (current && typeof current === "object") {
      const entries = Object.entries(current as Record<string, unknown>);
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const [nestedKey, nestedValue] = entries[index];
        stack.push({ value: nestedValue, key: nestedKey });
      }
    }
  }
};

const findPageThumbnail = (document: Document, pageUrl: URL): string | null => {
  const declaredImages = [
    getMetaContent(document, ["og:image", "og:image:url", "og:image:secure_url"]),
    getMetaContent(document, ["twitter:image", "twitter:image:src"]),
    getMetaContent(document, ["image_src"]),
    getMetaContent(document, ["video:thumbnail", "og:video:thumbnail"]),
    document.querySelector<HTMLLinkElement>('link[rel~="image_src"]')?.getAttribute("href") ?? null,
  ];
  for (const source of declaredImages) {
    const normalized = normalizeImageUrl(source, pageUrl);
    if (normalized) return normalized;
  }
  const structuredImages: string[] = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    try {
      collectStructuredImages(JSON.parse(script.textContent || ""), structuredImages);
    } catch {
      // Continue without malformed structured data.
    }
  });
  const prioritizedSources = [...structuredImages,
    ...Array.from(document.querySelectorAll("video[poster]"))
      .map((video) => video.getAttribute("poster"))
      .filter((poster): poster is string => Boolean(poster))];
  for (const source of prioritizedSources) {
    const normalized = normalizeImageUrl(source, pageUrl);
    if (normalized) return normalized;
  }

  let bestScore = -Infinity;
  let bestImage: string | null = null;
  for (const image of document.querySelectorAll("img")) {
    const pictureSrcset = image.closest("picture")?.querySelector("source[srcset]")?.getAttribute("srcset") ?? null;
    const source = image.getAttribute("data-src") ||
      image.getAttribute("data-lazy-src") ||
      image.getAttribute("data-original") ||
      image.getAttribute("data-image") ||
      getSrcsetCandidate(image.getAttribute("data-lazy-srcset")) ||
      getSrcsetCandidate(image.getAttribute("data-srcset")) ||
      getSrcsetCandidate(image.getAttribute("srcset")) ||
      getSrcsetCandidate(pictureSrcset) ||
      image.getAttribute("src");
    const url = normalizeImageUrl(source, pageUrl);
    if (!url) continue;
    const width = parsePositiveInteger(image.getAttribute("width")) ?? 0;
    const height = parsePositiveInteger(image.getAttribute("height")) ?? 0;
    const descriptor = [url, image.alt, image.className, image.id].join(" ");
    const decorative = /logo|avatar|icon|sprite|spinner|placeholder|tracking|pixel|favicon/i.test(descriptor);
    const previewHint = /thumbnail|preview|poster|cover|featured|hero/i.test(descriptor);
    const area = width * height;
    const tooSmall = (width > 0 && width < 100) || (height > 0 && height < 70);
    const score = (previewHint ? 1_000_000 : 0) + Math.min(area, 900_000) -
      (decorative ? 2_000_000 : 0) - (tooSmall ? 1_000_000 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestImage = url;
    }
  }
  return bestImage;
};

const getSrcsetCandidate = (srcset: string | null): string | null => {
  if (!srcset) return null;
  const candidates = srcset
    .split(",")
    .map((item) => {
      const [source, descriptor] = item.trim().split(/\s+/, 2);
      const size = descriptor?.match(/^(\d+(?:\.\d+)?)(?:w|x)$/)?.[1];
      return { source, size: size ? Number(size) : 0 };
    })
    .filter((candidate) => candidate.source && !candidate.source.startsWith("data:"))
    .sort((a, b) => b.size - a.size);
  return candidates[0]?.source ?? null;
};

export async function fetchVideoPageMetadata(embedUrl: string, signal?: AbortSignal): Promise<VideoPageMetadata> {
  const url = new URL(embedUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("El embed debe usar HTTP o HTTPS");
  }
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch(url.href, {
    credentials: "omit",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const type = response.headers.get("content-type");
  if (!response.ok || (type && !/text\/|application\/xhtml\+xml/i.test(type))) {
    void response.body?.cancel().catch(() => {});
    if (!response.ok) throw new Error(`El servidor respondió HTTP ${response.status}`);
    throw new Error("Este archivo no contiene una página con vista previa.");
  }
  const html = await readResponsePrefix(response, 1024 * 1024);
  const document = new DOMParser().parseFromString(html, "text/html");
  const pageUrl = new URL(response.url || url.href);
  const rawDuration = getMetaContent(document, ["video:duration", "og:video:duration"]);
  const parsedDuration = rawDuration === null ? Number.NaN : Number(rawDuration);
  return {
    title: getMetaContent(document, ["og:title", "twitter:title"]) ??
      document.querySelector("title")?.textContent?.trim() ?? null,
    duration: Number.isFinite(parsedDuration) && parsedDuration >= 0 ? parsedDuration : null,
    thumbnail: findPageThumbnail(document, pageUrl),
    width: parsePositiveInteger(getMetaContent(document, ["og:video:width"])),
    height: parsePositiveInteger(getMetaContent(document, ["og:video:height"])),
  };
}
