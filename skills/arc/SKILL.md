---
name: arc
description: Run the project's Arcanist workflow — `design` to turn an idea, change or open question into items, `add` to log a bug or gap for later, `schedule` to queue items, `start`, `plan`, `build`, `review` and `done` to carry out a job, `check` for gates and docs, `audit` to find drift, duplication and clean-up work in code or documents, `gates` to give a project its first gates, `rules` for code, document and gate rules, `status`, `migrate` to take an older copied workflow out, `upgrade` for a newer version. Use when the user names `arc` or a roadmap ID, wants something designed or logged in a project with `arcanist.json`, or an `arc` command fails.
---

# Arc

The session's opening context gives the command line and the commands this project's version has. Run the one the user asked for and follow the `Next:` line of its output; anything else it prints is reported as it is.

| The user | Run |
| --- | --- |
| names only an item, such as `arc DS-9` | `start DS-9` |
| describes a feature, a change or an idea | `design <their words>` |
| wants the open questions settled | `design` |
| reports a bug or gap to deal with later | `add D "<title>"` or `add G "<title>"` |
| wants an audit, a clean-up, or to know what to refactor | `audit` |
| names nothing | `status` |

The user gives the direction, answers what is unclear and checks the result. Go on from one command to the next without asking for leave, and stop for them only when:

- a `Next:` line says to ask or to wait
- an answer that only they have changes what is built
- a command refuses or stops for a reason you cannot settle
- a job is finished: they check the result before `done`, and that one yes also covers the commit
- `migrate --apply` would run

Build one item per session: after a job is committed, leave the next one to a new session unless the user wants it here. Run `plan` only when the user or a `Next:` line asks for a separate planner.

`upgrade [version]` runs from the same command line, though the context does not list it. It changes `arcanist.json`, `AGENTS.md`, an unedited `scripts/gates.js` and the plugin of every client on the machine, so run it only when the user asks for it, and never while a plan is open.

No such line in the context means the hook did not run: tell the user to run the setup command in `AGENTS.md`, then to trust the plugin's hook where the client asks for it.
