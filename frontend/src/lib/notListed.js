/** What the endpoint list leaves out, in words. */

const number = (n) => n.toLocaleString('en-US');

export function limitText(used, limit, unchecked) {
  if (used < limit) return `You’re at ${used} of ${limit} endpoints.`;
  const more =
    unchecked === 0
      ? 'New ones won’t be checked.'
      : unchecked === 1
        ? '1 more was called but isn’t checked.'
        : `${number(unchecked)}${unchecked >= 1000 ? ' or more others' : ' more'} were called but aren’t checked.`;
  return `You’re at ${used} of ${limit} endpoints. ${more}`;
}

/** The connector only sends "no route" for a request that was refused or failed, so none got data. */
export function unmatchedText(count) {
  return count === 1
    ? 'Last 7 days: 1 request for a page that doesn’t exist. It got no data.'
    : `Last 7 days: ${number(count)} requests for pages that don’t exist. None got data. That’s normal background noise on the internet.`;
}

/** More requests than the connector could send, or than we could take. */
export function lostText(count) {
  return count === 1
    ? 'Last 7 days: 1 request was not looked at, because your app sent more than we can take in.'
    : `Last 7 days: ${number(count)} requests were not looked at, because your app sent more than we can take in. The counts here are too low by that much.`;
}

/** "Last 7 days: 12 of 340 good answers were …", or null when all were read. */
export function unreadText(answers) {
  if (!answers || answers.unread + answers.partly === 0) return null;
  const number = (n) => n.toLocaleString('en-US');
  const parts = [
    answers.unread ? `we couldn’t read ${number(answers.unread)} (a stream, a file such as a CSV, or too big)` : null,
    answers.partly ? `we read only a part of ${number(answers.partly)} (very big)` : null,
  ].filter(Boolean);
  return `Last 7 days: of ${number(answers.all)} good answers ${parts.join(', and ')}.`;
}
