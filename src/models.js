import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const mine = () => join(homedir(), '.s-stack', 'models.json');

export function models() {
  if (!existsSync(mine())) throw new Error(`Say which models to use: copy models.example.json to ${mine()} and put your own in.`);
  const chosen = read(mine());
  return { hard: chosen.judge, ...chosen };
}

export function providers() {
  const live = read(join(homedir(), '.pi/agent/models.json')).providers;
  const { builder, hard, judge, swarm } = models();
  const names = new Set([...builder, ...hard, ...judge, ...Object.keys(swarm)].map((model) => model.split('/')[0]));
  return Object.fromEntries([...names].map((name) => {
    if (!live[name]) throw new Error(`Pi does not know the provider "${name}". Add it to ~/.pi/agent/models.json.`);
    return [name, live[name]];
  }));
}

export function addresses() {
  if (!existsSync(mine())) return [];
  return Object.values(providers()).map(({ baseUrl }) => {
    const { hostname, port, protocol } = new URL(baseUrl);
    return `${hostname}:${port || (protocol === 'https:' ? 443 : 80)}`;
  });
}

export const width = (project) => models().width ?? project.width ?? 3;
export const seats = () => Object.entries(models().swarm).flatMap(([model, count]) => Array(count).fill(model));
