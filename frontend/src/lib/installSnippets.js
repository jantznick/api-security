/**
 * Install snippets for dashboard service settings.
 * Keep in sync with docs/INTEGRATING.md and docs-site/docs/integrating.md.
 */

export const INSTALL_STACKS = [
  { id: 'express', label: 'Express', packageName: '@apiglimpse/middleware' },
  { id: 'fastify', label: 'Fastify', packageName: '@apiglimpse/fastify' },
  { id: 'nestjs', label: 'NestJS', packageName: '@apiglimpse/nestjs' },
  { id: 'next', label: 'Next.js', packageName: '@apiglimpse/next' },
];

/** Built but not published yet: not offered in the dashboard until customers can install them. */
export const UNPUBLISHED_STACKS = [
  { id: 'fastapi', label: 'FastAPI', packageName: 'apiglimpse' },
  { id: 'django', label: 'Django', packageName: 'apiglimpse[django]' },
  { id: 'flask', label: 'Flask', packageName: 'apiglimpse[flask]' },
  { id: 'go', label: 'Go (chi)', packageName: 'apiglimpse (Go module)' },
  { id: 'spring', label: 'Spring Boot', packageName: 'apiglimpse-spring-boot-starter' },
  { id: 'aspnet', label: 'ASP.NET Core', packageName: 'ApiGlimpse.AspNetCore' },
  { id: 'nginx', label: 'Nginx (OpenResty)', packageName: 'connectors/nginx' },
  { id: 'kong', label: 'Kong', packageName: 'kong-plugin-apiglimpse' },
  { id: 'gateway-proxy', label: 'Node gateway sidecar', packageName: '@apiglimpse/gateway-proxy' },
];

/** The connectors already know this address, so customers are only asked for a key. */
export const DEFAULT_COLLECT_URL = 'https://collect.apiglimpse.com';

/**
 * @param {string} stackId
 * @param {{ collectUrl?: string, apiKey?: string | null }} opts collectUrl is only shown when it
 *   isn't the built-in one (a home or test copy of API Glimpse)
 */
export function buildInstallSnippet(stackId, { collectUrl, apiKey } = {}) {
  const key = apiKey || 'ask_your_key_here';
  const address = collectUrl && collectUrl !== DEFAULT_COLLECT_URL ? collectUrl : null;
  const env = `API_SENSOR_KEY=${key}${address ? `\nAPI_SENSOR_AGENT_URL=${address}` : ''}`;

  switch (stackId) {
    case 'fastify':
      return `npm install @apiglimpse/fastify

# environment
${env}

# server.js
import { apiSensor } from '@apiglimpse/fastify';

await app.register(apiSensor());`;

    case 'nestjs':
      return `npm install @apiglimpse/nestjs

# environment
${env}

# app.module.ts
import { ApiGlimpseModule } from '@apiglimpse/nestjs';

@Module({ imports: [ApiGlimpseModule.forRoot()] })
export class AppModule {}`;

    case 'next':
      return `npm install @apiglimpse/next

# .env.local
${env}

# app/api/users/route.js (wrap each handler you want to see)
import { withApiSensor } from '@apiglimpse/next';

export const GET = withApiSensor(async () => Response.json({ users: [] }));`;

    case 'fastapi':
      return `# environment
${env}

# main.py
from apiglimpse import ApiGlimpseMiddleware

app.add_middleware(ApiGlimpseMiddleware)`;

    case 'django':
      return `# environment
${env}

# settings.py
MIDDLEWARE = [
    "apiglimpse.django.ApiGlimpseDjangoMiddleware",
    # ...
]`;

    case 'flask':
      return `# environment
${env}

# app.py
from apiglimpse.flask import ApiGlimpse

ApiGlimpse(app)`;

    case 'go':
      return `# environment
${env}

# main.go
r.Use(apiglimpse.Middleware(apiglimpse.Config{}))`;

    case 'spring':
      return `# environment
${env}

# pom.xml dependency: com.apiglimpse:apiglimpse-spring-boot-starter:0.1.0`;

    case 'aspnet':
      return `# environment
${env}

// Program.cs
builder.Services.AddApiGlimpse(builder.Configuration);
app.UseApiGlimpse();`;

    case 'nginx':
      return `# environment (OpenResty)
${env}

# See docs/GATEWAY_NGINX.md: copy connectors/nginx/*.lua
# init_worker_by_lua + log_by_lua`;

    case 'kong':
      return `# Kong Admin API
curl -X POST http://localhost:8001/plugins \\
  --data "name=apiglimpse" \\${address ? `\n  --data "config.agent_url=${address}" \\\\` : ''}
  --data "config.api_key=${key}"

# See docs/GATEWAY_KONG.md`;

    case 'gateway-proxy':
      return `# Run in front of your app
API_SENSOR_UPSTREAM=http://127.0.0.1:3000
${env}

cd packages/gateway-proxy && npm start
# Point clients at the proxy (default :9080)`;

    case 'express':
    default:
      return `npm install @apiglimpse/middleware

# environment
${env}

# app.js, after express.json()
import { apiSensor } from '@apiglimpse/middleware';

app.use(apiSensor());`;
  }
}
