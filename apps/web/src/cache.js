const store = new Map();

function makeKey(key, partnerId) {
  return `${partnerId || 'global'}:${key}`;
}

export function getCached(key, partnerId) {
  return store.get(makeKey(key, partnerId)) ?? null;
}

export function setCached(key, data, partnerId) {
  store.set(makeKey(key, partnerId), data);
  return data;
}

export function invalidatePartnerCache(partnerId) {
  const prefix = `${partnerId || 'global'}:`;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

export function invalidatePartnerPrefix(prefixKey, partnerId) {
  const prefix = `${partnerId || 'global'}:${prefixKey}`;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

export function clearAllCache() {
  store.clear();
}
