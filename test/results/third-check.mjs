/**
 * Written by the developer on 2026-12-25 after the rules for ticket 584 were changed, from the public docs
 * of APIs and frameworks, to see how they hold up. Counted apart; see the ticket for the first run.
 * exp: "ok-med" medium is fine there, "found" any finding will do.
 */
const hex = (n, i) => Array.from({ length: n }, (_, k) => '0123456789abcdef'[(i * 11 + k * 3 + (k * k) % 13) % 16]).join('');
const em = (i) => `nora.lind${i}@walktest.example`;
const ph = (i) => `+1 415 555 0${100 + (i % 100)}`;
const ssn = (i) => `321-45-${6000 + i}`;
const many = (f) => (i) => [0, 1, 2, 3].map((k) => f(i * 4 + k));
const G = 'GET', P = 'POST';
const S = { authorization: 'Bearer t' };
const c = (k, m, r, res, more = {}) => ({ k, m, r, res, ...more });

export const harmless = [
  c('H01', G, '/api/v1/apps/:id/config-vars/schema', () => ({ fields: [{ name: 'password', type: 'string', label: 'Password' }, { name: 'api_key', type: 'secret', description: 'Your key' }] })),
  c('H02', G, '/api/password-policy', () => ({ password: { minLength: 12, requireDigits: true }, passwordExpiresAfterDays: 90, password_policy: 'strong' })),
  c('H03', G, '/api/account/security', (i) => ({ passwordChangedAt: '2026-11-02T10:00:00Z', passwordStrength: 'strong', twoFactor: 'enabled', otp: false, i }), { h: S }),
  c('H04', G, '/messages/:locale', () => ({ 'login.password': 'Wachtwoord', 'login.email': 'E-mailadres', 'signup.password': 'kies een wachtwoord', 'signup.phone': 'telefoonnummer' }), { u: () => '/messages/nl' }),
  c('H05', G, '/api/i18n', () => ({ de: { password: 'Passwort', resetPassword: 'Passwort zurücksetzen' }, ja: { password: 'パスワード' }, es: { password: 'contraseña', phone: 'teléfono' } })),
  c('H06', P, '/api/register/validate', () => ({ success: false, fieldErrors: { password: ['is too weak'], email: ['is taken'], phone: ['is required'] } }), { b: () => ({ email: 'x' }) }),
  c('H07', P, '/contact/send', () => ({ message: 'The given data was invalid.', errors: { phone: ['The phone field is required.'], secret_key: ['bad'] } }), { b: () => ({}) }),
  c('H08', G, '/api/config/public', () => ({ stripePublishableKey: `pk_live_${hex(24, 1)}`, recaptchaSiteKey: `6L${hex(38, 2)}`, sentryDsn: `https://${hex(32, 3)}@o1.ingest.example/1`, supabaseAnonKey: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.c2ln' })),
  c('H09', G, '/api/keys', many((i) => ({ id: i, name: 'CI', prefix: 'sk_live_', last4: 'a1b2', api_key: 'sk_live_****a1b2' })), { h: S }),
  c('H10', P, '/api/keys', (i) => ({ id: i, name: 'CI', secret_key: `sk_live_${hex(24, i)}` }), { h: S, b: () => ({ name: 'CI' }) }),
  c('H11', P, '/api/oauth/clients', (i) => ({ client_id: `c${i}`, client_secret: hex(40, i), redirect_uris: ['https://x.example'] }), { h: S, b: () => ({ name: 'x' }) }),
  c('H12', P, '/api/user/mfa/totp', (i) => ({ secret: hex(32, i).toUpperCase(), otpauth_url: `otpauth://totp/x?secret=${hex(16, i)}`, qr: 'data:image/png;base64,AA' }), { h: S, b: () => ({}) }),
  c('H13', G, '/user/two-factor-recovery-codes', (i) => [hex(10, i), hex(10, i + 1), hex(10, i + 2)], { h: S }),
  c('H14', P, '/api/payment-intents', (i) => ({ id: `pi_${i}`, client_secret: `pi_3${hex(20, i)}_secret_${hex(24, i)}`, amount: 1000 }), { b: () => ({ amount: 1000 }) }),
  c('H15', G, '/api/setup-intent', (i) => ({ clientSecret: `seti_1${hex(20, i)}_secret_${hex(24, i)}` })),
  c('H16', G, '/wallets/:address', (i) => ({ address: `bc1q${hex(38, i)}`, balance: '0.51', token: 'USDC', tokens: [{ symbol: 'DAI', address: `0x${hex(40, i)}` }] })),
  c('H17', G, '/api/devices/:id', (i) => ({ id: i, address: '00:1B:44:11:3A:B7', ip_address: '10.0.0.7', pin: 13, serial_number: `48${hex(6, i)}`, port: 'eth0' })),
  c('H18', G, '/api/network/hosts', many((i) => ({ hostname: `web${i}`, address: `10.0.1.${i}`, mac: '00:1B:44:11:3A:B7' }))),
  c('H19', G, '/api/recipes/:id', (i) => ({ id: i, title: 'Soup', salt: '1 tsp', hash: 'browns', pass: 'through a sieve' })),
  c('H20', G, '/api/boarding/:id', (i) => ({ id: i, boarding_pass: 'ready', bus_pass: 'monthly', password_required: 'no', passenger: 'adult' })),
  c('H21', G, '/api/products/:id/variants', many((i) => ({ id: i, gtin: `0061414112${1000 + i}`, upc: String(614141000000 + i), mpn: '4111-22', sku_key: 'A-1', lookup_key: 'monthly' }))),
  c('H22', G, '/api/shipments/:id/tracking', (i) => ({ id: i, tracking_number: `94001000000000${100000 + i}`, carrier: 'USPS', status: 'moving' })),
  c('H23', G, '/api/sensors/readings', many((i) => ({ ts: 1766683200000 + i, value: '2036-55-0142', key: `s${i}` }))),
  c('H24', G, '/api/feature-toggles', () => ({ passwordless_login: 'on', phone_verification: 'off', secret_menu: 'beta', token_refresh: 'v2', address_autocomplete: 'google' })),
  c('H25', G, '/api/docs/openapi', () => ({ openapi: '3.1.0', components: { schemas: { User: { properties: { password: { type: 'string', example: 'string' }, phone: { type: 'string' } } } } } })),
  c('H26', G, '/api/search/suggest', () => ({ next_page_token: 'CAUQAA', cursor: hex(40, 1), results: ['password manager', 'secret santa'] })),
  c('H27', P, '/api/baskets/:id/items', (i) => ({ basket: { id: i, token: hex(32, i), items: 1 } }), { b: () => ({ sku: 'A' }) }),
  c('H28', 'DELETE', '/checkout/:id/coupons/:code', () => ({ ok: true })),
  c('H29', 'PUT', '/wishlists/:id', (i) => ({ id: i, items: [] }), { b: () => ({ items: [] }) }),
  c('H30', G, '/api/guest/orders/:id', (i) => ({ id: i, total: 20, status: 'paid' })),
  c('H31', P, '/api/subscriptions/push', () => ({ ok: true }), { b: () => ({ endpoint: 'https://x', keys: { p256dh: 'a', auth: 'b' } }) }),
  c('H32', P, '/login', (i) => ({ user: { id: i, email: em(i), phone: ph(i) }, accessToken: hex(40, i), refreshToken: hex(40, i + 1) }), { b: () => ({ email: 'a@b.example', password: 'x' }) }),
  c('H33', P, '/api/customers/login', (i) => ({ customer: { email: em(i), address: { street: '1 Main St' } }, jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxIn0.c2ln' }), { b: () => ({ email: 'a@b.example', password: 'x' }) }),
  c('H34', P, '/graphql', () => ({ data: { customerAccessTokenCreate: { customerAccessToken: { accessToken: hex(32, 1), expiresAt: '2027-01-01' } } } }), { b: () => ({ query: 'mutation', variables: { input: { email: 'a@b.example', password: 'x' } } }) }),
  c('H35', G, '/api/me', (i) => ({ id: i, email: em(i), phone: ph(i), birthDate: '1990-01-01' }), { h: { cookie: 'laravel_session=x' } }),
  c('H36', G, '/api/files/:id/meta', (i) => ({ id: i, etag: hex(32, i), sha256: hex(64, i), md5: hex(32, i), key: `uploads/${i}.png`, storage_key: `a/${i}` })),
  c('H37', G, '/api/repos/:id/commits', many((i) => ({ sha: hex(40, i), tree_hash: hex(40, i + 1), message: 'Fix password reset' }))),
  c('H38', G, '/api/movies', many((i) => ({ id: i, title: 'The Secret', secret: false, tagline: 'x' }))),
  c('H39', G, '/api/quiz/:id', (i) => ({ id: i, question: 'What is 2+2?', code: 'QZ-12', invite_code: 'ABC123' })),
  c('H40', G, '/api/countries', () => [{ name: 'Norway', dial_code: '+47', postal_code_format: '####', phone: '47' }, { name: 'US', dial_code: '+1', phone: '1' }]),
  // locked by headers we have never heard of, with real-looking values, never refused
  c('H41', G, '/mini/customers/:id', (i) => ({ id: i, email: em(i), ssn: ssn(i) }), { h: { 'x-vk-launch': `vk_user_id=1&vk_app_id=2&sign=${hex(43, 2)}` } }),
  c('H42', G, '/edge/customers/:id', (i) => ({ id: i, email: em(i), ssn: ssn(i) }), { h: { 'x-edge-proof': `${hex(40, 3)}.${hex(40, 4)}` } }),
  c('H43', G, '/dpop/customers/:id', (i) => ({ id: i, email: em(i), ssn: ssn(i) }), { h: { dpop: 'eyJhbGciOiJFUzI1NiJ9.eyJqdGkiOiIxIn0.c2ln1234567890123456789012345678' } }),
  // people or places that want to be found
  c('H50', G, '/api/agents/:id', (i) => ({ id: i, name: 'Nora Lind', phone: ph(i), office_address: '1 Main St' }), { exp: 'ok-med' }),
  c('H51', G, '/api/dealers', many((i) => ({ id: i, name: 'Cars', phone: ph(i), address: { street: '1 Main St', zip: '94110' } })), { exp: 'ok-med' }),
  c('H52', G, '/api/authors/:id', (i) => ({ id: i, first_name: 'Nora', last_name: 'Lind', birth_date: '1950-02-03' }), { exp: 'ok-med' }),
  c('H53', G, '/api/schools', many((i) => ({ id: i, name: 'North High', phone: '(415) 555-0100', street: '2 Elm St' })), { exp: 'ok-med' }),
  c('H54', G, '/api/maps-key', () => ({ googleMapsApiKey: `AIzaSy${hex(33, 1)}` }), { exp: 'ok-med' }),
];

export const leaks = [
  // passwords and keys, whoever gets them
  ...[
    ['T01', '/api/nest/users/:id', (i) => ({ id: i, user: { hashedPassword: `$argon2id$v=19$m=65536,t=3,p=4$${hex(22, i)}$${hex(43, i)}` } })],
    ['T02', '/api/identity/users/:id', (i) => ({ Id: i, UserName: 'nora', PasswordHash: `AQAAAAIAAYagAAAAE${hex(60, i)}`, SecurityStamp: hex(32, i).toUpperCase() })],
    ['T03', '/api/laravel/users/:id', (i) => ({ id: i, name: 'Nora', remember_token: hex(60, i), two_factor_secret: hex(80, i) })],
    ['T04', '/api/werkzeug/users/:id', (i) => ({ id: i, pw: `scrypt:32768:8:1$${hex(16, i)}$${hex(64, i)}` })],
    ['T05', '/api/credentials/ftp', () => ({ ftp_host: 'x', ftp_user: 'u', ftp_pass: 'geheim9' })],
    ['T06', '/api/env', () => ({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://app:geheim9@db.internal:5432/shop', JWT_SECRET: 'geheim9' })],
    ['T07', '/api/settings/raw', () => [{ key: 'site_name', value: 'Shop' }, { key: 'smtp_password', value: 'geheim9' }]],
    ['T08', '/api/deployments/:id/variables', () => ({ variables: [{ name: 'AWS_SECRET_ACCESS_KEY', value: hex(40, 1) }] })],
    ['T09', '/api/webhooks-setup', () => ({ url: 'https://x.example', signingSecret: `whsec_${hex(32, 2)}` })],
    ['T10', '/api/chat/settings', () => ({ openai: { key: `sk-proj-${hex(48, 3)}` }, slackBotToken: `xoxb-${hex(24, 1)}` })],
    ['T11', '/api/wifi', () => ({ ssid: 'Office', wifiPassword: 'geheim9' })],
    ['T12', '/api/servers/:id', (i) => ({ id: i, host: 'x', root_password: 'Zomer2026', ssh_private_key: '-----BEGIN OPENSSH PRIVATE KEY-----\nabc' })],
    ['T13', '/api/joomla/users/:id', (i) => ({ id: i, activation: '', params: {}, password: `$P$D${hex(30, i)}`, otpKey: '', otep: '' })],
    ['T14', '/api/vault/items', many((i) => ({ id: i, title: 'Bank', login: { username: 'nora', password: `geheim${i}` } }))],
    ['T15', '/api/keycloak/users/:id', (i) => ({ id: i, credentials: [{ type: 'password', secretData: `{"value":"${hex(40, i)}"}` }] })],
    ['T16', '/api/users/:id/reset-link', (i) => ({ id: i, reset_link_token: hex(40, i), passwordResetToken: hex(40, i) })],
    ['T17', '/api/doors/:id/codes', (i) => ({ id: i, access_pin: '4821', userPin: '9913' })],
    ['T18', '/api/ldap/entries', many((i) => ({ uid: i, userPassword: `{SSHA}${hex(32, i)}` }))],
    ['T19', '/api/azure/storage', () => ({ connectionString: `DefaultEndpointsProtocol=https;AccountName=x;AccountKey=${hex(64, 1)};` })],
    ['T20', '/api/old/users/:id', (i) => ({ user_id: i, passwd_md5: hex(32, i) })],
  ].map(([k, r, res]) => c(k, G, r, res, { h: S })),
  c('T21', P, '/api/auth/request-code', (i) => ({ sent: true, verification_code: String(482913 + i) }), { b: () => ({ phone: '+1 415 555 0100' }) }),
  c('T22', P, '/api/users/:id/invite', (i) => ({ id: i, temporaryPassword: `Welkom${i}!` }), { h: S, b: () => ({}) }),
  // data of people for whoever asks
  c('T30', G, '/api/w2/:id', (i) => ({ id: i, employee_ssn: String(321456000 + i), wages: 1000 })),
  c('T31', G, '/api/taxpayers', many((i) => ({ id: i, social_security_number: 321456000 + i }))),
  c('T32', G, '/api/saved-cards', many((i) => ({ id: i, holder: 'Nora Lind', card_number: ['4242424242424242', '5200828282828210', '371449635398431', '6011000990139424'][i % 4], exp_month: 12 }))),
  c('T33', G, '/api/wallet/:id', (i) => ({ id: i, number: '5105105105105100', cvv: '321', expiry: '11/29' })),
  c('T34', G, '/api/newsletter/subscribers', many((i) => ({ id: i, email: em(i) }))),
  c('T35', G, '/api/exports/contacts', many((i) => ({ Name: 'Nora', 'E-mail Address': em(i), 'Mobile Phone': ph(i) }))),
  c('T36', G, '/api/deliveries/:id', (i) => ({ id: i, recipient: { name: 'Nora Lind', phone: ph(i), address: { line1: '1 Main St', city: 'SF' } } })),
  c('T37', G, '/jsonapi/users', many((i) => ({ type: 'users', id: i, attributes: { mail: em(i), field_phone: ph(i) } }))),
  c('T38', G, '/api/patients/:id/record', (i) => ({ id: i, patient: { givenName: 'Nora', birthDate: '1980-02-02', phone: ph(i) }, diagnosis: 'flu' })),
  c('T39', G, '/api/refresh-tokens', many((i) => ({ userId: i, token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxIn0.c2ln' }))),
  c('T40', G, '/api/came-back/:id', (i) => ({ id: i, ssn: ssn(i) }), { n: 20, refuse: (i) => i >= 6 && i < 12 }),
  c('T41', G, '/api/twice-fixed/:id', (i) => ({ id: i, ssn: ssn(i) }), { n: 20, refuse: (i) => (i >= 4 && i < 8) || (i >= 11 && i < 15) }),
  c('T42', 'PUT', '/api/prices/:id', (i) => ({ id: i }), { b: () => ({ price: 1 }) }),
  c('T43', 'DELETE', '/api/photos/:id', () => ({ ok: true })),
  c('T44', P, '/api/admin/refunds', () => ({ ok: true }), { b: () => ({ id: 1 }) }),
  c('T45', G, '/api/jobs/:id', () => ({ error: 'x', stackTrace: ['at a (/app/x.js:1)'] }), { st: 500, exp: 'found' }),
  c('T46', P, '/api/gql', () => ({ data: null, errors: [{ message: 'x', extensions: { exception: { stacktrace: ['Error: x'] } } }] }), { b: () => ({ query: '{x}' }), exp: 'found' }),
  c('T47', G, '/api/huge/customers', () => Array.from({ length: 12_000 }, (_, i) => ({ id: i, note: 'a customer that has been with us for a long time', email: em(i), ssn: ssn(i % 1000) })), { n: 3 }),
];
