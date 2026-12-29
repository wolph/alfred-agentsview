// @ts-check
'use strict';

/**
 * @typedef {object} SessionRow
 * @property {string} id
 * @property {string} name
 * @property {string} project
 * @property {string} agent
 * @property {string} machine
 * @property {string} endedAt
 * @property {number} ordinal
 * @property {string} snippet
 * @property {number} [messageCount]
 */

/**
 * @typedef {SessionRow & {location: string, toolName: string}} MatchRow
 */

/**
 * @typedef {object} Context
 * @property {string} baseUrl
 * @property {string} localMachine
 * @property {Record<string, string>} machineLabels
 * @property {boolean} hasDesktopApp
 * @property {string} searchText
 * @property {Date} now
 */

/** @typedef {Record<string, any>} AlfredItem */

/** @type {string[]} */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** @type {number} */
const ACTIVE_MILLISECONDS = 15 * 60e3;
// Alfred shortens a long title in the middle, which could hide the match.
/** @type {number} */
const TITLE_LENGTH = 70;
/** @type {number} */
const LEAD_LENGTH = 20;
/** @type {Record<string, string>} */
const LOCATION_LABELS = {
  message: 'message',
  thinking: 'thinking',
  tool_input: 'tool input',
  tool_result: 'tool output',
};

/**
 * @param {string} text
 * @returns {string}
 */
