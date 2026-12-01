/**
 * Languages the site can be read in. English is the original; everything else is
 * translated on demand and cached. `name` is what the translator is told; `native` is
 * what visitors see in the language picker.
 */
export interface SiteLanguage {
  code: string;
  name: string;
  native: string;
  rtl?: boolean;
}

export const SOURCE_LANGUAGE = 'en';

export const SITE_LANGUAGES: SiteLanguage[] = [
  { code: 'en', name: 'English', native: 'English' },
  // Chinese first: the site's biggest audience after English.
  { code: 'zh-CN', name: 'Simplified Chinese', native: '简体中文' },
  { code: 'zh-TW', name: 'Traditional Chinese', native: '繁體中文' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'pt', name: 'Portuguese (Brazilian)', native: 'Português' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'nl', name: 'Dutch', native: 'Nederlands' },
  { code: 'pl', name: 'Polish', native: 'Polski' },
  { code: 'ro', name: 'Romanian', native: 'Română' },
  { code: 'sv', name: 'Swedish', native: 'Svenska' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'uk', name: 'Ukrainian', native: 'Українська' },
  { code: 'el', name: 'Greek', native: 'Ελληνικά' },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true },
  { code: 'he', name: 'Hebrew', native: 'עברית', rtl: true },
  { code: 'fa', name: 'Persian', native: 'فارسی', rtl: true },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'ms', name: 'Malay', native: 'Bahasa Melayu' },
  { code: 'fil', name: 'Filipino', native: 'Filipino' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'sw', name: 'Swahili', native: 'Kiswahili' },
  { code: 'yo', name: 'Yoruba', native: 'Yorùbá' },
  { code: 'ig', name: 'Igbo', native: 'Igbo' },
  { code: 'ha', name: 'Hausa', native: 'Hausa' },
  { code: 'am', name: 'Amharic', native: 'አማርኛ' },
  { code: 'zu', name: 'Zulu', native: 'isiZulu' },
];

const BY_CODE = new Map(SITE_LANGUAGES.map((l) => [l.code.toLowerCase(), l]));

/** The supported language for a code like "pt-BR", "zh-Hant-TW" or "tl", or null. */
export function matchLanguage(tag: string | null | undefined): SiteLanguage | null {
  if (!tag) return null;
  const t = tag.trim().toLowerCase().replace('_', '-');
  if (BY_CODE.has(t)) return BY_CODE.get(t)!;
  if (t.startsWith('zh')) {
    return BY_CODE.get(/hant|tw|hk|mo/.test(t) ? 'zh-tw' : 'zh-cn')!;
  }
  const base = t.split('-')[0];
  if (base === 'tl') return BY_CODE.get('fil')!;
  if (base === 'iw') return BY_CODE.get('he')!;
  if (base === 'nb' || base === 'no') return null;
  return BY_CODE.get(base) ?? null;
}

export function getLanguage(code: string): SiteLanguage | null {
  return BY_CODE.get(code.toLowerCase()) ?? null;
}
