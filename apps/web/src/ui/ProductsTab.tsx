import { summarizeProduct } from '@flat/assets';
import { isLocalUrl } from '@flat/scene';
import type { ProductRecord, ProductSummary, ProviderInfo } from '@flat/assets';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, draftFromDimsError, fetchProvidersFull, getProduct, recordWithUserDims, resolveUrl, searchProducts, serverRef } from '../catalog/api';
import type { ServerRef } from '../catalog/api';
import { addToRoom } from '../catalog/add-to-room';
import { flashNotice, useCatalogStore } from '../catalog/catalogStore';
import { formatDate, formatDims, formatPrice } from '../catalog/format';
import { productSource } from '../catalog/place';
import { RecordCache } from '@flat/assets';
import { providerView, personalUseBanner, productsAvailability, noResults, DEV_OFFLINE_HINT, LOCAL_ONLY_HINT, NO_PROVIDER_HINT, SERVER_HINT, SEARCH_MIN_CHARS, SEARCH_DEBOUNCE_MS, shouldSearch } from '../catalog/panel-state';
import { useCardDrag } from '../catalog/use-card-drag';
import { useProductPhoto } from '../catalog/use-product-photo';
import { retryServerNow } from '../sync/client';
import { useSyncStore } from '../sync/sync-store';

/** Records already read from the server (a card warms its record on press / hover so a drop does not wait). */
const records = new RecordCache();

async function recordOf(ref: ServerRef, productId: string): Promise<ProductRecord> {
  const hit = records.get(productId);
  if (hit) return hit;
  const r = await getProduct(ref, productId);
  records.set(productId, r);
  return r;
}

export function ProductsTab({ onDragStart }: { onDragStart?: (() => void) | undefined }) {
  const mode = useSyncStore((s) => s.mode);
  const status = useSyncStore((s) => s.status);
  const serverUrl = useSyncStore((s) => s.serverUrl);
  const availability = productsAvailability({ mode, status, serverUrl });
  if (availability === 'no-server') return <OfflineHint />;
  return <ServerProducts onDragStart={onDragStart} />;
}

function OfflineHint() {
  const [busy, setBusy] = useState(false);
  if (!import.meta.env.DEV) return <p className="hint" data-testid="catalog-server-hint">{SERVER_HINT}</p>;
  const retry = () => {
    setBusy(true);
    void retryServerNow().finally(() => setBusy(false));
  };
  return (
    <div data-testid="catalog-server-hint">
      <p className="hint">{DEV_OFFLINE_HINT}</p>
      <button type="button" onClick={retry} disabled={busy} data-testid="catalog-retry">
        {busy ? 'Looking…' : 'Retry'}
      </button>
    </div>
  );
}

