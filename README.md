<p align="center"><img src="icon.svg" width="140" alt="S-stack"></p>
<h1 align="center">S-stack</h1>
<p align="center">A small loop that builds software with models running at home.<br>No skills, no dependencies. The order of work is code, so a model cannot skip a step.</p>

```
job ──> Qwen builds ──> checks ──> DeepSeek tries to break it ──> merge ──> release
             ▲             │                   │
             └── refused ──┴───────────────────┘    after 3 tries it stops and asks you
```

Most agent setups are long instructions that a model may or may not follow. Here the instructions are a few lines, and everything that can be checked is checked by code. Think of a stripped-down operating system: remove all that is not needed, keep all that makes it work.

## Commands

```
s init                       set a project up
s add "title" "what"         give the loop a job; add hard, or after:4 to wait for job 4
s run                        build, check, merge and release every ready job
s hunt                       look for one real bug and queue it
s check                      run the bans on your own unfinished work
s swarm "question" a b c     ask the same question about many things at once
s status                     what happened lately
```

## Or just say it

Start a message in Pi or Oh My Pi, also inside T3 Code, with one of these and your idea:

| | |
|---|---|
| `/s-stack` `s-stack` `s stack` `stk` | the usual way: the small model builds, the strong one takes over after two failed tries |
| `/s-stack-hard` `s-stack-hard` `s stack hard` `stkh` | the strong model builds every piece |

The chat asks a few questions, shows you a plan in small pieces, and adds and runs them after your yes. It costs no tokens until you say it. To install it, link `chat/extension.ts` into `~/.pi/agent/extensions/` or `~/.omp/agent/extensions/` as `s-stack.ts`. For the `/` menu, link the two `.md` files in `chat/` into `~/.pi/agent/prompts/` or `~/.omp/agent/commands/`.

## What keeps it honest

- **Blanket bans.** `useEffect`, comments, `any`, swallowed errors, skipped tests, new markdown, leftover files. Anything that needs judgement to use well is simply not allowed.
- **A test must prove the change.** It has to fail on the old code and pass on the new code.
- **The judge's opinion is ignored.** A second model did not write the code and tries to break it. Only the tests it writes count.
- **What was checked is what merges.** If `main` moved, everything is checked again.
- **Work comes from you,** or from a test that fails twice. Never from a model's idea. Jobs from strangers are ignored.
- **When in doubt it stops.**

## What we use it with

| | What for |
|---|---|
| [Pi](https://github.com/earendil-works/pi) | Runs every model inside the loop, bare: no skills, rule files or extensions. A builder starts at about 1,400 tokens |
| [Oh My Pi](https://github.com/can1357/oh-my-pi) and Pi chats | You say "swarm this" or "give this to the loop", and the chat runs `s` |
| [T3 Code](https://github.com/pingdotgg/t3code) | The window where we talk to those chats, from a laptop or a phone |
| [Splash](https://github.com/incoai/splash) | Serves Qwen on two Macs: building, and swarms of seven helpers |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | Serves DeepSeek on bigger Macs: judging, and building when Qwen fails twice |
| GitHub | Jobs are issues, changes are pull requests |

Any model Pi can reach works. Nothing here needs a cloud model. If you want Claude at a stage, and Claude Code is signed in on your Mac, name it `claude-code/opus`, `claude-code/sonnet` or `claude-code/haiku`. It runs in Claude Code's restricted mode, and its commands go through the same sandbox, so it can't read your sign-in. It uses your own plan's limits.

## What made it faster

Small local models get slower and worse the more they have to read before they start. So most of the gains came from taking things away. All measured on our own Macs on 1 January 2027, mostly one run each, so read them as a guide.

| What we changed | Before | After |
|---|---|---|
| One word in Pi's settings, for chats inside T3 Code | 26,700 tokens at the start | 9,600 |
| Pi without skills, rule files and extensions, for the loop | 6,600 tokens at the start | 1,400, job included |
| Shorter descriptions for our 17 skills | 2,500 tokens, Qwen picks the right one 55 times in 60 | 1,250 tokens, 59 in 60 |
| Our longest everyday skill, split in two | 3,000 tokens, 21 of 21 questions right | 580 tokens, 21 of 21 |
| Ending an attempt when a model only re-checks finished work | 40 steps for one job | 9 steps for the same job |
| Seven helpers at once instead of one by one | about 8 seconds a file | about 2.5 seconds a file |

**The T3 Code one.** T3 Code gives Pi 86 extra tools. It normally holds them back until a model asks, but loads all of them when a model is set to `openai-completions`. If your model server also speaks the Responses API, as Splash and llama.cpp do, change one word in `~/.pi/agent/models.json`:

```json
"api": "openai-responses"
```

The tools still work: the model searches for one when it needs it. Seen with T3 Code 0.1.18 and Pi 1.12.0.

**Shortening a skill safely.** Write the exam first: real requests, and the skill each one should load. Run it on the old text, shorten, run it again. Keep the short one only if the score holds. Ours went up, because long descriptions tempted Qwen into loading skills for plain coding jobs.

**More helpers is not always faster.** One of our Macs serves eight requests at once, but slows down badly when all eight are reading. Four on that one and three on the other worked better than filling every place.

## Set up

You need macOS, Node 24, Pi, the `gh` command signed in, and a GitHub project with Node tests.

1. `git clone https://github.com/Lab-127/s-stack`
2. Put your model servers in Pi's `~/.pi/agent/models.json`.
3. Copy `models.example.json` to `~/.s-stack/models.json` and name your models: one for each try of `builder` (`stk`) and `hard` (`stkh`), and who checks: `judge`, and if you like another `hardJudge` and `hunter`. `"tries": {"builder": 3, "hard": 3}` is how often it tries, 1 to 6. `"turns": {"hard": true}` lets each new job start with the next model in the list, so none waits. `"width": 6` there is how many jobs run at once on your Mac; without it each project's `s.json` decides.
4. In your project: `node path/to/s-stack/src/cli.js init`, then write your goals in `s.json`.

## The sandbox

Models run inside macOS's own sandbox. In your home folder they can read only a copy of the project and installed programs (`~/.local`), so no keys. They can use public https sites and your model servers, but not the rest of your computer or network. Every visit is logged in `~/.s-stack/visits.jsonl`.

It is one wall, not a separate machine. Do not point it at something you cannot afford to lose.

## Honest limits

It is young. So far it has mostly worked on its own code. It cannot see whether a page looks right, it does not deploy, and the judge can miss things.

Ideas from Lauren Tan's talks on agent teams. No text or code from pstack is used.

## License

[MIT](LICENSE)
