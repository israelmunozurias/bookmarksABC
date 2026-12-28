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
      .querySelector<HTMLMetaElement>(`meta[property="${property}"]`)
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
  const rawDuration = getMetaContent(document, [
    "video:duration",
    "og:video:duration",
  ]);
  const parsedDuration = rawDuration === null ? Number.NaN : Number(rawDuration);
  const rawThumbnail = getMetaContent(document, ["og:image"]);

  return {
    title: getMetaContent(document, ["og:title"]),
    duration:
      Number.isFinite(parsedDuration) && parsedDuration >= 0
        ? parsedDuration
        : null,
    thumbnail: rawThumbnail ? new URL(rawThumbnail, url).href : null,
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
