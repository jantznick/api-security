#!/usr/bin/env node
/**
 * What a new customer does: an empty project, npm install, the lines from the guide, one request.
 * Installs the packed files with each framework, checks the types and that a sample arrives.
 *
 *   node scripts/test-npm-install.mjs [express fastify nestjs next]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pack } from './npm-packages.mjs';

const ES_MODULES = { target: 'es2022', module: 'nodenext', strict: true, noEmit: true };
/** Like "nest new": CommonJS, decorators. */
const NEST = {
  target: 'es2022', module: 'commonjs', moduleResolution: 'node10', strict: true, outDir: 'dist',
  rootDir: '.', types: ['node'], esModuleInterop: true, experimentalDecorators: true, emitDecoratorMetadata: true,
};

const nestApp = (imports, create) => `import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
${imports}
import { ApiGlimpseModule } from '@apiglimpse/nestjs';
@Controller('users')
class Users { @Get(':id') one() { return { id: 1, email: 'jane@example.com' }; } }
@Module({ imports: [ApiGlimpseModule.forRoot()], controllers: [Users] })
class AppModule {}
async function main() {
  const app = await ${create};
  await app.listen(Number(process.env.PORT), '127.0.0.1');
}
main();
`;

const APPS = {
  express: {
    install: ['express', '@types/express', 'typescript', '@types/node'],
    ours: ['shared', 'middleware'],
    files: {
      'package.json': { type: 'module', private: true },
      'tsconfig.json': { compilerOptions: ES_MODULES },
      'app.ts': `import express from 'express';
import { apiSensor } from '@apiglimpse/middleware';
const app = express();
app.use(express.json());
app.use(apiSensor());
app.get('/users/:id', (_req, res) => { res.json({ id: 1, email: 'jane@example.com' }); });
app.listen(Number(process.env.PORT), '127.0.0.1');
`,
    },
    build: ['npx', 'tsc', '--noEmit', 'false', '--outDir', 'dist'],
    start: ['node', 'dist/app.js'],
  },
  fastify: {
    install: ['fastify', 'typescript', '@types/node'],
    ours: ['shared', 'fastify'],
    files: {
      'package.json': { type: 'module', private: true },
      'tsconfig.json': { compilerOptions: ES_MODULES },
      'app.ts': `import Fastify from 'fastify';
import { apiSensor } from '@apiglimpse/fastify';
const app = Fastify();
await app.register(apiSensor());
app.get('/users/:id', async () => ({ id: 1, email: 'jane@example.com' }));
await app.listen({ port: Number(process.env.PORT), host: '127.0.0.1' });
`,
    },
    build: ['npx', 'tsc', '--noEmit', 'false', '--outDir', 'dist'],
    start: ['node', 'dist/app.js'],
  },
  nestjs: {
    install: ['@nestjs/common', '@nestjs/core', '@nestjs/platform-express', 'reflect-metadata', 'rxjs', 'typescript@5', '@types/node'],
    ours: ['shared', 'middleware', 'fastify', 'nestjs'],
    files: {
      'package.json': { private: true },
      'tsconfig.json': { compilerOptions: NEST },
      'app.ts': nestApp('', 'NestFactory.create(AppModule)'),
    },
    build: ['npx', 'tsc'],
    start: ['node', 'dist/app.js'],
  },
  'nestjs-fastify': {
    install: ['@nestjs/common', '@nestjs/core', '@nestjs/platform-fastify', 'reflect-metadata', 'rxjs', 'typescript@5', '@types/node'],
    ours: ['shared', 'middleware', 'fastify', 'nestjs'],
    files: {
      'package.json': { private: true },
      'tsconfig.json': { compilerOptions: NEST },
      'app.ts': nestApp(
        "import { FastifyAdapter } from '@nestjs/platform-fastify';",
        'NestFactory.create(AppModule, new FastifyAdapter())',
      ),
    },
    build: ['npx', 'tsc'],
    start: ['node', 'dist/app.js'],
  },
  next: {
    install: ['next', 'react', 'react-dom', 'typescript@5', '@types/node', '@types/react'],
    ours: ['shared', 'next'],
    files: {
      'package.json': { private: true },
      'app/layout.tsx': 'export default ({ children }: { children: React.ReactNode }) => <html><body>{children}</body></html>;\n',
      'app/users/[id]/route.ts': `import { withApiSensor } from '@apiglimpse/next';
export const GET = withApiSensor(async (_request: Request, _context: { params: Promise<{ id: string }> }) =>
  Response.json({ id: 1, email: 'jane@example.com' }));
`,
      // A word that is not in our list: the route must come from Next.js itself.
      'app/gizmos/route.ts': `import { withApiSensor } from '@apiglimpse/next';
export const GET = withApiSensor(async (request: Request) => Response.json({ from: request.headers.get('origin') }));
`,
    },
    also: '/gizmos',
    build: ['npx', 'next', 'build'],
    start: ['node', 'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1'],
  },
};

