#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { ask } from './agent.js';
import { github } from './forge.js';
import { parseDiff, judgeDiff } from './bans.js';
import { createLoop } from './loop.js';
import { seats, tries, width } from './models.js';
import { git, run } from './shell.js';
import { report, spread, swarm } from './swarm.js';

const home = process.env.S_HOME ?? join(homedir(), '.s-stack');
const [command, ...words] = process.argv.slice(2);

const help = `s init                     set this project up
s add "title" "what"       give the loop a job; add hard, or after:4 to wait for job 4
s check                    run bans on the current working tree against origin/main
s run                      build, check, judge, merge and release every ready job
s hunt                     look for one real bug and queue it
s swarm "question" a b c   ask the same question about many things at once
s status                   what happened lately`;

const starter = { goals: ['Say what must always be true for a user of this project.'], principles: ['Remove before adding.'], test: 'npm test', prove: 'node --test', width: 3, release: true };

async function open() {
  const root = await git(process.cwd(), 'rev-parse', '--show-toplevel');
  const url = await git(root, 'remote', 'get-url', 'origin');
  const slug = /github\.com[:/](.+?)(\.git)?$/.exec(url)?.[1];
  if (!slug) throw new Error('This project has no GitHub remote called origin.');
  return { root, url, slug, name: slug.replace('/', '-'), forge: github(slug) };
}

async function loopFor({ root, url, name, forge }) {
  const project = JSON.parse(await git(root, 'show', 'origin/main:s.json'));
  return createLoop({ name, url, home, project: { ...project, width: width(project), tries: tries(), modules: join(root, 'node_modules') }, forge, ask });
}

async function alone(name, work) {
  const lock = join(home, 'locks', name);
  mkdirSync(join(home, 'locks'), { recursive: true });
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'));
    try {
      process.kill(pid, 0);
      throw new Error(`The loop is already running here (process ${pid}).`);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  writeFileSync(lock, String(process.pid));
  try {
    return await work();
  } finally {
    rmSync(lock, { force: true });
  }
}

const commands = {
  async init() {
    const place = await open();
    const file = join(place.root, 's.json');
    if (!existsSync(file)) writeFileSync(file, JSON.stringify(starter, null, 2) + '\n');
    await place.forge.setup();
    console.log('Ready. Edit the goals in s.json, commit it to main, then use: s add');
  },
  async add() {
    const [title, body = '', ...rest] = words;
    if (!title) throw new Error('Give the job a title: s add "title" "what it should do"');
    const after = rest.filter((word) => word.startsWith('after:')).flatMap((word) => word.slice(6).split(',')).map((number) => `#${number.replace('#', '')}`);
    const labels = rest.filter((word) => !word.startsWith('after:'));
    const { forge } = await open();
    const number = await forge.add(title, after.length ? `${body}\n\nAfter: ${after.join(', ')}` : body, ['ready', ...labels]);
    for (let look = 0; look < 15; look += 1) {
      if ((await forge.issues('ready')).some((issue) => issue.number === number)) break;
      await pause(1000);
    }
    console.log(`#${number}`);
  },
  async run() {
    const place = await open();
    await git(place.root, 'fetch', '-q', 'origin');
    const results = await alone(place.name, async () => (await loopFor(place)).runReady());
    for (const { issue, title, ok, pr, why } of results) console.log(ok ? `landed     #${issue} ${title} (PR #${pr})` : `needs you  #${issue} ${title}\n           ${why.split('\n')[0]}`);
    for (const { issue, title, for: others } of results.waiting) console.log(`waiting    #${issue} ${title} (for ${others.map((number) => `#${number}`).join(', ')})`);
    if (!results.length && !results.waiting.length) console.log('Nothing is ready.');
    if (results.release) console.log(`released   ${results.release}`);
  },
  async hunt() {
    const place = await open();
    await git(place.root, 'fetch', '-q', 'origin');
    const result = await alone(place.name, async () => (await loopFor(place)).hunt());
    if (result.resting) console.log('Half of the last jobs came from the loop itself. Give it a job of your own first.');
    else console.log(result.waiting ? `#${result.waiting} is still open. Fix that first.` : result.found ? `found      #${result.issue} ${result.title}` : 'No certain bug found.');
  },
  async status() {
    const { name } = await open();
    const file = join(home, 'log', `${name}.jsonl`);
    const rows = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').slice(-20).map((row) => JSON.parse(row)) : [];
    for (const { at, issue, step, ok, model, failed, pr, tag } of rows) {
      console.log([at.slice(5, 16).replace('T', ' '), issue ? `#${issue}` : '', step, ok === undefined ? '' : ok ? 'passed' : `refused ${failed ?? ''}`, model?.split('/')[0], pr && `PR #${pr}`, tag].filter(Boolean).join('  '));
    }
  },
  async swarm() {
    const [question, ...things] = words;
    const items = await spread(things, process.cwd());
    if (items.length < 2) throw new Error('A swarm needs several things, each as its own word. A folder counts as all its files: s swarm "question" src/ or s swarm "question" "first thing" "second thing"');
    console.log(report(await swarm({ question, items, seats: seats(), from: process.cwd(), home, ask, say: (done) => process.stderr.write(`${done}/${items.length} `) })));
  },
  async check() {
    const root = await git(process.cwd(), 'rev-parse', '--show-toplevel');
    const parts = [await git(root, 'diff', '--no-renames', '--no-ext-diff', '--no-color', '-U0', 'origin/main')];
    const untracked = (await git(root, 'ls-files', '--others', '--exclude-standard')).split('\n').filter(Boolean);
    for (const file of untracked) {
      const { out } = await run('git', ['diff', '--no-renames', '--no-ext-diff', '--no-color', '-U0', '--no-index', '--', '/dev/null', file], { cwd: root });
      parts.push(out);
    }
    const faults = judgeDiff(parseDiff(parts.join('\n')));
    console.log(faults.join('\n') || 'Clean.');
    process.exitCode = faults.length ? 1 : 0;
  },
};

try {
  if (commands[command]) await commands[command]();
  else console.log(help);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
