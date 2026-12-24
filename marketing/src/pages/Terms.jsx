import { Link } from 'react-router-dom';
import LegalPage from '../components/LegalPage';

export default function Terms() {
  return (
    <LegalPage title="Terms of service" updated="December 2026">
      <section>
        <h2>Agreement</h2>
        <p className="mt-3">
          By creating an account or using API Glimpse you agree to these terms. If you use it for
          an employer, you confirm you may accept them on its behalf. If we make a change that
          matters, we will tell you by email or in the dashboard before it applies.
        </p>
      </section>

      <section>
        <h2>The service</h2>
        <p className="mt-3">
          API Glimpse builds an inventory of your API from sampled traffic. It shows what it saw.
          It doesn’t block requests, and it isn’t a security audit: an endpoint or field that never
          appeared in your traffic won’t be listed.
        </p>
      </section>

      <section>
        <h2>Your part</h2>
        <ul>
          <li>Install a connector only in apps you have the right to observe</li>
          <li>Keep your API keys and sign-in safe, and tell us if one leaks</li>
          <li>Don’t attack, overload or resell the service, or use it to break the law</li>
        </ul>
      </section>

      <section>
        <h2>Your data</h2>
        <p className="mt-3">
          Your inventory is yours. We use it to provide the service, as described on the{' '}
          <Link to="/privacy" className="text-link">
            Privacy
          </Link>{' '}
          page.
        </p>
      </section>

      <section>
        <h2>Plans and payment</h2>
        <p className="mt-3">
          The free plan has the limits shown on the{' '}
          <Link to="/pricing" className="text-link">
            Pricing
          </Link>{' '}
          page. Paid plans, where offered, renew monthly until you cancel, and you keep the plan
          until the end of the month you paid for.
        </p>
      </section>

      <section>
        <h2>Ending it</h2>
        <p className="mt-3">
          You can delete your account at any time. We may suspend an account that breaks these
          terms or puts the service at risk, and will say why when we can.
        </p>
      </section>

      <section>
        <h2>No warranty, limited liability</h2>
        <p className="mt-3">
          The service is provided “as is”, without warranties of any kind, and may be interrupted.
          To the fullest extent the law allows, we aren’t liable for indirect or consequential
          damages from using it.
        </p>
      </section>
    </LegalPage>
  );
}