/** A host like Vercel: nothing runs between requests, so only work it was told to wait for gets done. */
APPS['next-serverless'] = {
  ...APPS.next,
  files: {
    ...APPS.next.files,
    'host.cjs': `globalThis.setInterval = () => ({ unref() {} });
globalThis[Symbol.for('@next/request-context')] = { get: () => ({ waitUntil() {} }) };
`,
  },
  startEnv: { NODE_OPTIONS: '--require ./host.cjs' },
};

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));

async function freePort() {
  const server = http.createServer();
  const port = await listen(server);
  await new Promise((done) => server.close(done));
  return port;
}

async function check(name, tarballs) {
  const { install, ours, files, also, build, start, startEnv } = APPS[name];
  const folder = mkdtempSync(join(tmpdir(), `install-${name}-`));
  const messages = [];
  const collector = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    messages.push({ key: req.headers['x-api-key'], ...JSON.parse(body) });
    res.writeHead(202).end('{}');
  });
  let app;
  let output = '';
  try {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), typeof content === 'string' ? content : JSON.stringify(content));
    }
    const env = {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      API_SENSOR_KEY: 'ask_test',
      API_SENSOR_AGENT_URL: `http://127.0.0.1:${await listen(collector)}`,
      PORT: String(await freePort()),
    };
    const run = ([command, ...args]) => {
      try {
        execFileSync(command, args, { cwd: folder, env, stdio: 'pipe', encoding: 'utf8' });
      } catch (error) {
        throw new Error(`${command} ${args.join(' ')}\n${error.stdout}\n${error.stderr}`);
      }
    };
    const own = tarballs.filter((file) => ours.some((one) => file.includes(`apiglimpse-${one}-`)));
    run(['npm', 'install', '--no-audit', '--no-fund', ...install, ...own]);
    run(build);
    assert.equal(messages.length, 0, 'building sends nothing');

    app = spawn(start[0], start.slice(1), { cwd: folder, env: { ...env, ...startEnv }, stdio: 'pipe' });
    app.stdout.on('data', (text) => (output += text));
    app.stderr.on('data', (text) => (output += text));
    let answer;
    for (let i = 0; i < 100 && !answer; i += 1) {
      await wait(200);
      answer = await fetch(`http://127.0.0.1:${env.PORT}/users/7`).catch(() => null);
    }
    assert.equal(answer?.status, 200, 'the app answers');
    assert.deepEqual(await answer.json(), { id: 1, email: 'jane@example.com' });

    const samples = () => messages.flatMap((message) => message.samples);
    for (let i = 0; i < 50 && !samples().length; i += 1) await wait(100);
    assert.equal(samples().length, 1);
    const [sample] = samples();
    assert.equal(messages[0].key, 'ask_test');
    assert.equal(sample.path, '/users/{id}');
    assert.equal(sample.response.bodyShape.properties.email.format, 'email');
    if (also) {
      await fetch(`http://127.0.0.1:${env.PORT}${also}`);
      for (let i = 0; i < 50 && samples().length < 2; i += 1) await wait(100);
      assert.equal(samples()[1]?.path, also);
    }
    assert.ok(!JSON.stringify(messages).includes('jane'), 'no value was sent');
    await wait(200);
    assert.equal(output.match(/API Glimpse: connected\./g)?.length, 1, 'one line in the log');
    console.log(`ok ${name}`);
  } catch (error) {
    error.message = `${name}: ${error.message}\n${output}`;
    throw error;
  } finally {
    app?.kill();
    collector.close();
    collector.closeAllConnections();
    rmSync(folder, { recursive: true, force: true });
  }
}

const wanted = process.argv.slice(2);
const tarballs = pack(mkdtempSync(join(tmpdir(), 'packed-')));
for (const name of wanted.length ? wanted : Object.keys(APPS)) await check(name, tarballs);
