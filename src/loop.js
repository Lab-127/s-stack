import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { clone, gate, isPlainFile, proveWith } from './gate.js';
import { builder, hunter, judge } from './prompts.js';
import { git, must } from './shell.js';

export const waitsFor = ({ body }) => [...(/^After: (.+)$/m.exec(body ?? '')?.[1] ?? '').matchAll(/#(\d+)/g)].map(([, number]) => Number(number));

export function createLoop({ name, url, home, project, forge, ask }) {
  const mirror = join(home, 'repos', `${name}.git`);
  const rules = { ...project, prove: project.prove ?? 'node --test' };
  let landing = Promise.resolve();
  let fetching = Promise.resolve();

  const note = (event) => {
    mkdirSync(join(home, 'log'), { recursive: true });
    appendFileSync(join(home, 'log', `${name}.jsonl`), JSON.stringify({ at: new Date().toISOString(), ...event }) + '\n');
  };

  function main() {
    const turn = fetching.then(refresh);
    fetching = turn.then(() => undefined, () => undefined);
    return turn;
  }

  async function refresh() {
    if (!existsSync(mirror)) await git(undefined, 'clone', '-q', '--bare', url, mirror);
    await git(mirror, 'fetch', '-q', url, '+refs/heads/main:refs/heads/main');
    return git(mirror, 'rev-parse', 'main');
  }

  async function save(desk, tree, issue) {
    await must('rsync', ['-a', '--checksum', '--delete', '--exclude', '.git', '--exclude', 'node_modules', `${desk}/`, `${tree}/`]);
    await git(tree, 'add', '-A');
    await git(tree, 'commit', '-q', '--allow-empty', '-m', issue.title);
    return git(tree, 'rev-parse', 'HEAD');
  }

  async function askJudge({ issue, work, head, base, role }) {
    const file = join(work, 'judge.test.js');
    const diff = await git(join(work, 'tree'), 'diff', base, head);
    for (const attempt of [0, 1]) {
      const copy = await clone(join(work, 'tree'), join(work, 'judge'), head, rules.modules);
      const reply = await ask({
        role, attempt, number: issue.number, dir: copy, scratch: join(work, 'judge-scratch'), log: join(work, 'judge.jsonl'),
        system: judge.system, prompt: judge.prompt({ issue, project: rules, diff }),
      });
      const made = join(copy, 'judge.test.js');
      if (isPlainFile(made)) cpSync(made, file);
      const verdict = await proveWith({ repo: join(work, 'tree'), head, rules, file, work });
      note({ issue: issue.number, step: 'judge', ok: verdict.ok, tests: verdict.ran, model: reply.model, read: reply.read, wrote: reply.wrote });
      if (!verdict.missing) return { ...verdict, file };
    }
    return { ok: false, missing: true, why: 'The judge wrote no working tests, so nobody has checked this.' };
  }

  async function land({ issue, work, base, head, kind, file, passed }) {
    const tree = join(work, 'tree');
    const now = await main();
    let sha = head;
    if (now !== base) {
      await git(tree, 'fetch', '-q', mirror, 'main');
      try {
        await git(tree, 'rebase', '-q', '--onto', now, base);
      } catch (error) {
        await git(tree, 'rebase', '--abort');
        return { ok: false, overtaken: true, why: `Another change landed first and this one collides with it. ${error.message.slice(-400)}` };
      }
      sha = await git(tree, 'rev-parse', 'HEAD');
      const again = await gate({ repo: tree, base: now, head: sha, rules, kind, work });
      if (!again.ok) return { ...again, overtaken: true };
      const proof = await proveWith({ repo: tree, head: sha, rules, file, work });
      if (!proof.ok) return { ...proof, overtaken: true };
    }
    const branch = `s/${issue.number}`;
    await git(tree, 'push', '-q', '--force', url, `HEAD:refs/heads/${branch}`);
    const proof = `Closes #${issue.number}\n\n- Bans and locked files: passed\n- New tests fail without this change: ${kind === 'refactor' ? 'not needed, refactor' : 'yes'}\n- All project tests: passed\n- Tests written by a separate judge: ${passed} passed\n\nChecked on ${sha}.`;
    const pr = await forge.propose(branch, issue.title, proof);
    await forge.merge(pr, sha);
    const landed = await main();
    const [want, got] = await Promise.all([git(tree, 'rev-parse', `${sha}^{tree}`), git(mirror, 'rev-parse', `${landed}^{tree}`)]);
    if (want !== got) throw new Error(`main at ${landed} is not the code that was checked. Look at it before running the loop again.`);
    return { ok: true, pr, sha: landed };
  }

  async function build(issue) {
    const kind = ['refactor', 'behaviour'].find((label) => issue.labels.includes(label)) ?? 'change';
    const role = issue.labels.includes('hard') ? 'hard' : 'builder';
    const rounds = project.tries?.[role] ?? 3;
    const work = join(home, 'work', name, String(issue.number));
    const tree = join(work, 'tree');
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    const base = await main();
    await clone(mirror, tree, base, rules.modules);
    await git(tree, 'checkout', '-q', '-b', 'work');

    let feedback;
    let verdict;
    const reasons = [];
    const refuse = (attempt, why) => {
      feedback = why;
      reasons.push(`Try ${attempt + 1}: ${why.slice(0, 700)}`);
    };
    const desk = join(work, 'desk');
    for (let attempt = 0; attempt < rounds; attempt += 1) {
      if (attempt === 0 || attempt === rounds - 1) await clone(mirror, desk, base, rules.modules);
      const reply = await ask({
        role, attempt, number: issue.number, dir: desk, scratch: join(work, 'scratch'), log: join(work, 'builder.jsonl'),
        system: builder.system, prompt: builder.prompt({ issue, project: rules, feedback }),
      });
      const head = await save(desk, tree, issue);
      const checked = await gate({ repo: tree, base, head, rules, kind, work });
      note({ issue: issue.number, step: 'build', attempt, ok: checked.ok, failed: checked.step, why: checked.why?.slice(0, 600), model: reply.model, stop: reply.stop, turns: reply.turns, read: reply.read, wrote: reply.wrote });
      if (!checked.ok) {
        refuse(attempt, checked.why);
        continue;
      }
      verdict = verdict ? { ...await proveWith({ repo: tree, head, rules, file: verdict.file, work }), file: verdict.file } : await askJudge({ issue, work, head, base, role: role === 'hard' ? 'hardJudge' : 'judge' });
      if (verdict.missing) return { ok: false, why: verdict.why };
      if (!verdict.ok) {
        refuse(attempt, `Tests written by someone else fail:\n${verdict.why}`);
        note({ issue: issue.number, step: 'blocked', attempt, why: verdict.why.slice(0, 600) });
        continue;
      }
      const turn = landing.then(() => land({ issue, work, base, head, kind, file: verdict.file, passed: verdict.ran }));
      landing = turn.then(() => undefined, () => undefined);
      return turn;
    }
    return { ok: false, why: reasons.join('\n\n') };
  }

  async function finish(issue) {
    let result;
    try {
      await forge.move(issue.number, 'ready', 'building');
      result = await build(issue);
      if (result.overtaken) {
        note({ issue: issue.number, step: 'overtaken', why: result.why.slice(0, 600) });
        result = await build(issue);
      }
    } catch (error) {
      result = { ok: false, why: error.message };
    }
    note({ issue: issue.number, title: issue.title, found: issue.labels.includes('found'), step: result.ok ? 'landed' : 'needs-you', pr: result.pr, why: result.why?.slice(0, 2200) });
    if (!result.ok) {
      await forge.move(issue.number, 'building', 'needs-you');
      await forge.say(issue.number, `I stopped. This is why:\n\n\`\`\`\n${result.why.slice(-2500)}\n\`\`\``);
    }
    return { issue: issue.number, title: issue.title, ...result };
  }

  async function runReady() {
    const interrupted = await forge.issues('building');
    for (const { number } of interrupted) await forge.move(number, 'building', 'ready');
    const queue = [...new Map([...interrupted, ...await forge.issues('ready')].map((issue) => [issue.number, issue])).values()];
    const results = [];
    const open = new Set([...await forge.open(), ...queue.map(({ number }) => number)]);
    const isFree = (issue) => waitsFor(issue).every((number) => !open.has(number));
    const running = new Set();
    while (queue.length || running.size) {
      const next = running.size < (project.width ?? 3) ? queue.findIndex(isFree) : -1;
      if (next < 0 && !running.size) break;
      if (next < 0) {
        await Promise.race(running);
        continue;
      }
      const [issue] = queue.splice(next, 1);
      const job = finish(issue).then((result) => {
        results.push(result);
        if (result.ok) open.delete(issue.number);
        running.delete(job);
      });
      running.add(job);
    }
    results.waiting = queue.map((issue) => ({ issue: issue.number, title: issue.title, for: waitsFor(issue).filter((number) => open.has(number)) }));
    if (project.release && results.some(({ ok }) => ok)) results.release = await release();
    return results;
  }

  async function release() {
    const sha = await main();
    const last = await forge.lastRelease() ?? 'v0.1.0';
    const tag = last.replace(/\d+$/, (patch) => String(Number(patch) + 1));
    await forge.release(tag, sha);
    note({ step: 'release', tag, sha });
    return tag;
  }

  function mostlySelfMade() {
    const file = join(home, 'log', `${name}.jsonl`);
    if (!existsSync(file)) return false;
    const landed = readFileSync(file, 'utf8').trim().split('\n').map((row) => JSON.parse(row)).filter(({ step }) => step === 'landed').slice(-10);
    return landed.length >= 4 && landed.filter(({ found }) => found).length * 2 >= landed.length;
  }

  async function hunt() {
    if (mostlySelfMade()) return { resting: true };
    const open = [...await forge.issues('found')];
    if (open.length) return { waiting: open[0].number };
    const sha = await main();
    const work = join(home, 'work', name, 'hunt');
    rmSync(work, { recursive: true, force: true });
    const tree = await clone(mirror, join(work, 'tree'), sha, rules.modules);
    const known = (await forge.issues('needs-you')).map(({ title }) => title);
    const reply = await ask({
      role: 'hunter', dir: tree, scratch: join(work, 'scratch'), log: join(work, 'hunt.jsonl'),
      system: hunter.system, prompt: hunter.prompt({ project: rules, known }),
    });
    const file = join(tree, 'hunt.test.js');
    const proof = { repo: mirror, head: sha, rules, file, work, name: 'hunt.test.js' };
    const first = await proveWith(proof);
    const second = first.missing || first.ok ? first : await proveWith(proof);
    const real = !first.missing && !first.ok && !second.ok;
    note({ step: 'hunt', found: real, model: reply.model, read: reply.read, wrote: reply.wrote });
    if (!real) return { found: false };
    const text = readFileSync(file, 'utf8').trim();
    const title = /test\(\s*(['"`])(.+?)\1/.exec(text)?.[2] ?? 'The loop found a failing case';
    const number = await forge.add(title.slice(0, 120), `This test fails on main every time it runs:\n\n\`\`\`js\n${text}\n\`\`\`\n\nIt printed:\n\n\`\`\`\n${second.why.slice(0, 1500)}\n\`\`\``, ['ready', 'bug', 'found']);
    return { found: true, issue: number, title };
  }

  return { runReady, hunt };
}
