/**
 * @param {number} asked still to look at
 * @param {number} all with those meant to be public
 * @param {boolean} more there are findings above the list
 */
export function openTitle(asked, all, more) {
  if (asked) return `${asked.toLocaleString('en-US')}${more ? ' more' : ''} ${asked === 1 ? 'endpoint answers' : 'endpoints answer'} without sign-in.`;
  if (all) return `Every ${more ? 'other ' : ''}endpoint that answers without sign-in is marked as meant to be public.`;
  return `In the last 7 days no ${more ? 'other ' : ''}endpoint answered a caller who wasn’t signed in.`;
}
