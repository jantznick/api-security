import { Link } from 'react-router-dom';
import ContactForm from '../components/ContactForm';

export default function Contact() {
  return (
    <div className="page-shell grid gap-12 py-16 sm:py-24 md:grid-cols-2 md:gap-16">
      <div>
        <p className="section-eyebrow anim-rise">Contact sales</p>
        <h1 className="anim-rise-delay-1 section-title mt-3 text-4xl sm:text-5xl">Talk to us</h1>
        <p className="anim-rise-delay-2 mt-5 max-w-md text-lg leading-relaxed text-muted">
          Ask about Enterprise, limits, your stack, or a question about your data. A person reads
          every message and replies by email.
        </p>
        <p className="mt-8 max-w-md text-[0.975rem] leading-relaxed text-muted">
          Just want to try it? You can{' '}
          <Link to="/get-started" className="text-link">
            start free
          </Link>{' '}
          without talking to anyone.
        </p>
      </div>
      <div className="border border-line bg-surface p-6 sm:p-8">
        <ContactForm planSlug="enterprise" source="contact" />
      </div>
    </div>
  );
}
