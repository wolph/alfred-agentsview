// @ts-check
'use strict';

/** @typedef {import('./items.js').SessionRow} SessionRow */
/** @typedef {import('./items.js').MatchRow} MatchRow */
/** @typedef {import('./items.js').AlfredItem} AlfredItem */
/** @typedef {import('./items.js').Context} Context */
/** @typedef {import('./query.js').Filters} Filters */

/**
 * @typedef {object} Api
 * @property {(path: string, parameters: Record<string, string | number | boolean>, timeout: number) => any} get
 *   Returns the decoded response, or throws an error with a `kind` property.
 */

/**
 * @typedef {object} IndexCache
 * @property {() => any} read
 * @property {(value: object) => void} write
 */

/**
 * @typedef {object} Request
 * @property {string} query
 * @property {string} sort
 * @property {string} prefixQuery The query that already had its first, whole-word pass.
 * @property {string} startError
 * @property {string} baseUrl
 * @property {boolean} hasDesktopApp
 * @property {Date} now
 */

/** @typedef {{items: AlfredItem[], rerun?: number, variables?: Record<string, string>, skipknowledge?: boolean}} Output */

/** @typedef {{query: any, items: any}} Library */

/** @type {number} */
const ROW_LIMIT = 40;
/** @type {number[]} */
const PAGE_SIZES = [100, 500, 500];
/** @type {number} */
const LIST_SIZE = 200;
/** @type {number} */
const FEW_ROWS = 10;
/** @type {Record<string, number>} */
const TIMEOUT_SECONDS = { lookup: 3, exact: 10, prefix: 6, deep: 30 };

/** An error whose message is meant for the person at the keyboard. */
class SearchProblem extends Error {
  /**
   * @param {string} title
   * @param {string} [subtitle]
   */
  constructor(title, subtitle = '') {
    super(title);
    /** @type {string} */
    this.subtitle = subtitle;
  }
}

/** @typedef {{baseUrl: string, main: string[], subagents: string[], unverified: string[]}} StoredIndex */

/**
 * AgentsView marks every session that holds teammate messages, which includes
 * the session that leads the team. Only a teammate is opened by its lead.
 *
 * @param {Api} api
 * @param {string} id
 * @returns {boolean}
 */
function isOpenedByLead(api, id) {
  /** @type {string} */
  const opening = api.get(`/sessions/${encodeURIComponent(id)}`, {}, TIMEOUT_SECONDS.lookup).first_message || '';
  return /^\s*<teammate-message[^>]*\steammate_id="team-lead"/.test(opening);
}

/**
 * Tell subagent sessions from main sessions. The search route does not say
 * which is which, so the answer comes from the session index. The index is
 * large, so it is cached and only fetched again for an unknown session.
 *
 * @param {Api} api
 * @param {IndexCache} cache
 * @param {string} baseUrl
 * @returns {(ids: string[]) => Set<string>}
 */
function createSubagentLookup(api, cache, baseUrl) {
  /** @type {StoredIndex | null} */
  const read = cache.read();
  /** @type {StoredIndex} */
  const stored =
    read && read.baseUrl === baseUrl && read.main && read.subagents && read.unverified
      ? read
      : { baseUrl, main: [], subagents: [], unverified: [] };
  /** @type {Set<string>} */
  const main = new Set(stored.main);
  /** @type {Set<string>} */
  const subagents = new Set(stored.subagents);
  /** @type {Set<string>} */
  const unverified = new Set(stored.unverified);

  /** @type {(ids: string[]) => void} */
  const refresh = (ids) => {
    /** @type {any} */
    const index = api.get(
      '/sessions/sidebar-index',
      { include_children: true, include_one_shot: true, include_automated: true },
      TIMEOUT_SECONDS.exact,
    );
    for (const session of index.sessions || []) {
      if (session.relationship_type === 'subagent') {
        subagents.add(session.id);
        main.delete(session.id);
        unverified.delete(session.id);
      } else if (session.is_teammate && !subagents.has(session.id) && !main.has(session.id)) {
        unverified.add(session.id);
      } else if (!subagents.has(session.id) && !unverified.has(session.id)) {
        main.add(session.id);
      }
    }
    // A session that the index leaves out would cause a new fetch every time.
    for (const id of ids) if (!subagents.has(id) && !unverified.has(id)) main.add(id);
  };

  return (ids) => {
    /** @type {boolean} */
    const hasUnknown = ids.some((id) => !main.has(id) && !subagents.has(id) && !unverified.has(id));
    if (hasUnknown) refresh(ids);
    /** @type {string[]} */
    const pending = ids.filter((id) => unverified.has(id));
    for (const id of pending) {
      (isOpenedByLead(api, id) ? subagents : main).add(id);
      unverified.delete(id);
    }
    if (hasUnknown || pending.length > 0) {
      cache.write({ baseUrl, main: [...main], subagents: [...subagents], unverified: [...unverified] });
    }
    return new Set(ids.filter((id) => subagents.has(id)));
  };
}

