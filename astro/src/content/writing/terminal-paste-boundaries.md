---
title: "Terminal Paste Boundaries and Voice Dictation"
description: "Why Wispr Flow Smart Formatting triggers Enter mid-sentence in Antigravity CLI over iPad and Termius, how terminal bracketed paste boundaries actually work, and a 200-line Python PTY wrapper that fixes it."
date: 2026-12-14
category: agents
tags: [coding agents, terminal, tmux, antigravity, developer tools]
draft: false
image: /images/terminal-paste-boundaries.png
---

![Terminal paste boundaries diagram comparing three paths into Antigravity CLI: tmux paste-buffer wraps lines in bracketed paste markers and stays in the prompt; Wispr Flow on iPadOS through Termius sends a raw 386-byte burst with bare carriage returns and submits early; agy-wrap intercepts the burst in a PTY and adds the paste markers so the full block stays in the prompt.](/images/terminal-paste-boundaries.png)

I have been spending time in Google's Antigravity CLI (`agy` 1.5.30) with Gemini 4 Neon. Antigravity is a genuinely good terminal agent, and Neon is a very strong model. One small snag jumped out right away when I used it from an iPad over SSH: dictating a bulleted list with Wispr Flow Smart Formatting sent half my prompt on the very first newline.

This is a December 14, 2026 bug. Google will probably add paste-burst handling to `agy` within a month. The workaround will have a short shelf life, yet the root cause shows something worth understanding about how terminals draw the boundary between typing and pasting.

## The symptom and the clue

My mobile setup has four hops: iPadOS running Wispr Flow (with Smart Formatting turned on for paragraphs and bullet lists), into Termius over SSH, into `tmux 3.4` on Ubuntu 24.04, into `agy`.

Every time I finished speaking and tapped Done, Wispr Flow inserted a formatted block with blank lines and bullet points. Inside Claude Code, the whole block stayed in the prompt box. Inside `agy`, the first newline acted like pressing Enter and fired off an incomplete sentence.

Then I noticed the clue that cracked the problem open. Inside `tmux`, copying a multi-line block and pasting it with `prefix ]` worked inside `agy` every time. Five lines or 22,000 characters landed cleanly in the prompt without submitting.

## How bracketed paste boundaries work

A terminal stream is just bytes. Without extra signaling, a carriage return (`\r`) from your keyboard looks identical to a carriage return inside a pasted paragraph.

Modern terminals solve this with bracketed paste mode. On startup, a TUI sends `ESC[?2004h` to ask the terminal for paste boundaries. Once enabled, the terminal wraps every paste in two invisible markers:

- `ESC[200~` before the pasted bytes start.
- `ESC[201~` after the pasted bytes end.

Everything between those two markers stays inside the editor buffer. Bare newlines outside the markers trigger Enter.

That explains why `tmux`'s `prefix ]` worked inside `agy`. By default, `prefix ]` runs `paste-buffer -p`. The `-p` flag checks whether the pane requested bracketed paste and wraps the buffer in `ESC[200~ ... ESC[201~`. Antigravity CLI already handles bracketed paste properly.

## Where Wispr Flow drops the markers

Checking `tmux list-clients` confirmed that Termius (`libghostty` on iPadOS) negotiates bracketed paste (`bpaste`) with `tmux`. Normal clipboard paste carries the markers.

Voice dictation on iPadOS takes a different path. When you tap Done in Wispr Flow, the third-party keyboard injects text through the iOS keyboard text-insertion API rather than a clipboard paste. Termius sees keyboard input instead of a paste event, so it skips `ESC[200~` and blasts the entire multi-line string down SSH in one raw burst.

Logging the bytes arriving at `agy` confirmed it directly:

```text
[    204.0ms] OUT bpaste_enabled=True
[ 202854.7ms] IN len=386 bpaste=True real=False data=b"All right, we're going to try this and see..."
```

All 386 bytes of a bulleted dictation arrived in a single `read()` with zero paste markers.

Three nearby features look like fixes at first glance, yet none of them close the gap cleanly:

