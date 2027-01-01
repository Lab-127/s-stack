import { homedir } from 'node:os';
import { addresses } from './models.js';
import { must } from './shell.js';

const labels = {
  ready: 'The loop may build this', building: 'The loop is on it', 'needs-you': 'The loop stopped and needs a person',
  bug: 'Something is broken', found: 'The loop found this itself', refactor: 'Behaviour stays the same', behaviour: 'Existing tests may change',
  hard: 'The stronger model builds this from the first try',
};

export function numberIn(reply) {
  const found = /\/(?:issues|pull)\/(\d+)/.exec(reply);
  if (!found) throw new Error(`GitHub gave no number: ${reply.slice(0, 300)}`);
  return Number(found[1]);
}

export const tidy = (text, servers = addresses()) => servers.reduce((clean, address) => clean.replaceAll(address.split(':')[0], 'model-server'), text.replaceAll(homedir(), '~'));

const trusted = ['OWNER', 'MEMBER', 'COLLABORATOR'];

export function github(slug) {
  const gh = (...args) => must('gh', [...args, '-R', slug]);
  return {
    async setup() {
      for (const [name, text] of Object.entries(labels)) await gh('label', 'create', name, '--description', text, '--force');
    },
    async issues(label) {
      const list = JSON.parse(await must('gh', ['api', `repos/${slug}/issues?state=open&per_page=50&labels=${label}`]));
      return list.filter((issue) => !issue.pull_request && trusted.includes(issue.author_association))
        .map(({ number, title, body, labels: names }) => ({ number, title, body: body ?? '', labels: names.map(({ name }) => name) }))
        .sort((a, b) => a.number - b.number);
    },
    async open() {
      return JSON.parse(await must('gh', ['api', '--paginate', '--slurp', `repos/${slug}/issues?state=open&per_page=100`])).flat().map(({ number }) => number);
    },
    async add(title, body, names) {
      return numberIn(await gh('issue', 'create', '--title', tidy(title), '--body', tidy(body), ...names.flatMap((name) => ['--label', name])));
    },
    move: (issue, from, to) => gh('issue', 'edit', String(issue), '--remove-label', from, '--add-label', to),
    say: (issue, body) => gh('issue', 'comment', String(issue), '--body', tidy(body)),
    async propose(branch, title, body) {
      const [open] = JSON.parse(await gh('pr', 'list', '--head', branch, '--state', 'open', '--json', 'number'));
      if (open) return open.number;
      return numberIn(await gh('pr', 'create', '--head', branch, '--base', 'main', '--title', title, '--body', tidy(body)));
    },
    merge: (pr, sha) => gh('pr', 'merge', String(pr), '--squash', '--delete-branch', '--match-head-commit', sha),
    async lastRelease() {
      const [last] = JSON.parse(await gh('release', 'list', '--limit', '1', '--json', 'tagName'));
      return last?.tagName;
    },
    release: (tag, sha) => gh('release', 'create', tag, '--target', sha, '--title', tag, '--generate-notes'),
  };
}
