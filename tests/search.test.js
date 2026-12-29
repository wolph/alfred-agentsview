// @ts-check
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const items = require('../workflow/lib/items.js');
const query = require('../workflow/lib/query.js');
const search = require('../workflow/lib/search.js');
const { AGENTS, MACHINES, PROJECTS, match, result, session } = require('./fixtures.js');

/** @typedef {{path: string, parameters: any}} Call */

/**
 * @param {string} text
 * @param {Record<string, any>} responses A value or a function of the parameters per path.
 * @param {{mode?: 'sessions' | 'deep', request?: object, stored?: any}} [options]
 * @returns {{output: any, calls: Call[], written: any[]}}
 */
function perform(text, responses, options = {}) {
  /** @type {Call[]} */
  const calls = [];
  /** @type {any[]} */
  const written = [];
  /** @type {Record<string, any>} */
  const known = {
    '/machines': MACHINES,
    '/projects': PROJECTS,
    '/agents': AGENTS,
    '/sessions/sidebar-index': { sessions: [] },
    ...responses,
  };
  /** @type {import('../workflow/lib/search.js').Api} */
  const api = {
    get(path, parameters) {
      calls.push({ path, parameters });
      /** @type {any} */
      const response = known[path];
      return typeof response === 'function' ? response(parameters) : response;
    },
  };
  /** @type {any} */
  const request = {
    query: text,
    sort: 'recency',
    prefixQuery: '',
    startError: '',
    baseUrl: 'http://localhost:1',
    hasDesktopApp: true,
    now: new Date('2026-03-02T12:00:00Z'),
    ...options.request,
  };
  /** @type {any} */
  const cache = { read: () => options.stored || null, write: (/** @type {any} */ value) => written.push(value) };
  return { output: search.run(options.mode || 'sessions', request, api, cache, { query, items }), calls, written };
}

/**
 * @param {string} kind
 * @returns {() => never}
 */
function failing(kind) {
  return () => {
    throw Object.assign(new Error('spam'), { kind });
  };
}

/**
 * @param {number} count
 * @param {string} [prefix]
 * @returns {any[]}
 */
function many(count, prefix = 's') {
  return Array.from({ length: count }, (_, index) => result(`${prefix}${index}`));
}

/** @type {(output: any) => string[]} */
const titles = (output) => output.items.map((/** @type {any} */ item) => item.title);

test('an empty query lists recent main sessions, also those with one prompt', () => {
  const { output, calls } = perform('', {
    '/sessions': { sessions: [session('a'), session('mate')] },
    '/sessions/sidebar-index': { sessions: [{ id: 'a' }, { id: 'mate', is_teammate: true }] },
    '/sessions/mate': { first_message: '<teammate-message teammate_id="team-lead"> Count the spam.' },
  });
  assert.deepEqual(titles(output), ['Session a']);
  assert.match(output.items[0].subtitle, /spam · claude · 12 messages$/);
  assert.equal(calls.find((call) => call.path === '/sessions')?.parameters.include_one_shot, true);
});

test('a session search shows a clean snippet and links to the matching message', () => {
  const { output } = perform('lumberjack', { '/search': { results: many(10) } });
  assert.equal(output.rerun, undefined);
  assert.equal(output.items[0].arg, 'http://localhost:1/sessions/s0?msg=7');
  assert.match(output.items[0].subtitle, /\.\.\.the lumberjack is fine\.\.\.$/);
  assert.equal(output.items[0].mods.ctrl.arg, 'agentsview://sessions/s0?msg=7');
});

test('a name match links to the session, and its id is encoded', () => {
  const { output } = perform('lumberjack', { '/search': { results: [result('server~codex:1', { ordinal: -1 })] } });
  assert.equal(output.items[0].arg, 'http://localhost:1/sessions/server~codex%3A1');
});

test('the session that leads a team is a main session', () => {
  /** @type {Record<string, any>} */
  const responses = {
    '/search': { results: [result('lead'), result('mate')] },
    '/sessions/sidebar-index': { sessions: [{ id: 'lead', is_teammate: true }, { id: 'mate', is_teammate: true }] },
    '/sessions/lead': { first_message: 'Another Claude session sent a message: <teammate-message teammate_id="eggs"> Done.' },
    '/sessions/mate': { first_message: '<teammate-message teammate_id="team-lead"> Count the spam.' },
  };
  const { output, written } = perform('jack', responses);
  assert.deepEqual(titles(output), ['Session lead']);
  const again = perform('jack', responses, { stored: written[written.length - 1] });
  assert.deepEqual(titles(again.output), ['Session lead']);
  assert.deepEqual(again.calls.map((call) => call.path), ['/machines', '/search']);
});

