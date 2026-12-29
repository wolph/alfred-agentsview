// @ts-check
'use strict';

/**
 * Connect the search to Alfred: settings and variables in, Script Filter JSON out.
 *
 * @param {'sessions' | 'deep'} mode
 * @param {string} query
 * @param {(name: string) => any} load
 * @returns {string}
 */
function run(mode, query, load) {
  /** @type {any} */
  const mac = load('mac');
  /** @type {import('./search.js').Request} */
  const request = {
    query,
    sort: mac.environment('sort_order') === 'relevance' ? 'relevance' : 'recency',
    prefixQuery: mac.environment('prefix_query'),
    startError: mac.environment('start_error'),
    baseUrl: mac.baseUrl(),
    hasDesktopApp: mac.exists('/Applications/AgentsView.app') || mac.exists('~/Applications/AgentsView.app'),
    now: new Date(),
  };
  /** @type {any} */
  const library = { query: load('query'), items: load('items') };
  return JSON.stringify(load('search').run(mode, request, { get: mac.get }, mac.indexCache, library));
}

module.exports = { run };
