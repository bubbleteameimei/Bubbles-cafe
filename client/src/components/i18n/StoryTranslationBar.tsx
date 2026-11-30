import { Languages, Loader2 } from 'lucide-react';
import type { StoryTranslationState } from '@/hooks/use-story-translation';

interface Props {
  state: StoryTranslationState;
  showOriginal: boolean;
  onToggle: () => void;
}

/**
 * Sits above a story when it's being read in another language: says it was translated
 * (so readers know it isn't the original), lets them switch to the English original and
 * back, and shows progress the first time a story is translated into their language.
 * Its English text is translated like the rest of the interface.
 */
export function StoryTranslationBar({ state, showOriginal, onToggle }: Props) {
  if (state.status === 'off') return null;

  return (
    <div
      className="mx-auto mb-6 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      {state.status === 'pending' ? (
        <>
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          <span className="flex-1">Translating this story for you… You can start reading the original below.</span>
        </>
      ) : state.status === 'failed' ? (
        <>
          <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">This story couldn't be translated right now, so it's shown in English.</span>
        </>
      ) : (
        <>
          <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            {showOriginal ? 'Showing the original English.' : 'Translated from English by AI.'}
          </span>
          <button
            type="button"
            onClick={onToggle}
            className="font-medium text-foreground underline underline-offset-2 hover:no-underline"
          >
            {showOriginal ? 'Show translation' : 'Show original'}
          </button>
        </>
      )}
    </div>
  );
}

export default StoryTranslationBar;
