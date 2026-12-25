#!/usr/bin/env node
/**
 * Runs the code that the findings page shows (backend/lib/fixCode.js) in a real app of each framework:
 * no answer without sign-in, the field is gone, the error says nothing.
 *
 *   node scripts/test-fix-code.mjs [express fastify nestjs next]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fixCode } from '../backend/lib/fixCode.js';

const code = (check, stack, method, pathTemplate, kinds) => {
  const shown = fixCode({ check, kinds }, { method, pathTemplate })[stack].code;
  assert.ok(shown, `${stack} ${check}`);
  return shown;
};
const signIn = (stack, method, path) => code('data_without_sign_in', stack, method, path);
const fields = (stack, path) => code('secret_in_answer', stack, 'GET', path, ['a password field']);
const errors = (stack, path) => code('error_details', stack, 'GET', path);
/** "// ..." is where the customer's own code goes. */
const fill = (snippet, own) => {
  assert.equal(snippet.split('// ...').length, 2, snippet);
  return snippet.replace('// ...', own);
};

const USER = "{ id: 1, name: 'Made Up', email: 'made.up@example.com', password: 'x' }";
const NEST_OPTIONS = {
  target: 'es2022', module: 'commonjs', moduleResolution: 'node10', outDir: 'dist', rootDir: '.', types: ['node'],
  esModuleInterop: true, experimentalDecorators: true, emitDecoratorMetadata: true,
};

