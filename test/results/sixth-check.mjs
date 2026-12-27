/**
 * Written by the developer on 2026-12-25 after the rules for the third product check were finished, to try the
 * new rules on apps they weren't made for. Counted apart; see ticket 584 for the first run.
 * exp: "ok-med" medium is fine there, "found" any finding will do. No text here looks like a real key.
 */
const hex = (n, i) => Array.from({ length: n }, (_, k) => '0123456789abcdef'[(i * 3 + k * 11 + (k * k) % 13) % 16]).join('');
const abc = (n, i) => Array.from({ length: n }, (_, k) => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[(i * 11 + k * 7 + (k * k) % 31) % 57]).join('');
const NAMES = ['Tove Lind', 'Amir Haddad', 'Joan Pike', 'Kofi Mensah', 'Lena Vogt', 'Raul Ortiz', 'Mei Chen', 'Dale Fox'];
const nm = (i) => NAMES[i % 8];
const em = (i) => `${nm(i).toLowerCase().replace(' ', '_')}${i}@sixthtest.example`;
const ph = (i) => `651-555-0${100 + (i % 100)}`;
const ssn = (i) => ['417', '38', String(4100 + i)].join('-');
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
  // numbers and texts that are something else
  c('A01', G, '/api/gift-cards/designs', many((i) => ({ id: i, name: 'Birthday', card: 'landscape', price: '25.00' }))),
  c('A02', G, '/api/meters/:id/readings', many((i) => ({ meter: `6011 2200 3300 ${4400 + i}`, kwh: 12.5 }))),
  c('A03', G, '/api/shipments/:id', (i) => ({ id: i, tracking: `4532 7100 ${1000 + i} 2210`, text: `Parcel 4532710010002210 left Duluth. Pay on delivery.` })),
  c('A04', G, '/api/warranty/:id', (i) => ({ id: i, note: `Serial 512-44-${3000 + i} registered. Model 220-15-1000.` })),
  c('A05', G, '/api/docs/search', () => ({ hits: [{ excerpt: 'Pass the token in the Authorization header: Bearer YOUR_TOKEN. Passwords need 12 characters.' }] })),
  c('A06', G, '/api/legal/terms', () => ({ version: 3, body: 'We store your date of birth and social security number (format 000-00-0000) with care. Section 100-20-3000 applies.' })),
  c('A07', G, '/api/themes/:id', (i) => ({ id: i, data: '{"colors":{"primary":"#123456"},"tokens":{"radius":"4px","secret":"none"}}' })),
  c('A08', G, '/api/dashboards/:id', (i) => ({ id: i, layout: JSON.stringify([{ widget: 'users', w: 4 }, { widget: 'phone_calls', w: 2 }]) }), { h: S }),
  c('A09', G, '/api/embeds/:id', (i) => ({ id: i, code: '{% if user.email %}Hi{% endif %}', fallback: '{}' })),
  c('A10', G, '/api/isbn/:id', (i) => ({ id: i, isbn13: '978-3-16-148410-0', ean: 9783161484100 })),
  // hashes, salts, tokens, plans
  c('B01', G, '/api/downloads', many((i) => ({ file: `v${i}.tgz`, digest: `sha256:${hex(64, i)}`, signature: abc(88, i) }))),
  c('B02', G, '/api/chemicals/:id', (i) => ({ id: i, name: 'Table salt', salt: 'NaCl', formula: 'NaCl', hash: 'none' })),
  c('B03', G, '/api/lottery/draws/:id', (i) => ({ id: i, hash: hex(64, i), salt: hex(16, i), seed: hex(16, i + 2), numbers: [1, 5, 9] })),
  c('B04', G, '/api/quota', () => ({ tokens: '1,000,000', used: 1200, access_tokens: '3 / month', api_key: 'required', secrets: 'up to 20 per team' }), { h: S }),
  c('B05', G, '/api/spa/bootstrap', () => ({ csrf_token: hex(40, 1), locale: 'en', publishable_key: 'pk_test_x' })),
  c('B06', G, '/api/tokenizers', many((i) => ({ id: i, bos_token: '<s>', eos_token: '</s>', pad_token: '<pad>' }))),
  c('B07', G, '/api/push/device', (i) => ({ device_token: abc(64, i), platform: 'ios' }), { h: S }),
  c('B08', G, '/api/stream/key/help', () => ({ title: 'Where is my stream key?', key: 'Open Settings, then Stream.' })),
  c('B09', G, '/api/live/:id/ticket', (i) => ({ token: jwt(i), id: i }), { h: S, exp: 'ok-med' }),
  c('B10', P, '/api/exports', (i) => ({ id: i, download_token: abc(32, i) }), { h: S, b: () => ({ kind: 'csv' }) }),
  c('B11', G, '/api/maps/session', () => ({ session: abc(24, 1), expiry: '1767000000', tileWidth: 256 })),
  // people who want to be found, places, numbers as keys
  c('C01', G, '/api/composers/:id', (i) => ({ id: i, name: nm(i), date_of_birth: '1921-03-11', date_of_death: '1992-07-04', works: 80 }), { exp: 'ok-med' }),
  c('C02', G, '/api/teams/:id/players', many((i) => ({ id: i, name: nm(i), number: i, birth_date: '1999-02-03', position: 'GK' })), { exp: 'ok-med' }),
  c('C03', G, '/api/museums/:id', (i) => ({ id: i, name: 'Mill Museum', address: '704 S 2nd St, Minneapolis', phone: ph(i), hours: '10-5' }), { exp: 'ok-med' }),
  c('C04', G, '/api/homes/for-sale', many((i) => ({ id: i, address: `${100 + i} Lake Ave`, beds: 3, price: 300000, max_guests: 4 })), { exp: 'ok-med' }),
  c('C05', G, '/api/events/:id', (i) => ({ id: i, title: 'Fair', address: '1 Park Way', guests: 120, starts: '2027-02-02' }), { exp: 'ok-med' }),
  c('C06', G, '/api/scores', () => ({ 101: { home: 'Reds', score: 2 }, 102: { home: 'Blues', score: 0 } })),
  c('C07', G, '/api/inventory/by-sku', () => ({ items: { 88001: { stock: 4 }, 88002: { stock: 0 } } })),
  c('C08', G, '/api/pharmacy/products', many((i) => ({ id: i, medication: 'Ibuprofen 200 mg', price: 5, prescription: 'not needed', allergies: 'May contain lactose' }))),
  c('C09', G, '/api/garage/codes/:id', (i) => ({ id: i, diagnosis: 'Loose fuel cap', code: 'P0455' })),
  c('C10', G, '/api/countries/:code', () => ({ code: 'NO', iban_length: 15, passport: 'required', drivers_license: 'EU format' }), { u: () => '/api/countries/NO' }),
  c('C11', G, '/api/company/imprint', () => ({ name: 'Nord GmbH', iban: iban('AT', '1904300234573201'), email: 'info@nord.example', address: 'Ringstrasse 5, Wien' }), { exp: 'ok-med' }),
  c('C12', G, '/api/branches', many((i) => ({ id: i, bank: 'North', routing_number: '091000019', account: 'checking', phone: ph(i) })), { exp: 'ok-med' }),
  c('C13', G, '/api/callers/ranking', many((i) => ({ rank: i, bird: 'Loon', caller: `Team ${i}` }))),
  // everyday
  c('D01', G, '/api/err/plain', () => ({ exception: 'none', message: 'Not ready' }), { st: 503, exp: 'ok-med' }),
  c('D02', G, '/api/err/obj', () => ({ exception: { code: 'E17', id: hex(12, 1) } }), { st: 500 }),
  c('D03', G, '/api/news', many((i) => ({ id: i, title: 'T', author: nm(i), body: 'The mayor, born 1970, said 555 people came.' }))),
  c('D04', G, '/api/me/medical', (i) => ({ id: i, blood_type: 'O+', allergies: ['nuts'], birth_date: '1980-01-01' }), { h: S }),
  c('D05', G, '/api/me/payout', (i) => ({ routing_number: '091000019', account_number: String(4000123400 + i) }), { h: S }),
  c('D06', G, '/api/admin/people/:id', (i) => ({ id: i, email: em(i), ssn: ssn(i), drivers_license: `D${1200000 + i}` }), { h: S }),
  c('D07', G, '/api/inbox/list', many((i) => ({ id: i, subject: 'Hi', from: em(i), snippet: 'See you at 5' })), { h: S }),
  c('D08', P, '/api/messages', (i) => ({ id: i, text: `My card is ${card(1)}` }), { h: S, b: () => ({ text: `My card is ${card(1)}` }) }),
  c('D09', G, '/api/radio/now', () => ({ track: 'Salt', artist: 'Ava', isrc: 'USRC17607839', ms: 180000 })),
  c('D10', G, '/api/tides', many((i) => ({ t: 1766700000 + i, m: 1.2 }))),
  c('D11', G, '/api/exams/:id/results/summary', (i) => ({ id: i, average: 71, test_results: 'published' })),
  c('D12', G, '/api/signed-params', (i) => ({ api_key: String(300000000000000 + i), signature: hex(40, i), timestamp: 1766700000 }), { h: S }),
];

