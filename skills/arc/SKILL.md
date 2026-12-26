---
name: arc
description: Run an `arc` command — `status` for the Arcanist version and workflow of this project, `check` for its gates and docs. Use when the user names `arc`, asks which Arcanist version runs here, or an `arc` command fails.
---

# Arc

The session's opening context gives the command line and the commands this project's version has. Run the one the user asked for, `status` when they named none, and report the output as it is.

No such line in the context means the hook did not run: tell the user to run the setup command in `AGENTS.md`, then to trust the plugin's hook where the client asks for it.
