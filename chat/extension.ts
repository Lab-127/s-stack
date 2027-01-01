import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

type Typed = { text: string; source?: string };
type Starting = { prompt: string };
type Chat = {
  on(name: 'input', handle: (event: Typed) => Promise<unknown>): void;
  on(name: 'before_agent_start', handle: (event: Starting) => Promise<unknown>): void;
};

export default async function (chat: Chat) {
  const here = dirname(realpathSync(fileURLToPath(import.meta.url)));
  const { brief, wanted } = await import(pathToFileURL(join(here, 'brief.js')).href);
  chat.on('input', async ({ text, source }) => {
    const call = source === 'extension' ? undefined : wanted(text);
    return call ? { action: 'transform', text: brief(call) } : { action: 'continue' };
  });
  chat.on('before_agent_start', async ({ prompt }) => {
    const call = wanted(prompt ?? '');
    return call ? { message: { customType: 's-stack', content: brief(call), display: false } } : undefined;
  });
}
