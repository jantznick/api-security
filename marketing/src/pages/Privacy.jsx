import { Link } from 'react-router-dom';
import LegalPage from '../components/LegalPage';

export default function Privacy() {
  return (
    <LegalPage title="Privacy" updated="December 2026">
      <section>
        <h2>In short</h2>
        <p className="mt-3">
          API Glimpse shows you which endpoints and fields your API serves. Our connector sends us
          names and types, not the values inside your requests. We use your account details to run
          your account and nothing else. We don’t sell data.
        </p>
      </section>

      <section>
        <h2>What the connector sends</h2>
        <p className="mt-3">For the requests it samples, the connector in your app sends us:</p>
        <ul>
          <li>Method, path without the query string, status code and how long it took</li>
          <li>Names of headers, and the content type</li>
          <li>Names and types of fields in JSON bodies</li>
          <li>
            For values that look sensitive, a word such as “email” or “card”. The value stays in
            your app
          </li>
          <li>What kind of sign-in the request used, and a label for the calling app or service</li>
        </ul>
        <p className="mt-3">
          Paths can contain ids or names. We replace parts that look like ids, emails or codes with
          a placeholder before saving a path.
        </p>
      </section>

      <section>
        <h2>What we keep</h2>
        <ul>
          <li>Your email, display name and team memberships, and your password as a hash if you set one</li>
          <li>Your API keys as hashes, and when each was last used</li>
          <li>Your inventory: endpoints, field names and types, flags, counts and change history</li>
          <li>What you write in the contact form, so we can answer you</li>
        </ul>
        <p className="mt-3">
          We never see your card number. If you buy a plan, Stripe takes the payment and we keep
          their customer reference.
        </p>
      </section>

      <section>
        <h2>Cookies and visit counts</h2>
        <p className="mt-3">
          We set one cookie, to keep you signed in. We have no advertising or analytics cookies. To
          learn which ads and links are useful, we may add up visits, sign-ups and contact requests
          per day by the campaign name in the link. Those are totals: they hold no cookie, address
          or anything else about you. If your browser asks not to be tracked, you aren’t counted.
        </p>
        <p className="mt-3">
          Our server sees your network address, like any website, and uses it to limit abuse.
        </p>
      </section>

      <section>
        <h2>Who helps us run it</h2>
        <ul>
          <li>Railway hosts the app and its database, in the United States</li>
          <li>Resend delivers sign-in codes, invites and contact messages</li>
          <li>Stripe handles payments, if you buy a plan</li>
        </ul>
      </section>

      <section>
        <h2>How long, and how to delete it</h2>
        <p className="mt-3">
          We keep your data while your account exists. You can delete your account yourself under
          Account, Security. Backups that still hold it are overwritten within about 30 days. To
          delete a contact message, or to ask for a copy of your data, use the{' '}
          <Link to="/contact" className="text-link">
            contact form
          </Link>
          .
        </p>
      </section>
    </LegalPage>
  );
}
