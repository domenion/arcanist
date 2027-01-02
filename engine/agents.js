'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const clients = require('../clients');
const { Refusal, Stop } = require('./job');
const { locate, run } = require('./process');
const { CONFIG, settings } = require('./project');

const HOUR = 60 * 60 * 1000;

function roleText(name) {
  return fs.readFileSync(path.join(__dirname, 'roles', `${name}.md`), 'utf8').trim();
}

// The client running this session: named by `--client` from its hook, or recognized from its session env.
function currentClient(client, env = process.env) {
  if (client && Object.hasOwn(clients, client) && clients[client].agent) return client;
  const active = Object.keys(clients).filter(name => clients[name].agent && clients[name].sessionEnv?.some(key => env[key]));
  return active.length === 1 ? active[0] : null;
}

// The clients arcanist.json names for the role, if any. Naming one also says that the role is never the session's own work.
function chosen(root, role) {
  return settings(root).agents?.[role];
}

// `"agents": { "builder": ["codex", "claude:opus"] }` in arcanist.json, or the current client. Only installed ones are kept.
function candidates(root, role, client) {
  const wanted = chosen(root, role);
  const own = wanted === undefined ? currentClient(client) : null;
  if (wanted === undefined && !own) throw new Refusal(`no client chosen for ${role}: run from a client session, pass --client <${Object.keys(clients).join('|')}>, or set "agents" in ${CONFIG}`);
  const list = (wanted !== undefined ? [wanted].flat() : [own]).map(entry => {
    // The model reaches a command line, on Windows through a shell, so only a plain name passes.
    const [, name, model] = /^([a-z]+)(?::([\w./-]+))?$/.exec(String(entry)) ?? [];
    if (!name || !Object.hasOwn(clients, name) || !clients[name].agent) throw new Refusal(`${CONFIG} names "${entry}" as ${role}; it can be ${Object.keys(clients).join(', ')}, each with an optional :model`);
    return { name, model: model || clients[name].agent.models[role] };
  }).filter(({ name }) => locate(clients[name].command));
  if (list.length === 0) throw new Refusal(own ? `${own} (\`${clients[own].command}\`) is not installed; install it or name another client in ${CONFIG}` : `no client that can be the ${role} is installed`);
  return list;
}

function launch(root, role, { name, model }, prompt, session = null) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'arcanist-'));
  try {
    const promptFile = path.join(work, 'brief.md');
    fs.writeFileSync(promptFile, prompt);
    const { args, input, env } = clients[name].agent.invoke({ root, role, prompt, promptFile, model, session });
    // The role keeps the client's own session hook from telling an agent to run the workflow.
    const result = run(clients[name].command, args, { cwd: root, input, timeout: HOUR, env: { ...process.env, ...env, ARCANIST_ROLE: role } });
    const reply = clients[name].agent.parse(result.stdout);
    const error = reply.error ?? (result.ok ? null : 'it ended with an error');
    return { ...reply, name, model, error: error && (result.stdout ? error : result.output || error) };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// Goes on with an earlier agent when there is one, else starts a fresh one; a client that fails gives way to the next.
// The role sets the client, model and limits; `instructions` names another text for the same role.
function ask(root, role, { brief, followUp, earlier, instructions = role, client }, out) {
  const timed = (choice, prompt, session) => {
    const began = Date.now();
    const reply = launch(root, role, choice, prompt, session);
    const minutes = Math.max(1, Math.round((Date.now() - began) / 60000));
    if (reply.error) out(`${role}: ${choice.name} failed — ${reply.error.trim().split('\n').at(-1).slice(0, 200)}`);
    else out(`${role}: ${choice.name} ${choice.model}, ${minutes} min`);
    return reply.error ? null : reply;
  };
  const continued = earlier?.session && followUp && timed(earlier, followUp, earlier.session);
  if (continued) return { ...continued, session: continued.session ?? earlier.session };
  for (const choice of candidates(root, role, client)) {
    const reply = timed(choice, `${roleText(instructions)}\n\n${roleText('rules')}\n\n---\n\n${brief}`);
    if (reply) return reply;
  }
  throw new Stop(`no client could do the ${role}'s work`);
}

module.exports = { ask, candidates, chosen, currentClient, roleText };
