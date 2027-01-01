# Arcanist

A lean software workflow for coding agents. One engine runs it; Claude Code, Codex and Antigravity load it as a plugin, on Linux, macOS and Windows.

**Status:** alpha. Everything from designing an item to closing its job works, and `migrate` takes version 3 or 4 out of a project.

## Install

Needs Node.js 20 or newer.

| When | Run in the project |
| --- | --- |
| The project does not use Arcanist yet | `npx --yes github:domenion/arcanist#v<version> init`, then `setup` the same way |
| You cloned a project that uses it | the `setup` command its `AGENTS.md` names |

`init` writes `arcanist.json` with the version and adds the setup command to `AGENTS.md`. Commit both.

`setup` installs that version under `~/.arcanist/` and adds the plugin to every supported client on the machine. Codex runs a plugin's hook only after you trust it once in `/hooks`.

`upgrade` moves a project to the newest version: it installs that version, updates `arcanist.json` and the command in `AGENTS.md`, then runs its `setup`, which also updates `scripts/gates.js` unless the project edited it. Commit the changed files. A project on a stable version is offered only stable ones; `upgrade <version>` takes any, older ones too. From 5.0.0-alpha.1 or alpha.2, which lack the command, run it once through `npx` with a newer version.

`remove` takes the plugin out of every client and deletes the installed versions; projects are left alone.

### Moving from version 3 or 4

Those versions copied the whole workflow into `.arcanist/`, `.claude/`, `.codex/` and `.agents/`. Run `init` and `setup` when the project has no `arcanist.json` yet, commit, then:

1. `migrate` shows what would go, what would change and what you should look at. It changes nothing.
2. `migrate --apply` does it. Look through the diff, run `check`, commit, and open a new session.

It has the old version take out exactly what it installed, with its hooks and its lines in git's exclude file. Your documents, `gates.json`, `scripts/gates.js`, and skills and hooks of your own stay. Links to the old rules now name the `rules` command. An architecture guide that your documents use is kept under `docs/reference/`.

It waits while a plan is open, while there are uncommitted changes, or while a file of the old workflow was edited and is in no commit. Until you migrate, both can be installed: version 5 runs the jobs, and the older one only finishes a plan it opened.

## Using It

Open a session of your agent in the project and type `arc` and what you want, in the chat and in any language. The agent runs the command and tells you what comes next.

| You want to | Type |
| --- | --- |
| Design a feature or a change | `arc design let the owner export a month` |
| Settle the open questions | `arc design` |
| Note a bug for later | `arc add a bug: the total is wrong after an edit` |
| See what can be built now | `arc start` |
| Build an item | `arc DS-9` |
| Go on with a build that stopped | `arc build` |
| Run the gates and check the documents | `arc check` |
| Find what has drifted over many jobs, in code, tests or documents | `arc audit` |
| Set up the gates of a new project | `arc gates` |
| See which version runs here | `arc status` |
| Move to the newest version, between jobs | `arc upgrade` |

### One Job from Idea to Commit

1. **`arc design let the owner export a month`.** Say what you want to reach, not only how, and say so when the subject is new to you. The agent asks what it cannot know and names up to three things you may not have thought of: a better way, an open decision, a risk. Then it writes an item such as `DS-9` with its rules and acceptance, and queues it. You can still change any of it.
2. **`arc DS-9`**, best in a new session: one that still carries earlier work pays for it again on every turn. The session reads the code and writes the plan. A small item needs no plan.
3. **The build follows by itself.** You hear the plan in a few lines, and are asked first only when it holds a question that is costly to get wrong, or would change a gate. The session builds up to ten files itself; a larger job goes to a fresh agent in the background. The gates run, another agent reviews, and findings go back until the review passes.
4. **You try it** and say yes. That one yes closes the job and commits it: the item's rules move into the permanent documents, the roadmap says Done, and the cost is recorded.

So you give the direction, answer questions and check the result. The agent makes the commit; no command here commits, pushes or merges.

