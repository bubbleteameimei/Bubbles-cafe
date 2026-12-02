import { matchLanguage, getLanguage, SOURCE_LANGUAGE, type SiteLanguage } from '@shared/languages';

/** The visitor's explicit choice, if they picked one in the language menu. */
export const LANG_STORAGE_KEY = 'site:lang';

function readStored(): string | null {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** The language the phone/browser is set to, if the site supports it (else English). */
export function detectDeviceLanguage(): SiteLanguage {
  const prefs =
    typeof navigator !== 'undefined'
      ? (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language])
      : [];
  for (const tag of prefs) {
    const match = matchLanguage(tag);
    if (match) return match;
  }
  return getLanguage(SOURCE_LANGUAGE)!;
}

/**
 * A link can choose the language with ?lang=zh-CN (search results and shared links for
 * translated stories use this). It's remembered like a choice from the language menu.
 */
function readFromUrl(): SiteLanguage | null {
  try {
    const code = new URLSearchParams(window.location.search).get('lang');
    const lang = code ? getLanguage(code) : null;
    if (lang) localStorage.setItem(LANG_STORAGE_KEY, lang.code);
    return lang;
  } catch {
    return null;
  }
}

/** The language to show the site in: a ?lang= link, the visitor's choice, or their device language. */
export function getSiteLanguage(): SiteLanguage {
  const fromUrl = readFromUrl();
  if (fromUrl) return fromUrl;
  const stored = readStored();
  const chosen = stored ? getLanguage(stored) : null;
  return chosen ?? detectDeviceLanguage();
}

export function isTranslating(lang: SiteLanguage = getSiteLanguage()): boolean {
  return lang.code !== SOURCE_LANGUAGE;
}

/** Switch language. Reloads, so every part of the page starts cleanly in the new language. */
export function setSiteLanguage(code: string) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, code);
  } catch {}
  window.location.reload();
}
