export type ThumbnailData = {
  type: "embed" | "image" | "page" | "none";
  url: string;
  embedUrl: string | null;
  imageUrl: string | null;
  matchedRule: boolean;
  iframeAllowed: boolean;
};

export interface VideoPageMetadata {
  title: string | null;
  duration: number | null;
  thumbnail: string | null;
  width: number | null;
  height: number | null;
}

export interface ThumbnailRule {
  id: string;
  name: string;
  domain: string;
  type: "image" | "embed";
  template: string;
  idPattern?: string;
}

export const DEFAULT_THUMBNAIL_RULES: ThumbnailRule[] = [
  {
    id: "pornmedium",
    name: "PornMedium",
    domain: "pornmedium.com",
    type: "image",
    template: "https://images.cdnarc.com/preview/{id}.webp",
  },
  {
    id: "xfree",
    name: "xfree",
    domain: "xfree.com",
    type: "embed",
    template: "https://www.xfree.com/embed/{id}",
  },
  {
    id: "xvideos",
    name: "xvideos",
    domain: "xvideos.com",
    type: "embed",
    template: "https://www.xvideos.com/embedframe/{id}",
  },
  {
    id: "dominio",
    name: "dominio.com",
    domain: "dominio.com",
    type: "embed",
    template: "{origin}/embed/{viewkey}",
  },
  {
    id: "pornpics-naudia-nyce",
    name: "PornPics - Naudia Nyce",
    domain: "pornpics.com",
    type: "image",
    template: "https://cdni.pornpics.com/models/n/naudia_nyce.jpg",
    idPattern: "/pornstars/(naudia-nyce)/?$",
  },
  {
    id: "pornpics-nadia-noja",
    name: "PornPics - Nadia Noja",
    domain: "pornpics.com",
    type: "image",
    template: "https://cdni.pornpics.com/models/n/nadia_noja.jpg",
    idPattern: "/pornstars/(nadia-noja)(?:-1)?/?$",
  },
];

const THUMBNAIL_RULE_TYPES = ["image", "embed"] as const;
const THUMBNAIL_TEMPLATE_VARIABLES = [
  "id",
  "id_underscore",
  "viewkey",
  "video_id",
  "v",
  "path",
  "url",
  "origin",
];

export function isThumbnailRule(value: unknown): value is ThumbnailRule {
  if (!value || typeof value !== "object") return false;
  const rule = value as Partial<ThumbnailRule>;
  return (
    typeof rule.id === "string" &&
    typeof rule.name === "string" &&
    typeof rule.domain === "string" &&
    typeof rule.template === "string" &&
    (rule.idPattern === undefined || typeof rule.idPattern === "string") &&
    THUMBNAIL_RULE_TYPES.includes(rule.type as ThumbnailRule["type"])
  );
}

export function validateThumbnailRule(rule: ThumbnailRule): string | null {
  const domain = rule.domain.trim().toLowerCase();
  if (!rule.name.trim()) return "Escribe un nombre para la regla.";
  if (!domain || domain.includes("/") || domain.includes(":")) {
    return "Escribe un dominio válido, por ejemplo: example.com.";
  }
  try {
    const domainUrl = new URL(`https://${domain}`);
    if (
      domainUrl.hostname !== domain ||
      domainUrl.pathname !== "/" ||
      domainUrl.search ||
      domainUrl.hash
    ) {
      return "Escribe solo el dominio, sin protocolo ni ruta.";
    }
  } catch {
    return "Escribe un dominio válido, por ejemplo: example.com.";
  }

  if (!rule.template.trim()) return "Escribe la URL de destino.";
  if (rule.idPattern) {
    if (rule.idPattern.length > 200) return "El patrón para extraer el ID es demasiado largo.";
    try {
      new RegExp(rule.idPattern);
    } catch {
      return "El patrón para extraer el ID no es una expresión válida.";
    }
  }
  const variables = Array.from(rule.template.matchAll(/\{([^{}]*)\}/g), (match) => match[1]);
  if (variables.some((variable) => !THUMBNAIL_TEMPLATE_VARIABLES.includes(variable.toLowerCase()))) {
    return `Variable no válida. Usa: ${THUMBNAIL_TEMPLATE_VARIABLES.map((variable) => `{${variable}}`).join(", ")}.`;
  }
  if (/[{}]/.test(rule.template.replace(/\{[a-z_]+\}/gi, ""))) {
    return "La plantilla contiene una variable sin cerrar o no válida.";
  }
  const testUrl = rule.template.replace(/\{([a-z_]+)\}/gi, (_match, variable: string) =>
    variable.toLowerCase() === "origin"
      ? "https://example.com"
      : variable.toLowerCase() === "url"
        ? "https://example.com/video.mp4"
        : "valor",
  );
  try {
    const destination = new URL(testUrl);
    if (destination.protocol !== "http:" && destination.protocol !== "https:") {
      return "La URL de destino debe usar HTTP o HTTPS.";
    }
  } catch {
    return "La plantilla debe generar una URL HTTP o HTTPS válida.";
  }
  return null;
}

