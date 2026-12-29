// @ts-check
'use strict';

// These tests run the real scripts under osascript, against a stand-in for AgentsView.

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const { promisify } = require('node:util');
const { MACHINES, match, result, session } = require('./fixtures.js');

/** @type {string} */
const WORKFLOW = path.join(__dirname, '..', 'workflow');
/** @type {any} */
const options = { skip: process.platform !== 'darwin' && 'osascript only exists on macOS' };

/** @type {{method: string, url: string, body: string, origin: string | undefined}[]} */
let requests = [];
/** @type {Record<string, any>} */
let responses = {};
/** @type {string} */
let baseUrl = '';
/** @type {string} */
let cache = '';

/** @type {http.Server} */
const server = http.createServer((request, response) => {
  /** @type {string} */
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    requests.push({ method: request.method || '', url: request.url || '', body, origin: request.headers.origin });
    /** @type {string} */
    const route = (request.url || '').split('?')[0].replace('/api/v1', '');
    /** @type {any} */
    const answer = route === '/machines' && !responses[route] ? MACHINES : responses[route];
    if (typeof answer === 'string') return response.end(answer);
    response.statusCode = answer ? answer.status || 200 : 404;
    response.end(JSON.stringify(answer || { error: 'session not found' }));
  });
});

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  baseUrl = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  cache = fs.mkdtempSync(path.join(os.tmpdir(), 'alfred agentsview '));
});

after(() => {
  server.close();
  fs.rmSync(cache, { recursive: true });
});

beforeEach(() => {
  requests = [];
  responses = {};
});

/**
 * @param {string} script
 * @param {string} argument
 * @param {Record<string, string>} [variables]
 * @returns {Promise<string>}
 */
async function execute(script, argument, variables = {}) {
  const { stdout } = await promisify(execFile)(path.join(WORKFLOW, script), [argument], {
    cwd: WORKFLOW,
    env: { PATH: '/usr/bin:/bin', HOME: os.homedir(), alfred_workflow_cache: cache, agentsview_url: `${baseUrl}/`, ...variables },
  });
  return stdout.trim();
}

test('session search returns Script Filter JSON and caches the index', options, async () => {
  responses = {
    '/search': { results: [result('spam'), result('child')] },
    '/sessions/sidebar-index': { sessions: [{ id: 'spam' }, { id: 'child', relationship_type: 'subagent' }] },
  };
  /** @type {any} */
  const output = JSON.parse(await execute('search-sessions.js', 'œufs & "spam"', { sort_order: 'relevance' }));
  assert.equal(output.items.length, 1);
  assert.equal(output.items[0].arg, `${baseUrl}/sessions/spam?msg=7`);
  /** @type {URL} */
  const url = new URL(requests.find((request) => request.url.includes('/search'))?.url || '', baseUrl);
  assert.equal(url.searchParams.get('q'), 'œufs & "spam"');
  assert.equal(url.searchParams.get('sort'), 'relevance');

  requests = [];
  await execute('search-sessions.js', 'spam');
  assert.equal(requests.some((request) => request.url.includes('sidebar-index')), false);
});

test('deep search returns Script Filter JSON', options, async () => {
  responses = { '/search/content': { matches: [match('spam')] }, '/sessions/sidebar-index': { sessions: [] } };
  /** @type {any} */
  const output = JSON.parse(await execute('search-deep.js', 'lumberjack'));
  assert.equal(output.items[0].title, 'lumberjack');
});

test('recent sessions work without a query', options, async () => {
  responses = { '/sessions': { sessions: [session('spam')] }, '/sessions/sidebar-index': { sessions: [] } };
  /** @type {any} */
  const output = JSON.parse(await execute('search-sessions.js', ''));
  assert.equal(output.items[0].title, 'Session spam');
});

test('a closed port offers to start AgentsView', options, async () => {
  /** @type {any} */
  const output = JSON.parse(await execute('search-sessions.js', 'spam', { agentsview_url: 'http://127.0.0.1:9' }));
  assert.equal(output.items[0].variables.action, 'start-sessions');
});

test('another web server on the port is reported', options, async () => {
  responses = { '/machines': '<html></html>' };
  /** @type {any} */
  const output = JSON.parse(await execute('search-sessions.js', 'spam'));
  assert.match(output.items[0].subtitle, /is not from AgentsView/);
});

test('resume posts to AgentsView without skipping permissions', options, async () => {
  responses = { '/sessions/codex%3A1/resume': { launched: true, command: 'spam' } };
  assert.equal(await execute('act.js', 'codex:1', { action: 'resume' }), '');
  assert.deepEqual(requests[0], { method: 'POST', url: '/api/v1/sessions/codex%3A1/resume', body: '{}', origin: baseUrl });
});