/**
 * Translate the typed filters into names that AgentsView knows.
 *
 * @param {Filters} filters
 * @param {Api} api
 * @param {{machines: string[], labels: Record<string, string>, local: string}} machines
 * @param {Library} library
 * @param {Date} now
 * @returns {{projects: string[], agents: string[], machines: string[], since: Date | null, subagents: boolean}}
 */
function resolveFilters(filters, api, machines, library, now) {
  /** @type {(value: string, names: string[], kind: string) => string[]} */
  const resolve = (value, names, kind) => {
    if (!value) return [];
    /** @type {string[]} */
    const found = library.query.matchNames(value, names.filter(Boolean));
    if (found.length === 0) throw new SearchProblem(`No ${kind} matches "${value}"`);
    return found;
  };
  /** @type {(path: string, key: string) => string[]} */
  const names = (path, key) =>
    (api.get(path, {}, TIMEOUT_SECONDS.lookup)[key] || []).map((/** @type {any} */ entry) => entry.name);

  /** @type {string[]} */
  let machineIds = [];
  if (filters.machine) {
    /** @type {(id: string) => string} */
    const label = (id) => machines.labels[id] || id;
    /** @type {string[]} */
    const labels =
      filters.machine.toLowerCase() === 'local'
        ? [label(machines.local)]
        : resolve(filters.machine, machines.machines.map(label), 'machine');
    machineIds = machines.machines.filter((id) => labels.includes(label(id)));
  }
  /** @type {Date | null} */
  const since = filters.since ? library.query.resolveSince(filters.since, now) : null;
  if (filters.since && !since) {
    throw new SearchProblem(`"${filters.since}" is not a period or a date`, 'Try since:12h, since:7d, since:2w or since:2026-12-01');
  }
  return {
    projects: filters.project ? resolve(filters.project, names('/projects', 'projects'), 'project') : [],
    agents: filters.agent ? resolve(filters.agent, names('/agents', 'agents'), 'agent') : [],
    machines: machineIds,
    since,
    subagents: filters.subagents,
  };
}

/** @typedef {ReturnType<typeof resolveFilters>} ResolvedFilters */

/**
 * @param {ResolvedFilters} filters
 * @returns {(row: SessionRow) => boolean}
 */
function createRowFilter(filters) {
  return (row) =>
    (filters.projects.length === 0 || filters.projects.includes(row.project)) &&
    (filters.agents.length === 0 || filters.agents.includes(row.agent)) &&
    (filters.machines.length === 0 || filters.machines.includes(row.machine)) &&
    (!filters.since || new Date(row.endedAt).getTime() >= filters.since.getTime());
}

/**
 * The filters that the session list and the content search both understand.
 *
 * @param {ResolvedFilters} filters
 * @returns {Record<string, string | boolean>}
 */
function serverFilters(filters) {
  /** @type {Record<string, string | boolean>} */
  const parameters = { include_one_shot: true, include_automated: true };
  if (filters.subagents) parameters.include_children = true;
  if (filters.projects.length === 1) parameters.project = filters.projects[0];
  if (filters.agents.length > 0) parameters.agent = filters.agents.join(',');
  if (filters.machines.length > 0) parameters.machine = filters.machines.join(',');
  if (filters.since) parameters.active_since = filters.since.toISOString();
  return parameters;
}

/**
 * Drop what the server let through: other projects when a filter value stands
 * for several, and the subagent sessions that it does not count as children.
 *
 * @template {SessionRow} Row
 * @param {Row[]} rows
 * @param {ResolvedFilters} filters
 * @param {(ids: string[]) => Set<string>} findSubagents
 * @returns {Row[]}
 */
function keepWanted(rows, filters, findSubagents) {
  /** @type {Row[]} */
  const accepted = rows.filter(createRowFilter({ ...filters, since: null }));
  /** @type {Set<string>} */
  const hidden = filters.subagents ? new Set() : findSubagents(accepted.map((row) => row.id));
  return accepted.filter((row) => !hidden.has(row.id)).slice(0, ROW_LIMIT);
}

/**
 * @param {Api} api
 * @param {ResolvedFilters} filters
 * @param {(ids: string[]) => Set<string>} findSubagents
 * @returns {SessionRow[]}
 */
