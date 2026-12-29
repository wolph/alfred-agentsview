// @ts-nocheck: evaluated by osascript, which has no require of its own.
/**
 * osascript cannot import files, so each entry script evaluates this one, which
 * gives the modules next to it the same `module.exports` they have under Node.
 * Alfred starts every script in the workflow folder.
 *
 * @param {string} name
 * @returns {any}
 */
(name) => {
  /** @type {any} */
  const source = $.NSString.stringWithContentsOfFileEncodingError(`lib/${name}.js`, $.NSUTF8StringEncoding, null);
  if (source.isNil()) throw new Error(`lib/${name}.js is missing from the workflow`);
  /** @type {{exports: any}} */
  const module = { exports: {} };
  new Function('module', 'exports', ObjC.unwrap(source))(module, module.exports);
  return module.exports;
};
