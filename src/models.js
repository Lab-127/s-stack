import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isClaude } from './claude.js';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const mine = () => join(homedir(), '.s-stack', 'models.json');

const stages = ['builder', 'hard', 'judge', 'hardJudge', 'hunter'];

export function models() {
  if (!existsSync(mine())) throw new Error(`Say which models to use: copy models.example.json to ${mine()} and put your own in.`);
  const chosen = read(mine());
  const stage = (name, otherwise) => (chosen[name]?.length ? chosen[name] : otherwise);
  const judge = stage('judge');
  const all = { builder: stage('builder'), hard: stage('hard', judge), judge, hardJudge: stage('hardJudge', judge), hunter: stage('hunter', judge) };
  if (!all.builder || !judge) throw new Error(`Choose a model that builds and one that checks in ${mine()}.`);
  return { ...chosen, ...all, swarm: chosen.swarm ?? {} };
}

export function pick(role, { attempt = 0, number = 0 } = {}) {
  const all = models();
  const choices = all[role];
  const first = (all.turns?.[role] ?? role === 'hard') ? number : 0;
  return choices[(first + attempt) % choices.length];
}

const counted = (value) => (Number.isInteger(value) && value >= 1 && value <= 6 ? value : 3);
export const tries = () => ({ builder: counted(models().tries?.builder), hard: counted(models().tries?.hard) });

export function providers() {
  const live = read(join(homedir(), '.pi/agent/models.json')).providers;
  const all = models();
  const names = new Set([...stages.flatMap((stage) => all[stage]), ...Object.keys(all.swarm)].filter((model) => !isClaude(model)).map((model) => model.split('/')[0]));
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