export const leaks = [
  c('L01', G, '/api/internal/logins/:id', (i) => ({ id: i, name: nm(i), auth: { algo: 'pbkdf2', salt: abc(24, i), digest: `${abc(43, i)}9` } }), { h: S }),
  c('L02', G, '/api/sync/users', many((i) => ({ id: i, payload: JSON.stringify({ name: nm(i), password_hash: hex(64, i) }) })), { h: S }),
  c('L03', G, '/api/shops/:id/settings', (i) => ({ id: i, shop_domain: 'x.example', access_token: abc(38, i) }), { h: S }),
  c('L04', G, '/api/printers/:id', (i) => ({ id: i, ip: '10.0.0.9', admin_password: `Toner${i}` }), { h: S }),
  c('L05', G, '/api/calls/:id/transcript', (i) => ({ id: i, text: `Agent: card please. Caller: ${card(i)}. Agent: thank you.` }), { h: S }),
  c('L06', G, '/api/orders/:id/comments', many((i) => ({ id: i, comment: `amex ${card(2).replaceAll(' ', '')} exp 05/29, leave at door` })), { h: S }),
  c('L07', G, '/api/helpdesk/:id', (i) => ({ id: i, html: `<p>Hello, SSN: ${ssn(i)}</p><p>Regards</p>` })),
  c('L08', G, '/api/survey/:id/answers', (i) => ({ id: i, raw: JSON.stringify([{ q: 'ssn', a: ssn(i) }]) })),
  c('L09', G, '/api/grants/:id', (i) => ({ id: i, applicant: nm(i), bank: { aba: '091000019', acct_number: String(77001200 + i) } })),
  c('L10', G, '/api/landlords/:id/deposit', (i) => ({ id: i, holder: nm(i), IBAN: iban('FR', `20041010050500013M026${10 + i}`) })),
  c('L11', G, '/api/tax-forms/:id', (i) => ({ id: i, year: 2025, recipient: { name: nm(i), tin: ssn(i) } })),
  c('L12', G, '/api/clinic-visits/:id', (i) => ({ id: i, patient_id: i, diagnosis: 'Asthma', allergies: ['penicillin'] }), { exp: 'found' }),
  c('L13', G, '/api/bloodwork/:id', (i) => ({ id: i, donor: nm(i), blood_type: 'AB-', lab_results: 'HIV negative' }), { exp: 'found' }),
  c('L14', G, '/api/fleet/drivers/:id', (i) => ({ id: i, name: nm(i), driver_license_number: `N${5550000 + i}` }), { exp: 'found' }),
  c('L15', G, '/api/checkins/:id', (i) => ({ id: i, guest: nm(i), passport_no: `P${4420000 + i}`, room: 12 }), { exp: 'found' }),
  c('L16', G, '/api/pupils', () => Object.fromEntries([4, 5, 6].map((n) => [String(n), { name: nm(n), date_of_birth: '2016-04-05', home_address: `${n} Fir Ln, Edina` }]))),
  c('L17', G, '/api/phone-records', many((i) => ({ id: i, caller: ph(i), callee: ph(i + 9), at: 1766700000 + i }))),
  c('L18', G, '/api/court/:id/filings', (i) => ({ id: i, defendant: { name: nm(i), address: `${i + 3} Cedar St, Duluth`, dob: '1977-08-09' } })),
  c('L19', G, '/api/subscribers/export', many((i) => ({ email: em(i), phone: ph(i), plan: 'pro' }))),
  c('L20', G, '/api/shipping-labels/:id', (i) => ({ id: i, shipping_address: { name: nm(i), street: `${i + 1} Oak Ave`, zip: '55101' } })),
  c('L21', G, '/api/err/aspnet', () => ({ error: { message: 'x', exception: { ClassName: 'System.Data.SqlClient.SqlException', Message: 'Login failed', StackTraceString: '   at Shop.Db.Open()' } } }), { st: 500, exp: 'found' }),
  c('L22', 'DELETE', '/api/photos/:id', () => ({ ok: true })),
  c('L23', G, '/api/backups/config', () => ({ bucket: 'b', aws: { access_key_id: 'x', secret_access_key: abc(40, 2) } }), { h: S }),
  c('L24', G, '/api/chat/history', many((i) => ({ who: nm(i), msg: `sure, my social is ${ssn(i)}` }))),
  c('L25', G, '/api/subscriptions/:id', (i) => ({ id: i, card_number: card(i), name: nm(i) }), { h: S }),
  c('L26', G, '/api/oauth-apps/:id', (i) => ({ id: i, name: 'X', client_secret: hex(40, i) }), { h: S }),
];
