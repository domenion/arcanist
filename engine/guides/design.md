# Design

Turn what the user wants into items the project can build. Design only: write no code and start no job.

1. **Understand.** Read the product doc, the system doc that owns the capability and the open questions below. A request outside the product's scope is a change of scope: say so and ask first.
2. **Ask.** Put every question whose answer changes what is built into one numbered message, each with a default the user can accept in a word. Never invent an answer. Without an argument from the user, the open questions below are the agenda, blocking ones first.

   Users cannot ask about what they do not know. In the same message raise at most three such points, and only ones that could change the item: a clearly better way to what they want to reach, a decision they did not name, a risk they did not mention. Use plain words, say why it matters in this project, and whether you checked it here or only know it in general. A point they turn down goes under Out of Scope with the reason, never into the rules.
3. **Settle answers.** Write an answer into the rule it decides: the open intent, or the system doc when nothing needs building. Then delete the question's row and its ID from every `Waiting on` cell. A question the user puts off stays, or gets a row: `add OQ "<question>" --blocks <IDs>`.
4. **Write the items.**
   - The user sees a difference: `add DS "<title>" --changes docs/design/<area>/<system>.md`
   - A schema, protocol, deployment or tool changes: `add TC "<title>" --changes docs/technical/<area>/<system>.md`. Only when it brings a contract of its own; otherwise it is part of the DS.
   - Structure changes, behavior does not: `add RF "<what moves; what stays; done when …>"`
   - Only trying it can answer a question: `add PR "<title>" --answers <OQ-N>`

   Extend an open intent on the same system instead of adding a second one. Ask before you change one that is In progress. The command gives the ID, the files and the roadmap row; fill in its TODOs.
5. **Keep it small.** An item touches at most 99 files in 9 modules, and is best under 30. Split by rule or by data, so each part works alone, and name the order with `--depends`.
6. **Schedule** with `schedule <IDs in build order>`, which names what is still missing. Wait for no yes: the request and the answers are the direction. An item the user did not ask for stays unscheduled, and you say so.
7. **Finish** with `check`, then show the user each item in two or three lines: what changes for whom, what is left out, size and risk as you see them. They can still change any of it. Do not ask about a commit: the first job commits the documents.

An intent holds the rules it adds or changes and links the rest. Rules say what must hold, never how to code it. Each acceptance item can be checked by someone who did not write it, and at least one covers a failure. `rules docs` has the shape of every document.

A prototype that was tried: write its answer into the system doc or a new intent, delete the question's row and the brief, and set its roadmap row Done under `## Done` with the name as plain text.

A finding that needs a decision (`G4`) becomes an intent that names it; then remove its entry from `docs/dev/KNOWN_ISSUES.md`.
