import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { isTest } from './bans.js';
import { models, providers } from './models.js';
import { confined } from './sandbox.js';

function barePi(scratch) {
  const dir = join(scratch, 'pi');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'models.json'), JSON.stringify({ providers: providers() }));
  return dir;
}

const limits = { idle: 12, repeats: 4, turns: 60, reading: 20 };

export const counter = () => ({ turns: 0, read: 0, wrote: 0, seen: {}, lastEdit: 0, tested: false });

export function usage(line, total, turns = limits.turns) {
  const message = JSON.parse(line).message;
  if (message.role !== 'assistant') return;
  total.turns += 1;
  for (const { type, name, arguments: input } of message.content) {
    if (type !== 'toolCall') continue;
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
  total.read += (message.usage?.input ?? 0) + (message.usage?.cacheRead ?? 0);
  total.wrote += message.usage?.output ?? 0;
  const calls = message.content.some(({ type }) => type === 'toolCall');
  total.text = calls ? undefined : message.content.filter(({ type }) => type === 'text').map(({ text }) => text).join('\n').trim();
  total.error = message.errorMessage;
}

function pick(role, attempt) {
  const choices = models()[role];
  return choices[attempt % choices.length];
}

export async function ask({ role, dir, scratch, system, prompt, log, minutes = 20, attempt = 0, model = pick(role, attempt), reading = false, web = false }) {
  const total = counter();
  mkdirSync(dirname(log), { recursive: true });
  const bare = ['-ne', '-ns', '-np', '-nc', '-na', '--no-mcp', '--no-themes', '--no-session', '--offline'];
  const result = await confined(dir, scratch, join(homedir(), '.local/bin/pi'), [
    '-p', ...bare, '--agent-dir', barePi(scratch), '--mode', 'json', '--thinking', 'off',
    '--tools', reading ? `read,grep,find,ls${web ? ',bash' : ''}` : 'read,bash,edit,write', '--model', model, '--system-prompt', system, '--', prompt,
  ], {
    minutes, reading, quiet: 4,
    onLine: (line, stop) => {
      if (!line.startsWith('{"type":"message_end"')) return;
      appendFileSync(log, line + '\n');
      usage(line, total, reading ? limits.reading : limits.turns);
      if (total.stop) stop();
    },
  });
  const { turns, read, wrote, error, stop, text } = total;
  return { ok: (result.ok || Boolean(stop)) && !error && turns > 0, model, turns, read, wrote, error, stop, text };
}
