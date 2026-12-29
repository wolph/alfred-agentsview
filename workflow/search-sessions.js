#!/usr/bin/env osascript -l JavaScript
// @ts-nocheck: runs under osascript.
ObjC.import('Foundation');

/** @type {(name: string) => any} */
const load = eval($.NSString.stringWithContentsOfFileEncodingError('lib/load.js', $.NSUTF8StringEncoding, null).js);

/**
 * @param {string[]} argv
 * @returns {string}
 */
function run(argv) {
  return load('script-filter').run('sessions', argv[0] || '', load);
}
