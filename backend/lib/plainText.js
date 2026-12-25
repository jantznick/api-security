/** Text from outside, before it is saved: only characters you can see, in the order you see them. */

/** Characters that turn the reading direction around, or that nobody can see. */
const HIDDEN = /[\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
/** One line. */
export const line = (v) => String(v ?? '').replace(HIDDEN, '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim();
/** Several lines. */
export const text = (v) =>
  String(v ?? '').replace(HIDDEN, '').replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]+/g, ' ').trim();
