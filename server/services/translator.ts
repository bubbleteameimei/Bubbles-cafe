/**
 * Translates the site into the visitor's language with Claude, caching every result in
 * the `translations` table so each piece of text is translated (and paid for) once per
 * language.
 *
 * - Interface text ("Browse stories", button labels, story titles in lists) is sent in
 *   batches and comes back as a JSON array.
 * - Stories are translated whole, as HTML, by a prompt written for literary horror, so
 *   tone, pacing and dread survive rather than a word-for-word rendering.
 *
 * Needs ANTHROPIC_API_KEY (or AI_GATEWAY_API_KEY for Vercel AI Gateway) on the server.
 * Without one, translation is reported as disabled
 * and the site stays in English. A daily character budget caps spending.
 */
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import { posts, translations } from '@shared/schema';
import { getLanguage, SOURCE_LANGUAGE, type SiteLanguage } from '@shared/languages';

// Two ways to reach Claude: an Anthropic API key directly, or a Vercel AI Gateway key
// (Claude billed through the site's Vercel account). The direct key wins if both are set.
const GATEWAY_URL = 'https://ai-gateway.vercel.sh';
const useGateway = () => !process.env.ANTHROPIC_API_KEY && !!process.env.AI_GATEWAY_API_KEY;
const baseModel = process.env.TRANSLATION_MODEL || 'claude-opus-5-5';
const modelId = () => (useGateway() && !baseModel.includes('/') ? `anthropic/${baseModel}` : baseModel);

// Through the gateway, some models need paid credits (free-tier credits are refused with
// a 403). Models to try in order, best first; the first one the account may use is
// remembered until the server restarts.
const GATEWAY_FALLBACKS = ['anthropic/claude-opus-5.5', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5', 'anthropic/claude-haiku-5.5'];
const gatewayModels = () => [...new Set([modelId(), ...GATEWAY_FALLBACKS])];
let gatewayModelIndex = 0;
const isModelNotAllowed = (error: unknown) =>
  error instanceof Anthropic.APIError &&
  error.status === 403 &&
  /free tier|do not have access|RestrictedModels/i.test(String(error.message));
const DAILY_CHAR_LIMIT = Number(process.env.TRANSLATION_DAILY_CHAR_LIMIT || 400_000);

let client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!client) {
    client = useGateway()
      ? new Anthropic({ apiKey: process.env.AI_GATEWAY_API_KEY, baseURL: GATEWAY_URL, maxRetries: 2 })
      : new Anthropic({ maxRetries: 2 });
  }
  return client;
}

export function isTranslationEnabled(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.AI_GATEWAY_API_KEY);
}

export class TranslationUnavailableError extends Error {}

// ---- spending guard ---------------------------------------------------------
let budgetDay = '';
let charsToday = 0;
function reserveBudget(chars: number) {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== budgetDay) {
    budgetDay = today;
    charsToday = 0;
  }
  if (charsToday + chars > DAILY_CHAR_LIMIT) {
    throw new TranslationUnavailableError('Daily translation limit reached; showing English for now.');
  }
  charsToday += chars;
}

const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

// ---- Claude call --------------------------------------------------------------
async function callClaude(opts: { system: string; user: string; maxTokens: number; effort: 'low' | 'medium' }) {
  const params = {
    model: modelId(),
    max_tokens: opts.maxTokens,
    output_config: { effort: opts.effort },
    system: opts.system,
    messages: [{ role: 'user' as const, content: opts.user }],
  };
  // Direct API: if a request is declined, the server-side fallback retries it on another
  // model in the same call. The gateway takes the plain Messages request.
  let message: any;
  if (useGateway()) {
    const models = gatewayModels();
    for (;;) {
      const model = models[Math.min(gatewayModelIndex, models.length - 1)];
      try {
        message = await getClient()
          .messages.stream({
            ...params,
            model,
            output_config: undefined,
            // The gateway takes Anthropic options through its own providerOptions field.
            providerOptions: { anthropic: { effort: opts.effort } },
          } as any)
          .finalMessage();
        break;
      } catch (error) {
        if (isModelNotAllowed(error) && gatewayModelIndex < models.length - 1) {
          gatewayModelIndex++;
          console.warn(`[translator] ${model} isn't available on this AI Gateway plan; trying ${models[gatewayModelIndex]}`);
          continue;
        }
        throw error;
      }
    }
  } else {
    message = await getClient()
      .beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as any)
      .finalMessage();
  }
  if (message.stop_reason === 'refusal') throw new Error('The translation was declined.');
  if (message.stop_reason === 'max_tokens') throw new Error('The translation was too long and was cut off.');
  const text = (message.content as any[])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  return { text, model: String(message.model || modelId()) };
}

