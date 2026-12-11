import { useCallback, useEffect, useState } from 'react';
import type { SessionResponse } from '../shared/contracts';
import { api } from './api/client';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import { useI18n } from './i18n';

type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; session: SessionResponse }
  | { status: 'error'; message: string };

function replacePath(path: string): void {
  if (window.location.pathname !== path) {
    window.history.replaceState(null, '', path);
  }
}

export function App() {
  const { t } = useI18n();
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  const loadSession = useCallback(async () => {
    setState({ status: 'loading' });
    const result = await api.session();

    if (result.ok) {
      setState({ status: 'authenticated', session: result.data });
      replacePath('/');
      return;
    }

    if (result.status === 401) {
      setState({ status: 'anonymous' });
      replacePath('/login');
      return;
    }

    setState({ status: 'error', message: result.error });
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const handleAuthenticated = useCallback((session: SessionResponse) => {
    setState({ status: 'authenticated', session });
    replacePath('/');
  }, []);

  const handleExpired = useCallback(() => {
    setState({ status: 'anonymous' });
    replacePath('/login');
  }, []);

  const handleLogout = useCallback(async () => {
    await api.logout();
    handleExpired();
  }, [handleExpired]);

  const handleLogoutAll = useCallback(async () => {
    await api.logoutAll();
    handleExpired();
  }, [handleExpired]);

  if (state.status === 'loading') {
    return (
      <main className="centered-page" aria-busy="true">
        <div className="loading-card">
          <span className="spinner" aria-hidden="true" />
          <p>{t('Checking your session…')}</p>
        </div>
      </main>
    );
  }

  if (state.status === 'error') {
    return (
      <main className="centered-page">
        <section className="card auth-card" aria-labelledby="error-title">
          <p className="eyebrow">{t('Connection problem')}</p>
          <h1 id="error-title">{t('The application could not start')}</h1>
          <p className="muted">{t(state.message)}</p>
          <LanguageSwitcher />
          <button type="button" className="button primary" onClick={() => void loadSession()}>
            {t('Try again')}
          </button>
        </section>
      </main>
    );
  }

  if (state.status === 'anonymous') {
    return <LoginPage onAuthenticated={handleAuthenticated} />;
  }

  return (
    <DashboardPage
      session={state.session}
      onLogout={handleLogout}
      onLogoutAll={handleLogoutAll}
      onSessionExpired={handleExpired}
    />
  );
}
