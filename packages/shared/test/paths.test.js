import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanPath, createSample, pathToSend, routeTemplate } from '../src/index.js';
import { PATH_WORDS } from '../src/pathWords.js';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/paths.json', import.meta.url), 'utf8'));

it('cleans a path down to ordinary words', () => {
  assert.equal(PATH_WORDS.trim().split(/\s+/).join(' '), fixture.words);
  for (const { path, sent } of fixture.clean) {
    assert.equal(cleanPath(path), sent, path);
    const sample = JSON.stringify(createSample({ path }));
    for (const value of fixture.neverSent) assert.ok(!sample.includes(value), `${value} was sent for ${path}`);
  }
  assert.equal(cleanPath('/gizmos/7'), '/{value}/{id}');
  assert.equal(cleanPath('/gizmos/7', ['gizmos']), '/gizmos/{id}');
});

it('writes every kind of route the same way', () => {
  for (const [route, sent] of [
    ['/users/:id', '/users/{id}'],
    ['/users/:id(\\d+)/edit', '/users/{id}/edit'],
    ['/users/:id(^(a|b)/?$)?', '/users/{id}'],
    ['/at/:hour(^\\d{2})h:minute(^\\d{2})m', '/at/{hour}h{minute}m'],
    ['/files/*', '/files/{rest}'],
    ['/files/*rest', '/files/{rest}'],
    ['*', '/{rest}'],
    ['/a::b/', '/a:b'],
    ['', '/'],
  ]) {
    assert.equal(routeTemplate(route), sent, route);
  }
});

it('sends the route, a cleaned path or "unmatched"', () => {
  const path = '/users/jane';
  assert.equal(pathToSend({ route: '/users/{id}', path, statusCode: 401 }), '/users/{id}');
  assert.equal(pathToSend({ route: null, path, statusCode: 404 }), 'unmatched');
  assert.equal(pathToSend({ route: null, path, statusCode: 200 }), '/users/{value}'); // answered without a route: files, a proxy
  assert.equal(pathToSend({ route: undefined, path, statusCode: 404 }), '/users/{value}'); // a gateway can't know
  assert.equal(pathToSend({ route: '/{rest}', path, statusCode: 200 }), '/{rest}');
  assert.equal(pathToSend({ route: '/{rest}', path, statusCode: 404 }), 'unmatched');
});
