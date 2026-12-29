#!/usr/bin/env osascript -l JavaScript
// @ts-nocheck: runs under osascript.
ObjC.import('Foundation');
ObjC.import('AppKit');

/** @type {(name: string) => any} */
const load = eval($.NSString.stringWithContentsOfFileEncodingError('lib/load.js', $.NSUTF8StringEncoding, null).js);
/** @type {any} */
const mac = load('mac');
/** @type {number} */
const TIMEOUT_SECONDS = 10;
/** @type {number} */
const START_SECONDS = 15;
/** @type {string[]} */
const BINARY_PATHS = [
  '/opt/homebrew/bin/agentsview',
  '/usr/local/bin/agentsview',
  '~/.local/bin/agentsview',
  '~/go/bin/agentsview',
  '/Applications/AgentsView.app/Contents/MacOS/agentsview',
  '~/Applications/AgentsView.app/Contents/MacOS/agentsview',
];

/**
 * @param {string} id
 * @returns {string}
 */
function sessionPath(id) {
  return `/sessions/${encodeURIComponent(id)}`;
}

/**
 * @param {string} id
 * @returns {string}
 */
function resume(id) {
  /** @type {{launched: boolean, error?: string}} */
  const answer = mac.post(`${sessionPath(id)}/resume`, {}, TIMEOUT_SECONDS);
  return answer.launched ? '' : `The session was not resumed: ${answer.error || 'AgentsView found no terminal to open'}`;
}

/**
 * @param {string} id
 * @returns {string}
 */
function copyResumeCommand(id) {
  /** @type {{command: string}} */
  const answer = mac.post(`${sessionPath(id)}/resume`, { command_only: true }, TIMEOUT_SECONDS);
  if (!answer.command) return 'AgentsView has no resume command for this session';
  /** @type {any} */
  const pasteboard = $.NSPasteboard.generalPasteboard;
  pasteboard.clearContents;
  pasteboard.setStringForType(answer.command, $.NSPasteboardTypeString);
  return `Copied: ${answer.command}`;
}

/**
 * @param {string} id
 * @returns {string}
 */
function openFolder(id) {
  /** @type {string} */
  const path = mac.get(`${sessionPath(id)}/directory`, {}, TIMEOUT_SECONDS).path || '';
  if (!path) return 'AgentsView has no project folder for this session';
  if (!mac.exists(path)) return `The project folder no longer exists: ${path}`;
  // Opening anything but a folder would start it.
  /** @type {string} */
  const folder = mac.resolvePlainFolder(path);
  if (!folder) return `Not opened, because it is not a plain folder: ${path}`;
  $.NSWorkspace.sharedWorkspace.openURL($.NSURL.fileURLWithPath(folder));
  return '';
}

/**
 * Start the background service and hand the query back to the Script Filter.
 *
 * @param {string} query
 * @returns {string}
 */
function start(query) {
  /** @type {string} */
  const configured = mac.environment('agentsview_path').trim();
  /** @type {string | undefined} */
  const binary = (configured ? [configured] : BINARY_PATHS).find(mac.isExecutable);
  /** @type {string} */
  let problem = '';
  if (!binary) {
    problem = configured
      ? `${configured} is not a program. Check the Workflow's Configuration.`
      : "The agentsview program was not found. Set its path in the Workflow's Configuration.";
  } else {
    problem = runDaemonStart(ObjC.unwrap($(binary).stringByExpandingTildeInPath));
  }
  return JSON.stringify({ alfredworkflow: { arg: query, variables: { start_error: problem, action: '' } } });
}

/**
 * @param {string} binary
 * @returns {string} Why the start failed, or an empty string.
 */
function runDaemonStart(binary) {
  /** @type {string} */
  const log = mac.cachePath('start.log');
  /** @type {any} */
  const application = Application.currentApplication();
  application.includeStandardAdditions = true;
  /** @type {(text: string) => string} */
  const quote = (text) => `'${text.replace(/'/g, "'\\''")}'`;
  try {
    // The service inherits the output of the command, so a pipe would never close.
    application.doShellScript(`${quote(binary)} daemon start > ${quote(log)} 2>&1 < /dev/null`);
  } catch (_error) {
    /** @type {string[]} */
    const lines = mac.readText(log).trim().split('\n');
    return `AgentsView did not start: ${lines[lines.length - 1] || 'no reason given'}`;
  }
  return waitForAnswer();
}

/**
 * The command can return before the service accepts requests.
 *
 * @returns {string} Why there is no answer, or an empty string.
 */
function waitForAnswer() {
  /** @type {number} */
  const deadline = Date.now() + START_SECONDS * 1000;
  while (Date.now() < deadline) {
    try {
      mac.get('/machines', {}, 2);
      return '';
    } catch (error) {
      if (error.kind !== 'refused' && error.kind !== 'timeout') return error.message;
      delay(0.2);
    }
  }
  return `AgentsView was started, but ${mac.baseUrl()} does not answer. Check the address in the Workflow's Configuration.`;
}

/** @type {Record<string, (argument: string) => string>} */
const ACTIONS = {
  resume,
  copy: copyResumeCommand,
  folder: openFolder,
  'start-sessions': start,
  'start-deep': start,
};

/**
 * @param {string[]} argv
 * @returns {string} The text for the notification. Nothing when all went well.
 */
function run(argv) {
  /** @type {string} */
  const name = mac.environment('action');
  if (!ACTIONS[name]) return `Unknown action: ${name}`;
  try {
    return ACTIONS[name](argv[0] || '');
  } catch (error) {
    return error.message;
  }
}
