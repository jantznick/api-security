/**
 * Keys made in this tab, by service, so the code on "Connect your app" has the real key in it. In
 * memory only: after a reload the key is gone, as we said when it was made.
 */
const keys = new Map();

export const rememberKey = (serviceId, rawKey) => rawKey && keys.set(serviceId, rawKey);
export const newKeyOf = (serviceId) => keys.get(serviceId) || null;
