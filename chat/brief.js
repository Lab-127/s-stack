const spoken = /^\s*\/?(?:s[\s.-]{0,2}stack|stk)(?:[\s-]*(hard)\b|(h)\b|\b)[\s:,.;-]*/i;

const passedOn = /^\[T3 Code: [^\n]*\]\s*/;

export function wanted(message) {
  const text = message.replace(passedOn, '');
  const call = spoken.exec(text);
  if (!call) return undefined;
  return { hard: Boolean(call[1] ?? call[2]), idea: text.slice(call[0].length).trim() };
}

export function brief({ hard, idea }) {
  return [
    `Build this with S-stack${hard ? ', every piece as a hard one' : ''}: ${idea || '(not said yet: ask what it should be)'}`,
    'S-stack is the `s` command. It builds small jobs, checks them and merges them by itself. If I only asked a question about it, answer that and stop.',
    '1. Look at the project first. If many files matter, use `s swarm "question" folder/`: helpers read them all at once. Then ask me at most 5 short questions, one at a time, each with your best guess. Find out yourself what you can.',
    `2. Show me a short numbered plan in plain words. Each piece works and can be tested by itself. Say which piece waits for another${hard ? '' : ', and mark as hard only the pieces where a mistake is costly or others depend on it: stored data, money, sign-in, security'}. Then end your turn and wait for my yes. Before that yes, add nothing and start nothing.`,
    '3. The loop may not add libraries or change package.json and s.json, so do that yourself now if the plan needs it, and push it to main. If s.json is missing, run `s init`, write the goals with me, and push. Ask before you create a GitHub repo.',
    `4. Add every piece, in order: s add "title" "what it does and how to see that it is done"${hard ? ' hard' : ' [hard]'} [after:NUMBER]. It prints the number of the job.`,
    '5. Start `s run` in the background with a log file and a time limit of 2 hours. Check it now and then. At the end tell me in plain words what landed, what waits and what needs me, and try the result yourself.',
    'If the project takes real payments, tell me that S-stack merges without asking, and wait for a clear yes before step 4.',
  ].join('\n');
}
