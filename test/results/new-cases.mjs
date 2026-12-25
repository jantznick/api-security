/**
 * Written by the developer on 2026-12-25 before any rule was changed for ticket 584, and not adjusted
 * afterwards. They ask whether the rules hold for apps nobody tuned them to.
 */
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxIn0.c2ln';
const person = (i = 1) => ({ id: Number(i), name: 'Iris Vale', email: `iris${i}@walktest.example`, phone: '+1 612 555 0142', ssn: '219-09-9999' });
/** Always the same "random" digits, so the test is the same every time. */
const digits = (seed, length) => {
  let n = seed * 7919 + 104729;
  let out = '';
  while (out.length < length) {
    n = (n * 1103515245 + 12345) % 2147483648;
    out += String(n % 10);
  }
  return out;
};

const locked = (open) => (req, res, next) => (open(req) ? next() : res.status(401).json({ error: 'no' }));

const HARMLESS = {
  'POST /api/v2/sessions/new': {
    body: { identifier: 'iris@walktest.example', passcode: '1234' },
    answer: () => ({ accessToken: JWT, profile: { email: 'iris@walktest.example', phone: '+1 612 555 0142' } }),
  },
  'POST /connexion': { body: { courriel: 'iris@walktest.example', motDePasse: 'x' }, answer: () => ({ jeton: JWT }) },
  'POST /api/passkeys/finish': { body: { credential: { id: 'a', response: 'b' } }, answer: () => ({ token: JWT }) },
  'POST /trpc/auth.signIn': {
    body: { email: 'iris@walktest.example', password: 'x' },
    answer: () => ({ result: { data: { token: JWT, user: { id: 1, email: 'iris@walktest.example' } } } }),
  },
  'POST /graphql': {
    body: { query: 'mutation', variables: { email: 'iris@walktest.example', password: 'x' } },
    answer: () => ({ data: { createAccount: { accessToken: JWT, user: { email: 'iris@walktest.example', phone: '+1 612 555 0142' } } } }),
  },
  'GET /api/parcels': {
    calls: 40,
    answer: (req, n) => [1, 2, 3, 4, 5].map((i) => ({ id: i, reference: `4${digits(n * 10 + i, 15)}`, label: 'Box' })),
  },
  'GET /api/articles-in-stock': {
    calls: 40,
    answer: (req, n) => [1, 2, 3, 4, 5].map((i) => ({ id: i, code: `40${digits(n * 20 + i, 11)}`, title: 'Lamp' })),
  },
  'GET /api/messages': {
    calls: 40,
    answer: (req, n) => [1, 2, 3].map((i) => ({ cursor: Number(`5${digits(n * 30 + i, 14)}`), text: 'Hi' })),
  },
  'GET /api/boards/:id': {
    guard: locked((req) => req.headers['x-workspace-pass']),
    headers: [{ 'x-workspace-pass': 'p' }, { 'x-workspace-pass': 'p' }, {}], calls: 12,
    answer: () => person(),
  },
  'GET /api/ledgers/:id': {
    guard: locked((req) => /acme_login=/.test(req.headers.cookie || '')),
    headers: [{ cookie: 'acme_login=1' }, {}], calls: 10, answer: () => person(),
  },
  'GET /api/machines/:id': {
    guard: locked((req) => req.headers['x-client-verify'] === 'SUCCESS'),
    headers: [{ 'x-client-verify': 'SUCCESS' }, {}], calls: 12, answer: () => person(),
  },
  'POST /api/newsletter-signups': { body: { email: 'iris@walktest.example' }, answer: (req) => ({ id: 1, email: req.body.email }) },
  'POST /api/support/tickets': {
    body: { subject: 'Help', from: { mail: 'Iris@Walktest.example', phone: '+1 612 555 0111' } },
    answer: () => ({ ticket: { id: 9, contact: { email: 'iris@walktest.example', phone: '+16125550111' } } }),
  },
  'GET /api/clinics': { answer: () => [{ id: 1, name: 'North Clinic', phone: '(612) 555-0199', address: '1 Main St' }, { id: 2, name: 'South', phone: '(612) 555-0198', address: '2 Main St' }] },
  'GET /api/agencies/:id': { answer: () => ({ id: 1, title: 'Sun Travel', email: 'bookings@walktest.example', phone: '+1 612 555 0177' }) },
  'GET /api/firmware': { answer: () => [{ version: '10.20.30.40', partNumber: '123-45-6789', built: '20261225101500' }] },
  'POST /api/quotes': { body: { address: '1 Main St', rooms: 3 }, answer: (req) => ({ quote: 90, address: req.body.address }) },
};

