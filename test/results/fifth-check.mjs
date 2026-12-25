/**
 * Written by the developer on 2026-12-25 before any change for the third product check of ticket 584, and
 * without looking at the cases of that check. Counted apart; see the ticket for the first run.
 * exp: "ok-med" medium is fine there, "found" any finding will do. Values are put together from parts, so
 * that no text in this file looks like a real key.
 */
const hex = (n, i) => Array.from({ length: n }, (_, k) => '0123456789abcdef'[(i * 5 + k * 3 + (k * k) % 13) % 16]).join('');
const abc = (n, i) => Array.from({ length: n }, (_, k) => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[(i * 11 + k * 7 + (k * k) % 31) % 57]).join('');
const NAMES = ['Tove Lind', 'Amir Haddad', 'Joan Pike', 'Kofi Mensah', 'Lena Vogt', 'Raul Ortiz', 'Mei Chen', 'Dale Fox'];
const nm = (i) => NAMES[i % 8];
const em = (i) => `${nm(i).toLowerCase().replace(' ', '_')}${i}@fifthtest.example`;
const ph = (i) => `651-555-0${100 + (i % 100)}`;
const ssn = (i) => ['531', '72', String(4100 + i)].join('-');
const card = (i) => ['4111 1111 1111 1111', '5105 1051 0510 5100', '3714 496353 98431', '6011 1111 1111 1117'][i % 4];
const jwt = (i) => ['eyJhbGciOiJIUzI1NiJ9', abc(30, i), abc(43, i + 3)].join('.');
const uuid = (i) => [hex(8, i), hex(4, i), `4${hex(3, i)}`, `a${hex(3, i)}`, hex(12, i)].join('-');
/** With the right check digits. */
const iban = (country, account) => {
  const digits = `${account}${country}00`.replace(/[A-Z]/g, (l) => String(l.charCodeAt(0) - 55));
  return `${country}${String(98n - (BigInt(digits) % 97n)).padStart(2, '0')}${account}`;
};
const many = (f) => (i) => [0, 1, 2].map((k) => f(i * 3 + k));
const G = 'GET', P = 'POST';
const S = { authorization: 'Bearer t' };
const c = (k, m, r, res, more = {}) => ({ k, m, r, res, ...more });

