import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Asset, Watchlist } from '../../shared/finance-contracts';
import { api, type ApiResult } from '../api/client';
import { formatPercent, formatPrice, formatTimestamp, QUALITY_LABELS } from '../market-format';
import { useI18n } from '../i18n';

interface WatchlistPanelProps {
  portfolioId: string;
  assets: Asset[];
  disabled: boolean;
  onOpenAsset: (assetId: string) => void;
}

/**
 * Watchlists are user-curated references only. This panel never creates alerts,
 * notifications or trades, and prices shown are whatever is already cached.
 */
export function WatchlistPanel({
  portfolioId,
  assets,
  disabled,
  onOpenAsset,
}: WatchlistPanelProps) {
  const { t } = useI18n();
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [renameName, setRenameName] = useState('');
  const [addAssetId, setAddAssetId] = useState('');

  const apply = useCallback(<T,>(result: ApiResult<T>, onOk: (data: T) => void): boolean => {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError('');
    onOk(result.data);
    return true;
  }, []);

  const load = useCallback(async () => {
    setStatus('loading');
    const result = await api.watchlists(portfolioId);
    if (!result.ok) {
      setError(result.error);
      setStatus('error');
      return;
    }
    setWatchlists(result.data);
    setSelectedId((current) =>
      current && result.data.some((watchlist) => watchlist.id === current)
        ? current
        : (result.data[0]?.id ?? ''),
    );
    setStatus('ready');
  }, [portfolioId]);

  useEffect(() => {
    setWatchlists([]);
    setSelectedId('');
    setNewName('');
    setRenameName('');
    setAddAssetId('');
    void load();
  }, [load]);

  const selected = watchlists.find((watchlist) => watchlist.id === selectedId) ?? null;
  const availableAssets = assets.filter(
    (asset) => asset.isActive && !selected?.items.some((item) => item.assetId === asset.id),
  );

  useEffect(() => {
    setRenameName(selected?.name ?? '');
    setAddAssetId('');
  }, [selected?.id, selected?.name]);

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) {
      return;
    }
    setBusy(true);
    const created = await api.createWatchlist(portfolioId, newName.trim());
    setBusy(false);
    if (
      apply(created, (data) => {
        setWatchlists((current) => [...current, data]);
        setSelectedId(data.id);
        setNewName('');
      })
    ) {
      setStatus('ready');
    }
  };

  const handleRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !renameName.trim()) {
      return;
    }
    setBusy(true);
    const result = await api.updateWatchlist(portfolioId, selected.id, renameName.trim());
    setBusy(false);
    apply(result, (data) => {
      setWatchlists((current) =>
        current.map((watchlist) => (watchlist.id === data.id ? data : watchlist)),
      );
    });
  };

  const handleDelete = async () => {
    if (!selected) {
      return;
    }
    setBusy(true);
    const result = await api.deleteWatchlist(portfolioId, selected.id);
    setBusy(false);
    apply(result, () => {
      setWatchlists((current) => current.filter((watchlist) => watchlist.id !== selected.id));
      setSelectedId('');
    });
  };

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !addAssetId) {
      return;
    }
    setBusy(true);
    const result = await api.addWatchlistItem(portfolioId, selected.id, addAssetId);
    setBusy(false);
    apply(result, (data) => {
      setWatchlists((current) =>
        current.map((watchlist) => (watchlist.id === data.id ? data : watchlist)),
      );
      setAddAssetId('');
    });
  };

  const handleRemove = async (assetId: string) => {
    if (!selected) {
      return;
    }
    setBusy(true);
    const result = await api.removeWatchlistItem(portfolioId, selected.id, assetId);
    setBusy(false);
    apply(result, (data) => {
      setWatchlists((current) =>
        current.map((watchlist) => (watchlist.id === data.id ? data : watchlist)),
      );
    });
  };

  return (
    <section className="card card-wide section-gap" aria-labelledby="watchlists-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t('Follow without trading')}</p>
          <h2 id="watchlists-title">{t('Watchlists')}</h2>
        </div>
        <span className="status-pill">
          {watchlists.length} {t('list')}
          {watchlists.length === 1 ? '' : t('s')}
        </span>
      </div>
      <p className="muted small">
        {t(
          'Watchlists only reference assets. They do not create alerts, notifications or trades, and prices are shown only when already cached.',
        )}
      </p>

      {error ? (
        <p className="form-error" role="alert">
          {t(error)}
        </p>
      ) : null}

      <div className="watchlist-layout section-gap">
        <div>
          <form className="inline-form" onSubmit={handleCreate}>
            <label>
              <span className="muted tiny">{t('New watchlist')}</span>
              <input
                type="text"
                value={newName}
                maxLength={120}
                placeholder={t('e.g. European ETFs')}
                disabled={disabled || busy}
                onChange={(event) => setNewName(event.target.value)}
              />
            </label>
            <button
              type="submit"
              className="button secondary"
              disabled={disabled || busy || !newName.trim()}
            >
              {t('Create')}
            </button>
          </form>

          {status === 'loading' ? <p className="muted small">{t('Loading watchlists…')}</p> : null}
          {status === 'ready' && watchlists.length === 0 ? (
            <p className="muted small">
              {t('No watchlists yet. Create one to start following assets.')}
            </p>
          ) : null}
          <ul className="compact-list">
            {watchlists.map((watchlist) => (
              <li key={watchlist.id}>
                <button
                  type="button"
                  className={`list-link ${watchlist.id === selectedId ? 'active' : ''}`}
                  onClick={() => setSelectedId(watchlist.id)}
                >
                  <span>{watchlist.name}</span>
                  <span className="muted tiny">
                    {watchlist.items.length} {t('assets')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div>
          {selected ? (
            <>
              <form className="inline-form" onSubmit={handleRename}>
                <label>
                  <span className="muted tiny">{t('Rename watchlist')}</span>
                  <input
                    type="text"
                    value={renameName}
                    maxLength={120}
                    disabled={disabled || busy}
                    onChange={(event) => setRenameName(event.target.value)}
                  />
                </label>
                <button
                  type="submit"
                  className="button secondary"
                  disabled={
                    disabled || busy || !renameName.trim() || renameName.trim() === selected.name
                  }
                >
                  {t('Save name')}
                </button>
                <button
                  type="button"
                  className="button ghost"
                  disabled={disabled || busy}
                  onClick={() => void handleDelete()}
                >
                  {t('Delete list')}
                </button>
              </form>

              <form className="inline-form section-gap" onSubmit={handleAdd}>
                <label>
                  <span className="muted tiny">{t('Add asset')}</span>
                  <select
                    value={addAssetId}
                    disabled={disabled || busy || availableAssets.length === 0}
                    onChange={(event) => setAddAssetId(event.target.value)}
                  >
                    <option value="">{t('Select an asset…')}</option>
                    {availableAssets.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.name}
                        {asset.ticker ? ` (${asset.ticker})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className="button secondary"
                  disabled={disabled || busy || !addAssetId}
                >
                  {t('Add')}
                </button>
              </form>

              {selected.items.length === 0 ? (
                <p className="muted small">{t('This watchlist is empty.')}</p>
              ) : (
                <div className="table-scroll section-gap">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('Asset')}</th>
                        <th className="numeric">{t('Latest price')}</th>
                        <th className="numeric">{t('Change')}</th>
                        <th>{t('Quality')}</th>
                        <th>{t('Observed')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {selected.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <button
                              type="button"
                              className="link-button left-link"
                              onClick={() => onOpenAsset(item.assetId)}
                            >
                              {item.assetName}
                            </button>
                            <div className="muted tiny">
                              {item.ticker ?? t('No ticker')}
                              {item.market ? ` · ${item.market}` : ''}
                            </div>
                          </td>
                          <td className="numeric">
                            {item.quote ? formatPrice(item.quote.price, item.quote.currency) : '—'}
                          </td>
                          <td
                            className={`numeric ${
                              item.quote?.changePercent?.startsWith('-') ? 'negative' : ''
                            }`}
                          >
                            {item.quote ? formatPercent(item.quote.changePercent) : '—'}
                          </td>
                          <td>
                            {item.quote ? t(QUALITY_LABELS[item.quote.quality]) : t('Unavailable')}
                          </td>
                          <td className="tiny">
                            {item.quote ? formatTimestamp(item.quote.asOf) : '—'}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="button ghost tiny-button"
                              disabled={disabled || busy}
                              onClick={() => void handleRemove(item.assetId)}
                            >
                              {t('Remove')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {selected.items.some((item) => item.quote === null) ? (
                <p className="muted tiny">
                  {t(
                    'Assets without a cached quote are listed without a price rather than assumed unchanged.',
                  )}
                </p>
              ) : null}
            </>
          ) : (
            <p className="muted small">{t('Select or create a watchlist to manage its assets.')}</p>
          )}
        </div>
      </div>
    </section>
  );
}
