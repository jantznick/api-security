/**
 * Code that fixes a finding, with the customer's own method and path in it, for each framework.
 * scripts/test-fix-code.mjs runs every one of these in a real app. Change a snippet, run it.
 */

const SIGN_IN = new Set(['data_without_sign_in', 'sign_in_sometimes_missing', 'change_without_sign_in']);

const params = (path) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
/** "/api/orders/{id}" -> "/api/orders/:id" */
const colons = (path) => path.replace(/\{(\w+)\}/g, ':$1');
const handlerFile = (path) =>
  `app${path.replace(/\/$/, '').replace(/\{(\w+)\}/g, '[$1]')}/route.js`;

/** Nest splits a path: the fixed part on the controller, the rest on the method. */
function nestPath(path) {
  const parts = colons(path).split('/').filter(Boolean);
  const at = parts.findIndex((part) => part.startsWith(':'));
  const cut = at < 0 ? parts.length : at;
  return { controller: parts.slice(0, cut).join('/'), method: parts.slice(cut).join('/') };
}
const title = (word) => word.charAt(0) + word.slice(1).toLowerCase();

function requireSignIn(method, path) {
  const verb = method.toLowerCase();
  const nest = nestPath(path);
  const names = params(path);
  const nextArgs = names.length ? 'request, { params }' : 'request';
  return {
    express: {
      code: `// requireSignIn is the check your other routes use
app.${verb}('${colons(path)}', requireSignIn, yourHandler);`,
    },
    fastify: {
      code: `// app.authenticate is the check your other routes use
app.${verb}('${colons(path)}', { onRequest: [app.authenticate] }, yourHandler);`,
    },
    nestjs: {
      code: `// AuthGuard is the guard your other routes use
@Controller('${nest.controller}')
export class YourController {
  @UseGuards(AuthGuard)
  @${title(method)}(${nest.method ? `'${nest.method}'` : ''})
  yourHandler(${names.map((name) => `@Param('${name}') ${name}: string`).join(', ')}) {
    // ...
  }
}`,
    },
    next: {
      text: 'Keep withApiSensor around it. Without it we no longer see this route, and can’t tell that it is fixed.',
      code: `// ${handlerFile(path)}
export const ${method} = withApiSensor(async (${nextArgs}) => {
  const session = await getSession(); // your own sign-in check
  if (!session) return Response.json({ error: 'Sign in first' }, { status: 401 });
  // ...
});`,
    },
  };
}

function leaveFieldsOut(method, path, field) {
  const verb = method.toLowerCase();
  return {
    express: {
      text: `Name the fields you want to send. ${field} stays out.`,
      code: `const { id, name, email } = user;
res.json({ id, name, email });`,
    },
    fastify: {
      text: 'Add a response schema. Fields that aren’t in it are not sent. For a list: { type: \'array\', items: … }.',
      code: `app.${verb}('${colons(path)}', { schema: { response: { 200: {
  type: 'object',
  properties: { id: { type: 'integer' }, name: { type: 'string' }, email: { type: 'string' } },
} } } }, yourHandler);`,
    },
    nestjs: {
      text: 'Works only if your handler returns User objects, not plain ones.',
      code: `import { Exclude } from 'class-transformer';

export class User {
  id: number;
  name: string;
  @Exclude() ${field}: string;
}

// main.ts, after NestFactory.create
app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));`,
    },
    next: {
      text: `Name the fields you want to send. ${field} stays out.`,
      code: `const { id, name, email } = user;
return Response.json({ id, name, email });`,
    },
  };
}

function safeErrors(method, path) {
  const nextArgs = params(path).length ? 'request, { params }' : 'request';
  return {
    express: {
      text: 'After all your routes.',
      code: `app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong' });
});`,
    },
    fastify: {
      code: `app.setErrorHandler((err, req, reply) => {
  req.log.error(err);
  const code = err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
  reply.code(code).send({ error: code === 500 ? 'Something went wrong' : err.message });
});`,
    },
    nestjs: {
      text: 'NestJS hides the details by itself. Look for your own exception filter (a class with @Catch) that sends them, and leave them out there.',
    },
    next: {
      text: 'Keep withApiSensor around it, or we no longer see this route.',
      code: `// ${handlerFile(path)}
export const ${method} = withApiSensor(async (${nextArgs}) => {
  try {
    // ...
  } catch (error) {
    console.error(error);
    return Response.json({ error: 'Something went wrong' }, { status: 500 });
  }
});`,
    },
  };
}

/**
 * @param {{ check: string, kinds?: string[] }} finding
 * @param {{ method: string, pathTemplate: string }} endpoint
 * @returns {Record<'express'|'fastify'|'nestjs'|'next', { text?: string, code?: string }> | null}
 */
export function fixCode({ check, kinds = [] }, { method, pathTemplate }) {
  if (SIGN_IN.has(check)) return requireSignIn(method, pathTemplate);
  if (check === 'error_details') return safeErrors(method, pathTemplate);
  if (check === 'secret_in_answer') {
    const field = kinds.map((kind) => /^an? (.+) field$/.exec(kind)?.[1]).find(Boolean) || 'cardNumber';
    return leaveFieldsOut(method, pathTemplate, field);
  }
  return null;
}

/** How to prove that a sign-in is asked for now. For a write: a record that isn't there. */
export function howToTry({ check }, { method, pathTemplate }) {
  if (!SIGN_IN.has(check)) return null;
  const read = method === 'GET';
  const path = pathTemplate.replace(/\{\w+\}/g, read ? '1' : '0');
  return `curl -i ${read ? '' : `-X ${method} `}https://YOUR-SITE${path}`;
}
