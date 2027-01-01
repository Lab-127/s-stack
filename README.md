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
s add "title" "what"         give the loop a job
s run                        build, check, merge and release every ready job
s hunt                       look for one real bug and queue it
s check                      run the bans on your own unfinished work
s swarm "question" a b c     ask the same question about many things at once
s status                     what happened lately
```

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

Any model Pi can reach works. Nothing here needs a cloud model.

## Set up

You need macOS, Node 24, Pi, the `gh` command signed in, and a GitHub project with Node tests.

1. `git clone https://github.com/Lab-127/s-stack`
2. Put your model servers in Pi's `~/.pi/agent/models.json`.
3. Copy `models.example.json` to `~/.s-stack/models.json` and name your models.
4. In your project: `node path/to/s-stack/src/cli.js init`, then write your goals in `s.json`.

## The sandbox

Models run inside macOS's own sandbox. In your home folder they can read only a copy of the project and installed programs (`~/.local`), so no keys. They can use public https sites and your model servers, but not the rest of your computer or network. Every visit is logged in `~/.s-stack/visits.jsonl`.

It is one wall, not a separate machine. Do not point it at something you cannot afford to lose.

## Honest limits

It is young. So far it has mostly worked on its own code. It cannot see whether a page looks right, it does not deploy, and the judge can miss things.

Ideas from Lauren Tan's talks on agent teams. No text or code from pstack is used.