export function getThumbnailRuleVariables(
  url: URL,
  originalUrl: string,
  idPattern?: string,
): Record<string, string> | null {
  const queryValue = (...keys: string[]) => {
    for (const key of keys) {
      const value = url.searchParams.get(key);
      if (value) return value;
    }
    return "";
  };
  const pathId =
    url.pathname.match(/(?:^|\/)video\.([a-z0-9]+)(?:\/|$)/i)?.[1] ??
    url.pathname.match(/-([a-z0-9]+)\/?$/i)?.[1] ??
    url.pathname.split("/").filter(Boolean).slice(-1)[0] ??
    "";
  let id = queryValue("id", "video_id", "viewkey", "v", "videoid", "vid", "video") || pathId;
  if (idPattern) {
    try {
      const match = url.pathname.match(new RegExp(idPattern));
      if (!match?.[1]) return null;
      id = match[1];
    } catch {
      return null;
    }
  }

  return {
    id,
    id_underscore: id.replace(/-/g, "_"),
    viewkey: queryValue("viewkey"),
    video_id: queryValue("video_id"),
    v: queryValue("v"),
    path: url.pathname.replace(/^\/+/, ""),
    url: originalUrl,
    origin: url.origin,
  };
}

function resolveRuleTemplate(template: string, variables: Record<string, string>): string | null {
  if (template.trim() === "{url}") return variables.url || null;

  let unresolved = false;
  const destination = template.replace(/\{([a-z_]+)\}/gi, (_match, key: string) => {
    const value = variables[key.toLowerCase()];
    if (!value) {
      unresolved = true;
      return "";
    }
    return key.toLowerCase() === "origin" ? value : encodeURIComponent(value);
  });
  return unresolved ? null : destination;
}

const getMetaContent = (
  document: Document,
  properties: string[],
): string | null => {
  for (const property of properties) {
    const content = document
      .querySelector<HTMLMetaElement>(
        `meta[property="${property}"], meta[name="${property}"], meta[itemprop="${property}"]`,
      )
      ?.content.trim();
    if (content) return content;
  }
  return null;
};

const normalizeImageUrl = (source: string | null, baseUrl: URL): string | null => {
  if (!source?.trim() || source.trim().startsWith('data:')) return null;
  try {
    const imageUrl = new URL(source.trim(), baseUrl);
    return imageUrl.protocol === 'http:' || imageUrl.protocol === 'https:'
      ? imageUrl.href
      : null;
  } catch {
    return null;
  }
};

