import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { run } from './shell.js';

const SHELL = 'mcp__hands__bash';
const hands = fileURLToPath(new URL('./hands.js', import.meta.url));
const names = { Edit: 'edit', Write: 'write', [SHELL]: 'bash' };

export const provider = 'claude-code';
export const isClaude = (model) => model.startsWith(`${provider}/`);

export function flags({ model, system, dir, scratch, reading, web }) {
  const tools = reading ? ['Read', 'Glob', 'Grep'] : ['Read', 'Glob', 'Grep', 'Edit', 'Write'];
  const shell = !reading || web;
  const servers = shell ? { hands: { command: process.execPath, args: [hands], env: { S_HANDS_DIR: dir, S_HANDS_SCRATCH: scratch, ...(reading ? { S_HANDS_READING: '1' } : {}) } } } : {};
  return [
    '-p', '--restricted', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: servers }),
    '--tools', tools.join(','), '--allowedTools', [...tools, ...(shell ? [SHELL] : [])].join(','),
    '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--disable-slash-commands', '--no-chrome', '--no-session-persistence',
    '--output-format', 'stream-json', '--verbose', '--model', model.slice(provider.length + 1), '--system-prompt', system,
  ];
}

export function reader(step) {
  const seen = new Set();
  return (line) => {
    if (!line.startsWith('{')) return;
    const { type, message, usage, is_error: failed, result } = JSON.parse(line);
    if (type === 'result') step(failed ? { error: String(result ?? 'Claude stopped.') } : { finalWrote: usage?.output_tokens });
    if (type !== 'assistant') return;
    const fresh = !seen.has(message.id);
    seen.add(message.id);
    const calls = message.content.filter((part) => part.type === 'tool_use').map(({ name, input }) => ({ name: names[name] ?? name, input: { ...input, path: input.file_path } }));
    const { input_tokens: read = 0, cache_read_input_tokens: cached = 0, cache_creation_input_tokens: kept = 0, output_tokens: wrote = 0 } = fresh ? message.usage ?? {} : {};
    step({ fresh, calls, read: read + cached + kept, wrote, text: message.content.filter((part) => part.type === 'text').map(({ text }) => text).join('\n').trim() });
  };
}

export function askClaude({ dir, prompt, minutes, quiet, onLine, ...rest }) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CLAUDE|ANTHROPIC|T3_|S_)/.test(name)));
  return run(join(homedir(), '.local/bin/claude'), flags({ dir, ...rest }), { cwd: dir, env, minutes, quiet, onLine, input: prompt });
}