### A New Project

`init` writes only `arcanist.json` and a section in `AGENTS.md`. The rest is yours to add; your agent can do it with you.

| File | Why |
| --- | --- |
| `AGENTS.md` | the commands to run, test and lint, a Testing Policy that says what gets tests, and the project's own rules. Every agent reads it |
| `CLAUDE.md` with the line `@AGENTS.md` | Claude Code reads this file instead |
| `docs/design/product.md` | what the product is and what it leaves out, so a design can be held against it |
| `docs/technical/architecture.md`, `docs/technical/CODE_MAP.md` | where code belongs and where it is; job sizes come from the code map |
| `gates.json` and `scripts/gates.js` | the checks every build must pass. `arc gates` writes both |

Without gates a build has only its reviewer, so run `arc gates` once the project has tests or a linter. `arc rules docs` has the layout of `docs/`; the first item you design creates the roadmap and the folders it needs.

### When Something Is Wrong

| You see | Do |
| --- | --- |
| The agent does not know `arc` | Run the `setup` command from `AGENTS.md` in a terminal, then open a new session. In Codex, also trust the hook in `/hooks` |
| `This project needs Arcanist …, which is not on this machine` | Run the command it names |
| The build or review stopped | Read the reason it gives. The work is kept; once the cause is gone, the same command goes on from there |
| `the checks could not reach …` | Start that service, such as the database, then run the same command again |
| An item is refused as a Draft or waiting | `arc design` to finish it or answer its question |
| Files changed after the review | Only the gates cover them, so look at them yourself before you commit |

## Commands

This is the reference; in a chat the table above is enough. Agents get the command line from the plugin's hook. In a terminal it is `node ~/.arcanist/plugin/cli/arc.js <command>`.

| Command | Does |
| --- | --- |
| `status` | names the version, and an older workflow that is still there |
| `design [request]` | tells the session how to turn a request into items, with the open questions and unscheduled items |
| `add <type> "<title>"` | writes a new item with its ID, file, links and roadmap row |
| `schedule <IDs>` | queues finished items in that order, or names what each still lacks |
| `start` | lists the roadmap items that can be built now |
| `start <ID>` | says what to read for the item, or why it is not ready; changes nothing |
| `start <ID> <files> [--interface]` | opens the job once the session has read its code, sized by its files, and says who builds it |
| `plan <ID>` | has a fresh agent read the code and draft the plan instead of the session |
| `build [PL-NNN]` | has a plan built and reviewed by fresh agents |
| `review [PL-NNN]` | runs every check on a plan the session built itself, then has a fresh agent review it |
| `rules [code \| docs \| gates]` | prints the rules for code, for documents, or the keys of `gates.json` |
| `migrate [--apply]` | takes an older, copied workflow out of the project |
| `check` | runs the project's gates (`gates.json` through its own `scripts/gates.js`), then checks `docs/`: links, layout, roadmap rows, open questions |
| `check --quick` | the same with only the fast gates and fixers |
| `done [PL-NNN]` | closes a reviewed plan; without an ID, the only open one |
| `done <IDs>`, `done --job "<name>"` | closes a small job that has no plan |
| `audit` | scans the project for free and names the folders worth an audit |
| `audit <folder>` | has a fresh agent read that folder and list what is worth a job; changes nothing |
| `audit --file <numbers \| all \| none>` | writes the chosen findings down as items and records the audit |
| `gates [<name>="<command>" …]` | writes the project's first `gates.json` and its runner |

### Design

Designing is a conversation, so the session does it; the commands do the bookkeeping.

