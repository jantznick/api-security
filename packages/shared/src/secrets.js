/**
 * Passwords, keys and one-time codes: what a field is called, and what is in it.
 *
 * By name: a name is split into words, so hashed_password, passwordDigest, SMTP_PASS and
 * spring.datasource.password all say "password", and password_changed_at does not.
 * By value: inside the customer's app only. Just the kind leaves it, see detectFormat.
 */

/** "resetPassword_v2" -> ["reset", "password", "v2"], "SipAuthPassword1" -> ["sip", "auth", "password"] */
export const wordsOf = (text) =>
  String(text)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const setOf = (text) => new Set(text.split(/\s+/).filter(Boolean));

/** Written as one word: passwordhash, dbpassword, secretkey, accesstoken. "secretary" and "tokenizer" are not. */
const JOINED = /passwords?|passwd|passphrase|passcode|passwort|secrets?(?!ar|e|i|or)|apikey|privatekey|tokens?(?!i)/g;
const splitJoined = (word) => {
  if (word === 'userpass' || word === 'dbpass') return [word.slice(0, -4), 'pass'];
  return word.length > 5
    ? word.replace(JOINED, (part) => ` ${part.replace(/^(api|private)key$/, '$1 key')} `).trim().split(/\s+/)
    : [word];
};

const PASSWORD = setOf(`
password passwords passwd passwrd passw pwd pswd passphrase passcode pword
passwort kennwort contraseña contrasena senha wachtwoord lösenord losenord salasana adgangskode passord
`);
/** user_pass and smtp_pass, but not boarding_pass or season_pass. */
const PASS_OF = setOf(`
user usr my login admin root smtp imap pop3 mail mailserver email ftp sftp ssh db database sql mysql pg postgres postgresql
mongo redis rabbitmq amqp ldap bind auth proxy http basic server wifi router app account
`);
/** A last word that says it is something about a password or a key, not the thing itself. */
const ABOUT = setOf(`
at on date time timestamp day days age changed updated created expired expires expiry expiration ttl duration validity
type types kind format algorithm algo alg version length min max count attempts tries limit
id ids sid uuid arn ref reference name names alias label title description text message messages hint hints
placeholder error errors status state enabled disabled required needed allowed set protected policy rules rule strength
score settings setting config url uri link links href endpoint path file filename field attribute stage flow method mode
provider check checks result response prefix suffix last four eight fingerprint category scanning protection patterns
bypass owner by from for visible hidden visibility changeable reused breached compromised usage used scopes scope
permissions reset change forgot recovery manager managers page screen form button icon authentication login support
service services requirement requirements display index position order kid jwks
`);
/** Meant to be read by anyone. */
const PUBLIC = setOf('public publishable pub anon site commit gpg');
/** Which keys are secret. A lookup_key or an idempotency key is not. */
const KEY_OF = setOf(`
api private secret access encryption decryption encrypt signing sign signature signed master service server activation recovery backup admin secure certificate
app application auth authentication jwt hmac aes rsa webhook shared session crypto cipher root tls ssl integration account ingest write
`);
/** Tokens that let the reader in as someone else, wherever they show up. */
const TOKEN_OF = setOf(`
reset password confirmation confirm verification verify unlock remember recovery activation perishable persistence magic
bot api bearer single use git unhashed personal hmac admin root master service webhook channel page
hf huggingface pagerduty okta auth0 shopify twitter slack github gitlab bitbucket facebook google stripe plex discord telegram whatsapp twilio sendgrid mailchimp
hubspot salesforce zoom dropbox linkedin instagram tiktok notion jira atlassian azure aws npm docker heroku netlify
cloudflare openai anthropic square paypal plaid zendesk intercom
`);
/** What a person is sent and must type in. Nothing else may show it. */
const CODE_OF = setOf('otp totp mfa 2fa sms login signin backup recovery scratch verification verify factor email');
const CARD_CODES = setOf('cvv cvv2 cvc cvc2 cvn');

const ENDS_WITH_ALG = setOf('bcrypt argon2 pbkdf2 scrypt sha1 sha256 sha512 md5 hash hashed digest salt salted encrypted cipher ciphertext crypted plain plaintext raw clear cleartext old new current previous temp temporary default initial confirmation confirm repeat again value string base pem');
/** What may stand behind "password" so that it still is one: password_db, passwordAdmin. Not passwordSelector. */
const PASSWORD_FOR = setOf('db database sql root admin user smtp wifi master primary secondary owner key api app s');
const STORED_ENCRYPTED = setOf('encrypted crypted ciphertext');

