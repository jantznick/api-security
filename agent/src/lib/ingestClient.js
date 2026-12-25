/**
 * Push inventory deltas (+ optional topology edges) to the ingest API (API-key auth).
 */

/** Ingest accepts 1 MB. After an outage thousands of endpoints can be waiting. */
const MAX_ENDPOINTS = 200;
const MAX_EDGES = 1000;
const MAX_BYTES = 500_000;

/** Several messages, each small enough. Endpoints go first: an edge needs its endpoint. */
export function splitDelta({ endpoints = [], edges = [], unmatched = [], hello = false }) {
  const parts = hello ? [{ hello }] : [];
  let part = [];
  let bytes = 0;
  for (const endpoint of endpoints) {
    const size = Buffer.byteLength(JSON.stringify(endpoint));
    if (part.length && (part.length >= MAX_ENDPOINTS || bytes + size > MAX_BYTES)) {
      parts.push({ endpoints: part });
      [part, bytes] = [[], 0];
    }
    part.push(endpoint);
    bytes += size;
  }
  if (part.length) parts.push({ endpoints: part });
  for (let i = 0; i < edges.length; i += MAX_EDGES) parts.push({ edges: edges.slice(i, i + MAX_EDGES) });
  if (unmatched.length) parts.push({ unmatched });
  return parts;
}

/** @throws {Error & { refused?: boolean }} refused: sending the same again won't help */
export async function upsertInventory({ ingestUrl, apiKey, ...body }) {
  const res = await fetch(`${ingestUrl.replace(/\/$/, '')}/v1/inventory/upsert`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw Object.assign(new Error(`Ingest upsert failed (${res.status}): ${text}`), {
      refused: res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429,
    });
  }

  return res.json();
}
