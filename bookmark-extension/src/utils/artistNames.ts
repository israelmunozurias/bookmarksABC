import type { Bookmark } from '../types/bookmark';

export function normalizeText(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export const artistKey = (name: string) => normalizeText(name).replace(/ /g, '');

function decode(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const profilePath = /^(?:artists?|artistas?|models?|modelos?|people|pornstars?|profiles?|perfiles|perfil|users?|members?|creators?|author|actors?|actress(?:es)?|actriz|actrices|performers?|in|u)$/i;
const profileParameter = /^(?:artist(?:_?name)?|artista|model(?:_?name)?|modelo|username|user|handle|performer)$/i;
const generic = /^(?:home|inicio|sin titulo|sin nombre|untitled|official|oficial|sitio oficial|pagina oficial|official website|official site|page|pagina|channel|canal|login|sign in|iniciar sesion|posts?|videos?|photos?|fotos?|pictures?|gallery|galeria|index|about|bio|search|explore|feed|404|not found|page not found)$/;

function cleanName(text: string) {
  return text.trim()
    .replace(/\s*[([]@[^)\]]+[)\]].*$/u, '')
    .replace(/^(?:(?:fotos|videos|vídeos|perfil|biografía|página oficial) de |(?:photos|videos|profile) of |(?:artist|artista|model|modelo|pornstar)\s*:?\s+)/i, '')
    .replace(/\s+(?:on|en)\s+(?:instagram|x|twitter|facebook|tiktok|youtube)\b.*$/i, '')
    .replace(/(?:[’']s)?\s+(?:official|oficial|perfil|profile|biograf[ií]a|biography|pornstar|porn|fotos?|photos?|pictures?|pics?|v[ií]deos?|gallery|galer[ií]a)\b.*$/i, '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ').trim();
}

// Manual recovery uses the saved title alone. It deliberately does not inspect
// the URL or compare the bookmark with existing artist names.
export function artistNameFromTitle(title: string, id: string) {
  const parts = title.replace(/https?:\/\/\S+/gi, '').replace(/^\(\d+\)\s*/, '')
    .split(/\s+[-–—/]\s+|[|•·:»]/)
    .map(cleanName).filter(part => /\p{L}/u.test(part) && !generic.test(normalizeText(part)));
  const name = parts.find(part => normalizeText(part).includes(' ')) ?? parts[0];
  if (name) return name;
  const fallback = cleanName(title);
  return `${fallback || 'Artista sin nombre'} ${id}`;
}

// Prefer a display name to a handle. A profile slug also disambiguates titles
// that put the site's brand or a page description before the person's name.
export function extractArtistName(
  bookmark: Pick<Bookmark, 'title' | 'url'>, excluded?: ReadonlySet<string>,
): string | null {
  const url = new URL(bookmark.url);
  const host = url.hostname.replace(/^www\./, '');
  const brand = artistKey(host.split('.')[0]);
  const ownWebsite = url.pathname === '/' && /\b(?:official|oficial)\b/i.test(bookmark.title);
  const valid = (name: string) => {
    const text = normalizeText(name);
    return /\p{L}/u.test(text) && text.split(' ').length <= 6 &&
      !generic.test(text) && !profilePath.test(text) && !excluded?.has(artistKey(name)) &&
      (ownWebsite || artistKey(name) !== brand) && artistKey(name) !== artistKey(host);
  };
  const parts = url.pathname.split('/').filter(Boolean).map(decode);
  const index = parts.findIndex(part => profilePath.test(part));
  let slug = parts.find(part => part.startsWith('@')) ??
    (index >= 0 ? parts[index + 1] : parts.length === 1 ? parts[0] : '');
  // Some profile paths put the numeric ID before the name.
  if (index >= 0 && /^\d+$/.test(slug)) slug = parts[index + 2] || '';
  const handleName = (value: string) => cleanName(value.replace(/\.html?$/i, '')
    .replace(/^\d+[-_]/, '').replace(/-\d+$/, '').replace(/[-_.]+/g, ' '));
  let handle = handleName(slug || '');
  if (!valid(handle)) {
    // Only explicit profile parameters can identify a person. Ignore search
    // terms, tracking metadata, links and conflicting usernames.
    const candidates = new Map<string, string>();
    url.searchParams.forEach((value, key) => {
      if (!profileParameter.test(key) || !/^@?[\p{L}\p{M}\p{N} ._-]+$/u.test(value)) return;
      const candidate = handleName(value);
      if (valid(candidate)) candidates.set(artistKey(candidate), candidate);
    });
    if (candidates.size === 1) handle = [...candidates.values()][0];
  }
  const names = bookmark.title.replace(/https?:\/\/\S+/gi, '').replace(/^\(\d+\)\s*/, '')
    .split(/\s+[-–—/]\s+|[|•·:»]/)
    .map(cleanName).filter(valid);
  if (valid(handle)) {
    const exact = names.find(name => artistKey(name) === artistKey(handle));
    if (exact) return exact;
    // Keep the original spelling and accents when the page adds a description.
    if (index >= 0 && handle.includes(' ')) {
      for (const name of names) {
        const prefix = name.split(' ').slice(0, handle.split(' ').length).join(' ');
        if (artistKey(prefix) === artistKey(handle)) return prefix;
      }
    }
    if (!names.length || (index >= 0 && handle.includes(' ') && names[0].split(' ').length > 3)) {
      return handle.replace(/(^| )\p{Ll}/gu, letter => letter.toUpperCase());
    }
  }
  return names[0] ?? null;
}

// Index by the first word and the compact handle. Each post is normalized
// once even when the directory contains thousands of names.
export function postMatcher<T extends { name: string }>(artists: Iterable<T>) {
  const byWord = new Map<string, { artist: T; phrase: string }[]>();
  for (const artist of artists) {
    const full = normalizeText(artist.name);
    for (const phrase of new Set([full, artistKey(artist.name)])) {
      if (!phrase) continue;
      const first = phrase.split(' ')[0];
      const entries = byWord.get(first) ?? [];
      entries.push({ artist, phrase: ' ' + phrase + ' ' });
      byWord.set(first, entries);
    }
  }

  return (item: Bookmark) => {
    const found = new Set<T>();
    function match(text: string) {
      const normalized = normalizeText(text);
      const words = ' ' + normalized + ' ';
      for (const token of normalized.split(' ')) {
        const candidates = byWord.get(token);
        if (!candidates) continue;
        for (const { artist, phrase } of candidates) {
          if (words.includes(phrase)) found.add(artist);
        }
      }
    }
    match(item.title);
    item.categories.forEach(match);
    const url = new URL(item.url);
    match(decode(url.pathname));
    url.searchParams.forEach(match);
    return found;
  };
}