// ---- interface text -----------------------------------------------------------
const UI_SYSTEM = `You localize the interface of "Bubble's Cafe", a website of original horror and dark-fiction short stories, into another language.

Translate each string the way a native speaker who writes product copy in that language would phrase it: natural, idiomatic and concise, never word-for-word. Match the register of a modern website (buttons and menu items short; sentences warm and readable). Story titles and taglines should keep their eerie, evocative feel.

Rules:
- Keep "Bubble's Cafe" exactly as written.
- Keep numbers, emoji, URLs, email addresses, and placeholders such as {name} or %s unchanged.
- Some strings are one sentence split into marked pieces, like "<x0>Read </x0><x1>the story</x1><x2> now</x2>". Translate it as one natural sentence and keep every marker exactly once, with the matching words inside it; you may reorder the marked pieces if the grammar of the target language needs it. Spaces between words belong inside the markers.
- If a string is a name, a code, or already in the target language, return it unchanged.
- Do not add quotes, notes or explanations.

You receive a JSON array of strings. Reply with only a JSON array of the same length, in the same order, containing the translations.`;

const UI_BATCH_STRINGS = 80;
const UI_BATCH_CHARS = 6000;

function parseJsonArray(text: string, expected: number): string[] {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('Translator returned no JSON array');
  const arr = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(arr) || arr.length !== expected || arr.some((s) => typeof s !== 'string')) {
    throw new Error('Translator returned the wrong number of strings');
  }
  return arr;
}

async function translateUiBatch(lang: SiteLanguage, batch: string[]): Promise<string[]> {
  reserveBudget(batch.reduce((n, s) => n + s.length, 0));
  const { text, model } = await callClaude({
    system: UI_SYSTEM,
    user: `Target language: ${lang.name}\n\n${JSON.stringify(batch)}`,
    maxTokens: 16000,
    effort: 'low',
  });
  const out = parseJsonArray(text, batch.length);
  await db
    .insert(translations)
    .values(
      batch.map((source, i) => ({
        kind: 'ui',
        lang: lang.code,
        sourceHash: hash(source),
        sourceText: source,
        translatedText: out[i],
        model,
      })),
    )
    .onConflictDoNothing();
  return out;
}

/** Translate interface strings. Returns a map from each source string to its translation. */
export async function translateUiStrings(langCode: string, strings: string[]): Promise<Record<string, string>> {
  const lang = getLanguage(langCode);
  if (!lang || lang.code === SOURCE_LANGUAGE) return {};
  const unique = [...new Set(strings)];
  const result: Record<string, string> = {};

  const hashes = unique.map(hash);
  const cached = hashes.length
    ? await db
        .select({ sourceHash: translations.sourceHash, translatedText: translations.translatedText })
        .from(translations)
        .where(and(eq(translations.kind, 'ui'), eq(translations.lang, lang.code), inArray(translations.sourceHash, hashes)))
    : [];
  const byHash = new Map<string, string>(cached.map((r: any) => [r.sourceHash, r.translatedText]));
  const missing: string[] = [];
  unique.forEach((s, i) => {
    const hit = byHash.get(hashes[i]);
    if (hit !== undefined) result[s] = hit;
    else missing.push(s);
  });
  if (!missing.length) return result;
  if (!isTranslationEnabled()) throw new TranslationUnavailableError('Translation is not set up on this server.');

  // Group the missing strings into batches and translate them in parallel.
  const batches: string[][] = [];
  let current: string[] = [];
  let chars = 0;
  for (const s of missing) {
    if (current.length && (current.length >= UI_BATCH_STRINGS || chars + s.length > UI_BATCH_CHARS)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(s);
    chars += s.length;
  }
  if (current.length) batches.push(current);

  const settled = await Promise.allSettled(batches.map((b) => translateUiBatch(lang, b)));
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') batches[i].forEach((s, j) => (result[s] = r.value[j]));
    else console.error('[translator] UI batch failed:', r.reason instanceof Error ? r.reason.message : r.reason);
  });
  return result;
}

