const script = /\.[cm]?[jt]sx?$/;
const test = /(^|\/)tests?\/|\.test\.[cm]?[jt]sx?$/;

export const isTest = (file) => test.test(file) && script.test(file);

export const bans = [
  { in: script, match: /\buse(Layout|Insertion)?Effect\b/, say: 'Effects are banned. Compute it while rendering, or do it in the event that caused it.' },
  { in: script, match: /^\s*(\/\/(?! quirk: \S)|\/\*|\*\s|\*\/|\{\/\*)/, say: 'Comments are banned. Use a better name, or "// quirk: <outside cause>" for a browser or vendor fault.' },
  { in: script, match: /@ts-(ignore|nocheck|expect-error)|(eslint|biome|oxlint)-(disable|ignore)/, say: 'Do not switch a check off. Fix what it reports.' },
  { in: /\.[cm]?tsx?$/, match: /(:|<|\bas)\s*any\b/, say: '"any" is banned. Name the real type, or parse the value where it enters.' },
  { in: script, match: /catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(\w*\)\s*=>\s*(\{\s*\}|null|undefined)\s*\)/, say: 'Do not swallow errors. Handle the one you expect and rethrow the rest.' },
  { in: script, match: /\b(TODO|FIXME|HACK|XXX)\b/, say: 'Finish it or leave it out.' },
  { in: script, match: /\b(eval|new Function)\s*\(/, say: 'Running text as code is banned.' },
  { in: test, match: /\b(test|it|describe)\.(skip|only|todo)\b|\bskip:\s*true/, say: 'Every test runs, always.' },
  { in: test, match: /assert(\.ok)?\(\s*true\s*[,)]|expect\(true\)/, say: 'This test cannot fail. Check what a user of the code would see.' },
  { in: test, match: /\bsetTimeout\s*\(\s*\w+\s*,\s*\d+\s*\)|\bawait\s+(sleep|delay|wait)\s*\(\s*\d+\s*\)|\bpage\s*\.\s*waitForTimeout\s*\(\s*\d+\s*\)/, say: 'Wait for the thing itself, not for time.' },
];

const locked = /(^|\/)(s\.json|package(-lock)?\.json|\.npmrc|\.gitattributes|\.gitmodules)$|^\.github\//;

export function parseDiff(text) {
  const files = [];
  let file;
  let line = 0;
  let header = true;
  for (const row of text.split('\n')) {
    if (row.startsWith('diff --git ')) {
      file = { name: row.slice(row.lastIndexOf(' b/') + 3), added: [], removed: 0, status: 'changed' };
      files.push(file);
      header = true;
    } else if (!file) {
      continue;
    } else if (row.startsWith('@@')) {
      line = Number(/\+(\d+)/.exec(row)[1]);
      header = false;
    } else if (header) {
      if (row.startsWith('new file')) file.status = 'new';
      if (row.startsWith('deleted file')) file.status = 'deleted';
      if (row.startsWith('new file mode 120000')) file.status = 'link';
    } else if (row.startsWith('+')) {
      file.added.push({ line, text: row.slice(1) });
      line += 1;
    } else if (row.startsWith('-')) {
      file.removed += 1;
    }
  }
  return files;
}

export function judgeDiff(files, { behaviourChange = false } = {}) {
  const faults = [];
  for (const file of files) {
    if (locked.test(file.name)) faults.push(`${file.name}: locked. Only the owner changes rules, scripts and dependencies.`);
    if (file.status === 'new' && !/^[\w.@/[\]()-]+$/.test(file.name)) faults.push(`${file.name}: this looks like a leftover. Delete it.`);
    if (file.status === 'link') faults.push(`${file.name}: links are not allowed.`);
    if (/\.mdx?$/i.test(file.name) && file.status === 'new') faults.push(`${file.name}: no new markdown. Put the rule in a check or the fact in the code.`);
    if (isTest(file.name) && file.removed > 0 && !behaviourChange) faults.push(`${file.name}: existing test lines were changed or removed. Add tests, keep the old ones.`);
    for (const { line, text } of file.added) {
      for (const ban of bans) {
        if (ban.in.test(file.name) && ban.match.test(text)) faults.push(`${file.name}:${line}: ${ban.say} Found: ${text.trim().slice(0, 120)}`);
      }
    }
  }
  return faults;
}
