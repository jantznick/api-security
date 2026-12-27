/**
 * Numbers that say themselves what they are, because they have a check digit or a fixed form: cards, US
 * social security numbers, bank accounts. Also when they stand inside a longer text.
 */

/** How card numbers start, and how long they are then. Without this 1 in 10 long numbers looks like a card. */
const CARDS = [
  [/^4/, [16]], // Visa
  [/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/, [16]], // Mastercard
  [/^3[47]/, [15]], // American Express
  [/^(6011|65|64[4-9])/, [16]], // Discover
  [/^(30[0-5]|36|3[89])/, [14, 16]], // Diners
  [/^35(2[89]|[3-8])/, [16]], // JCB
  [/^62/, [16, 17, 18, 19]], // UnionPay
];

function passesCheckDigit(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const d = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += d > 9 ? d - 9 : d;
  }
  return sum % 10 === 0;
}

/** "card", or "digits" for another number that is as long: a field with both kinds holds no cards. */
export function longNumber(v) {
  if (!/^\d[\d -]{11,29}\d$/.test(v)) return null;
  const digits = v.replace(/[ -]/g, '');
  if (digits.length < 14 || digits.length > 19) return null;
  const known = CARDS.some(([start, lengths]) => start.test(digits) && lengths.includes(digits.length));
  return known && passesCheckDigit(digits) ? 'card' : 'digits';
}

/** Written as on the card: nobody writes an order number like that. */
export const isGrouped = (v) => /^(\d{4}([ -])\d{4}\2\d{4}\2\d{4}|3[47]\d{2}([ -])\d{6}\3\d{5})$/.test(v);

export const isSsn = (v) => /^(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}$/.test(v);
/** Printed on forms and in help pages, nobody's own. */
const SSN_EXAMPLES = new Set(['123-45-6789', '078-05-1120', '219-09-9999', '111-11-1111', '123-12-1234']);

/** Written in groups, as on the card, or in one piece. */
const CARD_INSIDE = /(?<![\w.]|\d[ -])(?:\d{4}([ -])\d{4}\1\d{4}\1\d{4}(?!\1\d{4})|3[47]\d{2}([ -])\d{6}\2\d{5}|\d{14,19})(?![\w-])/g;
const SSN_INSIDE = /(?<![\w-])\d{3}-\d{2}-\d{4}(?![\w-])/g;
/** Just before a number: it is another kind of number. */
const OTHER_BEFORE = /\b(part|model|order|sku|item|ref(erence)?|case|ticket|tracking|parcel|invoice|serial|lot|batch|catalog|product|imei|account|such as|for example|example|e\.g\.|like|format)s?\b[^\d]{0,20}$/i;
const CARD_AROUND = /card|visa|master|amex|credit|debit|cvv|cvc|expir|\bpay|charge/i;

/**
 * A card or social security number somewhere in a text: a chat message, a note, a line of a log.
 * @returns {'card_number' | 'ssn' | null}
 */
export function numberInside(text) {
  if (text.length < 12 || !/\d{4}/.test(text)) return null;
  const isOther = (at) => OTHER_BEFORE.test(text.slice(Math.max(0, at - 40), at));
  for (const { 0: number, index } of text.matchAll(CARD_INSIDE)) {
    // In one piece it could be any number, so something near it has to say card.
    const around = () => CARD_AROUND.test(text.slice(Math.max(0, index - 60), index + number.length + 60));
    if (longNumber(number) === 'card' && !isOther(index) && (/[ -]/.test(number) || around())) return 'card_number';
  }
  for (const { 0: number, index } of text.matchAll(SSN_INSIDE)) {
    if (isSsn(number) && !SSN_EXAMPLES.has(number) && !isOther(index)) return 'ssn';
  }
  return null;
}

/** Countries with IBANs, and how long theirs are. */
const IBAN_LENGTHS = Object.fromEntries(
  `AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DK18 DO28 EE20 EG29 ES24 FI18 FO18 FR27 GB22
  GE22 GI23 GL18 GR27 GT28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 MC27 MD24 ME22 MK19
  MR27 MT31 MU30 NL18 NO15 PK24 PL28 PS29 PT25 QA29 RO24 RS22 SA24 SC31 SE24 SI19 SK24 SM27 ST25 SV28 TL23 TN24 TR26 UA29 VA22
  VG24 XK20`.split(/\s+/).map((one) => [one.slice(0, 2), Number(one.slice(2))]),
);

/** An international bank account number, with its check digits right. */
export function isIban(value) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9 ]{11,38}$/.test(value)) return false;
  const text = value.replace(/ /g, '');
  if (IBAN_LENGTHS[text.slice(0, 2)] !== text.length) return false;
  let rest = 0;
  for (const c of text.slice(4) + text.slice(0, 4)) {
    const n = c >= 'A' ? c.charCodeAt(0) - 55 : Number(c);
    rest = (rest * (n > 9 ? 100 : 10) + n) % 97;
  }
  return rest === 1;
}

/** A US bank's routing number: 9 digits with a check digit. It is no secret itself. */
export function isRoutingNumber(value) {
  const text = String(value);
  if (!/^(0\d|1[0-2]|2[1-9]|3[0-2]|6[1-9]|7[0-2]|80)\d{7}$/.test(text)) return false;
  const sum = [...text].reduce((total, digit, i) => total + digit * [3, 7, 1][i % 3], 0);
  return sum % 10 === 0;
}
