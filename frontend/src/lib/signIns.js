/** The kinds of sign-in, as we name them on screen. */
const SIGN_INS = {
  none: 'not signed in', bearer: 'bearer', basic: 'basic', cookie: 'cookie', api_key: 'API key', user: 'user', custom: 'your own sign-in',
  unsure: 'unsure',
};

export const signInWords = (modes) => (Array.isArray(modes) ? modes : []).map((mode) => SIGN_INS[mode] ?? mode).join(', ');
