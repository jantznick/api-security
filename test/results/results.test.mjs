/** No high warning on anything harmless, and no known leak missed. The apps are in this folder. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETS, resultsOf, score } from './run.mjs';

/** MUID and li_fat_id: ad cookies with names that could be anything, so we can't tell. */
const CANT_TELL = ['/a4/customers/{id}'];
/** Most harmless endpoints with a warning at all (medium), so it can't creep up unseen. One is right: /api/err shows its stack. */
const MOST_WARNINGS = { 'first check': 4, 'new cases': 7 };

for (const [name, set] of Object.entries(SETS)) {
  test(name, async () => {
    const { wrongHigh, missed, warned } = score(await resultsOf(set), set);
    assert.deepEqual(wrongHigh, []);
    assert.deepEqual(missed.filter((path) => !CANT_TELL.includes(path)), []);
    assert.ok(warned.length <= MOST_WARNINGS[name], warned.join(', '));
  });
}
