import { useState, type FormEvent } from 'react';
import type { SessionResponse } from '../../shared/contracts';
import { api } from '../api/client';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useI18n } from '../i18n';

type LoginMode = 'totp' | 'backup';

interface LoginPageProps {
  onAuthenticated: (session: SessionResponse) => void;
}

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<LoginMode>('totp');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (nextMode: LoginMode) => {
    setMode(nextMode);
    setValue('');
    setError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || busy) {
      return;
    }

    setBusy(true);
    setError(null);

    const result =
      mode === 'totp' ? await api.loginWithTotp(trimmed) : await api.loginWithBackupCode(trimmed);

    if (result.ok) {
      onAuthenticated(result.data);
      return;
    }

    setBusy(false);
    setError(result.error);
  };

  return (
    <main className="centered-page">
      <section className="card auth-card" aria-labelledby="login-title">
        <div className="brand-mark" aria-hidden="true">
          {t('PCC')}
        </div>
        <p className="eyebrow">{t('Private portfolio control center')}</p>
        <h1 id="login-title">{t('Sign in')}</h1>
        <p className="muted auth-intro">
          {t('This application has a single owner. There is no public signup.')}
        </p>

        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          <label htmlFor="auth-code">
            {mode === 'totp' ? t('Authenticator code') : t('Backup code')}
          </label>
          <input
            id="auth-code"
            name="auth-code"
            className={mode === 'totp' ? 'code-input' : 'text-input'}
            type="text"
            inputMode={mode === 'totp' ? 'numeric' : 'text'}
            autoComplete={mode === 'totp' ? 'one-time-code' : 'off'}
            autoCapitalize={mode === 'totp' ? 'off' : 'characters'}
            spellCheck={false}
            maxLength={mode === 'totp' ? 6 : 64}
            value={value}
            onChange={(event) => {
              const nextValue =
                mode === 'totp'
                  ? event.target.value.replace(/\D/gu, '').slice(0, 6)
                  : event.target.value;
              setValue(nextValue);
            }}
            placeholder={mode === 'totp' ? '000000' : 'ABCD-EFGH-JKLM-NPQR'}
            aria-describedby={error ? 'auth-error' : 'auth-help'}
            autoFocus
            disabled={busy}
          />

          <p id="auth-help" className="muted small">
            {mode === 'totp'
              ? t('Enter the current 6-digit code from your authenticator app.')
              : t('Each backup code can be used once.')}
          </p>

          {error ? (
            <p id="auth-error" className="form-error" role="alert">
              {t(error)}
            </p>
          ) : null}

          <button
            type="submit"
            className="button primary full-width"
            disabled={busy || value.trim().length === 0}
          >
            {busy ? t('Verifying…') : t('Sign in')}
          </button>
        </form>

        <button
          type="button"
          className="link-button"
          onClick={() => switchMode(mode === 'totp' ? 'backup' : 'totp')}
        >
          {mode === 'totp'
            ? t('Use a backup code instead')
            : t('Use an authenticator code instead')}
        </button>

        <p className="muted tiny auth-footer">
          {t(
            'Protected by TOTP and an HMAC-signed session cookie. No third-party identity service.',
          )}
        </p>
        <LanguageSwitcher compact />
      </section>
    </main>
  );
}
