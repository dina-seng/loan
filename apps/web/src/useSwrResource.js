import { useCallback, useEffect, useRef, useState } from 'react';
import { getCached, setCached } from './cache.js';
import { errorMessage } from './strings.km.js';

/**
 * Tiny stale-while-revalidate resource hook.
 *
 * Cached data is rendered on the very first paint (including while switching
 * partners or filters), then revalidated silently in the background. The
 * loading flag is only true when there is nothing to show, so Dad never sees
 * a blank screen after his first visit.
 *
 * `fetcher` must be a stable callback (useCallback) and `apply` writes both
 * React state and the cache so a mutation can update the UI without a
 * follow-up GET request.
 */
export function useSwrResource(key, partnerId, fetcher, { onError } = {}) {
  const [entry, setEntry] = useState(() => ({ key, partnerId, data: getCached(key, partnerId) }));
  const [loading, setLoading] = useState(() => !getCached(key, partnerId));
  const [error, setError] = useState('');
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // When the key/partner changes mid-render, fall back to that key's cached
  // value instead of briefly showing the previous partner's data.
  const data = entry.key === key && entry.partnerId === partnerId
    ? entry.data
    : getCached(key, partnerId);

  const apply = useCallback((next) => {
    setEntry({ key, partnerId, data: next });
    setCached(key, next, partnerId);
  }, [key, partnerId]);

  const load = useCallback(async () => {
    const hadData = getCached(key, partnerId);
    setLoading(!hadData);
    try {
      const next = await fetcher();
      apply(next);
      setError('');
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      // A background revalidation failure is a toast; an initial load failure
      // is already visible inline, so only toast when stale data is shown.
      onErrorRef.current?.(message, Boolean(hadData), err);
    } finally {
      setLoading(false);
    }
  }, [key, partnerId, fetcher, apply]);

  useEffect(() => { load(); }, [load]);

  return { data, loading, error, setError, apply, reload: load };
}
