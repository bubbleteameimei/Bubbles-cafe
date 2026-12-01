/**
 * Translates the site's interface text in place.
 *
 * Rather than rewriting every component around translation keys, this watches the page
 * and translates visible text (and labels such as placeholders and aria-labels) as it
 * appears, using the server's cached translations. It only ever changes the text inside
 * existing text nodes, never the nodes themselves, so React keeps working normally (the
 * thing that breaks pages under browser auto-translate).
 *
 * Stories are not translated here: the reader translates each story whole, so the
 * prose is translated with its full context. Mark anything else to leave alone with
 * `data-no-translate` or `translate="no"`.
 */
import type { SiteLanguage } from '@shared/languages';

const SKIP_SELECTOR =
  'script,style,noscript,code,pre,textarea,svg,[contenteditable="true"],[data-no-translate],[translate="no"],.story-content';
const ATTRIBUTES = ['placeholder', 'aria-label', 'title', 'alt'] as const;
const MAX_LEN = 600; // single strings; whole sentences may be longer (MAX_UNIT_LEN)
const BATCH_SIZE = 150;
const HAS_LETTER = /\p{L}/u;

type Dict = Record<string, string>;

let lang: SiteLanguage | null = null;
let dict: Dict = {};
let disabled = false;
let observer: MutationObserver | null = null;

/** What each translated text node / attribute originally said, and what we wrote. */
const nodeSource = new WeakMap<Text, string>();
const nodeApplied = new WeakMap<Text, string>();
const attrSource = new WeakMap<Element, Record<string, string>>();

const queue = new Set<string>();
const waitingNodes = new Map<string, Set<Text>>();
const waitingAttrs = new Map<string, Set<[Element, string]>>();
const inFlight = new Set<string>();
let flushTimer: number | undefined;

const storageKey = (code: string) => `i18n:ui:${code}`;

/**
 * Every interface translation already made for this language, read straight from the
 * database (Supabase is always awake, unlike the API server, which can take a while to
 * wake up). One request replaces many small ones on a visitor's first page.
 */
let dictReady: Promise<void> = Promise.resolve();
async function fetchSharedDict(code: string): Promise<Dict> {
  const env = import.meta.env as Record<string, string | undefined>;
  const base = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) return {};
  const url = `${base.replace(/\/$/, '')}/rest/v1/translations?select=source_text,translated_text&kind=eq.ui&lang=eq.${encodeURIComponent(code)}`;
  const res = await fetch(url, { headers: { apikey: key }, credentials: 'omit' });
  if (!res.ok) return {};
  const rows: Array<{ source_text: string; translated_text: string }> = await res.json();
  const out: Dict = {};
  for (const r of rows) out[r.source_text] = r.translated_text;
  return out;
}
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** Apply translations that just became known to everything still waiting for them. */
function applyKnownWaiting() {
  const keys = [...waitingNodes.keys(), ...waitingUnits.keys(), ...waitingAttrs.keys()];
  applyArrived(keys.filter((k) => dict[k] !== undefined));
}

function loadDict(code: string): Dict {
  try {
    return JSON.parse(localStorage.getItem(storageKey(code)) || '{}') || {};
  } catch {
    return {};
  }
}
let saveTimer: number | undefined;
function saveDict() {
  if (!lang) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(storageKey(lang!.code), JSON.stringify(dict));
    } catch {
      // Storage full: keep the in-memory copy; the server cache still has everything.
    }
  }, 500);
}

function shouldSkip(el: Element | null): boolean {
  return !el || !!el.closest(SKIP_SELECTOR);
}

const isTranslatable = (s: string) => s.length > 0 && s.length <= MAX_LEN && HAS_LETTER.test(s);

function enqueue(source: string) {
  if (inFlight.has(source)) return;
  queue.add(source);
  window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(flush, 120);
}