function fetchRecent(api, filters, findSubagents) {
  /** @type {any} */
  const response = api.get('/sessions', { ...serverFilters(filters), limit: LIST_SIZE }, TIMEOUT_SECONDS.exact);
  /** @type {SessionRow[]} */
  const rows = (response.sessions || [])
    .map((/** @type {any} */ session) => ({
      id: session.id,
      name: session.display_name || session.first_message || '',
      project: session.project,
      agent: session.agent,
      machine: session.machine,
      endedAt: session.ended_at || session.started_at || '',
      ordinal: -1,
      snippet: '',
      messageCount: session.message_count,
    }));
  return keepWanted(rows, filters, findSubagents);
}

/**
 * Collect the best match per session. The route only filters on project and
 * date, so the rest is filtered here and more pages are read when needed.
 *
 * @param {Api} api
 * @param {string} searchText
 * @param {ResolvedFilters} filters
 * @param {string} sort
 * @param {(ids: string[]) => Set<string>} findSubagents
 * @param {number} timeout
 * @returns {SessionRow[]}
 */
function fetchSessions(api, searchText, filters, sort, findSubagents, timeout) {
  /** @type {(row: SessionRow) => boolean} */
  const accepts = createRowFilter(filters);
  /** @type {Record<string, string | number>} */
  const parameters = { q: searchText, sort };
  if (filters.projects.length === 1) parameters.project = filters.projects[0];
  // The route compares calendar days, createRowFilter compares the exact time.
  if (filters.since) parameters.date_from = new Date(filters.since.getTime() - 86400e3).toISOString().slice(0, 10);
  /** @type {SessionRow[]} */
  const rows = [];
  /** @type {number} */
  let cursor = 0;
  for (const limit of PAGE_SIZES) {
    /** @type {any[]} */
    const results = api.get('/search', { ...parameters, limit, cursor }, timeout).results || [];
    /** @type {SessionRow[]} */
    const page = results
      .map((result) => ({
        id: result.session_id,
        name: result.name || '',
        project: result.project,
        agent: result.agent,
        machine: result.machine,
        endedAt: result.session_ended_at || '',
        ordinal: result.ordinal,
        snippet: result.snippet || '',
      }))
      .filter(accepts);
    /** @type {Set<string>} */
    const hidden = filters.subagents ? new Set() : findSubagents(page.map((row) => row.id));
    rows.push(...page.filter((row) => !hidden.has(row.id)));
    cursor += limit;
    if (rows.length >= ROW_LIMIT || results.length < limit) break;
  }
  return rows.slice(0, ROW_LIMIT);
}

/**
 * @param {Api} api
 * @param {string} text
 * @param {ResolvedFilters} filters
 * @param {(ids: string[]) => Set<string>} findSubagents
 * @returns {MatchRow[]}
 */
function fetchMatches(api, text, filters, findSubagents) {
  /** @type {any} */
  const response = api.get(
    '/search/content',
    {
      ...serverFilters(filters),
      pattern: text,
      mode: 'substring',
      exclude_system: true,
      limit: LIST_SIZE,
    },
    TIMEOUT_SECONDS.deep,
  );
  /** @type {MatchRow[]} */
  const rows = (response.matches || [])
    .map((/** @type {any} */ match) => ({
      id: match.session_id,
      name: match.display_name || '',
      project: match.project,
      agent: match.agent,
      machine: match.machine,
      endedAt: match.timestamp || '',
      ordinal: match.ordinal,
      snippet: match.snippet || '',
      location: match.location,
      toolName: match.tool_name || '',
    }));
  return keepWanted(rows, filters, findSubagents);
}

/**
 * @param {Request} request
 * @param {Api} api
 * @param {Library} library
 * @returns {{text: string, filters: ResolvedFilters, context: Context}}
 */
function prepare(request, api, library) {
  /** @type {any} */
  const response = api.get('/machines', {}, TIMEOUT_SECONDS.lookup);
  /** @type {{machines: string[], labels: Record<string, string>, local: string}} */
  const machines = {
    machines: response.machines || [],
    labels: response.machine_labels || {},
    local: (response.machine_aliases || {}).local || '',
  };
  /** @type {{text: string, filters: Filters}} */
  const parsed = library.query.parseQuery(request.query);
  return {
    text: parsed.text,
    filters: resolveFilters(parsed.filters, api, machines, library, request.now),
    context: {
      baseUrl: request.baseUrl,
      localMachine: machines.local,
      machineLabels: machines.labels,
      hasDesktopApp: request.hasDesktopApp,
      searchText: parsed.text,
      now: request.now,
    },
  };
}

