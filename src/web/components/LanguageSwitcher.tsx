import { useI18n, type Language } from '../i18n';

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage, t } = useI18n();

  return (
    <label className={`language-switch${compact ? ' auth-language' : ''}`}>
      <span className="muted tiny">{t('Language')}</span>
      <select
        value={language}
        onChange={(event) => setLanguage(event.target.value as Language)}
        aria-label={t('Language')}
      >
        <option value="en">{t('English')}</option>
        <option value="es">{t('Español')}</option>
      </select>
    </label>
  );
}
