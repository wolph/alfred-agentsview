// @ts-check
'use strict';

/**
 * @typedef {object} Filters
 * @property {string} project
 * @property {string} since
 * @property {string} agent
 * @property {string} machine
 * @property {boolean} subagents
 */

/**
 * @typedef {object} ParsedQuery
 * @property {string} text
 * @property {Filters} filters
 */

/** @type {RegExp} */
const TOKEN_PATTERN = /(^|\s)(project|since|agent|machine):("[^"]*"?|\S*)(?=\s|$)|(^|\s)sub:(?=\s|$)/gi;
/** @type {Record<string, number>} */
const UNIT_MILLISECONDS = { h: 3600e3, d: 86400e3, w: 7 * 86400e3, y: 365 * 86400e3 };
/** @type {number} */
const MINIMUM_PREFIX_LENGTH = 4;

/**
 * Split the typed query into search text and filters. A filter without a value
 * is still being typed, so it is dropped from the text and filters nothing.
 *
 * @param {string} query
 * @returns {ParsedQuery}
 */
function parseQuery(query) {
  /** @type {Filters} */
  const filters = { project: '', since: '', agent: '', machine: '', subagents: false };
  /** @type {string} */
  const text = query.replace(TOKEN_PATTERN, (_match, _space, key, value) => {
    if (key === undefined) {
      filters.subagents = true;
    } else {
      /** @type {'project' | 'since' | 'agent' | 'machine'} */
      const name = key.toLowerCase();
      filters[name] = value.replace(/"/g, '').trim();
    }
    return ' ';
  });
  return { text: text.replace(/\s+/g, ' ').trim(), filters };
}

/**
 * Turn "12h", "7d", "2w", "3m", "1y" or "2026-12-01" into a moment. Returns
 * null when the value is not a period or an existing date.
 *
 * @param {string} value
 * @param {Date} now
 * @returns {Date | null}
 */
function resolveSince(value, now) {
  /** @type {RegExpMatchArray | null} */
  const relative = value.match(/^(\d{1,4})([hdwmy])$/i);
  if (relative) {
    /** @type {number} */
    const amount = Number(relative[1]);
    /** @type {string} */
    const unit = relative[2].toLowerCase();
    if (unit !== 'm') return new Date(now.getTime() - amount * UNIT_MILLISECONDS[unit]);
    /** @type {Date} */
    const shifted = new Date(now.getTime());
    /** @type {number} */
    const day = shifted.getDate();
    shifted.setMonth(shifted.getMonth() - amount);
    if (shifted.getDate() !== day) shifted.setDate(0);
    return shifted;
  }
  /** @type {RegExpMatchArray | null} */
  const absolute = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!absolute) return null;
  /** @type {Date} */
  const date = new Date(Number(absolute[1]), Number(absolute[2]) - 1, Number(absolute[3]));
  /** @type {boolean} */
  const exists = date.getMonth() === Number(absolute[2]) - 1 && date.getDate() === Number(absolute[3]);
  return exists ? date : null;
}

/**
 * Build the FTS5 query that also accepts words starting with the last word.
 * Returns an empty string when the text is unfit for that: a last word that is
 * too short makes AgentsView scan for seconds, and quotes mean exact text.
 *
 * @param {string} text
 * @returns {string}
 */
function buildPrefixQuery(text) {
  if (text.includes('"')) return '';
  /** @type {string[]} */
  const words = text.split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
  /** @type {string} */
  const last = words[words.length - 1] || '';
  if (last.length < MINIMUM_PREFIX_LENGTH || !text.endsWith(last)) return '';
  return `${words.map((word) => `"${word}"`).join(' ')}*`;
}

/**
 * @param {string} text
 * @returns {boolean}
 */
function isTooShort(text) {
  return /^[\x20-\x7e]$/.test(text);
}

/**
 * Find the names a filter value stands for: the exact name when there is one,
 * otherwise every name that contains the value. Case, hyphens and underscores
 * make no difference.
 *
 * @param {string} value
 * @param {string[]} names
 * @returns {string[]}
 */
function matchNames(value, names) {
  /** @type {(name: string) => string} */
  const normalise = (name) => name.toLowerCase().replace(/[-_\s]+/g, '_');
  /** @type {string} */
  const wanted = normalise(value);
  /** @type {string[]} */
  const exact = names.filter((name) => normalise(name) === wanted);
  return exact.length > 0 ? exact : names.filter((name) => normalise(name).includes(wanted));
}

module.exports = { buildPrefixQuery, isTooShort, matchNames, parseQuery, resolveSince };
