/** Which part of the product answers for a host name. */
export function siteFor(host, { domain, marketingHost }) {
  const h = String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (h === `api.${domain}`) return 'core';
  if (h === `collect.${domain}`) return 'collect';
  if (h === `app.${domain}`) return 'app';
  if (h === `docs.${domain}`) return 'docs';
  if (h === marketingHost) return 'marketing';
  if (h === domain || h === `www.${domain}`) return 'redirect';
  return null;
}
