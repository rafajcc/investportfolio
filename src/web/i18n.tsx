import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { getLocale, setCurrentLanguage, type Language } from './locale';
import { es } from './i18n/es';

export type { Language } from './locale';

const STORAGE_KEY = 'pcc.language';

export type Translate = (text: string, vars?: Record<string, string | number>) => string;

interface I18nValue {
  language: Language;
  locale: string;
  setLanguage: (language: Language) => void;
  t: Translate;
}

const I18nContext = createContext<I18nValue | null>(null);

function readStoredLanguage(): Language | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'en' || stored === 'es' ? stored : null;
  } catch {
    return null;
  }
}

function detectLanguage(): Language {
  const stored = readStoredLanguage();
  if (stored) {
    return stored;
  }
  const browser = typeof navigator === 'undefined' ? '' : navigator.language.toLowerCase();
  return browser.startsWith('es') ? 'es' : 'en';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(detectLanguage);

  // Set synchronously during render so pure formatters (money, prices, dates)
  // follow the selected language in the same render pass as the context value.
  setCurrentLanguage(language);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Storage can be unavailable (private mode); the in-memory choice still works.
    }
  }, [language]);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
  }, []);

  const t = useCallback<Translate>(
    (text, vars) => {
      let template = language === 'es' ? (es[text] ?? text) : text;
      if (language === 'es' && template === text) {
        const requestFailed = /^Request failed \((\d+)\)\.$/u.exec(text);
        if (requestFailed) {
          template = `La solicitud falló (${requestFailed[1]}).`;
        }
      }
      if (!vars) {
        return template;
      }
      return template.replace(/\{(\w+)\}/gu, (match, key: string) =>
        key in vars ? String(vars[key]) : match,
      );
    },
    [language],
  );

  const value = useMemo<I18nValue>(
    () => ({ language, locale: getLocale(), setLanguage, t }),
    [language, setLanguage, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) {
    throw new Error('useI18n must be used inside I18nProvider');
  }
  return value;
}
