import { cpSync, existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { isTest, judgeDiff, parseDiff } from './bans.js';
import { confined } from './sandbox.js';
import { git, run } from './shell.js';

export async function clone(source, dir, sha, modules) {
  rmSync(dir, { recursive: true, force: true });
  await git(undefined, 'clone', '-q', '--no-hardlinks', source, dir);
  await git(dir, 'checkout', '-q', '--detach', sha);
  if (modules && existsSync(modules)) cpSync(modules, join(dir, 'node_modules'), { recursive: true, verbatimSymlinks: true });
  return dir;
}

const shell = (dir, scratch, line, { quiet = 1 }) => confined(dir, scratch, '/bin/sh', ['-c', line], { minutes: 10, quiet });
const hung = 'The tests never finished. Something was left open, such as a server, a timer or a connection that a failing test does not close.\n';
const tail = (text) => text.replace(/\x1b\[[0-9;]*m/g, '').split('failing tests:').at(-1).trim().slice(-3000);

export async function gate({ repo, base, head, rules, kind, work }) {
  const scratch = join(work, 'scratch');
  mkdirSync(scratch, { recursive: true });
  const diff = await git(repo, 'diff', '--no-renames', '--no-ext-diff', '--no-color', '-U0', base, head);
  const files = parseDiff(diff);
  if (files.length === 0) return { ok: false, step: 'diff', why: 'Nothing was changed.' };

  const faults = judgeDiff(files, { behaviourChange: kind === 'behaviour' });
  const tree = await clone(repo, join(work, 'head'), head, rules.modules);
  for (const { name, status } of files) {
    if (status !== 'new' || isTest(name) || !/\.[cm]?[jt]sx?$/.test(name)) continue;
    const users = await run('git', ['grep', '-lF', basename(name, extname(name)), head, '--', '.', `:(exclude,literal)${name}`], { cwd: tree });
    if (!users.ok) faults.push(`${name}: nothing uses this new file. Use it or delete it.`);
  }
  if (faults.length) return { ok: false, step: 'bans', why: faults.slice(0, 20).join('\n') };

  const tests = files.filter(({ name, status }) => isTest(name) && status !== 'deleted').map(({ name }) => name);
  if (kind === 'refactor') {
    if (tests.length) return { ok: false, step: 'proof', why: 'A refactor keeps behaviour, so it must not touch tests.' };
  } else {
    if (!tests.length) return { ok: false, step: 'proof', why: 'No test proves this change. Add one that fails without it.' };
    const before = await clone(repo, join(work, 'base'), base, rules.modules);
    await git(before, 'checkout', '-q', head, '--', ...tests);
    const old = await shell(before, scratch, `${rules.prove} ${tests.map((name) => `'${name}'`).join(' ')}`, rules);
    if (old.ok) return { ok: false, step: 'proof', why: 'The new tests also pass without the change, so they prove nothing.' };
  }

  const result = await shell(tree, scratch, rules.test, rules);
  if (!result.ok) return { ok: false, step: 'tests', why: (result.timedOut ? hung : '') + tail(result.out) };
  return { ok: true, files: files.map(({ name }) => name), tests };
}

export const isPlainFile = (file) => Boolean(lstatSync(file, { throwIfNoEntry: false })?.isFile());

export async function proveWith({ repo, head, rules, file, work, name = 'judge.test.js' }) {
  if (!isPlainFile(file)) return { ok: false, missing: true, why: 'No tests were written.' };
  const tree = await clone(repo, join(work, 'proof'), head, rules.modules);
  cpSync(file, join(tree, name));
  const result = await shell(tree, join(work, 'scratch'), `${rules.prove} ${name}`, rules);
  const ran = Number(/^\D*tests (\d+)/m.exec(result.out)?.[1] ?? 0);
  if (ran === 0) return { ok: false, missing: true, why: tail(result.out) };
  return { ok: result.ok, ran, why: tail(result.out) };
}
