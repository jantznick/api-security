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
