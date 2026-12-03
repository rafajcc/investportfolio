import { useCallback, useEffect, useState } from 'react';
import type { BackupCodesResponse, HealthResponse, SessionResponse } from '../../shared/contracts';
import { api } from '../api/client';

interface HomePageProps {
  session: SessionResponse;
  onLogout: () => Promise<void>;
  onLogoutAll: () => Promise<void>;
  onSessionExpired: () => void;
}

type HealthState =
  | { status: 'loading' }
  | { status: 'ready'; data: HealthResponse }
  | { status: 'error'; message: string };

type BackupCodeState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: BackupCodesResponse }
  | { status: 'error'; message: string };

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateTimeFormatter.format(date);
}

export function HomePage({ session, onLogout, onLogoutAll, onSessionExpired }: HomePageProps) {
  const [health, setHealth] = useState<HealthState>({ status: 'loading' });
  const [backupCodes, setBackupCodes] = useState<BackupCodeState>({ status: 'idle' });
  const [busy, setBusy] = useState<'logout' | 'logout-all' | null>(null);

  const loadHealth = useCallback(async () => {
    setHealth({ status: 'loading' });
    const result = await api.health();
    if (result.ok) {
      setHealth({ status: 'ready', data: result.data });
      return;
    }
    setHealth({ status: 'error', message: result.error });
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const generateBackupCodes = async () => {
    setBackupCodes({ status: 'loading' });
    const result = await api.generateBackupCodes();

    if (result.status === 401) {
      onSessionExpired();
      return;
    }

    if (result.ok) {
      setBackupCodes({ status: 'ready', data: result.data });
      return;
    }

    setBackupCodes({ status: 'error', message: result.error });
  };

  const handleLogout = async () => {
    setBusy('logout');
    await onLogout();
  };

  const handleLogoutAll = async () => {
    setBusy('logout-all');
    await onLogoutAll();
  };

  const displayName = session.user.displayName ?? session.user.email;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark small-mark" aria-hidden="true">
            PCC
          </span>
          <div>
            <p className="topbar-title">Portfolio Control Center</p>
            <p className="muted tiny">Private, single-owner instance</p>
          </div>
        </div>
        <div className="topbar-actions">
          <span className="user-chip" title={session.user.email}>
            {displayName}
          </span>
          <button
            type="button"
            className="button ghost"
            onClick={() => void handleLogout()}
            disabled={busy !== null}
          >
            {busy === 'logout' ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </header>

      <main className="content">
        <section className="hero">
          <div>
            <p className="eyebrow">Phase 0 · Infrastructure</p>
            <h1>Foundation is running</h1>
            <p className="muted hero-copy">
              Authentication, D1, migrations, the API and the React shell are wired up. No portfolio
              data or financial calculations exist yet.
            </p>
          </div>
          <span className={`status-pill ${health.status === 'ready' ? 'ok' : ''}`}>
            {health.status === 'ready' ? 'API healthy' : 'Checking API'}
          </span>
        </section>

        <div className="grid">
          <section className="card" aria-labelledby="session-title">
            <p className="eyebrow">Session</p>
            <h2 id="session-title">Signed in</h2>
            <dl className="details">
              <div>
                <dt>Owner</dt>
                <dd>{session.user.email}</dd>
              </div>
              <div>
                <dt>Session expires</dt>
                <dd>{formatDateTime(session.expiresAt)}</dd>
              </div>
              <div>
                <dt>Cookie</dt>
                <dd>
                  <code>__Host-pcc_session</code>
                </dd>
              </div>
            </dl>
            <button
              type="button"
              className="button secondary"
              onClick={() => void handleLogoutAll()}
              disabled={busy !== null}
            >
              {busy === 'logout-all' ? 'Revoking…' : 'Sign out everywhere'}
            </button>
            <p className="muted tiny">
              “Sign out everywhere” increments the server-side session version and invalidates every
              existing cookie.
            </p>
          </section>

          <section className="card" aria-labelledby="health-title">
            <p className="eyebrow">Runtime</p>
            <h2 id="health-title">Health check</h2>
            {health.status === 'loading' ? <p className="muted">Checking the API…</p> : null}
            {health.status === 'error' ? (
              <p className="form-error" role="alert">
                {health.message}
              </p>
            ) : null}
            {health.status === 'ready' ? (
              <dl className="details">
                <div>
                  <dt>Status</dt>
                  <dd>
                    <span className={`inline-status ${health.data.status}`}>
                      {health.data.status}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Database</dt>
                  <dd>{health.data.checks.database}</dd>
                </div>
                <div>
                  <dt>Environment</dt>
                  <dd>{health.data.environment}</dd>
                </div>
                <div>
                  <dt>Version</dt>
                  <dd>{health.data.version}</dd>
                </div>
                <div>
                  <dt>Checked</dt>
                  <dd>{formatDateTime(health.data.timestamp)}</dd>
                </div>
              </dl>
            ) : null}
            <button
              type="button"
              className="button secondary"
              onClick={() => void loadHealth()}
              disabled={health.status === 'loading'}
            >
              Re-check
            </button>
          </section>

          <section className="card card-wide" aria-labelledby="backup-title">
            <div className="card-heading">
              <div>
                <p className="eyebrow">Recovery</p>
                <h2 id="backup-title">Backup codes</h2>
              </div>
              {backupCodes.status !== 'ready' ? (
                <button
                  type="button"
                  className="button primary"
                  onClick={() => void generateBackupCodes()}
                  disabled={backupCodes.status === 'loading'}
                >
                  {backupCodes.status === 'loading' ? 'Generating…' : 'Generate backup codes'}
                </button>
              ) : null}
            </div>

            <p className="muted">
              Codes are stored only as SHA-256 hashes and can be issued once. If the authenticator
              is lost, a backup code is the only way back in without rotating the TOTP secret.
            </p>

            {backupCodes.status === 'error' ? (
              <p className="form-error" role="alert">
                {backupCodes.message}
              </p>
            ) : null}

            {backupCodes.status === 'ready' ? (
              <div className="backup-panel">
                <p className="warning-text">Save these codes now. They will not be shown again.</p>
                <ol className="backup-code-list">
                  {backupCodes.data.codes.map((code) => (
                    <li key={code}>
                      <code>{code}</code>
                    </li>
                  ))}
                </ol>
                <p className="muted tiny">
                  Generated {formatDateTime(backupCodes.data.generatedAt)}. Each code works once.
                </p>
              </div>
            ) : null}
          </section>
        </div>

        <section className="phase-note" aria-labelledby="phase-title">
          <h2 id="phase-title">Deliberately not implemented yet</h2>
          <ul>
            <li>Transactions, FIFO lots, cash, positions and valuations.</li>
            <li>Market-data or FX providers.</li>
            <li>Charts, dashboards, TWR or XIRR.</li>
            <li>Automatic backups and encrypted database export.</li>
          </ul>
          <p className="muted tiny">
            Phase 1 begins only after explicit authorization. The financial domain remains
            untouched.
          </p>
        </section>
      </main>

      <footer className="footer">
        <span>Phase 0 · 0 € infrastructure · Cloudflare Workers + D1</span>
      </footer>
    </div>
  );
}
