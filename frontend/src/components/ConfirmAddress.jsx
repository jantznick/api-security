import { useState } from 'react';
import { toast } from 'sonner';
import { authAPI } from '../api/api';
import useAuthStore from '../store/authStore';
import Button from './Button';
import { inputClassName } from './FormField';

/** For people who signed up with a password: nobody has checked yet that the address is theirs. */
export default function ConfirmAddress({ email, onConfirmed }) {
  const { setUser } = useAuthStore();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (action) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      toast.error(err.message || 'That didn’t work');
    } finally {
      setBusy(false);
    }
  };
  const ask = () => run(async () => {
    await authAPI.requestMagicToken(email);
    setSent(true);
  });
  const confirm = (event) => {
    event.preventDefault();
    run(async () => {
      const { user } = await authAPI.verifyEmail(code);
      setUser(user);
      toast.success('Address confirmed');
      await onConfirmed();
    });
  };

  return (
    <div className="mt-3 rounded-lg border border-warn-700/30 bg-warn-50 px-4 py-3 text-sm text-ink-800">
      <p><strong>Confirm that {email} is yours.</strong> Until then we send no alerts there.</p>
      {sent ? (
        <form onSubmit={confirm} className="mt-3 flex flex-wrap items-center gap-2">
          <input
            className={`${inputClassName} w-36`}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.trim())}
            placeholder="6-digit code"
            aria-label="Code from the email"
          />
          <Button type="submit" disabled={busy || code.length !== 6}>Confirm</Button>
          <button type="button" className="cursor-pointer text-sm text-ink-600 hover:text-ink-900" disabled={busy} onClick={ask}>
            Send a new code
          </button>
        </form>
      ) : (
        <Button variant="secondary" className="mt-3" disabled={busy} onClick={ask}>Email me a code</Button>
      )}
    </div>
  );
}