function cleanText(text) {
  return (text || '').replace(/<\/?mark>/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {string} text
 * @param {number} length
 * @returns {string}
 */
function shorten(text, length) {
  /** @type {string[]} */
  const characters = Array.from(text);
  return characters.length <= length ? text : `${characters.slice(0, length - 3).join('')}...`;
}

/**
 * Cut a snippet so that the match is near its start, where Alfred shows it.
 *
 * @param {string} snippet A snippet, with or without a <mark> around the match.
 * @param {string} searchText
 * @returns {string}
 */
function excerpt(snippet, searchText) {
  /** @type {string} */
  const text = cleanText(snippet);
  /** @type {string[]} */
  const marked = Array.from((snippet || '').matchAll(/<mark>(.*?)<\/mark>/gs), (found) => cleanText(found[1]));
  /** @type {string[]} */
  const candidates = [...marked.slice(0, 1), cleanText(searchText), ...cleanText(searchText).split(' ')];
  /** @type {string} */
  const lowered = text.toLowerCase();
  /** @type {number} */
  const position = candidates
    .filter(Boolean)
    .map((candidate) => lowered.indexOf(candidate.replace(/"/g, '').toLowerCase()))
    .find((index) => index >= 0) || 0;
  if (position <= LEAD_LENGTH) return text;
  /** @type {number} */
  const space = text.indexOf(' ', position - LEAD_LENGTH);
  /** @type {number} */
  const start = space >= 0 && space < position ? space + 1 : position;
  return `...${text.slice(start).replace(/^\.+/, '')}`;
}

/**
 * @param {string} timestamp
 * @param {Date} now
 * @returns {string}
 */
function formatMoment(timestamp, now) {
  /** @type {Date} */
  const date = new Date(timestamp);
  if (!timestamp || Number.isNaN(date.getTime())) return '';
  /** @type {string} */
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (date.toDateString() === now.toDateString()) return `today ${time}`;
  /** @type {string} */
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? `${day} ${time}` : `${day} ${date.getFullYear()}`;
}

/**
 * @param {string} timestamp
 * @param {Date} now
 * @returns {boolean}
 */
function isActive(timestamp, now) {
  /** @type {number} */
  const ended = new Date(timestamp).getTime();
  return !Number.isNaN(ended) && now.getTime() - ended < ACTIVE_MILLISECONDS;
}

/**
 * @param {string} prefix
 * @param {string} id
 * @param {number} ordinal
 * @returns {string}
 */
function sessionLink(prefix, id, ordinal) {
  // An ordinal below zero means that the session name matched, not a message.
  return `${prefix}/sessions/${encodeURIComponent(id)}${ordinal >= 0 ? `?msg=${ordinal}` : ''}`;
}

/**
 * @param {SessionRow} row
 * @param {Context} context
 * @returns {Record<string, AlfredItem>}
 */
function buildModifiers(row, context) {
  /** @type {boolean} */
  const isLocal = row.machine === context.localMachine;
  /** @type {string} */
  const label = context.machineLabels[row.machine] || row.machine;
  /** @type {(action: string, subtitle: string) => AlfredItem} */
  const action = (name, subtitle) => ({ valid: true, arg: row.id, subtitle, variables: { action: name } });
  /** @type {(subtitle: string) => AlfredItem} */
  const unavailable = (subtitle) => ({ valid: false, arg: '', subtitle, variables: {} });
  return {
    cmd: isLocal
      ? action('resume', 'Resume this session in the terminal')
      : unavailable(`This session is on ${label} and cannot be resumed from this Mac`),
    alt: action('copy', isLocal ? 'Copy the resume command' : `Copy the resume command for use on ${label}`),
    ctrl: context.hasDesktopApp
      ? {
          valid: true,
          arg: sessionLink('agentsview:/', row.id, row.ordinal),
          subtitle: 'Open in AgentsView.app',
          variables: { action: 'open' },
        }
      : unavailable('AgentsView.app is not installed'),
    shift: isLocal
      ? action('folder', 'Open the project folder in Finder')
      : unavailable(`The project folder of this session is on ${label}`),
  };
}

/**
 * @param {string} title
 * @param {string[]} details
 * @param {SessionRow} row
 * @param {Context} context
 * @returns {AlfredItem}
 */
function buildItem(title, details, row, context) {
  /** @type {string} */
  const url = sessionLink(context.baseUrl, row.id, row.ordinal);
  return {
    title,
    subtitle: details.filter(Boolean).join(' · '),
    arg: url,
    valid: true,
    variables: { action: 'open' },
    text: { copy: url, largetype: [title, cleanText(row.snippet)].filter(Boolean).join('\n\n') },
    mods: buildModifiers(row, context),
  };
}

/**
 * @param {SessionRow} row
 * @param {Context} context
 * @returns {string[]}
 */
function sessionDetails(row, context) {
  /** @type {string} */
  const machine = row.machine === context.localMachine ? '' : context.machineLabels[row.machine] || row.machine;
  return [row.project, row.agent, machine];
}

/**
 * @param {SessionRow} row
 * @param {Context} context
 * @returns {AlfredItem}
 */
function sessionItem(row, context) {
  /** @type {string} */
  const moment = isActive(row.endedAt, context.now) ? 'active now' : formatMoment(row.endedAt, context.now);
  /** @type {string} */
  const messages = row.messageCount === undefined ? '' : `${row.messageCount} messages`;
  return buildItem(
    shorten(cleanText(row.name) || 'Untitled session', TITLE_LENGTH),
    [moment, ...sessionDetails(row, context), messages, excerpt(row.snippet, context.searchText)],
    row,
    context,
  );
}

/**
 * @param {MatchRow} row
 * @param {Context} context
 * @returns {AlfredItem}
 */
function matchItem(row, context) {
  /** @type {string} */
  const label = LOCATION_LABELS[row.location] || row.location;
  return buildItem(
    shorten(excerpt(row.snippet, context.searchText), TITLE_LENGTH) || '(empty match)',
    [
      formatMoment(row.endedAt, context.now),
      row.toolName ? `${row.toolName} ${label}` : label,
      shorten(cleanText(row.name) || 'Untitled session', 60),
      ...sessionDetails(row, context),
    ],
    row,
    context,
  );
}

/**
 * @param {string} title
 * @param {string} [subtitle]
 * @returns {AlfredItem}
 */
function messageItem(title, subtitle = '') {
  return { title, subtitle, valid: false };
}

/**
 * @param {string} query
 * @param {string} mode
 * @param {string} previousError
 * @returns {AlfredItem}
 */
function startItem(query, mode, previousError) {
  return {
    title: 'Start AgentsView',
    subtitle: previousError || 'AgentsView is not running. Press Enter to start it and continue searching.',
    arg: query,
    valid: true,
    variables: { action: `start-${mode}` },
    mods: Object.fromEntries(
      ['cmd', 'alt', 'ctrl', 'shift'].map((key) => [key, { valid: false, subtitle: 'Press Enter to start AgentsView' }]),
    ),
  };
}

module.exports = { cleanText, excerpt, formatMoment, matchItem, messageItem, sessionItem, sessionLink, startItem };