| Type | For | Options | Written to |
| --- | --- | --- | --- |
| `DS`, `TC` | a change to the application, or to a technical contract | `--changes <system docs>`, required; `--depends <IDs>` | an intent beside its system doc, and a roadmap row |
| `RF` | a refactor | `--depends <IDs>` | a roadmap row |
| `PR` | a prototype that answers a question | `--answers <OQ-N>`, required | a brief in `docs/dev/`, and a roadmap row |
| `OQ` | an open question | `--blocks <IDs>` holds those items back until it is answered | `docs/design/open-questions.md` |
| `D`, `G` | a defect, or a missing rule, to deal with later | none | `docs/dev/KNOWN_ISSUES.md` |

```bash
arc add DS "Export a month" --changes docs/design/records/export.md --depends DS-7
arc add OQ "Which paper width?" --blocks DS-9
```

`--changes` names the documents that hold the rules the item changes. One that does not exist yet is created.

`add` creates the documents a project does not have yet. IDs are never reused: the number comes from the documents, the counters in them and the main branch as last fetched. `schedule` refuses an item with a TODO, an open question, no acceptance item, or a dependency that is not scheduled.

### Start

`start` refuses an item that is a draft, waits on a question or depends on open work. Size comes from the number of files outside `docs/` and their code-map modules, risk from `gates.json`:

| Size | At most | Opens as | Built by | Reviewed by |
| --- | --- | --- | --- | --- |
| S | 6 files, 1 module, no interface change, not high risk | roadmap row In progress, no plan | the session | the session |
| M | 10 files, 4 modules | also a plan in `docs/dev/` | the session | a fresh agent, by `review` |
| M | 30 files, 4 modules | the same | a fresh agent, by `build` | another fresh agent |
| L | 99 files, 9 modules | a plan with phases | a fresh agent for each phase | another fresh agent |
| XL | more | refused: split the item first | | |

This split spends the fewest tokens: a fresh agent reads again what the session already knows, while a session that builds a large job carries all of it in every later turn.

### Plan

The session writes the plan itself. `plan` hands that to a headless agent that only reads, for when you want another client or model to plan; `start` points to it when `arcanist.json` names a planner. The engine checks its draft against the project: the sections, that each file exists or is new as claimed, the size, phases for a large job, and that closing the job is left to `done`. A draft with problems goes back once. Then the engine writes the plan and prints the choices the planner made, and the build follows without an approval.

Two things wait for the user. A question whose wrong answer would be costly, or a plan that changes `gates.json` or `scripts/gates.js`, is asked before the build, and the plan keeps the question until then. A decision without which no plan is possible stops the planner and names it; nothing is changed.

### Build

```text
builder → gates and docs check → reviewer → pass
   ↑______________|___________________|  what failed goes back, at most 2 repairs a check and 3 reviews
```

Builder and reviewer are headless runs of the clients on the machine, so the session that started them sees a few lines instead of the whole job. Each phase of a large plan gets a fresh builder. A change to `gates.json` or `scripts/gates.js` that the plan does not name stops the build, so no agent can pass a gate by weakening it. `arcanist.json` holds your settings, not the job's work: you can change it during a job without the reviewer objecting, and the build stops when it changes while an agent works. It also stops when the job's files or its plan change during a review, because the verdict is then about something else. A build that stops says why and keeps the work; running it again goes on from there.

`review` is the second half of this for a plan the session built: the same checks, the same guards and the same reviewer, but what fails goes back to the session, which fixes it and runs `review` again. The reviewer then goes on from its earlier look. After three failed reviews it is the user's turn. `build` can take over at any point, and a plan with phases always goes through `build`.

By default each client delegates to itself—Claude Code to Claude Code, Codex to Codex, Antigravity to Antigravity. Outside a client session, pass `--client <name>` or choose in `arcanist.json`, first installed first, each with an optional model:

```json
{ "version": "5.0.0", "agents": { "planner": ["claude:opus"], "builder": ["codex", "claude:opus"], "reviewer": ["claude"] } }
```

A planner or builder named here gets that work for every job with a plan, also where the session would do it itself.

