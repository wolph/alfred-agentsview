// @ts-check
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const query = require('../workflow/lib/query.js');

/** @type {Date} */
const NOW = new Date(2026, 2, 31, 12, 0, 0);

test('filters are taken out of the text, wherever they stand', () => {
  const parsed = query.parseQuery('project:web spam since:7d eggs agent:codex machine:server sub:');
  assert.equal(parsed.text, 'spam eggs');
  assert.deepEqual(parsed.filters, { project: 'web', since: '7d', agent: 'codex', machine: 'server', subagents: true });
});

test('a filter without a value is dropped and filters nothing', () => {
  assert.deepEqual(query.parseQuery('spam project:'), {
    text: 'spam',
    filters: { project: '', since: '', agent: '', machine: '', subagents: false },
  });
});

test('a filter value may be quoted, also while the closing quote is missing', () => {
  assert.equal(query.parseQuery('project:"my shop" spam').filters.project, 'my shop');
  assert.equal(query.parseQuery('project:"my shop').filters.project, 'my shop');
});

test('other words with a colon stay part of the text', () => {
  for (const text of ['https://example.com/a', 'subproject:web', 'TypeError: spam', 'sub:marine']) {
    assert.equal(query.parseQuery(text).text, text);
  }
});

test('since accepts periods and dates', () => {
  assert.equal(query.resolveSince('12h', NOW)?.getTime(), NOW.getTime() - 12 * 3600e3);
  assert.equal(query.resolveSince('2w', NOW)?.getTime(), NOW.getTime() - 14 * 86400e3);
  assert.equal(query.resolveSince('1m', NOW)?.toDateString(), new Date(2026, 1, 28).toDateString());
  assert.equal(query.resolveSince('2026-01-15', NOW)?.getTime(), new Date(2026, 0, 15).getTime());
});

test('since rejects everything else', () => {
  for (const value of ['7', 'week', '2026-02-30', '2026-13-01', '-7d']) assert.equal(query.resolveSince(value, NOW), null);
});

test('the prefix query quotes every word and extends the last one', () => {
  assert.equal(query.buildPrefixQuery('spam lumber'), '"spam" "lumber"*');
  assert.equal(query.buildPrefixQuery('foo-bar.lumb'), '"foo" "bar" "lumb"*');
  assert.equal(query.buildPrefixQuery('café crème'), '"café" "crème"*');
});

test('there is no prefix query for short, finished or quoted words', () => {
  for (const text of ['spa', 'lumberjack sp', 'lumber.', '"spam lumber', '']) assert.equal(query.buildPrefixQuery(text), '');
});

test('names match exactly first and partially otherwise', () => {
  assert.deepEqual(query.matchNames('my-shop', ['my_shop', 'my_shop_api']), ['my_shop']);
  assert.deepEqual(query.matchNames('SHOP', ['my_shop', 'my_shop_api', 'spam']), ['my_shop', 'my_shop_api']);
  assert.deepEqual(query.matchNames('eggs', ['spam']), []);
});

test('only a single ASCII character is too short', () => {
  assert.equal(query.isTooShort('a'), true);
  assert.equal(query.isTooShort('ab'), false);
  assert.equal(query.isTooShort('蛋'), false);
});
