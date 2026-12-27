/** No high warning on anything harmless, and no known leak missed. The apps are in this folder. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETS, resultsOf, score } from './run.mjs';

/** What we know we miss. If you can remove one, do. */
const CANT_TELL = [
  '/a4/customers/{id}', // MUID and li_fat_id: ad cookies with names that could be anything
  '/api/employees', // a UK tax number and a bank account: we only know US numbers
  '/export/users.ndjson', // many small JSON texts, which we count as "not looked at"
  '/api/err/text', // a stack trace in the middle of a message
];
/** High and wrong, known: a law text with "Section 100-20-3000". Left for rules a customer can write (ticket 628). */
const WRONGLY_HIGH = ['/api/legal/terms'];
/** Most harmless endpoints with a warning at all (medium), so it can't creep up unseen. One is right: /api/err shows its stack. */
const MOST_WARNINGS = { 'first check': 2, 'new cases': 4, 'second check': 0, 'second check, names': 0, 'third check': 0, 'fourth check': 1, 'fifth check': 0, 'sixth check': 1 };

for (const [name, set] of Object.entries(SETS)) {
  test(name, async () => {
    const { wrongHigh, missed, warned } = score(await resultsOf(set), set);
    assert.deepEqual(wrongHigh.filter((path) => !WRONGLY_HIGH.includes(path)), []);
    assert.deepEqual(missed.filter((path) => !CANT_TELL.includes(path)), []);
    assert.ok(warned.length <= MOST_WARNINGS[name], warned.join(', '));
  });
}
