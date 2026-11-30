export type PreviewMode = 'image' | 'iframe';

export interface PreviewRule {
  id: string;
  name: string;
  domain?: string;
  embed?: string;
  pattern?: string;
  template?: string;
  mode?: PreviewMode;
  enabled: boolean;
}

const STORAGE_KEY = 'previewRules';
const DEFAULT_RULES: PreviewRule[] = [
  { id: 'builtin-youtube-watch', name: 'YouTube (videos)', pattern: 'https://www.youtube.com/watch*', template: 'https://www.youtube.com/embed/{query:v}', mode: 'iframe', enabled: true },
  { id: 'builtin-youtube-short', name: 'YouTube Shorts', pattern: 'https://www.youtube.com/shorts/*', template: 'https://www.youtube.com/embed/{path:1}', mode: 'iframe', enabled: true },
  { id: 'builtin-youtu-be', name: 'YouTube (enlace corto)', pattern: 'https://youtu.be/*', template: 'https://www.youtube.com/embed/{path:0}', mode: 'iframe', enabled: true },
  { id: 'builtin-vimeo', name: 'Vimeo', pattern: 'https://vimeo.com/*', template: 'https://player.vimeo.com/video/{path:0}', mode: 'iframe', enabled: true },
  { id: 'builtin-dailymotion', name: 'Dailymotion', pattern: 'https://www.dailymotion.com/video/*', template: 'https://www.dailymotion.com/embed/video/{path:1}', mode: 'iframe', enabled: true }
];

export class ThumbnailService {
  static getFavicon(url: string): string {
    return chrome.runtime.getURL(`_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`);
  }

  static async getRules(): Promise<PreviewRule[]> {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    if (!Array.isArray(stored[STORAGE_KEY])) {
      await chrome.storage.local.set({ [STORAGE_KEY]: DEFAULT_RULES });
      return DEFAULT_RULES;
    }
    return stored[STORAGE_KEY] as PreviewRule[];
  }

  static async saveRules(rules: PreviewRule[]): Promise<void> {
    await chrome.storage.local.set({ [STORAGE_KEY]: rules });
  }

  static matchRule(url: string, rules: PreviewRule[]): PreviewRule | undefined {
    const normalizedUrl = url.toLocaleLowerCase();
    return rules.find(rule =>
      rule.enabled &&
      Boolean(rule.domain && normalizedUrl.includes(rule.domain.toLocaleLowerCase()))
    ) ?? rules.find(rule =>
      rule.enabled && Boolean(rule.pattern && this.matchesPattern(url, rule.pattern))
    );
  }

  static buildTemplate(sourceUrl: string, template: string): string {
    const parsed = new URL(sourceUrl);
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    const values: Record<string, string> = {
      url: sourceUrl,
      origin: parsed.origin,
      hostname: parsed.hostname,
      pathname: parsed.pathname,
      search: parsed.search,
      hash: parsed.hash
    };
    return template.replace(/\{(query|path):([^}]+)\}|\{(url|origin|hostname|pathname|search|hash)\}/g,
      (_match, group: string | undefined, key: string | undefined, simple: string | undefined) => {
        if (simple) return encodeURIComponent(values[simple] ?? '');
        if (group === 'query') return encodeURIComponent(parsed.searchParams.get(key!) ?? '');
        const index = Number(key);
        return encodeURIComponent(pathParts[index] ?? '');
      });
  }

  static async resolvePreview(url: string): Promise<{ mode: PreviewMode; src: string; matched: boolean }> {
    const rules = await this.getRules();
    const rule = this.matchRule(url, rules);
    if (!rule) return { mode: 'iframe', src: url, matched: false };
    try {
      let src: string;
      let mode: PreviewMode;
      if (rule.pattern && rule.template) {
        src = this.buildTemplate(url, rule.template);
        mode = rule.mode ?? 'iframe';
      } else if (rule.domain && rule.embed) {
        src = this.replaceDomain(url, rule.domain, rule.embed);
        mode = 'iframe';
      } else {
        return { mode: 'iframe', src: url, matched: false };
      }
      new URL(src);
      return { mode, src, matched: true };
    } catch {
      return { mode: 'iframe', src: url, matched: false };
    }
  }

  private static replaceDomain(url: string, domain: string, embed: string): string {
    const index = url.toLocaleLowerCase().indexOf(domain.toLocaleLowerCase());
    if (index < 0) throw new Error('El dominio no está presente en la URL');
    return `${url.slice(0, index)}${embed}${url.slice(index + domain.length)}`;
  }

  private static matchesPattern(url: string, pattern: string): boolean {
    // Comodín simple: * coincide con cualquier secuencia; los demás caracteres son literales.
    const escaped = pattern.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    try { return new RegExp(`^${escaped}$`, 'i').test(url); } catch { return false; }
  }
}
