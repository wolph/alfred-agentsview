# AgentsView for Alfred

Search your recorded coding agent sessions from Alfred while you type. The
workflow asks the [AgentsView](https://github.com/kenn-io/agentsview) service on
your Mac, so it covers every agent that AgentsView reads, including the sessions
that are still running.

You need [Alfred](https://www.alfredapp.com/) 5.1 or newer with the Powerpack, and
AgentsView. The workflow was tested with AgentsView 0.52.

This workflow was made with the help of an LLM.

## Usage

Search your sessions via the `av` or `agents` keyword. Without a query it lists
the most recent ones.

![Recent sessions in Alfred](https://raw.githubusercontent.com/wolph/alfred-agentsview/master/workflow/images/about/recent.png)

![Sessions that match a word](https://raw.githubusercontent.com/wolph/alfred-agentsview/master/workflow/images/about/search.png)

* <kbd>↩</kbd> Open the session in the browser, at the message that matched.
* <kbd>⌘</kbd><kbd>↩</kbd> Resume the session in the terminal.
* <kbd>⌥</kbd><kbd>↩</kbd> Copy the resume command.
* <kbd>⌃</kbd><kbd>↩</kbd> Open the session in AgentsView.app.
* <kbd>⇧</kbd><kbd>↩</kbd> Open the project folder in Finder.

AgentsView.app shows its dashboard instead of the session when its window was
closed. With the window open it goes straight to the message.

Resuming and opening the project folder only work for sessions of the Mac you
are using. For sessions of other machines you can still copy the command.

Search messages, thinking, tool input and tool output via the `avd` keyword. It
lists every match instead of every session, and it can take a few seconds.

![Matches in messages, thinking and tool output](https://raw.githubusercontent.com/wolph/alfred-agentsview/master/workflow/images/about/deep.png)

You can also search for selected text via the Universal Action, or configure the
Hotkey to open the search.

### Filters

Both searches take filters, anywhere in the query:

| Filter     | Example                                  | Keeps                                |
| ---------- | ---------------------------------------- | ------------------------------------ |
| `project:` | `livelock project:web`                   | Sessions of matching projects        |
| `since:`   | `livelock since:7d`, `since:2026-12-01`  | Sessions active since then           |
| `agent:`   | `livelock agent:codex`                   | Sessions of matching agents          |
| `machine:` | `livelock machine:local`                 | Sessions of matching machines        |
| `sub:`     | `livelock sub:`                          | Subagent sessions as well            |

A period is a number followed by `h`, `d`, `w`, `m` (months) or `y`. Part of a
name is enough for a project, an agent or a machine, and an exact name wins.

Subagent sessions, and those of teammates in an agent team, are hidden by default
because they can easily outnumber the sessions you started yourself.

## Configuration

Change the keywords, the order of the sessions and the address of AgentsView in
the Workflow's Configuration. `agents` also matches AgentsView.app, so Alfred can
list the app above your sessions until you type a query.

If AgentsView is not running, the workflow offers to start it. It looks for the
`agentsview` program in the usual Homebrew folders, in `~/.local/bin`, in
`~/go/bin` and in AgentsView.app, and you can set another path.

A remote AgentsView that asks for a token is not supported.

## Development

The workflow is JavaScript that runs under `osascript`, so it needs nothing that
macOS doesn't ship. The tests need Node.js 22 or newer:

```console
$ npm install
$ npm test
$ npm run typecheck
```

`scripts/build` writes the `.alfredworkflow` file to `dist`, and
`scripts/install` copies the working tree into your own Alfred.

The words this project uses are in [GLOSSARY.md](GLOSSARY.md), and the reason
for `osascript` is in
[docs/adr/0001-javascript-under-osascript.md](docs/adr/0001-javascript-under-osascript.md).

## Licence

BSD-3-Clause, see [LICENSE](LICENSE).