const collectStructuredImages = (value: unknown, images: string[]): void => {
  if (Array.isArray(value)) {
    value.forEach((item) => collectStructuredImages(item, images));
    return;
  }
  if (!value || typeof value !== 'object') return;

  for (const [key, nestedValue] of Object.entries(value as Record<string, unknown>)) {
    const normalizedKey = key.toLowerCase();
    if (
      normalizedKey === 'image' ||
      normalizedKey === 'thumbnailurl' ||
      normalizedKey === 'primaryimageofpage' ||
      normalizedKey === 'contenturl'
    ) {
      if (typeof nestedValue === 'string') {
        images.push(nestedValue);
      } else if (Array.isArray(nestedValue)) {
        nestedValue.forEach((item) => {
          if (typeof item === 'string') images.push(item);
          else if (item && typeof item === 'object') {
            const imageObject = item as Record<string, unknown>;
            if (typeof imageObject.url === 'string') images.push(imageObject.url);
            if (typeof imageObject.contentUrl === 'string') images.push(imageObject.contentUrl);
          }
        });
      } else if (nestedValue && typeof nestedValue === 'object') {
        const imageObject = nestedValue as Record<string, unknown>;
        if (typeof imageObject.url === 'string') images.push(imageObject.url);
        if (typeof imageObject.contentUrl === 'string') images.push(imageObject.contentUrl);
      }
    } else {
      collectStructuredImages(nestedValue, images);
    }
  }
};

const getSrcsetCandidate = (srcset: string | null): string | null => {
  if (!srcset) return null;
  const candidates = srcset
    .split(',')
    .map((item) => {
      const [source, descriptor] = item.trim().split(/\s+/, 2);
      const size = descriptor?.match(/^(\d+(?:\.\d+)?)(?:w|x)$/)?.[1];
      return { source, size: size ? Number(size) : 0 };
    })
    .filter((candidate) => candidate.source && !candidate.source.startsWith('data:'))
    .sort((a, b) => b.size - a.size);
  return candidates[0]?.source ?? null;
};

const findPageThumbnail = (document: Document, pageUrl: URL): string | null => {
  const declaredImages = [
    getMetaContent(document, ['og:image', 'og:image:url', 'og:image:secure_url']),
    getMetaContent(document, ['twitter:image', 'twitter:image:src']),
    getMetaContent(document, ['image_src']),
    getMetaContent(document, ['video:thumbnail', 'og:video:thumbnail']),
    document.querySelector<HTMLLinkElement>('link[rel~="image_src"]')?.getAttribute('href') ?? null,
  ];

  const structuredImages: string[] = [];
  document
    .querySelectorAll('script[type="application/ld+json"]')
    .forEach((script) => {
      try {
        collectStructuredImages(JSON.parse(script.textContent || ''), structuredImages);
      } catch {
        // Ignore invalid structured data and continue with other image sources.
      }
    });

  const videoPosters = Array.from(document.querySelectorAll('video[poster]'))
    .map((video) => video.getAttribute('poster'))
    .filter((poster): poster is string => Boolean(poster));
  const prioritizedImages = [...declaredImages, ...structuredImages, ...videoPosters]
    .map((source) => normalizeImageUrl(source, pageUrl))
    .find((source): source is string => Boolean(source));
  if (prioritizedImages) return prioritizedImages;

  const imageCandidates = Array.from(document.querySelectorAll('img')).flatMap((image, index) => {
    const pictureSrcset = image.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset') ?? null;
    const source =
      image.getAttribute('data-src') ||
      image.getAttribute('data-lazy-src') ||
      image.getAttribute('data-original') ||
      image.getAttribute('data-image') ||
      getSrcsetCandidate(image.getAttribute('data-lazy-srcset')) ||
      getSrcsetCandidate(image.getAttribute('data-srcset')) ||
      getSrcsetCandidate(image.getAttribute('srcset')) ||
      getSrcsetCandidate(pictureSrcset) ||
      image.getAttribute('src');
    const url = normalizeImageUrl(source, pageUrl);
    if (!url) return [];

    const width = parsePositiveInteger(image.getAttribute('width')) ?? 0;
    const height = parsePositiveInteger(image.getAttribute('height')) ?? 0;
    const descriptor = [
      url,
      image.getAttribute('alt') ?? '',
      image.getAttribute('class') ?? '',
      image.getAttribute('id') ?? '',
    ].join(' ');
    const isDecorative = /logo|avatar|icon|sprite|spinner|placeholder|tracking|pixel|favicon/i.test(
      descriptor,
    );
    const area = width * height;
    const isTooSmall = (width > 0 && width < 100) || (height > 0 && height < 70);
    const hasPreviewHint = /thumbnail|preview|poster|cover|featured|hero/i.test(descriptor);

    return [{
      url,
      score: (hasPreviewHint ? 1_000_000 : 0) + Math.min(area, 900_000) - (isDecorative ? 2_000_000 : 0) - (isTooSmall ? 1_000_000 : 0),
      index,
    }];
  });

  imageCandidates.sort((a, b) => b.score - a.score || a.index - b.index);
  return imageCandidates[0]?.url ?? null;
};

