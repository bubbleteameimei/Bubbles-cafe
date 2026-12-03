/**
 * Story pages for link previews and search engines (Vercel Routing Middleware).
 *
 * The site is a single-page app: every URL serves the same index.html and the story is
 * filled in by JavaScript. Link-preview bots (WhatsApp, X, Facebook, Telegram, ...) and
 * many search engines (Baidu especially) don't run JavaScript, so every shared story
 * looked like the home page and story text was invisible to them.
 *
 * For those bots only, /reader/<slug> gets index.html with the story's own title,
 * summary, share image, canonical link and language alternates, plus the story text.
 * With ?lang=zh-CN (or another site language) it's the saved translation. People are
 * never affected: their requests pass straight through, and any error here falls back
 * to the normal page.
 */
import { next } from '@vercel/functions';

export const config = {
  matcher: ['/reader/:slug*'],
};

const SITE = 'https://www.bubblescafe.space';
const API = 'https://api.bubblescafe.space';
const SHARE_IMAGE = `${SITE}/og-image-1200x630.png`;
// Languages offered as alternates in search results (the rest still work via ?lang=).
const ALTERNATE_LANGS = ['zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt', 'ja', 'ko', 'ar', 'ru'];
const KNOWN_LANGS = new Set([
  'en', 'zh-CN', 'zh-TW', 'es', 'pt', 'fr', 'de', 'it', 'nl', 'pl', 'ro', 'sv', 'tr', 'ru', 'uk', 'el',
  'ar', 'he', 'fa', 'ur', 'hi', 'bn', 'id', 'ms', 'fil', 'vi', 'th', 'ja', 'ko', 'sw', 'yo', 'ig', 'ha', 'am', 'zu',
]);

// Crawlers and link-preview fetchers. (Not in-app browsers such as WeChat's, which are people.)
const BOT_UA =
  /bot\b|bot\/|crawler|spider|crawling|slurp|facebookexternalhit|facebot|twitterbot|slackbot|discordbot|whatsapp|telegrambot|linkedinbot|embedly|pinterest|redditbot|applebot|skypeuripreview|vkshare|line\/|kakaotalk-scrap|baiduspider|bytespider|sogou|360spider|yisouspider|petalbot|yandex|duckduckbot|google-inspectiontool|bingpreview|ia_archiver|iframely|quora link preview|tumblr|mastodon/i;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const stripTags = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
// Story HTML comes from our own database; still drop anything executable before serving it.
const sanitizeStory = (html: string) =>
  html
    .replace(/<(script|style|iframe|object|embed|form)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');

async function fetchJson(url: string, ms: number): Promise<any | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** A story title in another language, from the saved interface translations (best effort). */
async function translatedTitle(title: string, lang: string): Promise<string | null> {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) return null;
  const q = `${base.replace(/\/$/, '')}/rest/v1/translations?select=translated_text&kind=eq.ui&lang=eq.${encodeURIComponent(lang)}&source_text=eq.${encodeURIComponent(title)}&limit=1`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(q, { headers: { apikey: key }, signal: ctrl.signal });
    const rows = res.ok ? await res.json() : [];
    return rows?.[0]?.translated_text || null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function setMeta(html: string, attr: 'name' | 'property', key: string, value: string) {
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  const re = new RegExp(`<meta\\s+${attr}=["']${key}["'][^>]*>`, 'i');
  return re.test(html) ? html.replace(re, tag) : html.replace('</head>', `    ${tag}\n  </head>`);
}

export default async function middleware(request: Request) {
  if (!BOT_UA.test(request.headers.get('user-agent') || '')) return next();

  try {
    const url = new URL(request.url);
    const slug = decodeURIComponent(url.pathname.replace(/^\/reader\/?/, '').split('/')[0] || '');
    if (!slug) return next();
    const langParam = url.searchParams.get('lang') || '';
    const lang = KNOWN_LANGS.has(langParam) && langParam !== 'en' ? langParam : 'en';

    const [shell, post] = await Promise.all([
      fetch(new URL('/index.html', url)).then((r) => (r.ok ? r.text() : null)),
      fetchJson(`${API}/api/posts/slug/${encodeURIComponent(slug)}`, 8000),
    ]);
    if (!shell || !post?.content) return next();

    let contentHtml: string = post.content;
    let shownLang = 'en';
    if (lang !== 'en' && post.id) {
      const tr = await fetchJson(`${API}/api/posts/${post.id}/translation?lang=${encodeURIComponent(lang)}`, 8000);
      if (tr?.status === 'ready' && typeof tr.content === 'string') {
        contentHtml = tr.content;
        shownLang = lang;
      }
    }

    const englishTitle = stripTags(String(post.title || 'Story'));
    const title = (shownLang !== 'en' && (await translatedTitle(englishTitle, shownLang))) || englishTitle;
    const plain = stripTags(contentHtml);
    const description = (shownLang === 'en' && post.excerpt ? stripTags(post.excerpt) : plain).slice(0, 200);
    const canonical = `${SITE}/reader/${encodeURIComponent(post.slug || slug)}${shownLang === 'en' ? '' : `?lang=${shownLang}`}`;
    const pageTitle = `${title} | Bubble's Cafe`;

    let html = shell;
    html = html.replace(/<html[^>]*lang="[^"]*"/i, (m) => m.replace(/lang="[^"]*"/, `lang="${shownLang}"`));
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(pageTitle)}</title>`);
    html = setMeta(html, 'name', 'description', description);
    html = setMeta(html, 'property', 'og:title', title);
    html = setMeta(html, 'property', 'og:description', description);
    html = setMeta(html, 'property', 'og:type', 'article');
    html = setMeta(html, 'property', 'og:url', canonical);
    html = setMeta(html, 'property', 'og:image', SHARE_IMAGE);
    html = setMeta(html, 'property', 'og:site_name', "Bubble's Cafe");
    html = setMeta(html, 'name', 'twitter:card', 'summary_large_image');
    html = setMeta(html, 'name', 'twitter:title', title);
    html = setMeta(html, 'name', 'twitter:description', description);
    html = setMeta(html, 'name', 'twitter:image', SHARE_IMAGE);
    if (post.createdAt) html = setMeta(html, 'property', 'article:published_time', String(post.createdAt));

    const base = `${SITE}/reader/${encodeURIComponent(post.slug || slug)}`;
    const links = [
      `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
      `<link rel="alternate" hreflang="en" href="${base}" />`,
      `<link rel="alternate" hreflang="x-default" href="${base}" />`,
      ...ALTERNATE_LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${base}?lang=${l}" />`),
    ].join('\n    ');
    html = html.replace(/<link\s+rel=["']canonical["'][^>]*>\s*/i, '');
    html = html.replace('</head>', `    ${links}\n  </head>`);

    const article = `<article lang="${shownLang}"><h1>${escapeHtml(title)}</h1>${sanitizeStory(contentHtml)}</article>`;
    html = html.replace(/<div id="root"([^>]*)>\s*<\/div>/i, (_m, attrs) => `<div id="root"${attrs}>${article}</div>`);

    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        // Bots can share a cached copy for a while; edits show up within the hour.
        'cache-control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
        'content-language': shownLang,
        vary: 'user-agent',
      },
    });
  } catch {
    return next();
  }
}