| Client | As builder | As planner or reviewer |
| --- | --- | --- |
| Codex | writes and runs commands inside its workspace sandbox, without network | read-only sandbox |
| Claude Code | edits files; runs only the shell commands your own settings allow, never commit or push | read, search and nothing else |
| Antigravity | what its own settings allow | the same, so it can write: the job stops when a planner, reviewer or auditor did |

A builder that may not run a command, or cannot reach a database, goes on without it: `build` runs the gates itself, outside those limits. Start it outside a sandbox that blocks the network.

When the gates fail because a service such as a database is down, no builder can help, so the build stops and names the address, with its service when the project's compose file publishes that port. There is nothing to configure. Start the service and build again; the work so far is kept. If the same address still fails after that, the failure goes to the builder like any other.

### Done

`done` runs the gates, folds each intent into its system doc, sets the roadmap rows Done, removes the findings and the plan, adds a row to `docs/dev/METRICS.md` with the job's cost, and stages those files. It stops when the last review is not a pass, an intent's rules are in no system doc, or the gates or docs fail; a stopped close changes nothing. It names every file that changed after the review, since only the gates cover those. It never commits.

The cost counts from the first `start <ID>`, when that was within 12 hours of opening the job. That time and the reviewed state are kept in the git folder, not in the project. Claude Code is counted in dollars and tokens, Codex and Antigravity in tokens only. A session of Antigravity counts when Arcanist's hook spoke in it or a job started it; agents that such a session starts by itself are not found.

`check` exits 1 when the gates or the docs fail. A part the project does not have is named as not run. CI needs no Arcanist: it calls `scripts/gates.js` itself.

### Audit

A review sees one job. An audit looks at what many jobs left behind: one rule written twice, a file in the wrong layer, code nobody uses, a risk without a test, documents that disagree.

1. `audit` runs only a script: paths that documents name but that are gone, folders the code map misses, long files, item IDs in code, and what `check` says of the documents. It suggests the folders that recent commits touched most.
2. `audit <folder>` starts one reader, the client you chose as reviewer, with that folder's files, tests and documents. A folder may hold 60 files and 300,000 characters; a larger one is refused with its parts named. `audit docs/design` does the same for documents.
3. You pick from a numbered list, and `audit --file 1 3` writes those down: a refactor as `RF` in the backlog, a gap or defect as `G` or `D`. The rest is dropped. Each is then a job like any other, so an audit never changes code.

`done` mentions an audit after every fifth job since the last one. It never starts one.

### Gates

`gates` looks at what the project already uses and writes a check for each: lint, type check, test and build scripts of `package.json`, Go modules, ruff, mypy and pytest, Cargo, a .NET solution. Name a check to add it or to replace a found one:

```bash
arc gates test="npm run test:unit"
```

Every check runs on every change at first. `rules gates` explains how to run slow ones only for the files they concern. `scripts/gates.js` needs only Node.js 20.16 or newer and git, so CI runs `node scripts/gates.js --ci`. `gates` never overwrites either file. `gates.json` is the project's own, and no upgrade touches it. An upgrade replaces `scripts/gates.js` with the newer runner while the project has not edited it; an edited one stays, and the upgrade says so. With a `gates.json` but no runner, it adds only the runner.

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
| `engine/roles/` | what a planner, a builder, a reviewer and an auditor are told, and the rules for code |
| `engine/guides/` | what `design` and `rules` print |
| `engine/templates/` | the gate runner that `gates` copies into a project |
| `clients/usage/` | what a client's transcripts say a job cost; a client without one is left out of the cost |
| `clients/*.hooks.json`, `hooks.json` | hook files; Antigravity reads only the one at the root |
| `plugin.json`, `.claude-plugin/`, `.antigravity-plugin/`, `.agents/plugins/` | manifests and marketplaces the clients look for |
| `skills/` | thin skills; the engine holds the instructions |

A new client is one more file in `clients/`, plus a manifest or hook file when its plugin format needs one. `tests/arc.test.js` runs the client contract against every file there.

## Test

```bash
npm test
```