// ---- stories -------------------------------------------------------------------
const STORY_SYSTEM = `You are a literary translator of horror and dark fiction. You translate short stories from English into another language so that they read as if a gifted native author had written them in that language.

Preserve what makes the story work: its voice, rhythm, sentence length, suspense, dread and the moments where it lands. Choose natural, idiomatic phrasing over literal phrasing; adapt idioms, wordplay and culturally specific expressions to equivalents a native reader feels the same way about. Render character and place names the way a native publisher in the target language would: in languages written in the Latin alphabet keep them as they are; in other scripts (Chinese, Japanese, Korean, Russian, Arabic and so on) use the standard transliteration readers there expect (for Chinese, conventional Xinhua-style transliterations for Western names). Use the target language's own punctuation and quotation marks (for Chinese, full-width punctuation). Keep dialogue sounding like real speech in the target language.

The story is HTML. Keep every tag and attribute exactly as it is, in the same order, and translate only the human-readable text between tags. Do not merge, split, add or remove paragraphs. Do not add a title, notes, comments or explanations.

Reply with only the translated HTML.`;

const pendingPosts = new Map<string, Promise<void>>();
const failedPosts = new Map<string, { at: number; message: string }>();

export type PostTranslation =
  | { status: 'ready'; content: string }
  | { status: 'pending' }
  | { status: 'failed'; message: string };

function countTags(html: string, tag: string) {
  return (html.match(new RegExp(`<${tag}[\\s>]`, 'gi')) || []).length;
}

async function generatePostTranslation(postId: number, lang: SiteLanguage, content: string, sourceHash: string) {
  reserveBudget(content.length);
  const { text, model } = await callClaude({
    system: STORY_SYSTEM,
    user: `Translate this story into ${lang.name}.\n\n${content}`,
    maxTokens: 64000,
    effort: 'medium',
  });
  const html = text.replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/, '').trim();
  const srcParas = countTags(content, 'p');
  if (!html || (srcParas >= 4 && countTags(html, 'p') < srcParas * 0.6)) {
    throw new Error('The translation came back incomplete.');
  }
  await db
    .insert(translations)
    .values({ kind: 'post', lang: lang.code, sourceHash, postId, sourceText: content, translatedText: html, model })
    .onConflictDoNothing();
  // Drop translations of earlier versions of this story.
  await db
    .delete(translations)
    .where(
      and(
        eq(translations.kind, 'post'),
        eq(translations.lang, lang.code),
        eq(translations.postId, postId),
        ne(translations.sourceHash, sourceHash),
      ),
    );
}

/**
 * The translated story if it's ready; otherwise starts translating it (once, however
 * many readers ask) and reports "pending" so the reader can check back shortly.
 */
export async function getPostTranslation(postId: number, langCode: string): Promise<PostTranslation | null> {
  const lang = getLanguage(langCode);
  if (!lang || lang.code === SOURCE_LANGUAGE) return null;
  // Only stories readers can see: hidden or unpublished ones (e.g. stories moved into a
  // book) must not be translated or served in any language.
  const [post] = await db
    .select({ id: posts.id, content: posts.content })
    .from(posts)
    .where(and(eq(posts.id, postId), sql`coalesce(${posts.metadata}->>'status', 'publish') not in ('draft', 'hidden', 'pending')`))
    .limit(1);
  if (!post) return null;

  // Keyed by language too, so the same story text in two languages gets two rows.
  const sourceHash = hash(`${lang.code}\n${post.content}`);
  const [row] = await db
    .select({ translatedText: translations.translatedText })
    .from(translations)
    .where(and(eq(translations.kind, 'post'), eq(translations.lang, lang.code), eq(translations.sourceHash, sourceHash)))
    .limit(1);
  if (row) return { status: 'ready', content: row.translatedText };

  if (!isTranslationEnabled()) throw new TranslationUnavailableError('Translation is not set up on this server.');

  const key = `${postId}:${lang.code}:${sourceHash.slice(0, 12)}`;
  const failed = failedPosts.get(key);
  if (failed && Date.now() - failed.at < 5 * 60 * 1000) return { status: 'failed', message: failed.message };

  if (!pendingPosts.has(key)) {
    const job = generatePostTranslation(postId, lang, post.content, sourceHash)
      .then(() => {
        failedPosts.delete(key);
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Translation failed';
        console.error(`[translator] story ${postId} → ${lang.code} failed:`, message);
        failedPosts.set(key, { at: Date.now(), message });
      })
      .finally(() => pendingPosts.delete(key));
    pendingPosts.set(key, job);
  }
  return { status: 'pending' };
}
