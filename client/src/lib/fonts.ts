/**
 * Fonts, served from the site itself.
 *
 * They used to come from Google Fonts, which is blocked in mainland China: the page
 * waited on those stylesheets before showing anything, so Chinese visitors could sit
 * on a blank screen for many seconds. Bundling them avoids that everywhere, and the
 * browser only downloads the character ranges a page actually uses.
 */

// Interface (Inter), headings (Crimson Text), default story font (Cormorant Garamond),
// and the LOADING animation (Space Mono).
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/crimson-text/400.css';
import '@fontsource/crimson-text/400-italic.css';
import '@fontsource/crimson-text/600.css';
import '@fontsource/crimson-text/600-italic.css';
import '@fontsource/crimson-text/700.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/space-mono/400.css';

/** Reader font choices other than the default, loaded only when someone picks one. */
const READER_FONTS: Record<string, () => Promise<unknown>> = {
  merriweather: () =>
    Promise.all([
      import('@fontsource/merriweather/300.css'),
      import('@fontsource/merriweather/400.css'),
      import('@fontsource/merriweather/400-italic.css'),
      import('@fontsource/merriweather/700.css'),
    ]),
  lora: () =>
    Promise.all([
      import('@fontsource/lora/400.css'),
      import('@fontsource/lora/400-italic.css'),
      import('@fontsource/lora/500.css'),
      import('@fontsource/lora/600.css'),
    ]),
  roboto: () =>
    Promise.all([
      import('@fontsource/roboto/300.css'),
      import('@fontsource/roboto/400.css'),
      import('@fontsource/roboto/400-italic.css'),
      import('@fontsource/roboto/500.css'),
    ]),
  opensans: () =>
    Promise.all([
      import('@fontsource/open-sans/400.css'),
      import('@fontsource/open-sans/400-italic.css'),
      import('@fontsource/open-sans/500.css'),
      import('@fontsource/open-sans/600.css'),
    ]),
  literata: () =>
    Promise.all([
      import('@fontsource/literata/400.css'),
      import('@fontsource/literata/400-italic.css'),
      import('@fontsource/literata/500.css'),
      import('@fontsource/literata/600.css'),
    ]),
  'special-elite': () => import('@fontsource/special-elite/400.css'),
};

const loaded = new Set<string>(['cormorant']);

/** Make sure a reader font is available (no-op for the bundled ones). */
export function loadFont(key: string): Promise<void> {
  if (loaded.has(key) || !READER_FONTS[key]) return Promise.resolve();
  loaded.add(key);
  return READER_FONTS[key]()
    .then(() => undefined)
    .catch(() => {
      loaded.delete(key);
    });
}
