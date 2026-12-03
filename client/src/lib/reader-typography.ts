/**
 * Story typography chosen in Settings → Fonts (line spacing, paragraph spacing,
 * alignment), saved on this device and applied to story text everywhere.
 *
 * Until someone saves their own, nothing is set and stories keep the default styling in
 * styles/reader-typography.css. Once saved, <html data-reader-typography> switches the
 * overrides in index.css on.
 */
export interface ReaderTypography {
  lineSpacing: number;
  paragraphSpacing: number; // em
  textAlign: 'left' | 'center' | 'justify';
}

const KEY = 'reader-typography';
export const DEFAULT_TYPOGRAPHY: ReaderTypography = { lineSpacing: 1.7, paragraphSpacing: 1.7, textAlign: 'justify' };

export function loadTypography(): ReaderTypography | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return null;
    const lineSpacing = Number(raw.lineSpacing);
    const paragraphSpacing = Number(raw.paragraphSpacing);
    const textAlign = ['left', 'center', 'justify'].includes(raw.textAlign) ? raw.textAlign : 'justify';
    if (!(lineSpacing >= 1 && lineSpacing <= 3) || !(paragraphSpacing >= 0 && paragraphSpacing <= 4)) return null;
    return { lineSpacing, paragraphSpacing, textAlign };
  } catch {
    return null;
  }
}

export function applyTypography(t: ReaderTypography | null) {
  const root = document.documentElement;
  if (!t) {
    root.removeAttribute('data-reader-typography');
    return;
  }
  root.style.setProperty('--reader-line-spacing', String(t.lineSpacing));
  root.style.setProperty('--reader-paragraph-spacing', `${t.paragraphSpacing}em`);
  root.style.setProperty('--reader-text-align', t.textAlign);
  root.setAttribute('data-reader-typography', '');
}

export function saveTypography(t: ReaderTypography) {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {}
  applyTypography(t);
}

export function resetTypography() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
  applyTypography(null);
}