test('a failed resume gives its reason', options, async () => {
  responses = { '/sessions/a/resume': { launched: false, command: 'spam', error: 'no terminal' } };
  assert.equal(await execute('act.js', 'a', { action: 'resume' }), 'The session was not resumed: no terminal');
  assert.equal(await execute('act.js', 'b', { action: 'resume' }), 'session not found');
});

// This replaces the clipboard, so it only runs on a machine nobody is using.
test('the resume command is copied', { skip: options.skip || (!process.env.CI && 'replaces the clipboard') }, async () => {
  responses = { '/sessions/a/resume': { launched: false, command: "cd '/spam' && claude --resume a" } };
  assert.match(await execute('act.js', 'a', { action: 'copy' }), /^Copied: cd/);
  assert.equal(requests[0].body, '{"command_only":true}');
  assert.equal((await promisify(execFile)('/usr/bin/pbpaste')).stdout, "cd '/spam' && claude --resume a");
});

test('a project folder that is gone is reported', options, async () => {
  responses = { '/sessions/a/directory': { path: '/spam/eggs' } };
  assert.equal(await execute('act.js', 'a', { action: 'folder' }), 'The project folder no longer exists: /spam/eggs');
});

test('a project folder that would start a program is not opened', options, async () => {
  for (const name of ['Spam.app', 'spam.command', 'link']) {
    /** @type {string} */
    const target = path.join(cache, name);
    if (name.endsWith('.app')) fs.mkdirSync(target);
    else if (name === 'link') fs.symlinkSync(path.join(cache, 'Spam.app'), target);
    else fs.writeFileSync(target, '#!/bin/sh\n', { mode: 0o755 });
    responses = { '/sessions/a/directory': { path: target } };
    assert.match(await execute('act.js', 'a', { action: 'folder' }), /^Not opened, because it is not a plain folder/);
  }
});

test('start waits until the service answers', options, async () => {
  /** @type {string} */
  const program = path.join(cache, 'slow');
  fs.writeFileSync(program, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  /** @type {http.Server} */
  const late = http.createServer((_request, response) => response.end('{}'));
  await new Promise((resolve) => late.listen(0, '127.0.0.1', () => resolve(undefined)));
  /** @type {number} */
  const port = /** @type {import('node:net').AddressInfo} */ (late.address()).port;
  await new Promise((resolve) => late.close(resolve));
  setTimeout(() => late.listen(port, '127.0.0.1'), 1500);
  /** @type {any} */
  const output = JSON.parse(
    await execute('act.js', 'spam', { action: 'start-sessions', agentsview_path: program, agentsview_url: `http://127.0.0.1:${port}` }),
  );
  late.close();
  assert.equal(output.alfredworkflow.variables.start_error, '');
});

test('start does not wait for the service that stays behind', options, async () => {
  /** @type {string} */
  const program = path.join(cache, 'service');
  fs.writeFileSync(program, '#!/bin/sh\nsleep 20 &\necho $! > "$0.pid"\n', { mode: 0o755 });
  /** @type {number} */
  const started = Date.now();
  await execute('act.js', 'spam', { action: 'start-sessions', agentsview_path: program });
  assert.ok(Date.now() - started < 10e3);
  process.kill(Number(fs.readFileSync(`${program}.pid`, 'utf8')));
});

test('start runs the configured program and hands the query back', options, async () => {
  /** @type {string} */
  const program = path.join(cache, "agent's view");
  fs.writeFileSync(program, '#!/bin/sh\necho "$@" > "$0.called"\n', { mode: 0o755 });
  /** @type {any} */
  const output = JSON.parse(await execute('act.js', 'jack since:7d', { action: 'start-deep', agentsview_path: program }));
  assert.deepEqual(output, { alfredworkflow: { arg: 'jack since:7d', variables: { start_error: '', action: '' } } });
  assert.equal(fs.readFileSync(`${program}.called`, 'utf8'), 'daemon start\n');
});

test('a start that fails or finds no program gives the reason', options, async () => {
  /** @type {string} */
  const program = path.join(cache, 'broken');
  fs.writeFileSync(program, '#!/bin/sh\necho "fatal: port in use" >&2\nexit 1\n', { mode: 0o755 });
  /** @type {any} */
  const failed = JSON.parse(await execute('act.js', 'spam', { action: 'start-sessions', agentsview_path: program }));
  assert.equal(failed.alfredworkflow.variables.start_error, 'AgentsView did not start: fatal: port in use');
  /** @type {any} */
  const missing = JSON.parse(await execute('act.js', 'spam', { action: 'start-sessions', agentsview_path: '/spam' }));
  assert.match(missing.alfredworkflow.variables.start_error, /is not a program/);
});
