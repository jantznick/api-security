/**
 * How often callers of one kind got in right after another one was refused.
 *
 * Many of these turns mean that something tells the callers apart that we don't recognize. Refusals
 * before anyone ever got in are none, and a sign-in that was fixed and broke again is only one.
 *
 * @typedef {{ turns: number, ok: number, startsRefused: boolean, endsRefused: boolean }} Stretch of
 *   answers in the order in which they came; ok: how many got in
 */

/** @returns {Stretch | null} one answer as a stretch; null when it is neither good nor a refusal */
export const stretchOf = (result) =>
  result === 'ok' || result === 'refused'
    ? { turns: 0, ok: result === 'ok' ? 1 : 0, startsRefused: result === 'refused', endsRefused: result === 'refused' }
    : null;

/** Two stretches behind each other. Either can be missing. */
export function joinStretches(first, next) {
  if (!first || !next) return first || next || null;
  const turn = first.ok > 0 && next.ok > 0 && (first.endsRefused || next.startsRefused);
  return {
    turns: first.turns + next.turns + (turn ? 1 : 0),
    ok: first.ok + next.ok,
    startsRefused: first.startsRefused,
    endsRefused: next.endsRefused,
  };
}
