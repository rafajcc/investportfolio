/**
 * Small module-level language holder so pure formatting helpers (money, prices,
 * percentages) can follow the UI language without threading it through every
 * call site. The React provider is the single writer.
 */
export type Language = 'en' | 'es';

let currentLanguage: Language = 'en';

export function setCurrentLanguage(language: Language): void {
  currentLanguage = language;
}

export function getCurrentLanguage(): Language {
  return currentLanguage;
}

export function getLocale(): string {
  return currentLanguage === 'es' ? 'es-ES' : 'en-IE';
}
