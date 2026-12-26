# Rules for Code and Documents

What `AGENTS.md` says about this project wins over these.

## Before Writing Code

Every change passes these steps in order:

1. **Needed?** Only what the task asks for. No abstraction with one use, no wrapper that only forwards, no dead branch.
2. **Already in the project?** Look in `docs/technical/CODE_MAP.md`, then reuse or extend. Each piece of logic, type and constant has one home: on a second use, extract it and move every copy over. Two blocks that look alike but follow different rules may stay apart.
3. **In the language, platform or an installed dependency?** Use that before writing your own.
4. **Otherwise** the smallest code that works, tested as the Testing Policy in `AGENTS.md` asks.

## Code

- Layers and import directions follow `docs/technical/architecture.md`. Business rules never import infrastructure; database, network, files, clock and randomness are reached through a port.
- New logic that replaces old logic deletes the old: functions, branches, flags, types, text keys and tests. No alias or shim stays for a caller inside the project.
- No comments, tests included, except a reason that would surprise a reader.
- Job and item IDs (`PL-7`, `DS-3`, `D9`) never appear in code, test names or file names: those documents are deleted when the job closes. A test is named after the behavior it proves.
- A defect gets a test that fails with its symptom before it is fixed.

## Documents

- One fact has one home; everywhere else links to it. Product rules live in `docs/design/`, technical contracts in `docs/technical/`, status only in `docs/dev/ROADMAP.md`.
- A system doc states the current rules, not the history. It opens with `Up: [parent](README.md) · Code: [module](…)`.
- Changed behavior changes its system doc in the same job. A moved file changes the code map.
- Short sentences, tables for cases, paragraphs of at most three lines.
