import { Globe, Check } from 'lucide-react';
import { SITE_LANGUAGES } from '@shared/languages';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { getSiteLanguage, setSiteLanguage } from '@/lib/i18n/site-language';

interface LanguageSwitcherProps {
  className?: string;
  /** "icon": globe button (navbar). "full": globe + current language name (menus, footer). */
  variant?: 'icon' | 'full';
}

/**
 * Pick the site language. Language names are shown in their own language, untranslated.
 * The list sits above the cookie notice (z-[1300]) so no language is hidden behind it.
 */
export function LanguageSwitcher({ className, variant = 'icon' }: LanguageSwitcherProps) {
  const current = getSiteLanguage();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === 'icon' ? (
          <Button variant="ghost" size="icon" className={className} aria-label="Language">
            <Globe className="h-5 w-5" />
          </Button>
        ) : (
          <Button variant="ghost" className={className}>
            <Globe className="h-4 w-4 mr-2" aria-hidden="true" />
            <span data-no-translate>{current.native}</span>
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="z-[1400] max-h-[70vh] w-56 overflow-y-auto">
        <DropdownMenuLabel>Language</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {SITE_LANGUAGES.map((lang) => (
          <DropdownMenuItem
            key={lang.code}
            lang={lang.code}
            dir={lang.rtl ? 'rtl' : undefined}
            data-no-translate
            onSelect={() => {
              if (lang.code !== current.code) setSiteLanguage(lang.code);
            }}
          >
            <span className="flex-1">{lang.native}</span>
            {lang.code === current.code && <Check className="h-4 w-4" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default LanguageSwitcher;