function ServerProducts({ onDragStart }: { onDragStart?: (() => void) | undefined }) {
  const { providers, providersLoaded, query, results, statuses, searching, searchError, providerFilter, localCatalog, live } = useCatalogStore();
  const store = useCatalogStore.getState;
  const [pasted, setPasted] = useState<ProductSummary[]>([]);

  // Providers: read once the server is connected, and again whenever it (re)connects (it may have started after the page).
  const serverUrl = useSyncStore((s) => s.serverUrl);
  const syncStatus = useSyncStore((s) => s.status);
  const connected = syncStatus === 'connected';
  const [providersError, setProvidersError] = useState<string | null>(null);
  useEffect(() => {
    if (!connected) return;
    const ref = serverRef();
    if (!ref) return;
    let current = true;
    fetchProvidersFull(ref)
      .then((p) => {
        if (!current) return;
        setProvidersError(null);
        store().setProviders(p.providers, p.localCatalog ?? null);
      })
      .catch((e: unknown) => current && setProvidersError(e instanceof ApiError ? e.message : 'The scene server did not answer the provider list.'));
    return () => {
      current = false;
    };
  }, [serverUrl, connected, store]);

  // Search, debounced; a newer query supersedes an older answer.
  const seq = useRef(0);
  useEffect(() => {
    const q = query.trim();
    if (!shouldSearch(q, providerFilter)) {
      store().setSearch({ results: [], statuses: [], searching: false, searchError: null });
      return;
    }
    const ref = serverRef();
    if (!ref) return;
    const mine = ++seq.current;
    store().setSearch({ searching: true, searchError: null });
    const timer = setTimeout(() => {
      searchProducts(ref, { q, ...(providerFilter ? { provider: providerFilter } : {}), ...(live ? { live: true } : {}) })
        .then((r) => {
          if (mine !== seq.current) return;
          store().setSearch({ results: r.results, statuses: r.providers, searching: false });
        })
        .catch((e: unknown) => {
          if (mine !== seq.current) return;
          store().setSearch({ results: [], statuses: [], searching: false, searchError: e instanceof ApiError ? e.message : 'The search failed.' });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, providerFilter, live, serverUrl, store]);

  const banner = personalUseBanner(providers);
  const failing = statuses.filter((s) => !s.ok);
  return (
    <div className="catalog-products" data-testid="catalog-products">
      {banner && (
        <p className="personal-banner" role="note" data-testid="personal-use-banner">
          {banner}
        </p>
      )}
      {!connected && (
        <p className="hint" role="status" data-testid="catalog-connecting">
          <span className="spinner" aria-hidden="true" /> {syncStatus === 'reconnecting' ? 'Reconnecting to the scene server…' : 'Connecting to the scene server…'}
        </p>
      )}
      {providersError && (
        <p className="catalog-error" role="alert" data-testid="providers-error">
          {providersError}
        </p>
      )}
      <ProviderChips providers={providers} loaded={providersLoaded && connected} />
      <LocalCatalogStatus />
      <label className="catalog-search">
        <span className="visually-hidden">Search products</span>
        <input type="search" placeholder="Search products (bed, sofa, desk…)" value={query} onChange={(e) => store().setQuery(e.target.value)} data-testid="catalog-search" />
      </label>
      <PasteUrl onResolved={(r) => setPasted((p) => [summarizeProduct(r), ...p.filter((x) => x.productId !== summarizeProduct(r).productId)])} />
      {searching && (
        <p className="hint searching" role="status" data-testid="catalog-searching">
          <span className="spinner" aria-hidden="true" /> {localCatalog && !live ? 'Searching…' : 'Searching… (the retailer can take about 10 s)'}
        </p>
      )}
      {searchError && <p className="catalog-error" role="alert">{searchError}</p>}
      {results.length > 0 && failing.map((s) => (
        <p key={s.provider} className="catalog-error" role="status">
          {s.provider}: {s.message ?? s.code ?? 'failed'}
        </p>
      ))}
      <ul className="product-list" data-testid="product-results">
        {pasted.map((p) => (
          <ProductCard key={`pasted-${p.productId}`} product={p} pasted onDragStart={onDragStart} />
        ))}
        {results.map((p) => (
          <ProductCard key={p.productId} product={p} onDragStart={onDragStart} />
        ))}
      </ul>
      {!searching && query.trim().length >= SEARCH_MIN_CHARS && results.length === 0 && !searchError && (
        <div className="hint" data-testid="catalog-no-results">
          <p>{noResults(query, statuses, providers).title}</p>
          <ul>
            {noResults(query, statuses, providers).details.map((d) => (
              <li key={d}>{d}</li>
            ))}
            {localCatalog && !live && <li data-testid="catalog-local-hint">{LOCAL_ONLY_HINT}</li>}
          </ul>
        </div>
      )}
      {!shouldSearch(query, providerFilter) && results.length === 0 && pasted.length === 0 && <p className="hint">Type at least {SEARCH_MIN_CHARS} letters, then drag a card onto the view.</p>}
    </div>
  );
}

/** "local catalogue (N products, built <date>)" and the "search IKEA live" switch. Nothing when the server has no local catalogue. */
function LocalCatalogStatus() {
  const info = useCatalogStore((s) => s.localCatalog);
  const live = useCatalogStore((s) => s.live);
  const setLive = useCatalogStore((s) => s.setLive);
  const liveProvider = useCatalogStore((s) => s.providers.find((p) => p.id === 'ikea-fr'));
  if (!info) return null;
  const canGoLive = liveProvider?.enabled === true;
  return (
    <div className="local-catalog" data-testid="local-catalog">
      <p className="hint" data-testid="local-catalog-status">
        local catalogue ({info.count} products, built {formatDate(info.builtAt)})
        {info.stale ? <span className="badge badge-warn" title="The newest price in the catalogue is more than 30 days old. Update with: pnpm catalog:build --refresh-prices"> prices may be old</span> : null}
      </p>
      <label className="live-toggle" title={canGoLive ? 'Also ask IKEA itself (slow: the shop is read politely, about 10-20 s).' : 'Live IKEA search is not enabled on the server (FLAT_PROVIDERS=ikea-fr in apps/server/.env.local).'}>
        <input type="checkbox" checked={live && canGoLive} disabled={!canGoLive} onChange={(e) => setLive(e.target.checked)} data-testid="catalog-live-toggle" /> Search IKEA live
      </label>
    </div>
  );
}

function ProviderChips({ providers, loaded }: { providers: ProviderInfo[]; loaded: boolean }) {
  const filter = useCatalogStore((s) => s.providerFilter);
  const setFilter = useCatalogStore((s) => s.setProviderFilter);
  if (!loaded) return null;
  if (providers.length === 0 || !providers.some((p) => p.enabled)) return <p className="hint" data-testid="no-provider">{NO_PROVIDER_HINT}</p>;
  return (
    <div className="provider-chips" role="group" aria-label="Providers">
      {providers.map((p) => {
        const v = providerView(p);
        return (
          <button key={p.id} type="button" className={`chip circuit-${p.circuit}`} data-provider={p.id} data-circuit={p.circuit} data-enabled={p.enabled} aria-pressed={filter === p.id} disabled={!p.enabled} title={v.tooltip} onClick={() => setFilter(filter === p.id ? null : p.id)}>
            <span className="dot" aria-hidden="true" />
            {p.label.replace(/\s*\(.*\)\s*$/, '')}
            <span className="visually-hidden"> ({v.state})</span>
          </button>
        );
      })}
    </div>
  );
}

function PasteUrl({ onResolved }: { onResolved: (r: ProductRecord) => void }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string | undefined } | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [cm, setCm] = useState({ w: '', d: '', h: '' });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ref = serverRef();
    if (!ref || !url.trim()) return;
    setBusy(true);
    setError(null);
    setDraft(null);
    try {
      const r = await resolveUrl(ref, url.trim());
      records.set(`${r.provider}:${r.sku}`, r);
      onResolved(r);
      setUrl('');
    } catch (err) {
      if (err instanceof ApiError) {
        const d = draftFromDimsError(err);
        if (d) {
          setDraft(d);
          setCm({ w: '', d: '', h: '' });
        }
        setError({ message: err.message, hint: err.hint });
      } else setError({ message: 'The page could not be read.' });
    } finally {
      setBusy(false);
    }
  };

  const complete = (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const w = Number(cm.w);
    const d = Number(cm.d);
    const h = Number(cm.h);
    if (!(w > 0 && d > 0 && h > 0)) return setError({ message: 'Enter the width, depth and height in centimetres.' });
    try {
      const r = recordWithUserDims(draft, { w, d, h });
      records.set(`${r.provider}:${r.sku}`, r);
      onResolved(r);
      setDraft(null);
      setError(null);
      setUrl('');
    } catch {
      setError({ message: 'Those dimensions are not valid (0.01–10 m each).' });
    }
  };

  // Two separate forms: Enter in a size field submits the sizes, never the URL form (which would wipe the draft).
  return (
    <div className="paste-url-block">
      <form className="paste-url" onSubmit={(e) => void submit(e)}>
        <label>
          <span className="visually-hidden">Paste a product URL</span>
          <input type="url" placeholder="…or paste a product URL" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="paste-url" />
        </label>
        <button type="submit" disabled={busy || !url.trim()}>
          {busy ? '…' : 'Add'}
        </button>
      </form>
      {error && (
        <p className="catalog-error" role="alert" data-testid="paste-error">
          {error.message}
          {error.hint ? ` ${error.hint}` : ''}
        </p>
      )}
      {draft && (
        <form className="dims-form-wrap" onSubmit={complete}>
          <fieldset className="dims-form" data-testid="dims-form">
            <legend>Size of the product (cm)</legend>
            {(['w', 'd', 'h'] as const).map((k) => (
              <label key={k}>
                {k === 'w' ? 'Width' : k === 'd' ? 'Depth' : 'Height'}
                <input type="number" min="1" max="1000" step="0.5" inputMode="decimal" value={cm[k]} onChange={(e) => setCm({ ...cm, [k]: e.target.value })} data-testid={`dims-${k}`} />
              </label>
            ))}
            <button type="submit" data-testid="dims-submit">
              Use these sizes
            </button>
          </fieldset>
        </form>
      )}
    </div>
  );
}

export function ProductCard({ product, pasted = false, onDragStart }: { product: ProductSummary; pasted?: boolean; onDragStart?: (() => void) | undefined }) {
  const [record, setRecord] = useState<ProductRecord | undefined>(() => records.get(product.productId));
  const warm = useCallback(() => {
    const r = serverRef();
    if (!r || record) return;
    recordOf(r, product.productId).then(setRecord, () => undefined);
  }, [product.productId, record]);
  const drag = useCardDrag({
    source: () => productSource(product),
    record: () => {
      const r = serverRef();
      if (!r) return Promise.reject(new Error('The scene server is not connected.'));
      return recordOf(r, product.productId);
    },
    onStart: onDragStart,
    disabled: !product.priceTtc,
  });
  const thumb = useProductPhoto(product.productId, !!product.photoUrl);
  const openPage = async () => {
    const r = serverRef();
    if (!r) return;
    try {
      window.open((await recordOf(r, product.productId)).url, '_blank', 'noopener,noreferrer');
    } catch {
      // the card keeps working
    }
  };
  const addToRoomNow = () => {
    const r = serverRef();
    if (!r) return flashNotice('The scene server is not connected.');
    void addToRoom(productSource(product), () => recordOf(r, product.productId));
  };
  return (
    <li className="product-card" data-testid="product-card" data-product-id={product.productId} data-draggable={product.priceTtc} onPointerDown={drag.onPointerDown} onPointerEnter={warm} onFocus={warm} onDragStart={(e) => e.preventDefault()}>
      <div className="thumb" aria-hidden="true">
        {thumb ? <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} /> : <span>{product.category.slice(0, 1).toUpperCase()}</span>}
      </div>
      <div className="meta">
        <strong className="name">{product.name}</strong>
        <span className="price" data-testid="card-price">
          {formatPrice(product.price, product.currency)}
          {product.priceTtc ? ' TTC' : ' (no VAT info: cannot be placed)'}
        </span>
        <span className="dims" data-testid="card-dims">
          {formatDims(product.dims)}
          {product.dimsSource === 'user' ? ' (your sizes)' : ''}
        </span>
        <span className="badges">
          {product.has3d && (
            <span className="badge badge-3d" title={product.source === 'personal' ? 'Your own 3D model' : 'The retailer has a 3D model of this product'}>
              3D
            </span>
          )}
          {pasted && <span className="badge">pasted</span>}
          {product.source === 'local' && (
            <span className="badge badge-local" data-testid="badge-local" title={`From your local catalogue${product.fetchedAt ? `, price read ${formatDate(product.fetchedAt)}` : ''}`}>
              local
            </span>
          )}
          {product.source === 'personal' && (
            <span className="badge badge-personal" data-testid="badge-personal" title="One of your own models (apps/server/local-assets/personal-models), on this machine only">
              personal
            </span>
          )}
          {product.stale && (
            <span className="badge badge-warn" data-testid="badge-stale" title="This price was read more than 30 days ago.">
              old price
            </span>
          )}
          <button type="button" className="add-to-room" data-testid="add-to-room" disabled={!product.priceTtc} aria-label={`Add ${product.name} to the room`} title="Place it in the selected room (or the first room) at a spot the solver finds" onClick={addToRoomNow}>
            Add to room
          </button>
          {product.source === 'personal' || (record && isLocalUrl(record.url)) ? null : record ? (
            <a href={record.url} target="_blank" rel="noopener noreferrer">
              Product page ↗
            </a>
          ) : (
            <button type="button" className="link" onClick={() => void openPage()}>
              Product page ↗
            </button>
          )}
        </span>
      </div>
    </li>
  );
}