const APPS = {
  express: {
    install: ['express'],
    start: ['node', 'app.js'],
    files: {
      'package.json': { type: 'module', private: true },
      'app.js': `import express from 'express';
const app = express();
const user = ${USER};
const requireSignIn = (req, res, next) => (req.headers.authorization ? next() : res.status(401).json({ error: 'Sign in first' }));
const yourHandler = (req, res) => res.json({ ok: req.params.id ?? true });
${signIn('express', 'GET', '/api/customers/{id}')}
{ ${signIn('express', 'POST', '/api/orders')} }
app.get('/api/users/:id', (req, res) => { ${fields('express', '/api/users/{id}')} });
app.get('/api/reports', () => { throw new Error('secret detail'); });
${errors('express', '/api/reports')}
app.listen(process.env.PORT, '127.0.0.1');
`,
    },
  },
  fastify: {
    install: ['fastify'],
    start: ['node', 'app.js'],
    files: {
      'package.json': { type: 'module', private: true },
      'app.js': `import Fastify from 'fastify';
const app = Fastify();
app.decorate('authenticate', async (req, reply) => { if (!req.headers.authorization) return reply.code(401).send({ error: 'Sign in first' }); });
{ const yourHandler = async (req) => ({ ok: req.params.id ?? true });
${signIn('fastify', 'GET', '/api/customers/{id}')}
${signIn('fastify', 'POST', '/api/orders')} }
{ const yourHandler = async () => (${USER});
${fields('fastify', '/api/users/{id}')} }
app.get('/api/reports', async () => { throw new Error('secret detail'); });
${errors('fastify', '/api/reports')}
await app.listen({ port: Number(process.env.PORT), host: '127.0.0.1' });
`,
    },
  },
  nestjs: {
    install: ['@nestjs/common', '@nestjs/core', '@nestjs/platform-express', 'class-transformer', 'class-validator', 'reflect-metadata', 'rxjs', 'typescript@5', '@types/node'],
    build: ['npx', 'tsc'],
    start: ['node', 'dist/app.js'],
    files: {
      'package.json': { private: true },
      'tsconfig.json': { compilerOptions: NEST_OPTIONS },
      'app.ts': (() => {
        const [user, main] = fields('nestjs', '/api/users/{id}').split('// main.ts, after NestFactory.create\n');
        const as = (name, snippet) => fill(snippet, 'return { ok: true };').replace('class YourController', `class ${name}`);
        return `import 'reflect-metadata';
import { CanActivate, ClassSerializerInterceptor, Controller, ExecutionContext, Get, Injectable, Module, Param, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
${user}
@Injectable()
class AuthGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    if (!context.switchToHttp().getRequest().headers.authorization) throw new UnauthorizedException();
    return true;
  }
}
${as('Customers', signIn('nestjs', 'GET', '/api/customers/{id}'))}
${as('Orders', signIn('nestjs', 'POST', '/api/orders'))}
@Controller('api')
class Others {
  @Get('users/:id') user() { return Object.assign(new User(), ${USER}); }
  @Get('reports') report() { throw new Error('secret detail'); }
}
@Module({ controllers: [Customers, Orders, Others] })
class AppModule {}
async function start() {
  const app = await NestFactory.create(AppModule, { logger: false });
  ${main}
  await app.listen(Number(process.env.PORT), '127.0.0.1');
}
start();
`;
      })(),
    },
  },
  next: {
    install: ['next', 'react', 'react-dom'],
    build: ['npx', 'next', 'build'],
    start: ['node', 'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1'],
    files: {
      'package.json': { private: true },
      'app/layout.js': 'export default function Layout({ children }) { return <html><body>{children}</body></html>; }\n',
      ...(() => {
        const session = "import { headers } from 'next/headers';\nconst getSession = async () => (await headers()).get('authorization');\n";
        // The snippets keep the customer's wrapper; test-npm-install.mjs runs the real one.
        const wrapper = 'const withApiSensor = (handler) => handler;\n';
        const file = (snippet) => /^\/\/ (\S+)/.exec(snippet)[1];
        const one = signIn('next', 'GET', '/api/customers/{id}');
        const post = signIn('next', 'POST', '/api/orders');
        const failing = errors('next', '/api/reports/{id}');
        return {
          [file(one)]: wrapper + session + fill(one, 'return Response.json({ ok: (await params).id });'),
          [file(post)]: wrapper + session + fill(post, 'return Response.json({ ok: true });'),
          [file(failing)]: wrapper + fill(failing, "throw new Error('secret detail');"),
          'app/api/users/[id]/route.js': `const user = ${USER};\nexport async function GET(request, { params }) { await params; ${fields('next', '/api/users/{id}')} }\n`,
        };
      })(),
    },
  },
};

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function freePort() {
  const server = http.createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

async function check(name) {
  const { install, build, start, files } = APPS[name];
  const folder = mkdtempSync(join(tmpdir(), `fix-${name}-`));
  let app;
  let output = '';
  try {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), typeof content === 'string' ? content : JSON.stringify(content));
    }
    const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', PORT: String(await freePort()) };
    const run = ([command, ...args]) => {
      try {
        execFileSync(command, args, { cwd: folder, env, stdio: 'pipe', encoding: 'utf8' });
      } catch (error) {
        throw new Error(`${command} ${args.join(' ')}\n${error.stdout}\n${error.stderr}`);
      }
    };
    run(['npm', 'install', '--no-audit', '--no-fund', ...install]);
    if (build) run(build);
    app = spawn(start[0], start.slice(1), { cwd: folder, env, stdio: 'pipe' });
    for (const stream of [app.stdout, app.stderr]) stream.on('data', (text) => (output += text));

    const call = async (method, path, signedIn) => {
      const res = await fetch(`http://127.0.0.1:${env.PORT}${path}`, { method, headers: signedIn ? { authorization: 'Bearer x' } : {} });
      return { status: res.status, text: await res.text() };
    };
    for (let i = 0; i < 150; i += 1) {
      if (await call('GET', '/api/users/1').catch(() => null)) break;
      await wait(200);
    }
    for (const [method, path] of [['GET', '/api/customers/7'], ['POST', '/api/orders']]) {
      assert.equal((await call(method, path)).status, 401, `${method} ${path} without sign-in`);
      const signedIn = await call(method, path, true);
      assert.ok([200, 201].includes(signedIn.status) && signedIn.text.includes('ok'), `${method} ${path} signed in: ${signedIn.status}`);
    }
    const user = await call('GET', '/api/users/1');
    assert.equal(user.status, 200);
    assert.equal(JSON.parse(user.text).name, 'Made Up');
    assert.ok(!user.text.includes('password'), 'the password field is gone');
    const failed = await call('GET', name === 'next' ? '/api/reports/1' : '/api/reports');
    assert.equal(failed.status, 500);
    assert.ok(!/secret|stack| at /.test(failed.text), failed.text);
    console.log(`ok ${name}`);
  } catch (error) {
    error.message = `${name}: ${error.message}\n${output}`;
    throw error;
  } finally {
    app?.kill();
    rmSync(folder, { recursive: true, force: true });
  }
}

const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : Object.keys(APPS)) await check(name);