const kinds = new Map();

/**
 * What a name promises, whatever is in it. Remembered: most apps send the same few names all the time.
 * @param {string} name
 * @returns {'password' | 'secret' | 'code' | null} code: a one-time code, a PIN or the number on the back of a card
 */
export function secretKindOf(name) {
  if (name.length > 100) return null;
  let kind = kinds.get(name);
  if (kind === undefined) {
    if (kinds.size >= 5000) kinds.clear();
    kind = findKind(name);
    kinds.set(name, kind);
  }
  return kind;
}

function findKind(name) {
  let words = wordsOf(String(name).replace(/pass[ _-]?(code|phrase)/gi, 'Pass$1')).flatMap(splitJoined).map((word) => word.replace(/^([a-z]{3,})\d+$/, '$1'));
  if (!words.length || words.length > 12) return null;
  const first = words[0];
  if (words.length > 1 && ['is', 'has', 'needs', 'use', 'uses', 'requires', 'require', 'can', 'show', 'num', 'max', 'min', 'remove'].includes(first)) return null;
  // forgot_password is a link or a switch; the "iv" next to an encrypted key is no secret.
  if (['forgot', 'forgotten', 'last', 'reset', 'change', 'update'].includes(first) && PASSWORD.has(words.at(-1))) return null;
  if (words.at(-1) === 'iv') return null;
  const encrypted = words.some((word) => STORED_ENCRYPTED.has(word) || (/^hash(ed)?$/.test(word) && words.includes('token')));
  const has = (set) => words.some((word) => set.has(word));
  let joined = words.join(' ');

  if (/\b(backup|recovery|scratch) codes?$/.test(joined) || /\bone time (code|password|passcode|pin)$/.test(joined)) return 'code';
  // What stands behind the word that says "secret": password_hash, secret_key_base.
  while (words.length > 1 && ENDS_WITH_ALG.has(words.at(-1))) words = words.slice(0, -1);
  const last = words.at(-1);
  if (joined === 'security stamp') return 'secret'; // ASP.NET Identity
  joined = words.join(' ');

  if (CARD_CODES.has(last) || /\b(cvv2?|cvc2?) (code|number)$|\b(security|pin) code$/.test(joined)) return 'code';
  if (['otp', 'totp', 'pin', 'pincode'].includes(last)) return 'code';
  if (['code', 'codes', 'pin'].includes(last) && words.slice(0, -1).some((word) => CODE_OF.has(word)) && !has(PASSWORD)) return 'code';
  if (ABOUT.has(last) || has(PUBLIC)) return null;

  if (last === 'pass') return words.length === 1 || words.slice(0, -1).some((word) => PASS_OF.has(word)) ? 'password' : null;
  if (last === 'pw') return 'password';
  // A secret_scanning setting is none.
  if (/\bsecrets?( (access|key|keys|token|string|data|code|content))*$/.test(joined) || /\bsecret(ed)? key\b/.test(joined)) return 'secret';
  // Nobody encrypts what everyone may read.
  if (encrypted && /\b(tokens?|keys?|credentials?|connection string)$/.test(joined)) return 'secret';
  if (last === 'token' || last === 'tokens') return words.slice(0, -1).some((word) => TOKEN_OF.has(word)) && !/\b(csrf|xsrf|next|push|device|id|captcha)\b/.test(joined) ? 'secret' : null;
  if (has(PASSWORD)) {
    const after = words.slice(words.findLastIndex((word) => PASSWORD.has(word)) + 1);
    return after.every((word) => PASSWORD_FOR.has(word) || ENDS_WITH_ALG.has(word) || /^\d+$/.test(word)) ? 'password' : null;
  }
  if (/\b(mot de passe|motdepasse)\b/.test(joined)) return 'password';
  if (last === 'key' || last === 'keys') return words.slice(0, -1).some((word) => KEY_OF.has(word)) ? 'secret' : null;
  if (/\b(private|encryption|signing) key\b/.test(joined)) return 'secret';
  if (last === 'salt') return words.length > 1 ? 'password' : null;
  return /\bconnection string$/.test(joined) || ['keytab'].includes(last) ? 'secret' : null;
}

