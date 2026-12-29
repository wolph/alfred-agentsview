// @ts-check
'use strict';

/** @type {string} */
const LOCAL = 'machine-1';

/** @type {any} */
const MACHINES = { machines: [LOCAL, 'server'], machine_labels: { [LOCAL]: 'laptop' }, machine_aliases: { local: LOCAL } };
/** @type {any} */
const PROJECTS = { projects: [{ name: 'my_shop' }, { name: 'my_shop_api' }, { name: 'spam' }] };
/** @type {any} */
const AGENTS = { agents: [{ name: 'claude' }, { name: 'claude-ai' }, { name: 'codex' }] };

/**
 * @param {string} id
 * @param {object} [changes]
 * @returns {any} One result of the session search.
 */
function result(id, changes = {}) {
  return {
    session_id: id,
    project: 'spam',
    agent: 'claude',
    machine: LOCAL,
    name: `Session ${id}`,
    ordinal: 7,
    session_ended_at: '2026-03-01T10:00:00Z',
    snippet: '...the <mark>lumberjack</mark>\n is fine...',
    ...changes,
  };
}

/**
 * @param {string} id
 * @param {object} [changes]
 * @returns {any} One entry of the session list.
 */
function session(id, changes = {}) {
  return {
    id,
    project: 'spam',
    agent: 'claude',
    machine: LOCAL,
    display_name: `Session ${id}`,
    ended_at: '2026-03-01T10:00:00Z',
    message_count: 12,
    ...changes,
  };
}

/**
 * @param {string} id
 * @param {object} [changes]
 * @returns {any} One match of the content search.
 */
function match(id, changes = {}) {
  return {
    session_id: id,
    project: 'spam',
    agent: 'claude',
    machine: LOCAL,
    display_name: `Session ${id}`,
    location: 'tool_result',
    tool_name: 'Bash',
    ordinal: 3,
    timestamp: '2026-03-01T10:00:00Z',
    snippet: 'lumberjack',
    ...changes,
  };
}

module.exports = { AGENTS, LOCAL, MACHINES, PROJECTS, match, result, session };
