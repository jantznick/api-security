/**
 * The steps on "Connect your app".
 * Keep in sync with docs/INTEGRATING.md and docs-site/docs/integrating.md.
 */

const STACKS = {
  express: {
    label: 'Express',
    packageName: '@apiglimpse/middleware',
    where: 'After express.json() and before your routes',
    code: `import { apiSensor } from '@apiglimpse/middleware';

app.use(apiSensor());`,
  },
  fastify: {
    label: 'Fastify',
    packageName: '@apiglimpse/fastify',
    where: 'Before your routes',
    code: `import { apiSensor } from '@apiglimpse/fastify';

await app.register(apiSensor());`,
  },
  nestjs: {
    label: 'NestJS',
    packageName: '@apiglimpse/nestjs',
    where: 'In app.module.ts',
    code: `import { ApiGlimpseModule } from '@apiglimpse/nestjs';

@Module({ imports: [ApiGlimpseModule.forRoot()] })
export class AppModule {}`,
  },
  next: {
    label: 'Next.js',
    packageName: '@apiglimpse/next',
    where: 'In app/api/…/route.js. Wrap each handler you want to see',
    code: `import { withApiSensor } from '@apiglimpse/next';

export const GET = withApiSensor(async (request) => {
  const page = new URL(request.url).searchParams.get('page');
  return Response.json({ users: [], page });
});
// Next.js answers a GET that never reads the request from a stored copy. We can't see those.`,
  },
};

export const INSTALL_STACKS = Object.entries(STACKS).map(([id, { label }]) => ({ id, label }));

/** The connectors already know this address, so customers are only asked for a key. */
export const DEFAULT_COLLECT_URL = 'https://collect.apiglimpse.com';

/**
 * @param {string} stackId
 * @param {{ collectUrl?: string, apiKey: string }} opts collectUrl is only shown when it isn't the
 *   built-in one (a home or test copy of API Glimpse)
 */
export function installSteps(stackId, { collectUrl, apiKey }) {
  const { packageName, where, code } = STACKS[stackId] || STACKS.express;
  const address = collectUrl && collectUrl !== DEFAULT_COLLECT_URL ? `\nAPI_SENSOR_AGENT_URL=${collectUrl}` : '';
  return { install: `npm install ${packageName}`, env: `API_SENSOR_KEY=${apiKey}${address}`, where, code };
}
