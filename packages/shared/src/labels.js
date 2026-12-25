import { FIELD_WORDS } from './fieldWords.js';
import { PATH_WORDS } from './pathWords.js';

/**
 * Labels a caller can fill in freely: the method, the content type, header names, the name in
 * X-Service-Name. Only what is on a list of ours, or on the customer's own, leaves the app.
 * Every connector has these same lists; tested against fixtures/labels.json.
 */
export const METHODS = `
GET HEAD POST PUT PATCH DELETE OPTIONS TRACE CONNECT QUERY SEARCH REPORT PROPFIND PROPPATCH MKCOL COPY MOVE
LOCK UNLOCK PURGE
`;

export const CONTENT_TYPES = `
application/json application/problem+json application/vnd.api+json application/hal+json
application/ld+json application/geo+json application/graphql application/graphql-response+json
application/json-patch+json application/merge-patch+json application/json-seq application/x-ndjson
application/jsonl application/xml application/problem+xml application/soap+xml application/atom+xml
application/rss+xml application/xhtml+xml application/yaml application/x-www-form-urlencoded
application/octet-stream application/pdf application/zip application/gzip application/csv
application/javascript application/x-javascript application/wasm application/protobuf
application/x-protobuf application/grpc application/grpc-web application/msgpack
application/x-msgpack application/cbor application/jwt application/jose application/manifest+json
application/vnd.ms-excel application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
application/vnd.openxmlformats-officedocument.wordprocessingml.document
application/vnd.apple.mpegurl multipart/form-data multipart/mixed multipart/related
multipart/byteranges text/plain text/html text/css text/csv text/xml text/javascript text/markdown
text/calendar text/event-stream text/x-component text/yaml image/png image/jpeg image/gif image/webp
image/avif image/svg+xml image/x-icon image/vnd.microsoft.icon image/bmp image/tiff font/woff
font/woff2 font/ttf font/otf audio/mpeg audio/ogg audio/wav audio/webm audio/mp4 audio/aac video/mp4
video/webm video/ogg video/mpeg video/mp2t video/quicktime
`;

/** Words in header names, next to those in pathWords.js and fieldWords.js. No names of people, please. */
export const HEADER_WORDS = `
256 accel ajax akamai alive amz amzn anthropic apiglimpse apigw apollo authenticate authorization
azure b3 baggage brotli buffering cdn cf ch charset cloudflare cloudfront coep colo connecting
contenttype coop corp correlationid cors crawler cross csp csrf csrftoken datadog dest devtools dnt
dom ect embedder envoy expect expose fastly fly forwards frontend github goog gpc grpc hashes hmac
hops hsts hub hx iap includesubdomains inertia insecure ipcountry keep kong kubernetes loop mcp
middleware mitigated modelcontextprotocol ms negotiate nel newrelic nextjs nginx nosniff nosnippet
oidc openai opener operationid parentid parentspanid pjax postman powered pragma prefetch preflight
preload prerender protection proto protobuf railway ratelimit ray realip referer requestid require
robots router rsc rtt samesite sampled savedata sentry serverless shopify sni sourcemap spanid
srcdoc srv strapi stripe sunset svc te telegram timer timing traceid traceparent tracestate traefik
transform trpc turbo twilio ua unmodified upstream varnish vary vercel viewport warp websocket www
xhr xsrf xss
`;

const listOf = (text) => text.split(/\s+/).filter(Boolean);
const methods = new Set(listOf(METHODS));
const contentTypes = new Set(listOf(CONTENT_TYPES));
const headerWords = new Set([PATH_WORDS, FIELD_WORDS, HEADER_WORDS].flatMap(listOf));
const MAX_HEADER_NAMES = 60;

const first = (value) => String((Array.isArray(value) ? value[0] : value) ?? '').trim();

/** @returns {string} the method, or "OTHER" when it is none we know */
export function methodToSend(value) {
  const method = String(value || 'GET').toUpperCase();
  return methods.has(method) ? method : 'OTHER';
}

/** @returns {string | null} such as "application/json", without parameters; "other" when we don't know it */
export function contentTypeToSend(value) {
  const type = first(value).split(';')[0].trim().toLowerCase();
  if (!type) return null;
  return contentTypes.has(type) ? type : 'other';
}

/** @param {string[]} names @returns {string[]} those made of words we know */
export function headerNamesToSend(names) {
  return names
    .map((name) => name.toLowerCase())
    .filter((name) => name.split(/[-_]/).every((word) => headerWords.has(word)))
    .slice(0, MAX_HEADER_NAMES);
}

/**
 * @param {unknown} value what a caller calls itself
 * @param {string | string[] | null} [callers] the names the customer listed, "web, billing-api"
 * @returns {string | null} the name as the customer wrote it, or null when it isn't listed
 */
export function callerNameToSend(value, callers) {
  const name = first(value).toLowerCase();
  const listed = (Array.isArray(callers) ? callers : String(callers || '').split(',')).map((one) => String(one).trim());
  return (name && listed.find((one) => one.toLowerCase() === name)?.slice(0, 64)) || null;
}
