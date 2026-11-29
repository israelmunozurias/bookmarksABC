export type VideoProvider = 'youtube' | 'vimeo' | 'dailymotion' | 'unknown';

export class ThumbnailService {
  static getProvider(url: string): VideoProvider {
    if (/(youtube\.com|youtu\.be)/i.test(url)) return 'youtube';
    if (/vimeo\.com/i.test(url)) return 'vimeo';
    if (/dailymotion\.com|dai\.ly/i.test(url)) return 'dailymotion';
    return 'unknown';
  }

  static getFavicon(url: string): string {
    return chrome.runtime.getURL(
      `_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`
    );
  }

  static getFallbackThumbnail(url: string): string {
    return this.getFavicon(url);
  }

  static async resolveThumbnail(url: string): Promise<string | null> {
    const provider = this.getProvider(url);

    if (provider === 'youtube') {
      const id = this.getYouTubeId(url);
      return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
    }

    if (provider === 'vimeo') {
      return this.getOEmbedThumbnail(
        `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`
      );
    }

    if (provider === 'dailymotion') {
      return this.getOEmbedThumbnail(
        `https://www.dailymotion.com/services/oembed?url=${encodeURIComponent(url)}&format=json`
      );
    }

    return null;
  }

  static isVideo(url: string): boolean {
    return this.getProvider(url) !== 'unknown';
  }

  private static getYouTubeId(url: string): string | null {
    try {
      const parsed = new URL(url);
      if (parsed.hostname.includes('youtu.be')) {
        return parsed.pathname.split('/').filter(Boolean)[0] ?? null;
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        return parsed.pathname.split('/')[2] ?? null;
      }
      if (parsed.pathname.startsWith('/embed/')) {
        return parsed.pathname.split('/')[2] ?? null;
      }
      return parsed.searchParams.get('v');
    } catch {
      return null;
    }
  }

  private static async getOEmbedThumbnail(endpoint: string): Promise<string | null> {
    try {
      const response = await fetch(endpoint, { method: 'GET' });
      if (!response.ok) return null;
      const data = await response.json() as { thumbnail_url?: string };
      return typeof data.thumbnail_url === 'string' ? data.thumbnail_url : null;
    } catch {
      return null;
    }
  }
}
