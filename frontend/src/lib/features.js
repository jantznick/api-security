// Protect (blocking) is not part of the public product yet: the site promises
// that API Glimpse only watches. Build with VITE_PROTECT_BETA=on to show it.
export const PROTECT_BETA = import.meta.env.VITE_PROTECT_BETA === 'on';
