import { it } from 'node:test';
import { createApiSensor } from '../src/index.js';
import { SENSOR, checkSignIn } from '../../shared/test/helpers/wire.js';

it('sends the kind of sign-in, never the sign-in', async () => {
  const GET = createApiSensor(SENSOR).wrap(async () => Response.json({ ok: true }));
  await checkSignIn(({ path, headers }) => GET(new Request(`http://app.test${path}`, { headers })), { knowsUser: false });
});
