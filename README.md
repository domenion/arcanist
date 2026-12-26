# Arcanist

A lean software workflow for coding agents. One engine runs it; Claude Code, Codex and Antigravity load it as a plugin, on Linux, macOS and Windows.

**Status:** alpha. The installer, the plugin, version selection, and a job from `start` through `plan` and `build` to `done` work. Designing new items and moving a project over from version 4 are not in this repository yet, so a project that has the version 4 workflow in `.arcanist/` keeps following it; both can be installed together.

## Install

Needs Node.js 20 or newer.

| When | Run in the project |
| --- | --- |
| The project does not use Arcanist yet | `npx --yes github:domenion/arcanist#v<version> init`, then `setup` the same way |
| You cloned a project that uses it | the `setup` command its `AGENTS.md` names |

`init` writes `arcanist.json` with the version and adds the setup command to `AGENTS.md`. Commit both.

`setup` installs that version under `~/.arcanist/` and adds the plugin to every supported client on the machine. Codex runs a plugin's hook only after you trust it once in `/hooks`.

`upgrade` moves a project to the newest version: it installs that version, updates `arcanist.json` and the command in `AGENTS.md`, then runs its `setup`. Commit both files. A project on a stable version is offered only stable ones; `upgrade <version>` takes any, older ones too. From 5.0.0-alpha.1 or alpha.2, which lack the command, run it once through `npx` with a newer version.

`remove` takes the plugin out of every client and deletes the installed versions; projects are left alone.

## Commands

Agents get the command line from the plugin's hook. In a terminal it is `node ~/.arcanist/plugin/cli/arc.js <command>`.

| Command | Does |
| --- | --- |
| `status` | names the version and the workflow that runs the project |
| `start` | lists the roadmap items that can be built now |
| `start <ID>` | says what to read for the item, or why it is not ready; changes nothing |
| `plan <ID>` | has a fresh agent read the code and draft the plan, for the user to approve |
| `start <ID> <files> [--interface]` | opens a job whose code the session has read itself, sized by its files |
| `build [PL-NNN]` | has an approved plan built and reviewed by fresh agents |
| `rules` | prints the rules for code and documents, for a job built in the session itself |
| `check` | runs the project's gates (`gates.json` through its own `scripts/gates.js`), then checks `docs/`: links, layout, roadmap rows, open questions |
| `check --quick` | the same with only the fast gates and fixers |
| `done [PL-NNN]` | closes a reviewed plan; without an ID, the only open one |
| `done <IDs>`, `done --job "<name>"` | closes a small job that has no plan |

### Start

`start` refuses an item that is a draft, waits on a question or depends on open work. Size comes from the number of files outside `docs/` and their code-map modules, risk from `gates.json`:

| Size | At most | Opens as |
| --- | --- | --- |
| S | 6 files, 1 module, no interface change, not high risk | roadmap row In progress, no plan |
| M | 30 files, 4 modules | also a plan in `docs/dev/` for the user to approve |
| L | 99 files, 9 modules | a plan with phases |
| XL | more | refused: split the item first |

### Plan

Reading the code for a plan fills a session, and every later turn pays for it again. `plan` hands that to a headless agent that only reads. The engine checks its draft against the project: the sections, that each file exists or is new as claimed, the size, phases for a large job, and that closing the job is left to `done`. A draft with problems goes back once. Then the engine writes the plan and prints the choices the user may want to change.

A decision that only the user can make stops the plan and names it; nothing is changed.

### Build

```text
builder → gates and docs check → reviewer → pass
   ↑______________|___________________|  what failed goes back, at most 2 repairs a check and 3 reviews
```

Builder and reviewer are headless runs of the clients on the machine, so the session that started them sees a few lines instead of the whole job. Each phase of a large plan gets a fresh builder. A change to `gates.json` or `scripts/gates.js` that the plan does not name stops the build, so no agent can pass a gate by weakening it. `arcanist.json` holds your settings, not the job's work: you can change it during a job without the reviewer objecting, and the build stops when it changes while a builder works. A build that stops says why and keeps the work; running it again goes on from there.

By default Claude Code plans and reviews and Codex builds; with one of them installed, it does everything. `arcanist.json` can choose, first installed first, each with an optional model:

```json
{ "version": "5.0.0", "agents": { "planner": ["claude:opus"], "builder": ["codex", "claude:opus"], "reviewer": ["claude"] } }
```

| Client | As builder | As planner or reviewer |
| --- | --- | --- |
| Codex | writes and runs commands inside its workspace sandbox, without network | read-only sandbox |
| Claude Code | edits files; runs only the shell commands your own settings allow, never commit or push | read, search and nothing else |
| Antigravity | what its own settings allow; only when `arcanist.json` names it | the same |

A builder that may not run a command, or cannot reach a database, goes on without it: `build` runs the gates itself, outside those limits. Start it outside a sandbox that blocks the network.

When the gates fail because a service such as a database is down, no builder can help, so the build stops and names the address, with its service when the project's compose file publishes that port. There is nothing to configure. Start the service and build again; the work so far is kept. If the same address still fails after that, the failure goes to the builder like any other.

### Done

`done` runs the gates, folds each intent into its system doc, sets the roadmap rows Done, removes the findings and the plan, adds a row to `docs/dev/METRICS.md` with the job's cost, and stages those files. It stops when the last review is not a pass, an intent's rules are in no system doc, or the gates or docs fail; a stopped close changes nothing. It names every file that changed after the review, since only the gates cover those. It never commits.

The cost counts from the first `start <ID>`, when that was within 12 hours of opening the job. That time and the reviewed state are kept in the git folder, not in the project.

`check` exits 1 when the gates or the docs fail. A part the project does not have is named as not run. CI needs no Arcanist: it calls `scripts/gates.js` itself.

## How a Project Gets Its Version

```text
session starts → plugin hook → arcanist.json → ~/.arcanist/versions/<version>/engine
```

The plugin is one thin copy for the whole machine, always the newest one installed. It reads the version the project names and hands over to that engine, so two projects can use two versions side by side. A version that is not installed is reported with the command that installs it; a hook never downloads anything.

## Layout

| Path | Holds |
| --- | --- |
| `cli/arc.js` | launcher: `init`, `setup`, `upgrade`, `remove`, the hook entry, and the hand-over to a project's version |
| `engine/` | everything a version does; names no client |
| `clients/<name>.js` | one client: its command, how it adds and removes a plugin, how its hook takes text |
| `clients/agent/` | how a client runs headless as builder or reviewer, with which model and limits |
| `engine/roles/` | what a builder and a reviewer are told, and the rules |
| `clients/usage/` | what a client's transcripts say a job cost; a client without one is left out of the cost |
| `clients/*.hooks.json`, `hooks.json` | hook files; Antigravity reads only the one at the root |
| `plugin.json`, `.claude-plugin/`, `.antigravity-plugin/`, `.agents/plugins/` | manifests and marketplaces the clients look for |
| `skills/` | thin skills; the engine holds the instructions |

A new client is one more file in `clients/`, plus a manifest or hook file when its plugin format needs one. `tests/arc.test.js` runs the client contract against every file there.

## Test

```bash
npm test
```
