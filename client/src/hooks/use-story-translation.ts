import { useEffect, useState } from 'react';
import { getSiteLanguage, isTranslating } from '@/lib/i18n/site-language';

export type StoryTranslationState =
  | { status: 'off' }
  | { status: 'pending' }
  | { status: 'ready'; html: string }
  | { status: 'failed' };

const memo = new Map<string, string>();

/**
 * The current story in the visitor's language. The first reader of a story in a
 * language triggers its translation on the server (usually under a minute); this polls
 * until it's ready. Later readers get the saved translation immediately.
 */
export function useStoryTranslation(postId: number | string | null | undefined): StoryTranslationState {
  const lang = getSiteLanguage();
  const active = isTranslating(lang) && postId != null && Number(postId) > 0;
  const key = `${postId}:${lang.code}`;
  const [state, setState] = useState<StoryTranslationState>(() =>
    !active ? { status: 'off' } : memo.has(key) ? { status: 'ready', html: memo.get(key)! } : { status: 'pending' },
  );

  useEffect(() => {
    if (!active) {
      setState({ status: 'off' });
      return;
    }
    if (memo.has(key)) {
      setState({ status: 'ready', html: memo.get(key)! });
      return;
    }
    setState({ status: 'pending' });
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    const poll = async () => {
      attempts++;
      try {
        const res = await fetch(`/api/posts/${postId}/translation?lang=${encodeURIComponent(lang.code)}`);
        if (cancelled) return;
        if (res.status === 200) {
          const body = await res.json();
          if (typeof body?.content === 'string') {
            memo.set(key, body.content);
            setState({ status: 'ready', html: body.content });
            return;
          }
        }
        if (res.status === 202 && attempts < 60) {
          timer = window.setTimeout(poll, attempts < 5 ? 2500 : 5000);
          return;
        }
        // 503: translation isn't available right now; read the original instead.
        setState({ status: res.status === 503 ? 'off' : 'failed' });
      } catch {
        if (cancelled) return;
        if (attempts < 5) timer = window.setTimeout(poll, 5000);
        else setState({ status: 'failed' });
      }
    };
    void poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, key, postId, lang.code]);

  return state;
}
