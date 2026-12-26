# Gates

The project's checks: `gates.json` at the root, run by the project's own `scripts/gates.js`. People and CI run them without Arcanist, so neither ever calls it. `check` and `build` call the runner.

| Key | Holds |
| --- | --- |
| `checks` | name → command. One that takes `{files}`, the changed files that exist, is an argument array |
| `always` | names run for a medium or high risk change |
| `docsOnly` | names run when only `.md` files changed |
| `when` | `[{ "files": [regex], "add": [name] }]`: more checks when a changed path matches |
| `everything` | path regexes that add every `when` check and make the change high risk: manifests, lockfiles, tool config, `gates.json`, the runner |
| `withoutFiles` | name → the check that stands in when the change only deletes files |
| `covers` | name → names it makes redundant |
| `risk` | `{ "high": [regex], "low": [regex] }`: any high match is high; all low or `.md` is low; else medium |
| `tiers` | `{ "low": [name], "high": [name] }`: low runs only these; high adds these |
| `uncached` | checks that need a fresh result every time |
| `parallel`, `serial` | run at once, except those that share a database or port |
| `ci`, `full` | names run by `--ci` and `--full`, whatever changed |
| `quick` | fixers and fast checks run after each phase of a large job; no test suites |

```json
{
  "checks": {
    "lint": "npm run --silent lint",
    "related": ["node", "node_modules/vitest/vitest.mjs", "related", "--run", "{files}"],
    "unit": "npx vitest run --reporter=dot",
    "integration": "npx vitest run --project integration"
  },
  "always": ["lint", "related"],
  "when": [{ "files": ["^server/", "^db/"], "add": ["integration"] }],
  "everything": ["(^|/)package(-lock)?\\.json$", "^gates\\.json$", "^scripts/gates\\.js$"],
  "risk": { "high": ["^db/migrations/", "auth"], "low": ["\\.css$"] },
  "tiers": { "low": ["lint"], "high": ["unit", "integration"] },
  "covers": { "unit": ["related"] },
  "serial": ["integration"],
  "ci": ["lint", "unit", "integration"],
  "quick": [["node", "node_modules/prettier/bin/prettier.cjs", "--write", "--ignore-unknown", "{files}"]]
}
```

An argument array runs without a shell, so its program is a real executable on every OS: `node <script>` or `python -m <module>`, not `npx`.

| Mode | Runs |
| --- | --- |
| `node scripts/gates.js` | what the change selects; a check that passed on the same files is skipped |
| `--risk`, `--list` | names the risk first; only lists the selection |
| `--quick`, `--ci`, `--full` | that set |
| `--verbose` | the same, with full output |
