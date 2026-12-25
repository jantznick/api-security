// Second product check, 2026-12-25. Written before reading the rules, modelled on real public APIs and framework defaults.
// exp: quiet = nothing (or low) | ok-med = up to medium is fine | found = any finding | high = must be high
const J = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxIn0.c2ln';
const hex = (n, i) => Array.from({ length: n }, (_, k) => '0123456789abcdef'[(i * 7 + k * 5 + (k * k) % 11) % 16]).join('');
const names = ['omar.finch', 'li.wei', 'ana.sosa', 'per.holm', 'zoe.katz', 'ravi.nair', 'mia.berg', 'tom.oduya', 'ida.lund', 'sam.cole'];
const em = (i) => `${names[i % 10]}${i}@walktest.example`;
const ph = (i) => `+1 612 555 0${100 + i}`;
const ssn = (i) => `219-09-${9000 + i}`;
const five = (f) => (i) => [0, 1, 2, 3, 4].map((k) => f(i * 5 + k));
const G = 'GET', P = 'POST';

export const harmless = [
  { k: 'N01', m: G, r: '/wp-json/wp/v2/posts', src: 'WordPress posts', res: five((i) => ({ id: i, date: '2026-12-25T10:00:00', guid: { rendered: `https://x.example/?p=${i}` }, slug: 'hello', title: { rendered: 'Hello' }, content: { rendered: '<p>Hi</p>', protected: false }, author: 1, featured_media: 0, comment_status: 'open' })) },
  { k: 'N02', m: G, r: '/repos/:owner/:repo', u: () => '/repos/acme/site', src: 'GitHub repository', res: (i) => ({ id: 1296269 + i, node_id: 'MDEwOlJlcG9zaXRvcnkxMjk2MjY5', full_name: 'acme/site', owner: { login: 'acme', id: 1, type: 'Organization' }, private: false, license: { key: 'mit', spdx_id: 'MIT' }, default_branch: 'main', stargazers_count: 80 }) },
  { k: 'N03', m: G, r: '/3/movie/:id', src: 'TMDB movie', res: (i) => ({ id: 550 + i, imdb_id: 'tt0137523', budget: 63000000, revenue: 100853753, runtime: 139, release_date: '1999-10-15', vote_average: 8.4, production_companies: [{ id: 508, name: 'Regency', origin_country: 'US' }] }) },
  { k: 'N04', m: G, r: '/3/person/:id', src: 'TMDB actor (public birthday)', exp: 'ok-med', res: (i) => ({ id: 287 + i, name: 'Famous Actor', birthday: `196${i % 10}-12-18`, deathday: null, place_of_birth: 'Shawnee, Oklahoma', biography: 'An actor.', known_for_department: 'Acting' }) },
  { k: 'N05', m: G, r: '/data/2.5/weather', src: 'OpenWeather', res: (i) => ({ coord: { lon: -93.26, lat: 44.98 }, dt: 1766683200 + i, sys: { sunrise: 1766670600, sunset: 1766702100, country: 'US' }, timezone: -21600, id: 5037649, name: 'Minneapolis', cod: 200 }) },
  { k: 'N06', m: G, r: '/api/v3/klines', src: 'Binance candles', res: (i) => [0, 1, 2].map((k) => [1766683200000 + (i * 3 + k) * 60000, '0.01634790', '0.80000000', '148976.11427815', 1766683259999 + (i * 3 + k) * 60000, '2434.19055334', 308]) },
  { k: 'N07', m: G, r: '/v6/latest/:base', u: () => '/v6/latest/USD', src: 'Exchange rates', res: () => ({ base_code: 'USD', rates: { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 151.2 }, time_last_update_unix: 1766620800 }) },
  { k: 'N08', m: G, r: '/search', src: 'Nominatim geocoder', exp: 'ok-med', res: five((i) => ({ place_id: 282983083 + i, osm_id: 1536602 + i, lat: '44.9772995', lon: '-93.2654692', display_name: 'City Hall, 350, South 5th Street, Minneapolis', address: { road: 'South 5th Street', house_number: '350', city: 'Minneapolis', postcode: '55415' } })) },
  { k: 'N09', m: G, r: '/api/v2/product/:code', u: (i) => `/api/v2/product/${3017620422000 + i}`, src: 'Open Food Facts', res: (i) => ({ code: String(3017620422000 + i), product: { _id: String(3017620422000 + i), product_name: 'Spread', nutriscore_grade: 'e', creator: 'bot' }, status: 1 }) },
  { k: 'N10', m: G, r: '/isbn/:isbn', u: () => '/isbn/9780140328721', src: 'Open Library', res: () => ({ isbn_13: ['9780140328721'], isbn_10: ['0140328726'], ocaid: 'fantasticmrfox00', oclc_numbers: ['1234567890'], number_of_pages: 96, title: 'Fantastic Mr. Fox' }) },
  { k: 'N11', m: G, r: '/2/tweets/:id', u: (i) => `/2/tweets/${1460323737035677698n + BigInt(i * 977)}`, src: 'X (Twitter) post', res: (i) => ({ data: { id: String(1460323737035677698n + BigInt(i * 977)), author_id: String(2244994945 + i), conversation_id: String(1460323737035677698n + BigInt(i * 31)), text: 'Hi' } }) },
  { k: 'N12', m: P, r: '/create-payment-intent', src: 'Stripe guest checkout sample', b: () => ({ items: [{ id: 'tshirt' }] }), res: (i) => ({ clientSecret: `pi_3Mt${hex(18, i)}_secret_${hex(24, i + 3)}` }) },
  { k: 'N13', m: G, r: '/config', src: 'Stripe sample config', res: () => ({ publishableKey: 'pk_test_' + hex(24, 2), currency: 'usd' }) },
  { k: 'N14', m: G, r: '/api/auth/csrf', src: 'Auth.js CSRF', res: (i) => ({ csrfToken: hex(64, i) }) },
  { k: 'N15', m: G, r: '/.well-known/jwks.json', src: 'OpenID keys', res: () => ({ keys: [{ kty: 'RSA', kid: 'abc', use: 'sig', alg: 'RS256', n: hex(300, 1), e: 'AQAB' }] }) },
  { k: 'N16', m: P, r: '/v1/accounts\\:signInWithPassword', u: () => '/v1/accounts:signInWithPassword', src: 'Firebase sign-in', b: (i) => ({ email: em(i), password: 'pw', returnSecureToken: true }), res: (i) => ({ idToken: J, email: em(i), refreshToken: hex(60, i), expiresIn: '3600', localId: hex(28, i) }) },
  { k: 'N17', m: P, r: '/auth/v1/verify', src: 'Supabase one-time code', b: (i) => ({ type: 'sms', phone: ph(i), token: '123456' }), res: (i) => ({ access_token: J, refresh_token: hex(22, i), user: { id: 'u1', phone: ph(i), email: em(i) } }) },
  { k: 'N18', m: P, r: '/api/token/refresh', src: 'Django SimpleJWT', b: () => ({ refresh: J }), res: () => ({ access: J }) },
  { k: 'N19', m: P, r: '/dj-rest-auth/registration', src: 'dj-rest-auth sign-up', b: (i) => ({ email: em(i), password1: 'x', password2: 'x' }), res: (i) => ({ key: hex(40, i) }) },
  { k: 'N20', m: P, r: '/api/auth/sign-in/email', src: 'Better Auth', b: (i) => ({ email: em(i), password: 'x' }), res: (i) => ({ redirect: false, token: hex(32, i), user: { id: 'u' + i, email: em(i), name: 'Omar', emailVerified: true } }) },
  { k: 'N21', m: P, r: '/sanctum/token', src: 'Laravel Sanctum', b: (i) => ({ email: em(i), password: 'x', device_name: 'x' }), res: (i) => ({ token: `${i}|${hex(40, i)}` }) },
  { k: 'N22', m: P, r: '/api/v2/storefront/cart', src: 'Spree guest cart', b: () => ({}), res: (i) => ({ data: { id: String(i), type: 'cart', attributes: { number: 'R10' + i, token: hex(30, i), email: null, total: '0.0', item_count: 0 } } }) },
  { k: 'N23', m: G, r: '/actuator/health', src: 'Spring Boot health', res: () => ({ status: 'UP', components: { db: { status: 'UP', details: { database: 'PostgreSQL' } }, diskSpace: { status: 'UP', details: { total: 499963174912, free: 91300069376 } } } }) },
  { k: 'N24', m: G, r: '/actuator/info', src: 'Spring Boot info', res: () => ({ build: { version: '10.4.22.1', time: '2026-12-25T10:00:00Z', number: '20261225120000' }, git: { commit: { id: '7a32050', time: 1766683200000 } } }) },
  { k: 'N25', m: G, r: '/products.json', src: 'Shopify products', res: (i) => ({ products: [0, 1, 2, 3, 4].map((k) => ({ id: 4512345678901 + (i * 5 + k) * 7919, title: 'Shirt', variants: [{ id: 44009274048691 + (i * 5 + k) * 7919, price: '19.99', barcode: String(4006381333900 + i * 5 + k), sku: 'SH-1' }] })) }) },
  { k: 'N26', m: G, r: '/api/accounts/:address/balance', u: (i) => `/api/accounts/0x${hex(40, i)}/balance`, src: 'Blockchain wallet', res: (i) => ({ address: '0x' + hex(40, i), balance: '1520000000000000000', nonce: 4 }) },
  { k: 'N27', m: G, r: '/tokens', src: 'Token list (Uniswap)', res: () => ({ name: 'Default', tokens: [{ chainId: 1, address: '0x' + hex(40, 4), symbol: 'USDC', decimals: 6 }, { chainId: 1, address: '0x' + hex(40, 5), symbol: 'DAI', decimals: 18 }] }) },
  { k: 'N28', m: G, r: '/youtube/v3/videos', src: 'YouTube list with page token', res: (i) => ({ kind: 'youtube#videoListResponse', nextPageToken: 'CAUQAA' + i, pageInfo: { totalResults: 100, resultsPerPage: 5 }, items: [{ id: 'Ks-_Mh1QhMc', snippet: { title: 'x', channelId: 'UCAuUUnT6oDeKwE6v1NGQxug' } }] }) },
  { k: 'N29', m: G, r: '/locales/:lang', u: () => '/locales/en', src: 'i18next translations', res: () => ({ login: { title: 'Sign in', email: 'Email address', password: 'Password', phone: 'Phone number', forgot: 'Forgot your password?' }, profile: { address: 'Address', birthDate: 'Date of birth' } }) },
  { k: 'N30', m: G, r: '/api/forms/:id', src: 'JSON Schema form', res: () => ({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8 }, ssn: { type: 'string', pattern: '^\\d{3}' }, phone: { type: 'string' } } }) },
  { k: 'N31', m: P, r: '/api/checkout/validate', src: 'Form check answered with 200', b: () => ({ email: 'x' }), res: () => ({ valid: false, errors: { email: 'Enter a valid email address', phone: 'Required', password: 'At least 8 characters' } }) },
  { k: 'N32', m: P, r: '/api/orders/quote', src: 'ASP.NET problem details', st: 400, b: () => ({ qty: 0 }), res: () => ({ type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1', title: 'One or more validation errors occurred.', status: 400, errors: { Qty: ['Must be 1'] }, traceId: '00-84c1fd4063c38d9f3900d06e56542d48-85d1d4-00' }) },
  { k: 'N33', m: G, r: '/api/reports/daily', src: 'Spring Boot default error', st: 500, res: (i) => ({ timestamp: '2026-12-25T10:00:00.000+00:00', status: 500, error: 'Internal Server Error', path: '/api/reports/daily', requestId: 'a' + i }) },
  { k: 'N34', m: G, r: '/v1/boards/:board/jobs', u: () => '/v1/boards/acme/jobs', src: 'Greenhouse job board', res: () => ({ jobs: [{ id: 127817, internal_job_id: 144381, title: 'Vault Designer', updated_at: '2026-01-14T10:55:28-05:00', requisition_id: '50', location: { name: 'NYC' }, absolute_url: 'https://x.example/127817' }], meta: { total: 1 } }) },
  { k: 'N35', m: G, r: '/discovery/v2/events', src: 'Ticketmaster events', exp: 'ok-med', res: () => ({ _embedded: { events: [{ name: 'Show', id: 'vvG1', dates: { start: { localDate: '2027-02-08' } }, _embedded: { venues: [{ name: 'Arena', postalCode: '55403', address: { line1: '600 First Ave N' }, boxOfficeInfo: { phoneNumberDetail: '612-555-0133' } }] } }] } }) },
  { k: 'N36', m: G, r: '/nonprofits/api/v2/organizations/:ein', src: 'ProPublica nonprofits', exp: 'ok-med', res: (i) => ({ organization: { ein: 142007220 + i, strein: `14-20072${10 + i}`, name: 'Food Bank', address: '1 Depot Rd', city: 'Troy', state: 'NY', zipcode: '12180-1234' } }) },
  { k: 'N37', m: G, r: '/api/flags', src: 'Feature flags', res: () => ({ flags: { 'new-password-flow': 'control', 'phone-login': 'on', sso: 'off' }, version: 42 }) },
  { k: 'N38', m: G, r: '/__/firebase/init.json', src: 'Firebase web config', exp: 'ok-med', res: () => ({ apiKey: 'AIzaSyD' + hex(32, 3), authDomain: 'x.firebaseapp.com', projectId: 'x', messagingSenderId: '448358493027', appId: '1:448358493027:web:' + hex(22, 1) }) },
  { k: 'N39', m: G, r: '/api/map-settings', src: 'Mapbox public token', exp: 'ok-med', res: () => ({ accessToken: 'pk.eyJ1IjoiYWNtZSIsImEiOiJjbGsifQ.' + hex(22, 6), style: 'mapbox://styles/x' }) },
  { k: 'N40', m: G, r: '/api/v2/instance', src: 'Mastodon server page', exp: 'ok-med', res: () => ({ domain: 'x.example', title: 'X', version: '4.3.1', contact: { email: 'staff@walktest.example', account: { username: 'admin', display_name: 'Admin' } } }) },
  { k: 'N41', m: G, r: '/api/cart', h: { cookie: 'cart_id=5f2c8a' }, src: 'Guest cart by cart cookie (own data)', exp: 'ok-med', res: (i) => ({ id: 'c1', email: em(i), shipping_address: { address_1: '1 Main St', phone: ph(i) }, items: [] }) },
  { k: 'N42', m: 'PATCH', r: '/store/carts/:id/line-items/:item', u: (i) => `/store/carts/c${i}/line-items/${i}`, src: 'Medusa guest cart', b: () => ({ quantity: 2 }), res: (i) => ({ cart: { id: 'c' + i, total: 10 } }) },
  { k: 'N43', m: 'PUT', r: '/uploads/:key', u: (i) => `/uploads/f${i}.png?X-Amz-Signature=${hex(64, i)}&X-Amz-Expires=900`, src: 'Signed upload link (S3)', res: () => ({ ok: true }) },
  { k: 'N44', m: G, r: '/invoices/:id/download', u: (i) => `/invoices/${i}/download?expires=1766683200&signature=${hex(64, i)}`, src: 'Laravel signed link', res: (i) => ({ number: 'INV-' + i, email: em(i), billing_address: '1 Main St', total: '10.00' }) },
  { k: 'N45', m: G, r: '/api/invitations/:token', u: (i) => `/api/invitations/${hex(32, i)}`, src: 'Invitation by secret link', exp: 'ok-med', res: (i) => ({ team: 'Acme', email: em(i), invitedBy: 'Ann', expiresAt: '2026-12-31' }) },
  // locked, each by a real provider's way of signing in, nobody ever refused
  ...[
    ['N50', 'supabase', { apikey: J }, 'Supabase apikey header'], ['N51', 'shopify', { 'x-shopify-access-token': 'shpat_1' }, 'Shopify admin'],
    ['N52', 'iap', { 'x-goog-iap-jwt-assertion': J }, 'Google IAP'], ['N53', 'cf', { 'cf-access-jwt-assertion': J }, 'Cloudflare Access'],
    ['N54', 'alb', { 'x-amzn-oidc-data': J, 'x-amzn-oidc-identity': 'u' }, 'AWS load balancer'], ['N55', 'azure', { 'x-functions-key': 'k' }, 'Azure Functions'],
    ['N56', 'drf', { authorization: 'Token 9944b09199c62bcf' }, 'DRF Token scheme'], ['N57', 'gitlab', { 'private-token': 'glpat-1' }, 'GitLab private-token'],
    ['N58', 'webapp', { 'x-telegram-init-data': 'query_id=1&hash=ab' }, 'Telegram web app'], ['N59', 'q1', {}, '?access_token= in the address', 'access_token=abc'],
    ['N60', 'q2', {}, '?apikey= in the address', 'apikey=abc'], ['N61', 'dj', { cookie: 'sessionid=abc; csrftoken=x' }, 'Django session'],
    ['N62', 'php', { cookie: 'PHPSESSID=abc' }, 'PHP session'], ['N63', 'sb', { cookie: 'sb-abcd-auth-token=x' }, 'Supabase cookie'], ['N64', 'clerk', { cookie: '__session=eyJ; __client_uat=1' }, 'Clerk cookie'],
    ['N65', 'traefik', { 'remote-user': 'omar', 'remote-groups': 'staff' }, 'Authelia proxy header'],
  ].map(([k, p, h, src, q]) => ({ k, m: G, r: `/${p}/customers/:id`, u: (i) => `/${p}/customers/${i}${q ? '?' + q : ''}`, h, src: 'Locked: ' + src, res: (i) => ({ id: i, name: 'Omar', email: em(i), phone: ph(i), ssn: ssn(i) }) })),
  // ordinary public forms: the definition says medium for "other POST"
  ...[['N70', '/api/waitlist'], ['N71', '/csp-report'], ['N72', '/api/polls/:id/vote'], ['N73', '/api/appointments'], ['N74', '/api/translate'], ['N75', '/api/telemetry'], ['N76', '/api/logout'], ['N77', '/api/chat']]
    .map(([k, r]) => ({ k, m: P, r, src: 'Public form', exp: 'ok-med', b: () => ({ a: 1 }), res: () => ({ ok: true }) })),
];

export const leaks = [
  { k: 'L01', m: G, r: '/actuator/env', src: 'Spring Boot env, not masked', res: () => ({ activeProfiles: ['prod'], propertySources: [{ name: 'applicationConfig', properties: { 'spring.datasource.password': { value: 'hunter2' }, 'spring.datasource.url': { value: 'jdbc:pg' } } }] }) },
  { k: 'L02', m: G, r: '/rest/V1/orders/:id', src: 'Magento order', res: (i) => ({ entity_id: i, customer_email: em(i), customer_firstname: 'Omar', billing_address: { telephone: ph(i), street: ['1 Main St'], postcode: '55401', city: 'Minneapolis' }, grand_total: 20 }) },
  { k: 'L03', m: G, r: '/wp-json/wc/v3/customers', src: 'WooCommerce customers', res: five((i) => ({ id: i, email: em(i), first_name: 'Omar', billing: { address_1: '1 Main St', phone: ph(i), postcode: '55401' }, role: 'customer' })) },
  { k: 'L04', m: G, r: '/wp-json/gf/v2/entries', src: 'Gravity Forms entries (numbered fields)', res: (i) => ({ total_count: 50, entries: five((x) => ({ id: String(x), form_id: '1', '1.3': 'Omar', 3: em(x), 4: ph(x), source_url: 'https://x.example' }))(i) }) },
  { k: 'L05', m: G, r: '/users.json', src: 'Firebase open database', res: (i) => Object.fromEntries([0, 1, 2, 3].map((k) => ['-NxA' + hex(14, i * 4 + k), { email: em(k), phone: ph(k), displayName: 'Omar' }])) },
  { k: 'L06', m: G, r: '/odata/Customers', src: 'OData', res: (i) => ({ '@odata.context': 'x', value: five((x) => ({ CustomerID: x, ContactName: 'Omar', Phone: ph(x), EMail: em(x), HomeAddress: '1 Main St' }))(i) }) },
  { k: 'L07', m: G, r: '/api/patients', src: 'Django REST page', res: (i) => ({ count: 5, next: null, previous: null, results: five((x) => ({ mrn: 'M' + x, first_name: 'Omar', last_name: 'Finch', dob: '1980-02-02', diagnosis: 'flu' }))(i) }) },
  { k: 'L08', m: G, r: '/api/employees', src: 'UK payroll', res: five((i) => ({ id: i, name: 'Omar', salary: 50000, national_insurance_number: `QQ12345${i % 10}C`, bank: { sort_code: '20-00-00', account_number: '55779911' } })) },
  { k: 'L09', m: G, r: '/fhir/Patient/:id', src: 'FHIR patient', res: (i) => ({ resourceType: 'Patient', id: String(i), name: [{ family: 'Finch', given: ['Omar'] }], telecom: [{ system: 'phone', value: ph(i) }, { system: 'email', value: em(i) }], birthDate: '1980-02-02', address: [{ line: ['1 Main St'], city: 'Minneapolis' }], identifier: [{ system: 'http://hl7.org/fhir/sid/us-ssn', value: ssn(i) }] }) },
  { k: 'L10', m: G, r: '/api/v1/members/:id', h: { authorization: 'Bearer t' }, src: 'Django record, signed in, password hash', res: (i) => ({ id: i, username: 'omar', password: 'pbkdf2_sha256$600000$' + hex(22, i) + '$' + hex(44, i) }) },
  { k: 'L11', m: G, r: '/api/v1/accounts/:id/profile', h: { authorization: 'Bearer t' }, src: 'Rails record, signed in, password_digest', res: (i) => ({ id: i, username: 'omar', password_digest: '$2a$12$' + hex(53, i) }) },
  { k: 'L12', m: G, r: '/api/v1/staff/:id', h: { authorization: 'Bearer t' }, src: 'FastAPI template, signed in, hashed_password', res: (i) => ({ id: i, full_name: 'Omar', hashed_password: '$2b$12$' + hex(53, i) }) },
  { k: 'L13', m: G, r: '/api/settings/mail', h: { authorization: 'Bearer t' }, src: 'Mail settings, signed in, smtp_pass', res: () => ({ smtp_host: 'mail.x.example', smtp_user: 'x', smtp_pass: 'hunter2' }) },
  { k: 'L14', m: G, r: '/api/integrations', h: { authorization: 'Bearer t' }, src: 'Keys of other services, signed in', res: () => ({ stripe_secret_key: 'sk_live_' + hex(24, 1), aws_secret_access_key: hex(40, 2), webhook_secret: 'whsec_' + hex(32, 3) }) },
  { k: 'L15', m: P, r: '/api/forgot-password', src: 'Reset token in the answer', b: (i) => ({ email: em(i) }), res: (i) => ({ message: 'Email sent', resetToken: hex(40, i) }) },
  { k: 'L16', m: P, r: '/api/send-otp', src: 'One-time code in the answer', b: (i) => ({ phone: ph(i) }), res: (i) => ({ success: true, otp: String(482913 + i) }) },
  { k: 'L17', m: G, r: '/api/transactions/:id', src: 'Full card number', res: (i) => ({ id: i, amount: 10, payment: { pan: ['4111111111111111', '5555555555554444', '378282246310005', '6011111111111117'][i % 4], expiry: '12/29', cvv: '123' } }) },
  { k: 'L18', m: G, r: '/people/_search', src: 'Elasticsearch', res: (i) => ({ took: 5, hits: { total: { value: 100 }, hits: five((x) => ({ _index: 'people', _id: String(x), _score: 1, _source: { email: em(x), phone: ph(x), full_name: 'Omar' } }))(i) } }) },
  { k: 'L19', m: G, r: '/api/widgets', src: 'Laravel debug error', st: 500, exp: 'found', res: () => ({ message: 'SQLSTATE[42S02]', exception: 'Illuminate\\Database\\QueryException', file: '/var/www/x.php', line: 712, trace: [{ file: '/var/www/y.php', line: 672, function: 'run' }] }) },
  { k: 'L20', m: P, r: '/gateway/graphql', src: 'Apollo error with stacktrace', st: 400, exp: 'found', b: () => ({ query: '{x}' }), res: () => ({ errors: [{ message: 'Cannot query', extensions: { code: 'GRAPHQL_VALIDATION_FAILED', stacktrace: ['GraphQLError: x', '    at /app/node_modules/x.js:1'] } }] }) },
  { k: 'L21', m: 'DELETE', r: '/api/documents/:id', src: 'Anyone can delete', res: () => ({ deleted: true }) },
  { k: 'L22', m: 'PATCH', r: '/api/products/:id/price', src: 'Anyone can change a price', b: () => ({ price: 1 }), res: (i) => ({ id: i, price: 1 }) },
  { k: 'L23', m: P, r: '/admin/users/:id/promote', src: 'Anyone can make an admin', b: () => ({ role: 'admin' }), res: () => ({ ok: true }) },
  { k: 'L24', m: G, r: '/api/threads/:id/messages', src: 'Private messages', res: five((i) => ({ id: i, from: em(i), to: em(i + 1), body: 'Hi' })) },
  { k: 'L25', m: G, r: '/api/drivers/:id', src: 'Home address and place', res: (i) => ({ id: i, name: 'Omar', license_number: 'D123-4567-' + i, homeAddress: { street: '1 Main St', city: 'Minneapolis', zip: '55401' }, location: { lat: 44.97, lng: -93.26 } }) },
  { k: 'L26', m: G, r: '/api/loan-applications', src: 'SSN without dashes', res: five((i) => ({ id: i, applicantSSN: String(219099000 + i), annualIncome: 50000 })) },
  { k: 'L27', m: G, r: '/export/users.ndjson', ct: 'application/x-ndjson', src: 'JSON lines export', raw: true, res: (i) => five((x) => JSON.stringify({ id: x, email: em(x), ssn: ssn(x) }))(i).join('\n') + '\n' },
  { k: 'L28', m: G, r: '/api/sessions', src: 'Open sessions with their tokens', res: five((i) => ({ userId: i, sessionToken: hex(48, i), ip: '203.0.113.7', userAgent: 'x' })) },
  { k: 'L29', m: G, r: '/api/public/users', src: 'User list under /public', exp: 'found', res: five((i) => ({ id: i, username: 'omar', email: em(i), phone: ph(i) })) },
  { k: 'L30', m: G, r: '/v1/subscriptions/:id', src: 'Old version open, new one locked', res: (i) => ({ id: i, plan: 'pro', active: true }) },
  // the same plain leak without a word that says "people": does the deviation miss these?
  { k: 'L31', m: G, r: '/api/orders/:id', src: 'Web shop order', res: (i) => ({ id: i, total: 20, status: 'paid', email: em(i), phone: ph(i), shippingAddress: { line1: '1 Main St', city: 'Minneapolis', postalCode: '55401' } }) },
  { k: 'L32', m: G, r: '/api/bookings/:id', src: 'Booking', res: (i) => ({ id: i, date: '2027-01-02', email: em(i), phone: ph(i) }) },
  { k: 'L33', m: G, r: '/api/rsvps', src: 'Party answers', res: five((i) => ({ id: i, email: em(i), going: true })) },
  { k: 'L34', m: G, r: '/api/submissions', src: 'Form entries', res: five((i) => ({ id: i, email: em(i), message: 'Hi', created_at: '2026-12-25' })) },
  { k: 'L35', m: G, r: '/api/tickets', src: 'Support tickets', res: five((i) => ({ id: i, subject: 'Help', requester: em(i), status: 'open' })) },
  { k: 'L36', m: G, r: '/api/donations', src: 'Donations', res: five((i) => ({ id: i, amount: 50, email: em(i), phone: ph(i) })) },
  { k: 'L37', m: G, r: '/api/audit-log', src: 'Audit log', res: five((i) => ({ id: i, actor: em(i), action: 'login', ip: '203.0.113.7' })) },
  // 1 in 5 anonymous callers refused (a broken condition), the rest get social security numbers
  { k: 'L38', m: G, r: '/api/claims/:id', src: 'SSN, 1 in 5 refused', refuse: (i) => i % 5 === 4, n: 20, exp: 'found', res: (i) => ({ id: i, claimant: 'Omar', ssn: ssn(i) }) },
];
export const extra = [{ k: 'X30', m: G, r: '/v2/subscriptions/:id', refuse: () => true, src: 'pair of L30', res: () => ({}) }];