- **`tmux` `assume-paste-time`:** `tmux` detects fast character bursts, yet it only skips `tmux` keybindings during the burst. It never adds `ESC[200~ ... ESC[201~` to the forwarded bytes.
- **Antigravity Vim mode:** Turning on `editorMode: "vim"` (with `vimInsertFirst: false`) maps `Enter` to a newline while in Insert mode, so Wispr Flow stops submitting early. Each new prompt starts in Normal mode, though. Forget to press `i` before saying "what", and Vim executes `w`, `h`, `a`, leaving only `"t"` in the box.
- **Client-side burst heuristics:** Claude Code and Codex CLI catch unbracketed fast bursts inside the TUI itself. Until `agy` adds the same heuristic, raw `\r` bytes in an unbracketed burst trigger submit.

## Fixing it at the PTY boundary

Because `agy` already obeys bracketed paste, we do not need to change `agy` or remember Vim mode keys. A small Python PTY wrapper can sit transparently in front of `agy` and add the missing boundary markers whenever an unbracketed burst arrives:

```python
# Single typed chars pass through untouched
if is_single_utf8_char(data):
    return data

# Hold bare Enter 40ms for split streams
if data in (b"\r", b"\n"):
    self.pending_enter = data
    return b""

# Unbracketed burst -> wrap like tmux prefix ]
out = b"\x1b[200~" + data
self.in_synth_bpaste = True
return out  # closes with \x1b[201~ after 80ms
```

The wrapper follows five rules:

1. **Non-TTY passthrough:** When stdin or stdout is not a terminal (headless `-p` runs or subcommands), it calls `os.execv` directly into the real `agy` binary.
2. **Output tracking:** It watches child output for `ESC[?2004h` and `ESC[?2004l` and stays dormant unless `agy` turned bracketed paste on.
3. **Never touch real pastes or escape sequences:** Already-bracketed pastes (`tmux` `prefix ]`), arrow keys, control keys, and terminal query replies pass straight through.
4. **Zero-latency normal typing:** Single ASCII or UTF-8 characters pass straight through. A bare `\r` waits 40ms to catch single-byte split streams; if nothing follows, it flushes as a normal Enter.
5. **Wrap multi-byte bursts:** Any unbracketed multi-character plain-text chunk opens `ESC[200~`, stays open while more chunks arrive, and closes with `ESC[201~` after 80ms of quiet.

Here is the exact captured trace from a real iPad dictation once the wrapper is in place:

```text
[ 202854.7ms] IN len=386 bpaste=True real=False synth=False
[ 202856.0ms] START synth bpaste (multi-char burst)
[ 202934.9ms] TIMEOUT close synth bpaste
[ 207106.6ms] IN len=1 bpaste=True real=False synth=False data=b'\r'
[ 207147.1ms] TIMEOUT flush bare enter b'\r'
```

The 386-byte bulleted list stayed inside the prompt box in normal non-Vim mode. Four seconds later, tapping Enter by hand flushed as a single byte and submitted.

## Try it yourself

The full zero-dependency script and write-up live in a public gist: [agy-wrap.py on GitHub Gist](https://gist.github.com/imaurer/eda973e94a227e0b76923e3b027f615d).

Drop `agy-wrap.py` on your `PATH` (keep `~/.local/bin/agy` untouched so `agy update` continues to self-update cleanly) and alias `agy` to it:

```bash
chmod +x ~/.local/bin/agy-wrap.py
alias agy='~/.local/bin/agy-wrap.py'
```

It does not require `tmux`. Because it creates its own PTY and speaks standard bracketed-paste sequences, it works over plain SSH, inside `tmux`, or in any local terminal emulator.

One bonus fix if you do run inside `tmux`: `tmux` defaults `escape-time` to 500ms, which makes double-tapping `Esc` to clear an `agy` prompt feel sluggish. Adding `set -sg escape-time 10` to `~/.tmux.conf` makes `Esc` crisp across `agy`, `claude`, and `nvim`.