test('subagent sessions are hidden, and sub: brings them back', () => {
  /** @type {Record<string, any>} */
  const responses = {
    '/search': { results: [result('main'), result('child'), result('other')] },
    '/sessions/sidebar-index': {
      sessions: [{ id: 'main' }, { id: 'child', relationship_type: 'subagent' }, { id: 'other', relationship_type: 'subagent' }],
    },
  };
  assert.deepEqual(titles(perform('jack', responses).output), ['Session main']);
  const shown = perform('jack sub:', responses);
  assert.equal(shown.output.items.length, 3);
  assert.equal(shown.calls.some((call) => call.path === '/sessions/sidebar-index'), false);
});

test('the session index is only fetched for an unknown session', () => {
  /** @type {any} */
  const stored = { baseUrl: 'http://localhost:1', main: ['a'], subagents: ['b'], unverified: [] };
  const known = perform('jack', { '/search': { results: [result('a'), result('b')] } }, { stored });
  assert.deepEqual(titles(known.output), ['Session a']);
  assert.equal(known.written.length, 0);
  const unknown = perform('jack', { '/search': { results: [result('a'), result('c')] } }, { stored });
  assert.deepEqual(titles(unknown.output), ['Session a', 'Session c']);
  assert.deepEqual(unknown.written[0].main, ['a', 'c']);
  const otherServer = perform('jack', { '/search': { results: [result('a')] } }, { stored: { ...stored, baseUrl: 'http://other' } });
  assert.equal(otherServer.written.length, 1);
});

test('more pages are read when hidden sessions leave the list short', () => {
  const { output, calls } = perform('jack', {
    '/search': (/** @type {any} */ { cursor }) => ({ results: cursor === 0 ? many(100, 'child') : many(50) }),
    '/sessions/sidebar-index': { sessions: many(100, 'child').map((row) => ({ id: row.session_id, relationship_type: 'subagent' })) },
  });
  assert.equal(output.items.length, 40);
  assert.deepEqual(calls.filter((call) => call.path === '/search').map((call) => call.parameters.cursor), [0, 100]);
});

test('few whole-word matches lead to a second run that adds prefix matches', () => {
  /** @type {Record<string, any>} */
  const responses = {
    '/search': (/** @type {any} */ { q }) => ({ results: q.endsWith('*') ? [result('a'), result('b')] : [result('a')] }),
  };
  const first = perform('lumberj', responses).output;
  assert.deepEqual([titles(first), first.rerun, first.variables], [['Session a'], 0.1, { prefix_query: 'lumberj' }]);
  const second = perform('lumberj', responses, { request: { prefixQuery: 'lumberj' } }).output;
  assert.deepEqual([titles(second), second.rerun], [['Session a', 'Session b'], undefined]);
  const typedOn = perform('lumberja', responses, { request: { prefixQuery: 'lumberj' } }).output;
  assert.equal(typedOn.rerun, 0.1);
});

test('a slow prefix search keeps the whole-word matches and says so', () => {
  const { output } = perform(
    'lumberj',
    { '/search': (/** @type {any} */ { q }) => (q.endsWith('*') ? failing('timeout')() : { results: [result('a')] }) },
    { request: { prefixQuery: 'lumberj' } },
  );
  assert.deepEqual(titles(output), ['Session a', 'Not every session was searched']);
});

test('filters reach the search or are applied to its results', () => {
  const { output, calls } = perform('jack project:spam agent:codex machine:server since:2026-02-01', {
    '/search': {
      results: [
        result('yes', { agent: 'codex', machine: 'server' }),
        result('agent', { machine: 'server' }),
        result('machine', { agent: 'codex' }),
        result('old', { agent: 'codex', machine: 'server', session_ended_at: '2026-01-31T00:00:00Z' }),
      ],
    },
  });
  assert.deepEqual(titles(output), ['Session yes']);
  /** @type {any} */
  const parameters = calls.find((call) => call.path === '/search')?.parameters;
  assert.equal(parameters.project, 'spam');
  assert.match(parameters.date_from, /^2026-01-3[01]$/);
});

