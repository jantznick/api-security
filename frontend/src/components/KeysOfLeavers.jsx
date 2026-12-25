import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { projectsAPI } from '../api/api';
import { useConfirm } from '../context/ConfirmContext';
import { rememberKey } from '../lib/newKeys';
import { agoWords, dateWords } from '../lib/when';
import Button from './Button';
import Card from './Card';
import CodeBlock from './CodeBlock';

export const lastUsedWords = (key) => (key.lastUsedAt ? `last used ${agoWords(key.lastUsedAt)}` : 'never used');

/**
 * Active keys whose maker is no longer in the team. They keep working on purpose (switching one off
 * stops an app's data), so someone decides about each. The new key comes first; the old one goes when
 * the app has the new one.
 */
export default function KeysOfLeavers({ keys, onChange }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  /** New keys by the id of the one they replace, until the page is left. */
  const [replaced, setReplaced] = useState({});

  const run = async (action) => {
    setBusy(true);
    try {
      await action();
      await onChange();
    } catch (err) {
      toast.error(err.message || 'Could not change the key');
    } finally {
      setBusy(false);
    }
  };

  const replace = (key) =>
    run(async () => {
      const { rawKey } = await projectsAPI.createApiKey(key.service.projectId, key.service.id, key.name);
      rememberKey(key.service.id, rawKey);
      setReplaced((all) => ({ ...all, [key.id]: rawKey }));
    });

  const switchOff = async (key) => {
    const ok = await confirm({
      title: 'Switch this key off?',
      message:
        (key.lastUsedAt
          ? `It was last used ${agoWords(key.lastUsedAt)}. An app that still has it can’t send us anything from about a minute after this, so we find no new problems in it until it gets a new key.`
          : 'It was never used, so nothing should stop.') +
        '\n\nThe app itself keeps working. A key that is off can’t be switched on again.',
      confirmLabel: 'Switch off',
    });
    if (!ok) return;
    run(async () => {
      await projectsAPI.revokeApiKey(key.service.projectId, key.service.id, key.id);
      toast.success('The key is off');
    });
  };

  if (!keys.length) return null;
  return (
    <Card className="overflow-hidden border-warn-700/25">
      <div className="border-b border-ink-100 px-6 py-4">
        <h3 className="font-display text-base font-bold text-ink-900">Keys made by people who left</h3>
        <p className="mt-0.5 text-sm text-ink-500">
          They still work, and whoever made one may still have it. A key can only send us data, it can’t read
          anything here.
        </p>
      </div>
      <ul className="divide-y divide-ink-100">
        {keys.map((key) => (
          <li key={key.id} className="px-6 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-ink-900">
                  {key.name} <span className="font-mono font-normal text-ink-500">{key.keyPrefix}…</span>
                </p>
                <p className="mt-0.5 break-words text-sm text-ink-500">
                  For{' '}
                  <Link to={`/projects/${key.service.projectId}/services/${key.service.id}/settings`} className="text-signal-700 hover:text-signal-800">
                    {key.service.name}
                  </Link>
                  , made by {key.maker?.name || 'someone we no longer know'} on {dateWords(key.createdAt)}, {lastUsedWords(key)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {replaced[key.id] ? null : (
                  <Button variant="secondary" className="min-h-9 px-3 py-1.5 text-sm" disabled={busy} onClick={() => replace(key)}>
                    Replace
                  </Button>
                )}
                <Button variant="secondary" className="min-h-9 px-3 py-1.5 text-sm" disabled={busy} onClick={() => switchOff(key)}>
                  {replaced[key.id] ? 'Switch the old one off' : 'Switch off'}
                </Button>
              </div>
            </div>
            {replaced[key.id] ? (
              <div className="mt-3 rounded-lg border border-signal-600/30 bg-signal-50 p-4 text-sm text-signal-800">
                <p className="font-medium">New key, shown only now</p>
                <CodeBlock code={`API_SENSOR_KEY=${replaced[key.id]}`} label="New key" />
                <p className="mt-3">
                  Set it where the app runs and restart the app. The old key works until you switch it off, so nothing
                  gets lost in between.
                </p>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
