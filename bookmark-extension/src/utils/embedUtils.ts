export type EmbedResult = {
  type: 'video' | 'page';
  url: string;
  embed: string | null;
  thumbnail: string | null;
  favicon: string;
};

/**
 * Convierte URLs de video a sus versiones embedibles
 * Soporta múltiples plataformas de video
 */
function convertToEmbedUrl(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.toLowerCase();

    // Vimeo: https://vimeo.com/123456789 -> https://player.vimeo.com/video/123456789
    if (hostname.includes('vimeo.com')) {
      const match = url.match(/vimeo\.com\/(?:videos\/)?(\d+)/);
      if (match) {
        return `https://player.vimeo.com/video/${match[1]}`;
      }
    }

    // Dailymotion: https://www.dailymotion.com/video/x123456 -> https://www.dailymotion.com/embed/video/x123456
    if (hostname.includes('dailymotion.com')) {
      const match = url.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/);
      if (match) {
        return `https://www.dailymotion.com/embed/video/${match[1]}`;
      }
    }

    // Streamable: https://streamable.com/abc123 -> https://streamable.com/e/abc123
    if (hostname.includes('streamable.com')) {
      const match = url.match(/streamable\.com\/([a-zA-Z0-9]+)/);
      if (match && !url.includes('/e/')) {
        return `https://streamable.com/e/${match[1]}`;
      }
    }

    // Twitch: https://www.twitch.tv/videos/123456789 -> https://player.twitch.tv/?video=123456789&parent=*
    if (hostname.includes('twitch.tv')) {
      const match = url.match(/twitch\.tv\/videos\/(\d+)/);
      if (match) {
        return `https://player.twitch.tv/?video=${match[1]}&parent=*`;
      }
    }

    // Facebook Watch: https://www.facebook.com/watch/?v=123456789
    if (hostname.includes('facebook.com')) {
      const videoId = urlObj.searchParams.get('v');
      if (videoId) {
        return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false`;
      }
    }

    // LinkedIn: https://www.linkedin.com/posts/...?videoId=abc123
    if (hostname.includes('linkedin.com')) {
      const videoId = urlObj.searchParams.get('videoId');
      if (videoId) {
        return `https://www.linkedin.com/embed/feed/update/urn:li:share:${videoId}`;
      }
    }

    // Generic pattern: URLs con parámetros de video comunes
    // viewkey, video_id, v, id, etc.
    const videoParams = ['viewkey', 'video_id', 'v', 'id', 'videoid', 'video'];
    for (const param of videoParams) {
      const value = urlObj.searchParams.get(param);
      if (value && /^[a-zA-Z0-9]+$/.test(value) && value.length >= 8) {
        // Intentar múltiples patrones embed
        const embedPatterns = [
          `${urlObj.origin}/embed/${value}`,
          `${urlObj.origin}/player/${value}`,
          `${urlObj.origin}/embed.php?v=${value}`,
          `${urlObj.origin}/e/${value}`,
        ];

        // Retornar el primer patrón que tenga sentido
        // El usuario puede ajustar esto según su plataforma específica
        return embedPatterns[0];
      }
    }

    return null;
  } catch {
    return null;
  }
}

export async function getEmbed(url: string): Promise<EmbedResult> {
  const dominio = new URL(url).hostname;
  const favicon = `https://www.google.com/s2/favicons?domain=${dominio}&sz=128`;

  const resultado: EmbedResult = {
    type: 'page',
    url,
    embed: null,
    thumbnail: null,
    favicon,
  };

  try {
    // Detectar videos directos
    if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(url)) {
      resultado.type = 'video';
      resultado.embed = url;
      resultado.thumbnail = favicon;
      return resultado;
    }

    // Intentar convertir a embed URL
    const embedUrl = convertToEmbedUrl(url);
    if (embedUrl) {
      resultado.type = 'video';
      resultado.embed = embedUrl;
      resultado.thumbnail = `https://image.thum.io/get/width/400/crop/300/noanimate/${url}`;
      return resultado;
    }

    // Usar noembed como fallback
    try {
      const endpoint = `https://noembed.com/embed?url=${encodeURIComponent(url)}`;
      const response = await fetch(endpoint);
      const data = await response.json();

      // noembed devuelve thumbnail_url para muchas plataformas
      if (data.thumbnail_url) {
        resultado.thumbnail = data.thumbnail_url;
      }

      // Extraer embed HTML si existe
      if (data.html) {
        const documento = new DOMParser().parseFromString(data.html, 'text/html');
        const iframe = documento.querySelector('iframe');
        const src = iframe?.getAttribute('src');
        if (src) {
          resultado.type = 'video';
          resultado.embed = src;
        }
      }
    } catch (e) {
      // noembed falló, continuar
    }

    // Si no hay thumbnail, usar screenshot como último fallback
    if (!resultado.thumbnail) {
      resultado.thumbnail = `https://image.thum.io/get/width/400/crop/300/noanimate/${url}`;
    }

  } catch (error) {
    console.error('Error obteniendo embed:', error);
  }

  return resultado;
}
