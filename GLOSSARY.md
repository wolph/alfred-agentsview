# AgentsView for Alfred

Finding recorded coding-agent conversations from the Alfred search bar.

## Language

**Session**:
One recorded conversation with a coding agent, as archived by AgentsView. A session may still be running.
_Avoid_: Conversation, chat, transcript

**Main session**:
A session that a person started.
_Avoid_: Root session, parent

**Subagent session**:
A session that another session started, either as a subagent or as a teammate in
an agent team. The session that leads the team is a main session.
_Avoid_: Child session, sidechain

**Match**:
One place in a session where the query was found.
_Avoid_: Hit, result

**Session search**:
A search that returns each session at most once, represented by its best match in the messages or the session name.
_Avoid_: Quick search, normal search

**Deep search**:
A search that returns every match separately, across messages, thinking, tool input and tool output.
_Avoid_: Content search, full search
