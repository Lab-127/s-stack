import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isTest } from './bans.js';
import { askClaude, isClaude, reader } from './claude.js';
import { pick, providers } from './models.js';
import { confined } from './sandbox.js';

function barePi(scratch) {
  const dir = join(scratch, 'pi');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'models.json'), JSON.stringify({ providers: providers() }));
  return dir;
}

const limits = { idle: 12, repeats: 4, turns: 60, reading: 20 };

export const counter = () => ({ turns: 0, read: 0, wrote: 0, seen: {}, lastEdit: 0, tested: false });

export function step(total, { fresh = true, calls = [], read = 0, wrote = 0, finalWrote, text, error }, turns = limits.turns) {
  if (error) {
    total.error = error;
    return;
  }
  if (finalWrote) {
    total.wrote = finalWrote;
    return;
  }
  if (fresh) total.turns += 1;
  for (const { name, input } of calls) {
    if (['edit', 'write'].includes(name)) {
      total.lastEdit = total.turns;
      total.tested ||= isTest(input.path ?? '');
      total.seen = {};
    } else {
      const key = JSON.stringify(input);
      total.seen[key] = (total.seen[key] ?? 0) + 1;
      if (total.seen[key] >= limits.repeats) total.stop = 'going in circles';
    }
  }
  if (total.tested && total.turns - total.lastEdit >= limits.idle) total.stop = 'finished but still checking';
  if (total.turns >= turns) total.stop = 'too many turns';
  total.read += read;
  total.wrote += wrote;
  total.text = calls.length ? undefined : text;
  total.error = undefined;
}

export function usage(line, total, turns) {
  const message = JSON.parse(line).message;
  if (message.role !== 'assistant') return;
  step(total, {
    calls: message.content.filter(({ type }) => type === 'toolCall').map(({ name, arguments: input }) => ({ name, input })),
    read: (message.usage?.input ?? 0) + (message.usage?.cacheRead ?? 0),
    wrote: message.usage?.output ?? 0,
    text: message.content.filter(({ type }) => type === 'text').map(({ text }) => text).join('\n').trim(),
  }, turns);
  total.error = message.errorMessage;
}

export async function ask({ role, dir, scratch, system, prompt, log, minutes = 20, attempt = 0, number = 0, model = pick(role, { attempt, number }), reading = false, web = false }) {
  const total = counter();
  const most = reading ? limits.reading : limits.turns;
  mkdirSync(dirname(log), { recursive: true });
  const done = (result) => {
    const { turns, read, wrote, error, stop, text } = total;
    return { ok: (result.ok || Boolean(stop)) && !error && turns > 0, model, turns, read, wrote, error, stop, text };
  };
  if (isClaude(model)) {
    const hear = reader((part) => step(total, part, most));
    return done(await askClaude({
      model, system, prompt, dir, scratch, reading, web, minutes, quiet: 6,
      onLine: (line, stop) => {
        appendFileSync(log, line + '\n');
        hear(line);
        if (total.stop) stop();
      },
    }));
  }
  const bare = ['-ne', '-ns', '-np', '-nc', '-na', '--no-mcp', '--no-themes', '--no-session', '--offline'];
  const result = await confined(dir, scratch, join(homedir(), '.local/bin/pi'), [
    '-p', ...bare, '--agent-dir', barePi(scratch), '--mode', 'json', '--thinking', 'off',
    '--tools', reading ? `read,grep,find,ls${web ? ',bash' : ''}` : 'read,bash,edit,write', '--model', model, '--system-prompt', system, '--', prompt,
  ], {
    minutes, reading, quiet: 4,
    onLine: (line, stop) => {
      if (!line.startsWith('{"type":"message_end"')) return;
      appendFileSync(log, line + '\n');
      usage(line, total, most);
      if (total.stop) stop();
    },
  });
  return done(result);
}