test('machine: accepts a label, an id and local', () => {
  for (const value of ['laptop', 'local']) {
    const { calls } = perform(`machine:${value}`, { '/sessions': { sessions: [] } });
    assert.equal(calls.find((call) => call.path === '/sessions')?.parameters.machine, 'machine-1');
  }
});

test('a value that stands for several projects is filtered here', () => {
  const { output, calls } = perform('project:shop', {
    '/sessions': { sessions: [session('a', { project: 'my_shop' }), session('b'), session('c', { project: 'my_shop_api' })] },
  });
  assert.deepEqual(titles(output), ['Session a', 'Session c']);
  assert.equal(calls.find((call) => call.path === '/sessions')?.parameters.project, undefined);
});

test('unknown filter values are named', () => {
  assert.deepEqual(titles(perform('project:eggs', {}).output), ['No project matches "eggs"']);
  assert.deepEqual(titles(perform('since:soon', {}).output), ['"soon" is not a period or a date']);
});

test('actions that need this Mac are blocked for sessions of another machine', () => {
  const { mods } = perform('', { '/sessions': { sessions: [session('a', { machine: 'server' })] } }).output.items[0];
  assert.deepEqual([mods.cmd.valid, mods.shift.valid, mods.alt.valid], [false, false, true]);
  assert.match(mods.cmd.subtitle, /on server/);
});

test('ctrl is blocked without the desktop app', () => {
  const { output } = perform('', { '/sessions': { sessions: [session('a')] } }, { request: { hasDesktopApp: false } });
  assert.equal(output.items[0].mods.ctrl.valid, false);
});

test('deep search shows every match with the place it was found', () => {
  const { output, calls } = perform('lumberjack', { '/search/content': { matches: [match('a'), match('a', { ordinal: 9 })] } }, { mode: 'deep' });
  assert.deepEqual(output.items.map((/** @type {any} */ item) => item.arg.split('?')[1]), ['msg=3', 'msg=9']);
  assert.match(output.items[0].subtitle, /Bash tool output · Session a/);
  assert.equal(calls.find((call) => call.path === '/search/content')?.parameters.mode, 'substring');
});

test('deep search waits for three characters', () => {
  assert.deepEqual(titles(perform('ab', {}, { mode: 'deep' }).output), ['Deep search']);
});

test('a service that is down offers to start it, with the query kept', () => {
  const { output } = perform('jack since:7d', { '/machines': failing('refused') }, { mode: 'deep', request: { startError: 'no reason given' } });
  assert.equal(output.items[0].arg, 'jack since:7d');
  assert.equal(output.items[0].variables.action, 'start-deep');
  assert.equal(output.items[0].subtitle, 'no reason given');
});

test('other failures are shown and never thrown', () => {
  assert.deepEqual(titles(perform('jack', { '/search': failing('timeout') }).output), ['AgentsView took too long to answer']);
  assert.deepEqual(titles(perform('jack', { '/search': failing('status') }).output), ['AgentsView returned an error']);
});

test('a snippet starts close to its match', () => {
  /** @type {string} */
  const lead = 'spam and eggs and spam and eggs and more spam ';
  assert.equal(items.excerpt(`${lead}the <mark>lumberjack</mark> sings`, 'lumber'), '...and more spam the lumberjack sings');
  assert.equal(items.excerpt(`${lead}the Lumberjack sings`, 'the lumberjack'), '...eggs and more spam the Lumberjack sings');
  assert.equal(items.excerpt(`${lead}no match`, 'parrot'), `${lead}no match`);
  assert.equal(items.excerpt('/x'.repeat(40) + 'lumberjack', 'lumberjack'), '...lumberjack');
  assert.equal(items.excerpt('', 'parrot'), '');
});

test('moments are short and leave out what is obvious', () => {
  /** @type {Date} */
  const now = new Date(2026, 2, 2, 12, 0);
  assert.equal(items.formatMoment(new Date(2026, 2, 2, 9, 5).toISOString(), now), 'today 09:05');
  assert.equal(items.formatMoment(new Date(2026, 1, 27, 9, 5).toISOString(), now), '27 Feb 09:05');
  assert.equal(items.formatMoment(new Date(2025, 1, 27, 9, 5).toISOString(), now), '27 Feb 2025');
  assert.equal(items.formatMoment('', now), '');
});
