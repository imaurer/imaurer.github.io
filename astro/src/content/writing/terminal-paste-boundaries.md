---
title: "Terminal Paste Boundaries and Voice Dictation"
description: "Why Wispr Flow Smart Formatting triggers Enter mid-sentence in Antigravity CLI over iPad and Termius, how terminal bracketed paste boundaries work, and a zero-dependency Python PTY wrapper that fixes it."
date: 2026-12-14
category: agents
tags: [coding agents, terminal, tmux, antigravity, developer tools]
draft: false
image: /images/terminal-paste-boundaries.png
---

![Terminal paste boundaries diagram comparing three paths into Antigravity CLI: tmux paste-buffer wraps lines in bracketed paste markers and stays in the prompt; Wispr Flow on iPadOS through Termius sends a raw 386-byte burst with bare carriage returns and submits early; agy-wrap intercepts the burst in a PTY and adds the paste markers so the full block stays in the prompt.](/images/terminal-paste-boundaries.png)

Dictating a bulleted list into Google's Antigravity CLI (`agy` 1.5.30) from an iPad over SSH sends half the prompt on the first newline. I've been using `agy` with Gemini 4 Neon. Neon is a strong model and Antigravity is a solid terminal agent, so I wanted a real fix instead of turning off Wispr Flow Smart Formatting.

This is a December 14, 2026 bug. Google will probably add paste-burst handling to `agy` within a month, so the workaround won't last long. The root cause is still durable: a terminal byte stream has no built-in way to tell typing from pasting unless something marks the boundary.

## The symptom and the narrowing test

My mobile setup has four hops: iPadOS running Wispr Flow (with Smart Formatting enabled for paragraphs and bullet lists), into Termius over SSH, into `tmux 3.4` on Ubuntu 24.04, into `agy`.

Every time I tapped Done in Wispr Flow, the formatted block arrived with blank lines and bullets. Inside Claude Code, the whole block stayed in the prompt box. Inside `agy`, the first newline acted like pressing Enter and submitted an incomplete sentence.

One test narrowed it down fast. Inside `tmux`, copying a multi-line block and pasting it with `prefix ]` worked inside `agy` every time. Five lines or 22,000 characters landed cleanly in the prompt without submitting.

## How bracketed paste boundaries work

Without extra signaling, a carriage return (`\r`) from your keyboard looks identical to a carriage return inside a pasted paragraph. Modern terminals separate the two with bracketed paste mode.

On startup, a TUI sends `ESC[?2004h` to ask the terminal for paste boundaries. Once enabled, the terminal wraps every paste in two invisible markers:

- `ESC[200~` before the pasted bytes start.
- `ESC[201~` after the pasted bytes end.

Everything between those markers stays inside the input box. Bare newlines outside the markers trigger Enter.

That explains why `tmux`'s `prefix ]` worked inside `agy`. By default, `prefix ]` runs `paste-buffer -p`. The `-p` flag checks whether the pane requested bracketed paste and wraps the buffer in `ESC[200~ ... ESC[201~`. Antigravity CLI already handles bracketed paste properly.

## Where Wispr Flow drops the markers

Running `tmux list-clients` confirmed that Termius (`libghostty` on iPadOS) negotiates bracketed paste (`bpaste`) with `tmux`. Normal clipboard paste carries the markers.

Voice dictation on iPadOS takes a different path. When you tap Done in Wispr Flow, the third-party keyboard injects text through the iOS keyboard text-insertion API instead of a clipboard paste. Termius sees keyboard input rather than a paste event, so it skips `ESC[200~` and blasts the entire multi-line string down SSH in one raw burst.

Logging the bytes arriving at `agy` confirmed it directly:

```text
[    204.0ms] OUT bpaste_enabled=True
[ 202854.7ms] IN len=386 bpaste=True real=False ... data=b"All right, we're going to try this..."
```

All 386 bytes of a bulleted dictation arrived in one `read()` with zero paste markers.

Two obvious settings look like workarounds, and both fall short:

- **`tmux` `assume-paste-time`:** `tmux` detects fast character bursts, only to skip `tmux` keybindings during the burst. It never adds `ESC[200~ ... ESC[201~` around the forwarded bytes.
- **Antigravity Vim mode:** Setting `editorMode: "vim"` (with `vimInsertFirst: false`) maps `Enter` to a newline in Insert mode, so Wispr Flow stops submitting early. Each new prompt starts in Normal mode, though. Forget to press `i` before saying "what", and Vim runs `w`, `h`, `a`, leaving only `"t"` in the box.