// ---- whole sentences ----------------------------------------------------------
// A sentence with styling in the middle ("…and <em>the unsettling</em>.") is several
// text nodes. Translating them one by one wrecks the grammar, so the sentence is sent
// as one string with each piece wrapped in a numbered marker (<x0>…</x0><x1>…</x1>);
// the translator keeps the markers, and each piece goes back into its own node.
const INLINE = 'span,a,em,strong,b,i,u,s,small,mark,abbr,time,sup,sub,q,cite,kbd,br,wbr';
// Icons (svg) beside the words don't stop a sentence from being treated as one.
const NOT_INLINE = `*:not(${INLINE},svg,svg *)`;
const MAX_UNIT_LEN = 900;
const waitingUnits = new Map<string, Set<Element>>();

function sentenceRoot(node: Text): Element | null {
  let el = node.parentElement;
  while (el && el.matches(INLINE) && el.parentElement) el = el.parentElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  if (el.querySelector(NOT_INLINE)) return null;
  return el;
}

function unitTextNodes(root: Element): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n = walker.nextNode() as Text | null;
  while (n) {
    if ((n.nodeValue ?? '').trim() && !shouldSkip(n.parentElement)) out.push(n);
    n = walker.nextNode() as Text | null;
  }
  return out;
}

/** The original (English) text of a node, even if it currently shows a translation. */
function sourceOf(node: Text): string {
  const current = node.nodeValue ?? '';
  if (nodeApplied.get(node) === current && nodeSource.has(node)) return nodeSource.get(node)!;
  return current.trim();
}

function writeNode(node: Text, text: string) {
  const current = node.nodeValue ?? '';
  const lead = current.match(/^\s*/)?.[0] ?? '';
  const tail = current.match(/\s*$/)?.[0] ?? '';
  const next = lead + text + tail;
  nodeApplied.set(node, next);
  if (next !== current) node.nodeValue = next;
}

/** Returns false if this root can't be handled as one sentence (caller falls back). */
function translateUnit(root: Element): boolean {
  const nodes = unitTextNodes(root);
  if (nodes.length < 2) return false;
  const pieces = nodes.map(sourceOf);
  const key = pieces.map((p, i) => `<x${i}>${p}</x${i}>`).join('');
  if (key.length > MAX_UNIT_LEN || !HAS_LETTER.test(pieces.join(''))) return false;
  nodes.forEach((n, i) => nodeSource.set(n, pieces[i]));

  const hit = dict[key];
  if (hit !== undefined) {
    const segs = new Map<number, string>();
    for (const m of hit.matchAll(/<x(\d+)>([\s\S]*?)<\/x\1>/g)) segs.set(Number(m[1]), m[2]);
    if (segs.size !== nodes.length) return false; // markers lost: translate piece by piece
    nodes.forEach((n, i) => writeNode(n, segs.get(i) ?? pieces[i]));
    return true;
  }
  let set = waitingUnits.get(key);
  if (!set) waitingUnits.set(key, (set = new Set()));
  set.add(root);
  enqueue(key);
  return true;
}

function translateTextNode(node: Text, single = false) {
  const current = node.nodeValue ?? '';
  // Our own write coming back through the observer.
  if (nodeApplied.get(node) === current) return;
  const parent = node.parentElement;
  if (shouldSkip(parent)) return;
  if (!single) {
    const root = sentenceRoot(node);
    if (root && translateUnit(root)) return;
  }
  const trimmed = current.trim();
  if (!isTranslatable(trimmed)) return;

  nodeSource.set(node, trimmed);
  const hit = dict[trimmed];
  if (hit !== undefined) {
    writeNode(node, hit);
    return;
  }
  let set = waitingNodes.get(trimmed);
  if (!set) waitingNodes.set(trimmed, (set = new Set()));
  set.add(node);
  enqueue(trimmed);
}

function translateAttributes(el: Element) {
  if (shouldSkip(el)) return;
  for (const name of ATTRIBUTES) {
    const value = el.getAttribute(name);
    if (!value) continue;
    const sources = attrSource.get(el) ?? {};
    // Skip values we wrote ourselves.
    if (sources[name] !== undefined && dict[sources[name]] === value) continue;
    const trimmed = value.trim();
    if (!isTranslatable(trimmed)) continue;
    sources[name] = trimmed;
    attrSource.set(el, sources);
    const hit = dict[trimmed];
    if (hit !== undefined) {
      if (hit !== value) el.setAttribute(name, hit);
      continue;
    }
    let set = waitingAttrs.get(trimmed);
    if (!set) waitingAttrs.set(trimmed, (set = new Set()));
    set.add([el, name]);
    enqueue(trimmed);
  }
}