/**
 * Session search. Whole words come first. When they leave the list short, the
 * output asks Alfred for a second run that also accepts a half-typed last word.
 *
 * @param {Request} request
 * @param {Api} api
 * @param {IndexCache} cache
 * @param {Library} library
 * @returns {Output}
 */
function searchSessions(request, api, cache, library) {
  const { text, filters, context } = prepare(request, api, library);
  /** @type {(rows: SessionRow[]) => AlfredItem[]} */
  const toItems = (rows) => rows.map((row) => library.items.sessionItem(row, context));
  /** @type {(ids: string[]) => Set<string>} */
  const findSubagents = createSubagentLookup(api, cache, request.baseUrl);
  if (!text) {
    /** @type {AlfredItem[]} */
    const recent = toItems(fetchRecent(api, filters, findSubagents));
    return { items: recent.length > 0 ? recent : [library.items.messageItem('No sessions found')] };
  }
  if (library.query.isTooShort(text)) {
    return { items: [library.items.messageItem('Keep typing', 'Session search needs at least 2 characters')] };
  }

  /** @type {SessionRow[]} */
  const rows = fetchSessions(api, text, filters, request.sort, findSubagents, TIMEOUT_SECONDS.exact);
  /** @type {string} */
  const prefixSearch = rows.length < FEW_ROWS ? library.query.buildPrefixQuery(text) : '';
  if (prefixSearch && request.prefixQuery !== request.query) {
    return {
      items: rows.length > 0 ? toItems(rows) : [library.items.messageItem('Searching...', `Looking for words that start with "${text.split(' ').pop()}"`)],
      rerun: 0.1,
      variables: { prefix_query: request.query },
    };
  }

  /** @type {string} */
  let note = '';
  if (prefixSearch) {
    /** @type {Set<string>} */
    const known = new Set(rows.map((row) => row.id));
    try {
      /** @type {SessionRow[]} */
      const extra = fetchSessions(api, prefixSearch, filters, request.sort, findSubagents, TIMEOUT_SECONDS.prefix);
      rows.push(...extra.filter((row) => !known.has(row.id)));
    } catch (error) {
      if (/** @type {any} */ (error).kind !== 'timeout') throw error;
      note = 'Searching for the start of a word took too long. Type the whole word.';
    }
  }
  /** @type {AlfredItem[]} */
  const items = toItems(rows.slice(0, ROW_LIMIT));
  if (note) items.push(library.items.messageItem('Not every session was searched', note));
  return {
    items: items.length > 0 ? items : [library.items.messageItem('No sessions found', 'Deep search also looks in tool output and thinking')],
  };
}

/**
 * @param {Request} request
 * @param {Api} api
 * @param {IndexCache} cache
 * @param {Library} library
 * @returns {Output}
 */
function searchDeep(request, api, cache, library) {
  const { text, filters, context } = prepare(request, api, library);
  if (text.length < 3) {
    return { items: [library.items.messageItem('Deep search', 'Type at least 3 characters to search messages, thinking and tool output')] };
  }
  /** @type {(ids: string[]) => Set<string>} */
  const findSubagents = createSubagentLookup(api, cache, request.baseUrl);
  /** @type {AlfredItem[]} */
  const items = fetchMatches(api, text, filters, findSubagents).map((row) => library.items.matchItem(row, context));
  return { items: items.length > 0 ? items : [library.items.messageItem('No matches found')] };
}

/**
 * Run a search and turn every failure into a row that says what to do.
 *
 * @param {'sessions' | 'deep'} mode
 * @param {Request} request
 * @param {Api} api
 * @param {IndexCache} cache
 * @param {Library} library
 * @returns {Output}
 */
function run(mode, request, api, cache, library) {
  try {
    /** @type {Output} */
    const output = (mode === 'deep' ? searchDeep : searchSessions)(request, api, cache, library);
    return { skipknowledge: true, ...output };
  } catch (error) {
    const { kind, message, subtitle } = /** @type {any} */ (error);
    if (kind === 'refused') return { items: [library.items.startItem(request.query, mode, request.startError)] };
    if (kind === 'timeout') {
      return { items: [library.items.messageItem('AgentsView took too long to answer', 'Add a word or a filter such as since:30d')] };
    }
    if (error instanceof SearchProblem) return { items: [library.items.messageItem(message, subtitle)] };
    return { items: [library.items.messageItem('AgentsView returned an error', message)] };
  }
}

module.exports = { run };
