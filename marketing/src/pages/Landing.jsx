import { Link } from 'react-router-dom';
import { useAuthModal } from '../context/AuthModalContext';
import { DOCS_URL } from '../lib/urls';

/** The page ads point at. Everything said here is something the product does today. */
const finds = [
  {
    t: 'Endpoints your docs forgot',
    d: 'Every method and path that real requests hit, with hit counts and when each was first and last seen.',
  },
  {
    t: 'Sensitive fields',
    d: 'Emails, phone numbers, tokens, card and social security numbers, marked on the exact field that carries them.',
  },
  {
    t: 'Endpoints with no sign-in',
    d: 'Routes where we never saw a token or cookie, so you can check they are meant to be open.',
  },
  {
    t: 'An OpenAPI file',
    d: 'Export OpenAPI 3.0 built from what your app served, as a starting point for docs or tests.',
  },
];

const steps = [
  { t: 'Add one middleware', d: 'Express, Fastify, NestJS and Next.js. Two settings: your key and our address.' },
  { t: 'Use your app', d: 'Click around, run your tests or let real traffic through. Nothing to crawl or schedule.' },
  { t: 'Open the inventory', d: 'Endpoints show up within seconds and keep updating as traffic comes in.' },
];

const snippet = `import { apiSensor } from '@apiglimpse/middleware';

app.use(express.json());
app.use(apiSensor({
  agentUrl: process.env.API_SENSOR_AGENT_URL,
  apiKey: process.env.API_SENSOR_KEY,
}));`;

const questions = [
  {
    q: 'Does it read my users’ data?',
    a: 'No values leave your app. The middleware sends the method, path, status, field names and types. If a value looks like an email or card number, it sends that word, not the value.',
  },
  {
    q: 'Can it break or slow my API?',
    a: 'It works after the response is sent, in the background. If we are down, it stops sending and your app carries on.',
  },
  {
    q: 'Does it block attacks?',
    a: 'No. It shows you what your API exposes. It doesn’t sit in front of your app or change a request.',
  },
  {
    q: 'What does it cost?',
    a: 'There is a free plan with no card needed. Larger plans are on the pricing page.',
  },
];

function Shot({ src, alt, width, height, eager = false }) {
  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      className="h-auto w-full border border-line bg-white shadow-[0_24px_60px_-32px_rgba(15,28,24,0.45)]"
    />
  );
}

export default function Landing() {
  const { openAuth } = useAuthModal();
  const start = (
    <button type="button" onClick={() => openAuth('register')} className="btn btn-primary">
      Start free
    </button>
  );

  return (
    <>
      <section style={{ background: 'var(--hero-mesh)' }}>
        <div className="page-shell grid items-center gap-12 py-16 sm:py-20 lg:grid-cols-[1fr_1.15fr]">
          <div>
            <h1 className="anim-rise section-title text-[clamp(2.1rem,4.6vw,3.4rem)]">
              Find every endpoint your API really serves
            </h1>
            <p className="anim-rise-delay-1 mt-6 max-w-lg text-lg leading-relaxed text-muted">
              Add one middleware to your Node app. API Glimpse lists the endpoints real traffic
              hits, the fields they carry, and where emails, tokens and card numbers show up.
            </p>
            <div className="anim-rise-delay-2 mt-9 flex flex-wrap items-center gap-3 sm:gap-4">
              {start}
              <a href="#how" className="btn btn-secondary">
                How it works
              </a>
            </div>
            <p className="anim-rise-delay-2 mt-4 text-sm text-muted">Free plan. No card needed.</p>
          </div>
          <Shot
            eager
            src="/shots/inventory.webp"
            width={1440}
            height={900}
            alt="The API Glimpse inventory of a demo shop: methods, paths, hit counts and sensitive-field flags"
          />
        </div>
      </section>

      <section className="border-t border-line bg-surface">
        <div className="page-shell py-16 sm:py-24">
          <h2 className="section-title text-3xl sm:text-4xl">What you see</h2>
          <ul className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2">
            {finds.map((f) => (
              <li key={f.t} className="border-l-2 border-signal/35 pl-5">
                <h3 className="font-display text-xl font-bold tracking-tight text-ink">{f.t}</h3>
                <p className="mt-2.5 max-w-md leading-relaxed text-muted">{f.d}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="how" className="scroll-mt-16 border-t border-line">
        <div className="page-shell py-16 sm:py-24">
          <h2 className="section-title text-3xl sm:text-4xl">How it works</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.t}>
                <span className="font-mono text-sm text-signal">{i + 1}</span>
                <h3 className="mt-2 font-display text-xl font-bold tracking-tight text-ink">{s.t}</h3>
                <p className="mt-2.5 leading-relaxed text-muted">{s.d}</p>
              </li>
            ))}
          </ol>
          <div className="mt-14 grid items-center gap-10 lg:grid-cols-[1fr_1.15fr]">
            <div className="min-w-0">
              <pre className="overflow-x-auto bg-surface-ink p-5 font-mono text-[0.82rem] leading-relaxed text-canvas">
                <code>{snippet}</code>
              </pre>
              <p className="mt-4 text-sm text-muted">
                Full setup for each framework is in the{' '}
                <a href={`${DOCS_URL}/quick-start`} className="text-link">
                  quick start
                </a>
                .
              </p>
            </div>
            <Shot
              src="/shots/endpoint.webp"
              width={1440}
              height={900}
              alt="One endpoint in API Glimpse: its request and response fields, with sensitive ones marked"
            />
          </div>
        </div>
      </section>

      <section className="border-t border-line bg-surface">
        <div className="page-shell py-16 sm:py-24">
          <h2 className="section-title text-3xl sm:text-4xl">Fair questions</h2>
          <dl className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2">
            {questions.map((x) => (
              <div key={x.q}>
                <dt className="font-display text-lg font-bold tracking-tight text-ink">{x.q}</dt>
                <dd className="mt-2.5 max-w-md leading-relaxed text-muted">{x.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="border-t border-line bg-surface-ink text-canvas">
        <div className="page-shell flex flex-col items-start gap-8 py-16 sm:py-20 md:flex-row md:items-center md:justify-between">
          <h2 className="max-w-xl font-display text-3xl font-bold tracking-tight sm:text-4xl">
            See your own API in the next few minutes
          </h2>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => openAuth('register')} className="btn btn-on-dark">
              Start free
            </button>
            <Link to="/contact" className="btn btn-ghost-on-dark">
              Contact sales
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
