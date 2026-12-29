# JavaScript under osascript

The scripts of this workflow run on every keystroke, on Macs of people who
installed nothing but Alfred and AgentsView. They are written in JavaScript and
run under `osascript`, because every macOS ships it and it starts in about 40 ms.

## Considered options

- **Python 3**: easier to write and to test, but `/usr/bin/python3` only works
  after the Command Line Tools are installed, and it starts in about 90 ms.
- **Go**: starts fastest, but Gatekeeper blocks a program that isn't signed and
  notarised, which takes a paid Apple Developer account.

## Consequences

- `osascript` cannot import files. `workflow/lib/load.js` evaluates the modules,
  so that the same files also load under Node.js, where the unit tests run.
- HTTP goes through the Objective-C bridge. Only `workflow/lib/mac.js` and
  `workflow/act.js` use the bridge, and `tests/scripts.test.js` covers them by
  running the real scripts against a stand-in for AgentsView.
