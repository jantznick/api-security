/** Where the dashboard is, without a slash at the end. */
export function appBaseUrl() {
  const fromList = (process.env.FRONTEND_URLS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    process.env.FRONTEND_URL?.trim() ||
    fromList[0] ||
    'http://localhost:5173'
  ).replace(/\/$/, '');
}

/** Where the API is, for links that a machine calls. Null on a copy without a domain (a laptop). */
export const apiBaseUrl = () => (process.env.SITE_DOMAIN ? `https://api.${process.env.SITE_DOMAIN.toLowerCase()}/api` : null);