Claude Code and Codex CLI avoid this by treating rapid unbracketed bursts as pastes inside the TUI itself. Until `agy` adds the same heuristic, raw `\r` bytes inside an unbracketed burst trigger submit.

## Fixing it at the PTY boundary

Because `agy` already obeys bracketed paste, I don't need to patch `agy` or live in Vim mode. A small Python pseudo-terminal (PTY) wrapper sits transparently in front of `agy` and adds the missing boundary markers whenever an unbracketed burst arrives:

```python
# Hold bare Enter 40ms to catch split 1-byte streams
if data in (b"\r", b"\n"):
    self.pending_enter = data
    return b""

# Single typed chars pass through with zero delay
if is_single_utf8_char(data):
    return data

# Unbracketed burst -> wrap like tmux prefix ]
out = b"\x1b[200~" + data
self.in_synth_bpaste = True
return out  # closes with \x1b[201~ after 80ms
```

Around that core check, the wrapper handles four boundary details:

1. **Direct passthrough when not interactive:** If stdin, stdout, or stderr isn't a TTY, or if you pass a non-interactive flag or subcommand (`-p`, `--version`, `update`, `usage`), it calls `os.execv` straight into the real `agy` binary.
2. **Bracketed-paste tracking:** It watches child output for `ESC[?2004h` and `ESC[?2004l` and stays dormant unless `agy` has bracketed paste enabled.
3. **Hands off real pastes and control keys:** Already-bracketed pastes (`tmux` `prefix ]`, including sequences split across reads), arrow keys, control keys, and terminal query replies pass straight through untouched.
4. **Private debug logging:** Optional `--wrap-log` creates logs with `0600` permissions (`O_NOFOLLOW`) because tracing records raw input bytes.

Here is a trace from a real iPad dictation with the wrapper in place:

```text
[ 202854.7ms] IN len=386 bpaste=True real=False synth=False ...
[ 202856.0ms] START synth bpaste (multi-char burst)
[ 202934.9ms] TIMEOUT close synth bpaste
[ 207106.6ms] IN len=1 bpaste=True real=False synth=False ... data=b'\r'
[ 207147.1ms] TIMEOUT flush bare enter b'\r'
```

The 386-byte bulleted list stayed in the prompt box in normal non-Vim mode. Four seconds later, tapping Enter by hand flushed as a single byte and submitted.

## Try it yourself

The full zero-dependency script and README live in a public gist: [agy-wrap.py on GitHub Gist](https://gist.github.com/imaurer/eda973e94a227e0b76923e3b027f615d).

Put `agy-wrap.py` on your `PATH` (keep `~/.local/bin/agy` untouched so `agy update` self-updates cleanly) and alias `agy` to it:

```bash
chmod +x ~/.local/bin/agy-wrap.py
alias agy='~/.local/bin/agy-wrap.py'
```

It doesn't require `tmux`. Because it creates its own PTY and speaks standard bracketed-paste sequences, it works over plain SSH, inside `tmux`, or in a local terminal.

One bonus tweak if you do use `tmux`: `tmux` defaults `escape-time` to 500ms, which makes double-tapping `Esc` to clear an `agy` prompt feel sluggish. Adding `set -sg escape-time 10` to `~/.tmux.conf` makes `Esc` crisp across `agy`, `claude`, and `nvim`.

## Limits

I tested this on Ubuntu 24.04 with Python 3.12, `tmux 3.4`, and an iPad running Termius and Wispr Flow. I added `from __future__ import annotations` for Python 3.9 compatibility on macOS, though I haven't run it on macOS myself.

There are also two small trade-offs in the wrapper:

- **40ms bare-Enter hold:** Regular typing has zero delay, while bare Enter waits 40ms before flushing. Rapid double-Enter flushes cleanly, though rolling straight from Enter into a typed letter within 40ms will look like a multi-line burst.
- **No `Ctrl+Z` suspend:** Because the wrapper puts stdin in raw mode without `SIGTSTP` job-control forwarding, suspending with `Ctrl+Z` isn't supported inside the wrapper.