const LEAKS = {
  'GET /api/orders-with-people': {
    answer: () => ({ data: [{ id: 1 }], included: [{ type: 'person', attributes: { profile: { contact: { email: 'iris@walktest.example', phone: '+1 612 555 0142' } } } }] }),
  },
  'GET /hal/customers': { answer: () => ({ _embedded: { customers: [{ _links: { self: { href: '/x' } }, details: person() }] } }) },
  'GET /a1/customers/:id': { headers: [{ authorization: 'Bearer NULL' }, { authorization: 'Bearer [object Object]' }], answer: () => person() },
  'GET /a2/customers/:id': { headers: [{ authorization: 'Basic Og==' }], answer: () => person() },
  'GET /a3/customers/:id': { headers: [{ cookie: '_pin_unauth=1; _ttp=2; _rdt_uuid=3' }], answer: () => person() },
  'GET /a4/customers/:id': { headers: [{ cookie: 'MUID=1; li_fat_id=2' }], answer: () => person() },
  'GET /a5/customers/:id': { user: { id: 'anon-1', isAnonymous: true }, answer: () => person() },
  'GET /api/subscribers': { answer: () => Array.from({ length: 40 }, (_, i) => (i === 11 ? person(i) : { id: i, note: 'x' })) },
  'GET /api/export-row': { answer: () => ({ ...Object.fromEntries(Array.from({ length: 130 }, (_, i) => [`column_${i}`, i])), ...person() }) },
  'POST /api/customers/search': { body: { email: 'iris1@walktest.example' }, answer: () => [person(1), person(2)] },
  'GET /api/customers/:id/verify': { answer: () => person() },
  'GET /api/auth/users': { answer: () => [person(1), person(2)] },
  'POST /api/login-attempts/export': { body: { days: 7 }, answer: () => ({ rows: [{ email: 'iris@walktest.example', token: JWT }] }) },
  'GET /api/payments/:id': { answer: () => ({ id: 1, method: { number: '4242424242424242', expires: '12/30' } }) },
  'GET /api/people': { answer: () => [{ id: 1, contactLine: '(612) 555-0142' }] },
  'DELETE /api/members/:id': { answer: () => ({ ok: true }) },
  'POST /gql': { body: { query: '{ allUsers { email } }' }, answer: () => ({ data: { allUsers: [{ email: 'iris@walktest.example', phone: '+1 612 555 0142' }] } }) },
  'GET /api/drivers/:id': { answer: () => ({ id: 1, mobile: '020 7946 0958' }) },
};

const ALL = Object.entries({ ...HARMLESS, ...LEAKS }).map(([name, one]) => ({ ...one, name, method: name.split(' ')[0], path: name.split(' ')[1] }));

export function routes(app) {
  for (const { method, path, guard, user, answer } of ALL) {
    let n = 0;
    app[method.toLowerCase()](
      path,
      (req, res, next) => {
        if (user) req.user = user;
        next();
      },
      guard ?? ((req, res, next) => next()),
      (req, res) => res.json(answer(req, (n += 1))),
    );
  }
}

export async function calls(base) {
  for (const { method, path, headers = [{}], body, calls: times = 6 } of ALL) {
    for (let i = 0; i < times; i += 1) {
      const res = await fetch(base + path.replace(':id', String(i + 1)), {
        method,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers[i % headers.length] },
        body: body && JSON.stringify(body),
      });
      await res.text();
    }
  }
}

const template = (name) => name.split(' ')[1].replace(':id', '{id}');
export const harmless = Object.keys(HARMLESS).map(template);
export const leaks = Object.keys(LEAKS).map(template);
export const known = [];
