---
name: arcanist
description: Show which Arcanist version runs this project and whether its setup is complete. Use when the user asks for the Arcanist status or an Arcanist command fails.
---

# Arcanist

The session's opening context gives the command line for Arcanist. Run it with `status` and report the output as it is.

No such line in the context means the hook did not run: tell the user to run the setup command in `AGENTS.md`, then to trust the plugin's hook where the client asks for it.