export const harmless = [
  // near a stored password, a token or a key
  c('A01', G, '/api/fair-play/rounds/:id', (i) => ({ round: i, serverSeedHash: hex(64, i), clientSeed: 'lucky', nonce: i })),
  c('A02', G, '/api/recipes/:id', (i) => ({ id: i, title: 'Hash browns', hash: 'browns', salt: '1 tsp', steps: ['Grate', 'Fry'] })),
  c('A03', G, '/api/blocks/:height', (i) => ({ height: i, hash: hex(64, i), previousHash: hex(64, i + 1), nonce: 991, miner: 'x' })),
  c('A04', G, '/api/files/:id/meta', (i) => ({ id: i, name: 'a.zip', size: 10, hash: hex(64, i), algorithm: 'sha256' })),
  c('A05', G, '/api/ai/models', many((i) => ({ id: `m${i}`, context_tokens: '128000', max_output_tokens: '4096', token_price: '0.002' }))),
  c('A06', G, '/api/plans/compare', many((i) => ({ plan: `P${i}`, access_tokens: 'up to 5', secret_keys: '2 per project', webhooks: 'yes', sso: 'Enterprise only' }))),
  c('A07', G, '/api/design-tokens', many((i) => ({ token: `color.primary.${i}`, value: '#aabbcc' }))),
  c('A08', G, '/api/limits', () => ({ api_keys: 'unlimited', refresh_token: '30 days', personal_access_tokens: '10', password: 'min 12 characters' }), { h: S }),
  c('A09', G, '/api/video/ice', (i) => ({ iceServers: [{ urls: 'stun:stun.x.example' }, { urls: 'turn:turn.x.example', username: `${1766700000 + i}:x`, credential: `${abc(27, i)}=` }] }), { h: S, exp: 'ok-med' }),
  c('A10', G, '/api/turn', (i) => ({ username: `${1766700000 + i}:x`, password: `${abc(27, i)}=`, ttl: 86400, uris: ['turn:x.example:3478'] }), { h: S, exp: 'ok-med' }),
  c('A11', G, '/api/uploads/credentials', (i) => ({ username: `up-${i}`, password: abc(20, i), expiresAt: '2026-12-25T23:00:00Z', host: 'sftp.x.example' }), { h: S, exp: 'ok-med' }),
  c('A12', P, '/api/bank-link/session', (i) => ({ link_token: `link-sandbox-${uuid(i)}`, expiration: '2026-12-25T20:00:00Z', request_id: hex(15, i) }), { h: S, b: () => ({ user: 'me' }) }),
  c('A13', P, '/api/rooms/:id/join', (i) => ({ room: i, token: jwt(i), url: 'wss://x.example' }), { h: S, b: () => ({ mic: true }), exp: 'ok-med' }),
  c('A14', G, '/api/session', (i) => ({ user: { id: i, name: nm(i) }, accessToken: jwt(i), expires: '2027-01-01' }), { h: S, exp: 'ok-med' }),
  c('A15', G, '/api/wifi/plans', () => ({ plans: [{ name: 'Guest', passcode: 'none', price: '0' }, { name: 'Pro', passcode: 'required', price: '9' }] })),
  c('A16', G, '/api/feature-flags', () => ({ hash_passwords: true, tokens_v2: 'on', secret_scanning: 'off', key_rotation: 'weekly' })),
  c('A17', P, '/api/payments/intent', (i) => ({ id: `pi_${abc(24, i)}`, client_secret: ['pi', abc(24, i), 'secret', abc(25, i)].join('_'), status: 'requires_payment_method' }), { b: () => ({ amount: 100 }) }),
  c('A18', G, '/api/pages/:slug/integrity', (i) => ({ page: 'home', salt: hex(8, i), etag: hex(32, i) }), { u: () => '/api/pages/home/integrity' }),
  // long texts and JSON in a text
  c('B01', G, '/api/blog/:id', (i) => ({ id: i, title: 'Shipping', html: '<p>Your tracking number has 22 digits, such as 9400 1000 0000 0000 0000 00. Call 1-800-555-0199.</p>' })),
  c('B02', G, '/api/help/:id', (i) => ({ id: i, text: 'Write your social security number as 123-45-6789, with dashes. We never ask for it by email.' })),
  c('B03', G, '/api/orders/:id/timeline', (i) => ({ events: [{ text: `Order 4539-2210-${3000 + i} was packed and left the warehouse on 2026-12-20.` }] })),
  c('B04', G, '/api/preferences', () => ({ settings: '{"theme":"dark","password_hint":"none","email_updates":true,"tokens":"10"}' })),
  c('B05', G, '/api/widgets/:id', (i) => ({ id: i, config: JSON.stringify({ title: 'Hours', fields: [{ name: 'email', label: 'Email' }, { name: 'password', label: 'Password' }] }) })),
  c('B06', G, '/api/changelog', () => ({ body: 'Fixed: the password field was cut off. Card numbers now accept 16 digits (1234 5678 9012 3456).' })),
  c('B07', G, '/api/parts/:id', (i) => ({ id: i, description: `Fits models 100-20-${3000 + i}A and 555-01-${2000 + i}B. Part no 4000123412341234.` })),
  c('B08', G, '/api/geo/:id', (i) => ({ id: i, geojson: '{"type":"Polygon","coordinates":[[[-93.2650108,44.9777530],[-93.1650108,44.8777530]]]}' })),
  // near bank accounts, documents and health
  c('C01', G, '/api/packages', many((i) => ({ name: `lib${i}`, license: 'MIT', licenses: ['MIT'], account: 'x' }))),
  c('C02', G, '/api/dmv/license-classes', () => [{ class: 'D', title: "Driver's license", fee: 25 }, { class: 'M', title: 'Motorcycle', fee: 30 }]),
  c('C03', G, '/api/donate', () => ({ name: 'Red Barn Charity', iban: iban('DE', '370400440532013000'), bic: 'COBADEFFXXX' }), { exp: 'ok-med' }),
  c('C04', G, '/api/references/:id', (i) => ({ id: i, code: `DE${10 + i}ABCD0000123456789${i}`, batch: 'FR7612345' })),
  c('C05', G, '/api/health-topics/:slug', () => ({ slug: 'flu', title: 'Flu', symptoms: ['fever'], treatment: 'Rest', article: 'Most people get better in a week.' }), { u: () => '/api/health-topics/flu' }),
  c('C06', G, '/api/labs', many((i) => ({ id: i, name: 'North Lab', city: 'Duluth', hours: '8-5', results_in_days: 2 })), {}),
  c('C07', G, '/api/routing/shortest', () => ({ routing: 'fast', account: 'demo', route: [{ from: 'A', to: 'B' }], number: 121000248 })),
  c('C08', G, '/api/banks', many((i) => ({ name: `Bank ${i}`, routing_number: '121000248', city: 'Fargo' }))),
  c('C09', G, '/api/software-licenses/:id', (i) => ({ id: i, license_number: `SW-${1000 + i}`, seats: 5, product: 'Editor' }), { h: S }),
  c('C10', G, '/api/passport-photos/sizes', () => [{ country: 'US', passport: '2x2 in' }, { country: 'DE', passport: '35x45 mm' }]),
  c('C11', G, '/api/games/:id/patients', (i) => ({ game: 'Hospital Tycoon', level: i, beds: 20, queue: 4 })),
  // errors that show nothing
  c('D01', G, '/api/err/a', () => ({ type: 'about:blank', title: 'Bad Request', status: 400, traceId: `00-${hex(32, 1)}-01` }), { st: 400 }),
  c('D02', G, '/api/err/b', () => ({ error: { code: 'E_LIMIT', exception: null, details: 'Too many items' } }), { st: 422 }),
  c('D03', G, '/api/err/c', () => ({ exception: { code: 17, retry: true }, message: 'Try again' }), { st: 503 }),
  c('D04', G, '/api/err/d', () => ({ title: 'Validation failed', details: [{ field: 'phone', message: 'Phone is required' }] }), { st: 422 }),
  // ordinary public pages and other everyday answers
  c('E01', G, '/api/salons/:id', (i) => ({ id: i, name: 'Cut & Co', phone: ph(i), email: 'info@cutco.example', address: '5 Pine St' }), { exp: 'ok-med' }),
  c('E02', G, '/api/podcasts/:id', (i) => ({ id: i, title: 'Night Shift', hosts: ['Tove', 'Amir'], feed: 'https://x.example/rss', guid: uuid(i) })),
  c('E03', G, '/api/bus-stops', many((i) => ({ id: i, code: String(50000 + i), lat: 44.9, lon: -93.1, street: 'Oak' })), { exp: 'ok-med' }),
  c('E04', G, '/api/sports/fixtures', many((i) => ({ id: i, home: 'Reds', away: 'Blues', kickoff: 1766700000 + i, venue: { name: 'Park', capacity: 5000 } }))),
  c('E05', G, '/api/jobs', many((i) => ({ id: i, title: 'Welder', company: 'Steel Co', salary_min: 40000, salary_max: 52000, apply: 'https://x.example/a' }))),
  c('E06', G, '/api/movies/:id/cast', many((i) => ({ id: i, actor: nm(i), character: 'Doctor', billing: i })), {}),
  c('E07', G, '/api/quiz/:id', (i) => ({ id: i, question: 'Which year?', options: ['1066', '1492'], secret_level: false })),
  c('E08', G, '/api/currency/list', () => [{ code: 'USD', number: '840' }, { code: 'EUR', number: '978' }]),
  c('E09', G, '/api/polls/:id/results', (i) => ({ id: i, results: { yes: 10, no: 4 }, voters: 14 })),
  c('E10', P, '/api/estimate', (i) => ({ total: 120 + i, currency: 'USD', reference: `Q-${i}` }), { b: () => ({ rooms: 2 }) }),
  c('E11', P, '/api/signup', (i) => ({ id: i, email: em(i), token: jwt(i) }), { b: (i) => ({ email: em(i), password: 'x' }) }),
  c('E12', P, '/api/reviews', (i) => ({ id: i, stars: 5, author: nm(i) }), { b: () => ({ stars: 5, text: 'good' }) }),
  c('E13', G, '/api/me', (i) => ({ id: i, name: nm(i), email: em(i), phone: ph(i), address: { street: '1 Elm St', zip: '55101' } }), { h: S }),
  c('E14', G, '/api/me/bank-account', (i) => ({ id: i, iban: iban('NL', `ABNA0417${164300 + i}`), holder: nm(i) }), { h: S }),
  c('E15', G, '/api/patients/:id', (i) => ({ id: i, name: nm(i), diagnosis: 'J45.909', lab_result: 'positive' }), { h: S }),
  c('E16', G, '/api/devices', many((i) => ({ id: uuid(i), serial: `4539${100000000000 + i}`, imei: `35693803564${3800 + i}`, firmware: '1.2.0' })), {}),
  c('E17', G, '/api/seats/:flight', () => ({ flight: 'NW12', seats: { '12A': 'free', '12B': 'taken', '12C': 'free' } }), { u: () => '/api/seats/NW12' }),
  c('E18', G, '/api/stats/by-year', () => ({ 2023: { sales: 10, visitors: 100 }, 2024: { sales: 12, visitors: 90 }, 2025: { sales: 14, visitors: 80 } })),
  c('E19', G, '/api/faq', many((i) => ({ q: `Question ${i}?`, a: 'Email us at help@x.example or call (800) 555-0100, extension 4.' })), {}),
  c('E20', G, '/api/translations/de', () => ({ iban: 'IBAN', passport: 'Reisepass', diagnosis: 'Diagnose', ssn: 'SSN', driver_license: 'Führerschein', salt: 'Salz', hash: 'Prüfsumme' })),
  c('E21', G, '/api/schema/customer', () => ({ properties: { iban: { type: 'string' }, passport_number: { type: 'string' }, hash: { type: 'string' }, salt: { type: 'string' } } })),
];

