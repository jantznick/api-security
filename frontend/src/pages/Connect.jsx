import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { projectsAPI, servicesAPI } from '../api/api';
import AppLayout from '../components/AppLayout';
import Button from '../components/Button';
import Card from '../components/Card';
import CodeBlock from '../components/CodeBlock';
import ConnectStatus from '../components/ConnectStatus';
import FormField, { inputClassName } from '../components/FormField';
import StackTabs from '../components/StackTabs';
import { useSyncActiveOrg } from '../hooks/useActiveOrg';
import { installSteps } from '../lib/installSnippets';
import { newKeyOf, rememberKey } from '../lib/newKeys';
import { COLLECT_URL, integratingDocsUrl } from '../lib/urls';

const LANGUAGES = [
  ['python', 'Python'],
  ['go', 'Go'],
  ['java', 'Java'],
  ['dotnet', '.NET'],
  ['php', 'PHP'],
  ['ruby', 'Ruby'],
  ['other', 'Another'],
];

export default function Connect() {
  const { projectId, serviceId } = useParams();
  const basePath = `/projects/${projectId}/services/${serviceId}`;
  const [service, setService] = useState(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState('');
  const [stack, setStack] = useState('express');
  const [rawKey, setRawKey] = useState(() => newKeyOf(serviceId));
  const [makingKey, setMakingKey] = useState(false);
  const [seen, setSeen] = useState(false);
  useSyncActiveOrg(service?.organizationId);

  const load = useCallback(async () => {
    try {
      const { service: loaded } = await projectsAPI.getService(projectId, serviceId);
      setService(loaded);
      setName(loaded.name);
      if (loaded.framework) setStack(loaded.framework);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [projectId, serviceId]);
  useEffect(() => {
    load();
  }, [load]);

  const change = async (body) => {
    try {
      setService((await servicesAPI.update(serviceId, body)).service);
    } catch (err) {
      toast.error(err.message);
    }
  };
  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed) setName(service.name);
    else if (trimmed !== service.name) change({ name: trimmed });
  };
  const pickStack = (id) => {
    setStack(id);
    if (service?.can.manage) change({ framework: id });
  };
  const makeKey = async () => {
    setMakingKey(true);
    try {
      const made = await projectsAPI.createApiKey(projectId, serviceId, 'default');
      rememberKey(serviceId, made.rawKey);
      setRawKey(made.rawKey);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setMakingKey(false);
    }
  };

  if (!service) {
    return (
      <AppLayout>
        {failed ? (
          <Card className="p-6 text-sm text-ink-800">
            <p>
              <strong>We can’t load this service.</strong> Nothing is lost.
            </p>
            <Button variant="secondary" className="mt-4" onClick={load}>
              Try again
            </Button>
          </Card>
        ) : (
          <p className="text-sm text-ink-600">Loading…</p>
        )}
      </AppLayout>
    );
  }

  const steps = installSteps(stack, { collectUrl: COLLECT_URL, apiKey: rawKey });

  return (
    <AppLayout>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">Connect your app</h1>

          <Card className="mt-6 space-y-6 p-5 sm:p-6">
            {service.can.manage ? (
              <FormField id="service-name" label="Name">
                <input
                  id="service-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={saveName}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  maxLength={80}
                  className={`${inputClassName} sm:max-w-xs`}
                />
              </FormField>
            ) : (
              <p className="font-medium text-ink-900">{service.name}</p>
            )}

            <div>
              <p className="mb-2 text-sm font-medium text-ink-800">Your app uses</p>
              <StackTabs value={stack} onChange={pickStack} />
              <SomethingElse />
            </div>

            <Step title="1. Install">
              <CodeBlock code={steps.install} label="Install command" />
            </Step>

            <Step title="2. Put the key in your environment">
              {rawKey ? (
                <>
                  <CodeBlock code={steps.env} label="Key" />
                  <p className="mt-2 text-sm text-ink-600">
                    This key is shown once. If you lose it,{' '}
                    <TextButton onClick={makeKey} disabled={makingKey}>
                      make a new one here
                    </TextButton>
                    .
                  </p>
                </>
              ) : service.can.manageKeys ? (
                <>
                  <p className="mt-1 text-sm text-ink-600">
                    {service.apiKeys.some((key) => !key.revokedAt)
                      ? 'The key was shown when you made it. A new one doesn’t switch off the old one.'
                      : 'There is no key for this service yet.'}
                  </p>
                  <Button variant="secondary" className="mt-3" onClick={makeKey} disabled={makingKey}>
                    Make a new key
                  </Button>
                </>
              ) : (
                <p className="mt-1 text-sm text-ink-600">
                  Ask someone who manages API keys for a key. It goes in <code className="font-mono">API_SENSOR_KEY</code>.
                </p>
              )}
            </Step>

            <Step title="3. Add one line">
              <p className="mt-1 text-sm text-ink-600">{steps.where}.</p>
              <CodeBlock code={steps.code} label="Code" />
            </Step>

            <p className="text-sm text-ink-600">
              More detail:{' '}
              <a href={integratingDocsUrl} target="_blank" rel="noreferrer" className="font-medium text-signal-700 hover:text-signal-800">
                Connect your app, in the docs
              </a>
            </p>
          </Card>
        </div>

        <div className="order-first lg:sticky lg:top-6 lg:order-none">
          <ConnectStatus serviceId={serviceId} basePath={basePath} onRequest={() => setSeen(true)} />
          {seen ? null : (
            <p className="mt-3 text-sm text-ink-500">
              You can leave this page and come back.{' '}
              <Link to={`${basePath}/settings`} className="font-medium text-ink-700 hover:text-ink-900">
                Service settings
              </Link>
            </p>
          )}
        </div>
      </div>
    </AppLayout>
  );
}

function Step({ title, children }) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-ink-900">{title}</h2>
      {children}
    </section>
  );
}

function TextButton(props) {
  return (
    <button
      type="button"
      className="cursor-pointer font-medium text-signal-700 underline underline-offset-2 hover:text-signal-800 disabled:opacity-50"
      {...props}
    />
  );
}

function SomethingElse() {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState([]);
  const pick = (language) => {
    setPicked([...picked, language]);
    projectsAPI.countLanguage(language).catch(() => {});
  };
  if (!open) {
    return (
      <p className="mt-3 text-sm">
        <TextButton onClick={() => setOpen(true)}>Something else?</TextButton>
      </p>
    );
  }
  return (
    <div className="mt-3 text-sm text-ink-700">
      <p>
        Python is next. Go, Java and .NET follow. <strong>Tell us what you use:</strong>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {LANGUAGES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            disabled={picked.includes(id)}
            onClick={() => pick(id)}
            className="min-h-9 cursor-pointer rounded-md border border-ink-200 bg-white px-3 text-sm font-medium text-ink-700 hover:border-ink-300 disabled:cursor-default disabled:bg-signal-50 disabled:text-signal-800"
          >
            {label}
          </button>
        ))}
      </div>
      {picked.length ? <p className="mt-2 text-ink-600">Thanks, counted.</p> : null}
    </div>
  );
}
