/**
 * Site translation (see services/translator.ts).
 *
 *   GET  /api/translate/status             { enabled, languages }
 *   POST /api/translate/ui                 { lang, strings[] } -> { translations: {source: translated} }
 *   GET  /api/posts/:id/translation?lang=  200 { status:'ready', content } | 202 { status:'pending' }
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { SITE_LANGUAGES, getLanguage, SOURCE_LANGUAGE } from '@shared/languages';
import {
  getPostTranslation,
  isTranslationEnabled,
  translateUiStrings,
  TranslationUnavailableError,
} from '../services/translator';

const uiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many translation requests' },
});
const postLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many translation requests' },
});

const uiSchema = z.object({
  lang: z.string().min(2).max(10),
  strings: z.array(z.string().min(1).max(1000)).min(1).max(200),
});

export function registerTranslateRoutes() {
  const router = Router();

  router.get('/translate/status', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.json({
      enabled: isTranslationEnabled(),
      source: SOURCE_LANGUAGE,
      languages: SITE_LANGUAGES.map(({ code, native, rtl }) => ({ code, native, rtl: !!rtl })),
    });
  });

  router.post('/translate/ui', uiLimiter, async (req, res) => {
    const parsed = uiSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid translation request' });
    const { lang, strings } = parsed.data;
    if (!getLanguage(lang)) return res.status(400).json({ error: 'Unsupported language' });
    try {
      const out = await translateUiStrings(lang, strings);
      return res.json({ translations: out });
    } catch (error) {
      if (error instanceof TranslationUnavailableError) return res.status(503).json({ error: error.message });
      console.error('UI translation error:', error);
      return res.status(500).json({ error: 'Translation failed' });
    }
  });

  router.get('/posts/:id/translation', postLimiter, async (req, res) => {
    const id = Number(req.params.id);
    const lang = String(req.query.lang ?? '');
    if (!Number.isInteger(id) || id <= 0 || !getLanguage(lang)) {
      return res.status(400).json({ error: 'Invalid story or language' });
    }
    res.set('Cache-Control', 'no-store');
    try {
      const result = await getPostTranslation(id, lang);
      if (!result) return res.status(404).json({ error: 'Story not found' });
      if (result.status === 'pending') return res.status(202).json(result);
      if (result.status === 'failed') return res.status(502).json(result);
      return res.json(result);
    } catch (error) {
      if (error instanceof TranslationUnavailableError) return res.status(503).json({ error: error.message });
      console.error('Story translation error:', error);
      return res.status(500).json({ error: 'Translation failed' });
    }
  });

  return router;
}
