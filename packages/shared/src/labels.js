/**
 * Short labels a caller can fill in freely: the name in X-Service-Name, a content type, header names.
 * Only what is shaped like such a label leaves the app. Tested against fixtures/labels.json.
 */
const SERVICE_NAME = /^[a-z][a-z0-9._/-]{0,63}$/i;
const CONTENT_TYPE = /^(application|audio|font|image|message|model|multipart|text|video)\/[a-z][a-z0-9.+_-]{0,79}$/;
const HEADER_NAME = /^[a-z][a-z0-9_-]{0,63}$/;
const MAX_HEADER_NAMES = 60;

/** More digits than a version number has: an ID, a phone number, a code. */
const hasFewDigits = (text) => text.replace(/\D/g, '').length <= 4;
const first = (value) => String((Array.isArray(value) ? value[0] : value) ?? '').trim();

/** @returns {string | null} the name, or null when it isn't shaped like the name of a service */
export function serviceNameToSend(value) {
  const name = first(value);
  return SERVICE_NAME.test(name) && hasFewDigits(name) ? name : null;
}

/** @returns {string | null} such as "application/json", without parameters */
export function contentTypeToSend(value) {
  const type = first(value).split(';')[0].trim().toLowerCase();
  return CONTENT_TYPE.test(type) && hasFewDigits(type) ? type : null;
}

/** @param {string[]} names */
export function headerNamesToSend(names) {
  return names
    .map((name) => name.toLowerCase())
    .filter((name) => HEADER_NAME.test(name) && hasFewDigits(name))
    .slice(0, MAX_HEADER_NAMES);
}
