# Rules for Documents

They cover `docs/`, the root `README.md` and `AGENTS.md`. `check` tests what a script can.

## Homes

| Fact | Home |
| --- | --- |
| What the product is, its rules, UI and open questions | `docs/design/` |
| Current rules of one product system | `docs/design/<area>/<system>.md`, permanent |
| Architecture, code map, current contract of one technical system | `docs/technical/`, permanent |
| An open change to behavior | `docs/design/<area>/DS-N_<NAME>.md`, deleted when its job closes |
| An open change to a technical contract | `docs/technical/<area>/TC-N_<NAME>.md`, deleted when its job closes |
| Status, findings, metrics, open plans, prototype briefs | `docs/dev/`, and nothing else there |
| An idea nobody accepted yet | `docs/proposal/`, deleted once accepted or dropped |
| Material from outside, read-only | `docs/reference/`, linked by the document that uses it |

`AGENTS.md` holds project facts: commands, testing policy, project rules. Evidence and history are not kept as files: quote the decisive result, git holds the rest.

## IDs

| ID | Meaning |
| --- | --- |
| `DS-N` | a change to what the user sees |
| `TC-N` | a change to a technical contract or capability |
| `RF-N` | a refactor: structure changes, behavior does not |
| `PR-N` | a prototype that answers a question |
| `OQ-N` | an open question in `docs/design/open-questions.md` |
| `Dn`, `Gn` | a defect, or a missing rule or guarantee, in `docs/dev/KNOWN_ISSUES.md` |

`add` gives out the number. IDs are never reused, and the `next-ids` comments that keep them are never edited by hand.

## Shapes

A system doc holds the current rules, no history and no acceptance items:

```markdown
# Billing

Up: [Accounts](README.md) · Code: [server](../../technical/code-map/server.md)

**Billing** = one line: what it is and what the user sees.

Depends on: [Shops](shops.md).

## Rules
```

`Code: none` until code exists. `Depends on:` names the systems whose rules it reads; there are no cycles.

An intent opens with `Up: … · Status: [roadmap](…) · Changes: [system doc](…)`, then its outcome in one line, `Pillar:`, `## Rules`, `## Acceptance` with `- AC1 — …`, and `## Out of Scope`. The job that builds it writes its rules into the docs `Changes:` names; `done` deletes the intent.

## Roadmap

`docs/dev/ROADMAP.md` alone knows status. Sections: `## Backlog`, the ones being built such as `## Active`, `## Done`.

| Status | Meaning |
| --- | --- |
| Draft | the design is not finished |
| Ready | finished, not chosen yet |
| Scheduled | the user wants it built, in table order |
| In progress | a job is open |
| Done | closed; the row may be deleted later |

`Waiting on` names the open question or prototype that blocks a row.

## Code Map and Features

- `docs/technical/CODE_MAP.md`: `Module | Path prefixes | Map`. Each map `docs/technical/code-map/<module>.md`: `Path | Key symbols | Purpose | Spec`, with paths as links. The change that moves a file moves its line.
- `docs/technical/FEATURES.md`, where a project has it: `ID | Feature | Group | Spec | Code | Roadmap`, IDs such as `AU-01`. A new capability gets a row with its open item under Roadmap; an ID that goes is listed after `Retired:`.

## Writing

- One fact has one home; everywhere else links to it. A folder's `README.md` holds links only.
- A document under `docs/design/` or `docs/technical/` opens with `Up:`, is linked from another, and stays under 12,000 characters. Split a longer one. A `long <path>` line in `docs/.docs-ignore` exempts a file, a plain line a folder.
- Tables for cases, numbered lists for sequences, paragraphs of at most three lines. Say why in one line, and only when it would surprise.
- Mark an undecided rule **[Proposed]**. Never write a status in `docs/design/`.
- A heading is a link target: rename it together with the links to it.
- A project that Claude Code works in has a `CLAUDE.md` with `@AGENTS.md`.
