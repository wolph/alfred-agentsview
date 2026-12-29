// @ts-nocheck: the Objective-C bridge of osascript has no type definitions.
'use strict';

ObjC.import('Foundation');
ObjC.import('AppKit');
ObjC.import('CFNetwork');
ObjC.import('stdlib');

/** @type {string} */
const DEFAULT_URL = 'http://127.0.0.1:8080';
/** @type {number} */
const TIMED_OUT = -1001;
/** @type {number[]} */
const UNREACHABLE = [-1003, -1004, -1005];

/**
 * @param {string} name
 * @returns {string}
 */
function environment(name) {
  /** @type {any} */
  const value = $.NSProcessInfo.processInfo.environment.objectForKey(name);
  return value.isNil() ? '' : ObjC.unwrap(value);
}

/** @returns {string} */
function baseUrl() {
  return (environment('agentsview_url').trim() || DEFAULT_URL).replace(/\/+$/, '');
}

/**
 * @param {string} message
 * @param {string} kind
 * @returns {Error}
 */
function requestError(message, kind) {
  return Object.assign(new Error(message), { kind });
}

/**
 * @param {string} method
 * @param {string} path
 * @param {object | null} body
 * @param {number} timeout
 * @returns {any}
 */
function send(method, path, body, timeout) {
  /** @type {string} */
  const base = baseUrl();
  /** @type {any} */
  const url = $.NSURL.URLWithString(`${base}/api/v1${path}`);
  if (url.isNil()) throw requestError(`${base} is not a valid address`, 'address');
  // The bridge does not expose NSMutableURLRequest until it is looked up by name.
  /** @type {any} */
  const request = $.NSClassFromString('NSMutableURLRequest').alloc.initWithURL(url);
  request.setTimeoutInterval(timeout);
  request.setHTTPMethod(method);
  if (body) {
    // AgentsView only accepts a change from a page that it served itself.
    request.setValueForHTTPHeaderField(base, 'Origin');
    request.setValueForHTTPHeaderField('application/json', 'Content-Type');
    request.setHTTPBody($(JSON.stringify(body)).dataUsingEncoding($.NSUTF8StringEncoding));
  }
  /** @type {any} */
  const response = $();
  /** @type {any} */
  const failure = $();
  /** @type {any} */
  const data = $.NSURLConnection.sendSynchronousRequestReturningResponseError(request, response, failure);
  if (data.isNil()) {
    /** @type {number} */
    const code = Number(failure.code);
    /** @type {string} */
    const kind = code === TIMED_OUT ? 'timeout' : UNREACHABLE.includes(code) ? 'refused' : 'network';
    throw requestError(ObjC.unwrap(failure.localizedDescription), kind);
  }
  return decode(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding)), Number(response.statusCode));
}

/**
 * @param {string} text
 * @param {number} status
 * @returns {any}
 */
function decode(text, status) {
  /** @type {any} */
  let content;
  try {
    content = JSON.parse(text);
  } catch (_error) {
    throw requestError(`The answer from ${baseUrl()} is not from AgentsView (HTTP ${status})`, 'content');
  }
  if (status >= 400) throw requestError((content && (content.message || content.error)) || `HTTP ${status}`, 'status');
  return content;
}

/**
 * @param {string} path
 * @param {Record<string, string | number | boolean>} parameters
 * @param {number} timeout
 * @returns {any}
 */
function get(path, parameters, timeout) {
  /** @type {string} */
  const search = Object.entries(parameters)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&');
  return send('GET', search ? `${path}?${search}` : path, null, timeout);
}

/**
 * @param {string} path
 * @param {object} body
 * @param {number} timeout
 * @returns {any}
 */
function post(path, body, timeout) {
  return send('POST', path, body, timeout);
}

/**
 * @param {string} path
 * @returns {boolean}
 */
function exists(path) {
  return $.NSFileManager.defaultManager.fileExistsAtPath($(path).stringByExpandingTildeInPath);
}

/**
 * Follow symbolic links to a plain folder, so not an app or another package.
 *
 * @param {string} path
 * @returns {string} The folder itself, which is safe to open, or an empty string.
 */
function resolvePlainFolder(path) {
  /** @type {string} */
  const resolved = ObjC.unwrap($(path).stringByResolvingSymlinksInPath);
  /** @type {any} */
  const attributes = $.NSFileManager.defaultManager.attributesOfItemAtPathError(resolved, null);
  if (attributes.isNil() || ObjC.unwrap(attributes.objectForKey('NSFileType')) !== 'NSFileTypeDirectory') return '';
  return $.NSWorkspace.sharedWorkspace.isFilePackageAtPath(resolved) ? '' : resolved;
}

/**
 * @param {string} path
 * @returns {boolean}
 */
function isExecutable(path) {
  return $.NSFileManager.defaultManager.isExecutableFileAtPath($(path).stringByExpandingTildeInPath);
}

/**
 * @param {string} path
 * @returns {string}
 */
function readText(path) {
  /** @type {any} */
  const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
  return text.isNil() ? '' : ObjC.unwrap(text);
}

/**
 * @param {string} name
 * @returns {string} A path in the cache folder of the workflow.
 */
function cachePath(name) {
  /** @type {string} */
  const folder = environment('alfred_workflow_cache') || `${ObjC.unwrap($.NSTemporaryDirectory())}alfred-agentsview`;
  $.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), null);
  return `${folder}/${name}`;
}

/** @type {{read: () => any, write: (value: object) => void}} */
const indexCache = {
  read() {
    try {
      return JSON.parse(readText(cachePath('sessions.json')));
    } catch (_error) {
      return null;
    }
  },
  write(value) {
    $(JSON.stringify(value)).writeToFileAtomicallyEncodingError(
      cachePath('sessions.json'),
      true,
      $.NSUTF8StringEncoding,
      null,
    );
  },
};

module.exports = { baseUrl, cachePath, environment, exists, get, indexCache, isExecutable, post, readText, resolvePlainFolder };