const parsePositiveInteger = (value: string | null): number | null => {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

export async function fetchVideoPageMetadata(
  embedUrl: string,
): Promise<VideoPageMetadata> {
  const url = new URL(embedUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("El embed debe usar HTTP o HTTPS");
  }

  const response = await fetch(url.href, { credentials: "omit" });
  if (!response.ok) {
    throw new Error(`El servidor respondió HTTP ${response.status}`);
  }

  const html = await response.text();
  const document = new DOMParser().parseFromString(html, "text/html");
  const pageUrl = new URL(response.url || url.href);
  const rawDuration = getMetaContent(document, [
    "video:duration",
    "og:video:duration",
  ]);
  const parsedDuration = rawDuration === null ? Number.NaN : Number(rawDuration);

  return {
    title:
      getMetaContent(document, ["og:title", "twitter:title"]) ??
      document.querySelector("title")?.textContent?.trim() ??
      null,
    duration:
      Number.isFinite(parsedDuration) && parsedDuration >= 0
        ? parsedDuration
        : null,
    thumbnail: findPageThumbnail(document, pageUrl),
    width: parsePositiveInteger(
      getMetaContent(document, ["og:video:width"]),
    ),
    height: parsePositiveInteger(
      getMetaContent(document, ["og:video:height"]),
    ),
  };
}

/**
 * Detecta si la URL es un video directo (.mp4, .webm, .ogg)
 */
export function isDirectVideo(url: string): boolean {
  try {
    return /\.(mp4|webm|ogg)$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export function getThumbnailData(
  url: string,
  rules: ThumbnailRule[] = DEFAULT_THUMBNAIL_RULES,
  _iframeDomains: string[] = [],
): ThumbnailData {
  let urlObj: URL;
  try {
    urlObj = new URL(url);
  } catch {
    return { type: "none", url, embedUrl: null, imageUrl: null, matchedRule: false, iframeAllowed: false };
  }
  if (urlObj.protocol !== "http:" && urlObj.protocol !== "https:") {
    return { type: "none", url, embedUrl: null, imageUrl: null, matchedRule: false, iframeAllowed: false };
  }

  const hostname = urlObj.hostname.toLowerCase().replace(/^www\./, "");
  for (const rule of rules) {
    const domain = rule.domain.trim().toLowerCase().replace(/^www\./, "");
    if (hostname !== domain && !hostname.endsWith(`.${domain}`)) continue;
    const variables = getThumbnailRuleVariables(urlObj, url, rule.idPattern);
    if (!variables) {
      continue;
    }
    const destination = resolveRuleTemplate(rule.template, variables);
    if (!destination) {
      return { type: "none", url, embedUrl: null, imageUrl: null, matchedRule: false, iframeAllowed: false };
    }

    try {
      const targetUrl = new URL(destination);
      if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
        return { type: "none", url, embedUrl: null, imageUrl: null, matchedRule: false, iframeAllowed: false };
      }
      const needsIframe = rule.type === "embed" && !isDirectVideo(targetUrl.href);
      return {
        type: rule.type,
        url,
        embedUrl: rule.type === "embed" ? targetUrl.href : null,
        imageUrl: rule.type === "image" ? targetUrl.href : null,
        matchedRule: true,
        iframeAllowed: needsIframe,
      };
    } catch {
      return { type: "none", url, embedUrl: null, imageUrl: null, matchedRule: false, iframeAllowed: false };
    }
  }

  if (isDirectVideo(url)) {
    return {
      type: "embed",
      url,
      embedUrl: url,
      imageUrl: null,
      matchedRule: false,
      iframeAllowed: false,
    };
  }

  return {
    type: "page",
    url,
    embedUrl: null,
    imageUrl: null,
    matchedRule: false,
    iframeAllowed: false,
  };
}