/** anonKey, publishable_key: made to be read by anyone. */
export const isPublicName = (name) => wordsOf(name).some((word) => PUBLIC.has(word));

/** How stored passwords look: bcrypt, argon2, scrypt, crypt, Django, WordPress, LDAP, Werkzeug, ASP.NET Identity. */
const HASH =
  /^(\$2[abxy]?\$\d\d\$[./A-Za-z0-9]{20,}|\$argon2(id|i|d)\$|\$(1|5|6|7|y|apr1|scrypt|pbkdf2[a-z0-9-]*|bcrypt-sha256)\$|\$[PHS]\$[./A-Za-z0-9]{20,}|\$wp\$|(pbkdf2|scrypt|argon2|bcrypt)[a-z0-9_:]*\$|(pbkdf2|scrypt):[a-z0-9:]+\$|\{(SSHA|SHA|SMD5|CRYPT|PBKDF2|ARGON2)[^}]{0,12}\}|AQAAAA[A-Za-z0-9+/]{40,}|SCRAM-SHA-\d+\$)/;

/** Keys that say themselves what they are, a private key as text, and an address with a password in it. */
const KEY = new RegExp(
  [
    '^(sk|rk)_(live|test)_\\w{10,}', '^whsec_[\\w+/=]{16,}', '^sk-(ant-|proj-|or-)?[\\w-]{20,}', '^(AKIA|ASIA)[A-Z0-9]{16}$',
    '^gh[pousr]_\\w{30,}', '^github_pat_\\w{20,}', '^gl(pat|dt|rt|cbt|ptt)-[\\w-]{16,}', '^xox[abeoprs]-[\\w-]{10,}', '^xapp-\\d',
    '^shp(at|ss|ca|pa)_\\w{16,}', '^SG\\.[\\w-]{16,}\\.', '^key-[0-9a-f]{32}$', '^npm_\\w{30,}', '^dop_v1_\\w{30,}', '^hvs\\.\\w{16,}',
    '^sb_secret_', '^(EAAG|EAAC)\\w{20,}', '^ya29\\.', '^1//0[\\w-]{20,}', '^AGE-SECRET-KEY-', '^(sq0csp|EAAA)[\\w-]{20,}', '^pat[A-Za-z0-9]{14}\\.', '^lin_api_', '^re_\\w{16,}',
    '^-----BEGIN [A-Z ]*PRIVATE KEY', '^https://(hooks\\.slack\\.com/(services|workflows)|discord(app)?\\.com/api/webhooks|[\\w.-]+\\.webhook\\.office\\.com)/.{10}',
    '^[a-z][a-z0-9+.-]*://[^\\s:/@?#]*:[^\\s/@?#{*<]+@', '(^|;)\\s*(password|pwd|accountkey|sharedaccesskey)\\s*=\\s*[^;\\s{*<]+',
    '^otpauth://',
  ].join('|'),
  'i',
);
/** Says quickly that most texts can't be any of these. */
const START = /^(\$|\{S|\{C|\{P|\{A|AQAAAA|SCRAM|pbkdf2|scrypt|argon2|bcrypt|[a-z0-9]{1,14}[-_./:]|A|EAA|ya29|-----|[a-z][a-z0-9+.-]*:\/\/|.*=)/i;
const LIKE_KEY = /[_$:.=-]|^(AKIA|ASIA|EAA|AQAAAA|\{)/;

/** @returns {'password' | 'secret' | null} a scrambled password or a well-known kind of key, whatever the field is called */
export function secretFormatOf(text) {
  if (text.length < 15 || text.length > 20_000 || !LIKE_KEY.test(text) || !START.test(text)) return null;
  if (HASH.test(text)) return 'password';
  return KEY.test(text) ? 'secret' : null;
}

/** "Password", "Passwort", "string", "required": a label, a type or a setting, not somebody's password. */
const JUST_A_WORD = setOf(`
string str text varchar char hidden plain required optional none null nil undefined true false yes no on off enabled disabled active
inactive read write admin set unset valid invalid missing empty ok pass passed fail failed unchecked unavailable basic bearer
expired expiring weak strong medium n/a tbd password secret token verified unverified pending
`);
const IN_OTHER_LANGUAGES =
  /^(passwords?|passwort|kennwort|contraseñas?|contrasenya|senhas?|palavra-passe|wachtwoord|lösenord|passord|adgangskode|salasana|parolă?|hasło|heslo|jelszó|şifre|parola|geslo|lozinka|kata sandi|mật khẩu|mot de passe|email|e-mail|phone|token|secret|api key|code|pin)$/i;
/** Payment forms and browser keys are made to be read by whoever pays or visits. */
const FOR_THE_BROWSER = /^(pk_(live|test)_|pk\.|sb_publishable_|(pi|seti|cs|ps|src|cuss|ek|as|vs)_\w*_secret_|\w+_test_public)/;

/** "10", "unlimited", "30 days", "up to 5", "2 per project": what a plan includes, not a key. */
const AN_AMOUNT = new RegExp(
  '^(up to |at least |over |max(imum)?\\.? |min(imum)?\\.? )?(\\d{1,7}|\\d{1,3}([.,]\\d{3}){1,3}|\\d+[.,]\\d+)( ?[km+%]| (per |/ ?)?[a-z]+( [a-z]+){0,4})?$' +
    '|^(un)?limited( [a-z ]{1,30})?$|^(none|never|always|custom|included|not included|daily|weekly|monthly|yearly|enterprise only|coming soon)$',
  'i',
);
export const isAmount = (value) => AN_AMOUNT.test(value.trim());
/** color.primary.1: a design token. */
const A_SETTING_NAME = /^[a-z]{2,15}(\.([a-z]{1,15}|\d{1,4})){1,6}$/;
/** A token is made by a computer: no amount, no setting, no words. */
export const isNoToken = (value) => isAmount(value) || A_SETTING_NAME.test(value.trim()) || /^[a-z]+( [a-z]+)+$/i.test(value.trim());

/** Made by a computer: a long piece without spaces, in hex or base64. */
export const looksMade = (value) => /^[\w+/=.$-]{16,1024}$/.test(value) && /\d/.test(value) && !/^\d+$/.test(value);

const isSentence = (text) => {
  if (!/\s/.test(text)) return false;
  const words = text.trim().split(/\s+/);
  const plain = words.every((word) => /^[¿¡("'“«]?(\p{L}[\p{L}\p{M}'’-]*|\d{1,3}\+?)[.,:;!?…)"'”»]*$/u.test(word));
  return plain && (/^[¿¡("'“«]?\p{Lu}/u.test(text) || /[.!?:…]$/.test(text) || /[^\x00-\x7F]/.test(text));
};

/** A code that someone has to type in: digits, or letters and digits in short groups. */
export const looksLikeCode = (value) => /^\d{3,10}$/.test(value) || /^(?=.*\d)[A-Za-z0-9]{4,12}([- ][A-Za-z0-9]{2,12}){0,4}$/.test(value);

/**
 * Something other than what the name promises: a label on a form, a word from a settings page, a file
 * name, a placeholder such as {{password}}, a date, a page address, a key made for browsers.
 */
export function isNoSecret(value) {
  const text = value.trim();
  return (
    JUST_A_WORD.has(text.toLowerCase()) && !(text === text.toLowerCase() && ['password', 'secret', 'admin', 'token'].includes(text)) ||
    (/^\p{Lu}/u.test(text) && IN_OTHER_LANGUAGES.test(text)) ||
    (/^[^\x00-\x7F]+$/.test(text) && /^[\p{L}\p{M}\s]+$/u.test(text)) ||
    isSentence(text) ||
    /^(min|max|at least|up to)\b.* \d+( [a-z]+)*$/i.test(text) || // min 12 characters
    FOR_THE_BROWSER.test(text) ||
    /^[a-z][a-zA-Z_]*(\.[a-zA-Z_]+){1,6}$/.test(text) || // errors.password.required
    /^(\$?\{\{?[\w .-]+\}?\}|<[\w .-]+>|%\w+%|\[[\w .-]+\]|process\.env\.\w+)$/.test(text) ||
    /^(\/|\.\/|~\/|[A-Z]:\\)[\w./\\ -]+$/.test(text) && /[./]\w+\/|\.(pem|key|txt|crt)$/.test(text) ||
    /^\d{4}-\d\d-\d\d([T ][\d:.]+(Z|[+-][\d:]+)?)?$/.test(text) ||
    /^https?:\/\/[^\s@]*$/.test(text)
  );
}
