export type ThumbnailData = {
  type: "embed" | "image" | "none";
  url: string;
  embedUrl: string | null;
  imageUrl: string | null;
};

export interface VideoPageMetadata {
  title: string | null;
  duration: number | null;
  thumbnail: string | null;
  width: number | null;
  height: number | null;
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

function getEmbedUrl(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.replace("www.", "").toLowerCase();

    if (/\/embed\/[^/]+\/?$/i.test(urlObj.pathname)) {
      return urlObj.href;
    }

    // xvideos.com: /video.ID/video -> /embedframe/ID
    if (hostname === "xvideos.com") {
      const match = url.match(/\/video\.([a-z0-9]+)\//i);
      if (match) return "https://www.xvideos.com/embedframe/" + match[1];
      return null;
    }

    // xfree.com: ?id=XXX -> /embed/XXX
    if (hostname === "xfree.com") {
      const id = urlObj.searchParams.get("id");
      if (id) return "https://www.xfree.com/embed/" + id;
      return null;
    }

    // dominios.com: /video?viewkey=XXX -> /embed/XXX
    if (hostname.includes("dominio.com")) {
      const id = urlObj.searchParams.get("viewkey");
      if (id) return urlObj.origin + "/embed/" + id;
      return null;
    }

    // Excluir pornmedium del patron generico
    if (hostname.includes("pornmedium")) {
      return null;
    }

    // patron generico: ?id=, ?video_id=, ?v=, ?videoid=
    const videoParams = [
      "id",
      "video_id",
      "viewkey",
      "v",
      "videoid",
      "vid",
      "video",
    ];
    for (const param of videoParams) {
      const value = urlObj.searchParams.get(param);
      if (value && /^[a-zA-Z0-9_-]{4,}$/.test(value)) {
        return urlObj.origin + "/embed/" + value;
      }
    }

    return null;
  } catch {
    return null;
  }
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

/**
 * Extrae el ID de pornmedium del ultimo guion
 * URL: https://pornmedium.com/video/...-27418960
 * Imagen: https://images.cdnarc.com/preview/27418960.webp
 */
function getPornMediumImage(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.replace("www.", "").toLowerCase();
    if (!hostname.includes("pornmedium")) return null;

    const lastDash = url.lastIndexOf("-");
    if (lastDash === -1) return null;

    const id = url.substring(lastDash + 1);
    if (!/^\d+$/.test(id)) return null;

    return "https://images.cdnarc.com/preview/" + id + ".webp";
  } catch {
    return null;
  }
}

export function getThumbnailData(url: string): ThumbnailData {
  // PornMedium: thumbnail de imagen
  const pornMediumImg = getPornMediumImage(url);
  if (pornMediumImg) {
    return {
      type: "image",
      url,
      embedUrl: null,
      imageUrl: pornMediumImg,
    };
  }

  // Video directo
  if (isDirectVideo(url)) {
    return {
      type: "embed",
      url,
      embedUrl: url,
      imageUrl: null,
    };
  }

  // Intentar obtener embed URL
  const embedUrl = getEmbedUrl(url);
  if (embedUrl) {
    return {
      type: "embed",
      url,
      embedUrl,
      imageUrl: null,
    };
  }

  // Sin embed: none
  return {
    type: "none",
    url,
    embedUrl: null,
    imageUrl: null,
  };
}
