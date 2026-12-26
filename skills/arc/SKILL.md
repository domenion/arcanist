---
name: arc
description: Run an `arc` command — `status` for the Arcanist version and workflow of this project, `start` to look at a job, `plan` to have its plan drafted, `build` to have its plan built and reviewed, `check` for its gates and docs, `done` to close a finished job, `upgrade` for a newer version. Use when the user names `arc`, asks which Arcanist version runs here, or an `arc` command fails.
---

# Arc

The session's opening context gives the command line and the commands this project's version has. Run the one the user asked for, `status` when they named none, and report the output as it is. An output that ends in `Next:` names the one step to take after it.

`upgrade [version]` runs from the same command line, though the context does not list it. It changes `arcanist.json`, `AGENTS.md` and the plugin of every client on the machine, so run it only when the user asks for it.

No such line in the context means the hook did not run: tell the user to run the setup command in `AGENTS.md`, then to trust the plugin's hook where the client asks for it.