function scan(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const el = root as Element;
  if (shouldSkip(el)) return;
  translateAttributes(el);
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(n) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        return (n as Element).matches(SKIP_SELECTOR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n: Node | null = walker.nextNode();
  while (n) {
    if (n.nodeType === Node.TEXT_NODE) translateTextNode(n as Text);
    else translateAttributes(n as Element);
    n = walker.nextNode();
  }
}

function applyArrived(sources: string[]) {
  for (const source of sources) {
    const units = waitingUnits.get(source);
    if (units) {
      waitingUnits.delete(source);
      units.forEach((root) => {
        if (!root.isConnected) return;
        // If the markers didn't survive, translate the pieces individually instead.
        if (!translateUnit(root)) unitTextNodes(root).forEach((n) => translateTextNode(n, true));
      });
    }
    const nodes = waitingNodes.get(source);
    if (nodes) {
      waitingNodes.delete(source);
      nodes.forEach((node) => {
        // Only if the node still shows the text we were waiting on.
        if (node.isConnected && (node.nodeValue ?? '').trim() === source) translateTextNode(node);
      });
    }
    const attrs = waitingAttrs.get(source);
    if (attrs) {
      waitingAttrs.delete(source);
      attrs.forEach(([el, name]) => {
        if (el.isConnected && el.getAttribute(name)?.trim() === source && dict[source] !== undefined) {
          el.setAttribute(name, dict[source]);
        }
      });
    }
  }
}

async function flush() {
  if (!lang || disabled || !queue.size) return;
  await Promise.race([dictReady, wait(1500)]);
  // Strings the shared dictionary already covered don't need the server.
  for (const s of [...queue]) if (dict[s] !== undefined) queue.delete(s);
  applyKnownWaiting();
  if (!queue.size) return;
  const batch = [...queue].slice(0, BATCH_SIZE);
  batch.forEach((s) => {
    queue.delete(s);
    inFlight.add(s);
  });
  if (queue.size) flushTimer = window.setTimeout(flush, 0);
  try {
    const res = await fetch('/api/translate/ui', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: lang.code, strings: batch }),
    });
    if (res.status === 503) {
      // Translation isn't set up (or today's budget is spent): leave the page in English.
      disabled = true;
      return;
    }
    if (!res.ok) return;
    const body = await res.json();
    const out: Dict = body?.translations ?? {};
    Object.assign(dict, out);
    saveDict();
    applyArrived(Object.keys(out));
  } catch {
    // Network hiccup: the strings are retried the next time they appear.
  } finally {
    batch.forEach((s) => inFlight.delete(s));
  }
}

/**
 * Start translating the page into `language`. On a first visit in that language, the
 * page is briefly held hidden while the saved translations load (one request, ~1s at
 * most); afterwards they come from this browser's copy instantly and are refreshed in
 * the background.
 */
export function startDomTranslator(language: SiteLanguage) {
  if (observer) return;
  lang = language;
  dict = loadDict(language.code);

  const html = document.documentElement;
  const hadLocalCopy = Object.keys(dict).length > 0;
  dictReady = fetchSharedDict(language.code)
    .then((shared) => {
      Object.assign(dict, shared);
      saveDict();
      applyKnownWaiting();
    })
    .catch(() => {});
  if (!hadLocalCopy) {
    // First visit in this language: hold the page (background included) for the one
    // quick dictionary request, at most ~1.2s, so English doesn't flash first.
    html.classList.add('i18n-pending');
    const reveal = () => html.classList.remove('i18n-pending');
    void Promise.race([dictReady, wait(1200)]).then(reveal);
  }

  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') translateTextNode(r.target as Text);
      else if (r.type === 'attributes') translateAttributes(r.target as Element);
      else r.addedNodes.forEach(scan);
    }
  });
  observer.observe(html, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...ATTRIBUTES],
  });
  scan(html);
}

/** Translate one string through the same cache (for text built outside the DOM). */
export function translatedOrSame(source: string): string {
  return dict[source.trim()] ?? source;
}