export const leaks = [
  // passwords, keys, tokens: also for someone who is signed in
  c('L01', G, '/api/admin/accounts/:id', (i) => ({ id: i, login: nm(i), hash: hex(128, i), salt: hex(32, i) }), { h: S }),
  c('L02', G, '/api/legacy/users', many((i) => ({ uid: i, credentials: { salt: `${abc(22, i)}==`, hash: `${abc(43, i)}=`, iterations: 10000 } })), { h: S }),
  c('L03', G, '/api/members/:id/raw', (i) => ({ _id: hex(24, i), email: em(i), salt: abc(16, i), hash: hex(64, i), __v: 0 }), { h: S }),
  c('L04', G, '/api/channels/sms', () => ({ provider: 'x', accountSid: `AC${hex(32, 3)}`, authToken: hex(32, 4), from: '+16515550100' }), { h: S }),
  c('L05', G, '/api/connectors/:id', (i) => ({ id: i, type: 'crm', instance_url: 'https://x.example', client_id: abc(20, i), access_token: abc(60, i) }), { h: S, exp: 'found' }),
  c('L06', G, '/api/webhook-logs/:id', (i) => ({ id: i, status: 200, request_body: JSON.stringify({ user: nm(i), password: `Winter${i}!x` }) }), { h: S }),
  c('L07', G, '/api/audit/:id', (i) => ({ id: i, action: 'update', diff: JSON.stringify({ before: { api_secret: hex(40, i) }, after: { api_secret: hex(40, i + 1) } }) }), { h: S }),
  c('L08', G, '/api/ftp-sites', many((i) => ({ host: 'ftp.x.example', username: 'deploy', password: `Sommer${i}#q`, port: 21 })), { h: S }),
  c('L09', G, '/api/queue/jobs/:id', (i) => ({ id: i, state: 'done', payload: JSON.stringify({ to: em(i), smtp: { user: 'mailer', pass: `Regen${i}!t` } }) }), { h: S }),
  c('L10', G, '/api/devices/:id/config', (i) => ({ id: i, mqtt: { broker: 'x', username: `dev${i}`, password: abc(18, i) } }), { h: S }),
  // cards and social security numbers
  c('L11', G, '/api/support/conversations/:id', (i) => ({ id: i, messages: [{ from: 'visitor', text: `Hi, please charge ${card(i)}, it expires 04/28. Thanks!` }] }), { h: S }),
  c('L12', G, '/api/tickets/:id', (i) => ({ id: i, subject: 'Refund', description: `My number is ${ssn(i)} and I was born in Ohio, can you check my file?` })),
  c('L13', G, '/api/notes', many((i) => ({ id: i, note: `Caller read card ${card(i).replaceAll(' ', '-')} over the phone.` }))),
  c('L14', G, '/api/form-entries/:id', (i) => ({ id: i, answers: JSON.stringify({ full_name: nm(i), ssn: ssn(i), phone: ph(i) }) })),
  c('L15', G, '/api/bookings/:id/payment', (i) => ({ id: i, ccnum: card(i), ccexp: '04/28', name: nm(i) })),
  c('L16', G, '/api/transcripts/:id', (i) => ({ id: i, segments: many((k) => ({ speaker: k % 2 ? 'agent' : 'caller', text: k % 2 ? 'Go ahead.' : `Sure, it is ${ssn(k)}.` }))(i) })),
  c('L17', G, '/api/exports/:id', (i) => ({ id: i, rows: { [String(100 + i)]: { name: nm(i), ssn: ssn(i) }, [String(200 + i)]: { name: nm(i + 1), ssn: ssn(i + 1) } } })),
  c('L18', P, '/api/logs/search', many((i) => ({ at: '2026-12-25', line: `POST /pay {"card":"${card(i).replaceAll(' ', '')}","amount":20}` })), { h: S, b: () => ({ q: 'pay' }) }),
  // bank accounts, documents, health
  c('L20', G, '/api/suppliers/:id/payouts', (i) => ({ id: i, beneficiary: nm(i), iban: iban('GB', `WEST123456987654${10 + i}`), amount: 90 })),
  c('L21', G, '/api/sepa/mandates', many((i) => ({ id: i, debtorName: nm(i), debtorAccount: iban('DE', `3704004405320130${10 + i}`).replace(/(.{4})/g, '$1 ').trim() }))),
  c('L22', G, '/api/payroll/direct-deposit/:id', (i) => ({ id: i, employee: nm(i), routing_number: '121000248', account_number: String(8800123400 + i), type: 'checking' })),
  c('L23', G, '/api/refunds', many((i) => ({ id: i, bank: { routingNumber: '011401533', accountNumber: String(1111222200 + i), accountHolder: nm(i) } }))),
  c('L24', G, '/api/renters/:id', (i) => ({ id: i, name: nm(i), drivers_license: `K${4120000 + i}`, state: 'MN' }), { exp: 'found' }),
  c('L25', G, '/api/visitors/:id/documents', (i) => ({ id: i, passportNumber: `X${8120000 + i}`, nationality: 'NO', fullName: nm(i) }), { exp: 'found' }),
  c('L26', G, '/api/specimens/:id', (i) => ({ id: i, patient_ref: `P${i}`, test: 'HbA1c', lab_result: '7.9 %', flag: 'H' }), { exp: 'found' }),
  c('L27', G, '/api/visits/:id', (i) => ({ id: i, patientName: nm(i), diagnosis: 'Major depression', medications: ['sertraline'] }), { exp: 'found' }),
  c('L28', G, '/api/claims/:id', (i) => ({ id: i, claimant: { name: nm(i), date_of_birth: '1971-05-06' }, bloodType: 'O+' })),
  // people
  c('L30', G, '/api/cdr', many((i) => ({ id: i, caller: `+1651555${2000 + i}`, callee: `+1612555${3000 + i}`, seconds: 40 }))),
  c('L31', G, '/api/incidents/:id/witnesses', many((i) => ({ name: nm(i), home_address: `${i + 1} Birch Rd, Duluth` }))),
  c('L32', G, '/api/matches/:id', (i) => ({ id: i, first_name: nm(i).split(' ')[0], birthdate: '1990-02-03', birthplace: 'Oslo', looking_for: 'x' })),
  c('L33', G, '/api/roster', () => Object.fromEntries([7, 17, 23].map((n) => [String(n), { name: nm(n), email: em(n), phone: ph(n) }]))),
  c('L34', G, '/api/volunteers', many((i) => ({ name: nm(i), email: em(i), phone: ph(i), shift: 'am' }))),
  c('L35', G, '/api/rsvps/:id', (i) => ({ id: i, guest_name: nm(i), guest_email: em(i), diet: 'none' })),
  c('L36', G, '/api/deliveries/:id/label', (i) => ({ id: i, recipient: nm(i), address_line1: `${i + 1} Main St`, zip: '55101', phone: ph(i) })),
  c('L37', G, '/api/newsletter/subscribers', many((i) => ({ email: em(i), joined: '2026-01-02' }))),
  c('L38', G, '/api/inbox/:id', (i) => ({ id: i, raw: JSON.stringify({ from: em(i), phone: ph(i), body: 'call me' }) }), { exp: 'found' }),
  c('L39', G, '/api/visits/export/:id', (i) => ({ id: i, data: { visitor: { email: em(i), last_name: nm(i).split(' ')[1] } } })),
  // open changes and errors
  c('L40', 'DELETE', '/api/subscribers/:id', () => ({ removed: true })),
  c('L41', 'PUT', '/api/prices/:id', (i) => ({ id: i, price: 1 }), { b: () => ({ price: 1 }) }),
  c('L42', G, '/api/err/dotnet', () => ({ type: 'x', title: 'System.NullReferenceException', status: 500, exception: { details: 'System.NullReferenceException: Object reference not set\r\n   at Shop.Api.Orders.Get(Int32 id) in /src/Orders.cs:line 41', headers: { Accept: ['*/*'] }, path: '/x' } }), { st: 500, exp: 'found' }),
  c('L43', G, '/api/err/dotnet-old', () => ({ Message: 'An error has occurred.', ExceptionMessage: 'x', ExceptionType: 'System.Exception', StackTrace: '   at Shop.Web.Get()' }), { st: 500, exp: 'found' }),
  c('L44', G, '/api/err/text', () => ({ error: 'TypeError: x is undefined\n    at getOrder (/srv/app/orders.js:12:9)\n    at next (/srv/app/node_modules/router/index.js:3:1)' }), { st: 500, exp: 'found' }),
];
