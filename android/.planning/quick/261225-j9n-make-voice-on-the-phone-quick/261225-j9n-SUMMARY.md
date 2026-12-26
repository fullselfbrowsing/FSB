---
quick_id: 261225-j9n
status: incomplete  # built and measured on the emulator; the S24 has not run this build yet
date: 2026-12-25
commits:
  - 4232e0540
  - 5b8d7985e
  - bd2b74678
  - 7e0ed758e
  - 6bcfeb5c4
  - 360cb53a6
---

# Quick Task 261225-j9n: voice on the phone, quicker

The owner tried voice on the S24 on 2026-12-25 and found it 30 to 40% slower than voice mode in the Chrome extension.
They asked what causes it, and for FSB on Android to be made quick.

## What was found

Both use the same model with the same settings, and the voice part is the extension's, ported with the same numbers.
The difference is in three places:

1. **How the model's calls are routed.** The extension's harness names each task to OpenRouter with a session id, and
   OpenRouter then keeps the task with one provider, whose cache of the prompt is warm from the first call. The phone
   sent no id, so each call could go to any of the model's five providers, and OpenRouter pins one only after it has
   seen a cache hit. This is most of the time: in the owner's run the phone's own work was about 13% of it.
2. **Replies that only ask for the screen.** After a call that changes the screen the model spent a whole reply asking
   for the new one. In the owner's run it also sent three Backs in one reply, left the app and had to open it again.
3. **The phone's own time for an action**, 1.1 to 1.2 s for a Back on the S24 against 0.4 to 0.65 s for an action in the
   browser. The path was built for terminal agents, whose own round trip takes seconds.

## What changed

- **The debug log says where the time goes** (5b8d7985e, 6bcfeb5c4). With Debug mode on, each model call, each call on
  the phone and each sentence has its time, and the task's last line has the totals. The lines hold numbers, tool names
  and the provider's name, and no spoken word, app name or screen text:

  ```
  voice sentence n=1 … written=267 sorted=159 became=task by=model
  voice autopilot begin speaking=true earlier=0
  voice model for=turn ms=449 tries=1 in=3000 cached=2800 out=40 reasoning=0 calls=1 by=<provider>
  acted go_back picture=0 read=60 send=15 settle=983
  voice call tool=go_back outcome=changed ms=1217 chars=139
  voice autopilot end=success reason=complete_task steps=20 calls=19 ms=27939 model=8718 phone=19049 user=0
  ```

- **A talk stays with one provider** (bd2b74678). Each talk, from the tap on the waveform to Stop, has one random id.
  It goes to OpenRouter as `session_id` with every model call and as `x-session-id` with every piece of speech. The
  calls also ask for a provider by speed: `"provider": {"sort": "throughput"}`. A test holds that every request of a
  talk begins byte for byte as the one before it, which the provider's cache depends on.
- **Fewer replies** (7e0ed758e). Two lines in the system prompt: after a call that opens an app or another screen, ask
  for the snapshot in the same reply; send `go_back` once in a reply and read its result.
- **An action on the phone** (6bcfeb5c4, 360cb53a6):
  - The screen before an action is read once. It was read twice, one read straight after the other.
  - The wait after an action ends when the screen has been the same for 150 ms. The reads sat on a fixed 100 ms grid,
    so a phone that reads quickly waited 200 ms and two reads for that window.
  - An action no longer waits for Session replay's picture when the last picture took longer to read than the 200 ms
    an action may wait. That picture would have been dropped. The picture 900 ms after the action is taken as ever.

Terminal agents use the same action path and get the same gain.

## Where it differs from the plan

- **`throughput`, not `latency`.** The plan named `latency`. OpenRouter's `latency` is the wait for the first token
  only. The phone waits for the whole reply, and OpenRouter's `throughput` counts output over the whole request, the
  first token's wait included. It is one constant, `OpenRouterChat.SORT`.
- **The wait after an action.** The plan said to read every 50 ms once the screen began to change. One read placed at
  the end of the 150 ms does the same with fewer reads, and each read costs the app in front some time.
- **The recorder's picture.** The plan named the wait for it as a candidate to cut. It is not cut: it is skipped only
  when the last picture was too slow to arrive, so a phone that reads its screen in time records as before.
- **`acted` line.** Not in the plan. Without it the S24's log could not show whether the picture's wait runs out there.
- **Not done:** the loop reading the screen by itself after a call that changes it. The plan kept that for after the
  S24's log shows that the model still spends replies asking for the screen.

## Checks

| Check | Result |
|---|---|
| App unit tests | 2,178: none failed, 1 skipped as always |
| Release build, lint, `spike/check.mjs`, README check, tool table | Passed. Lint: no error, and no warning in a changed file |
| Emulator, scripted speech and a scripted stand-in for OpenRouter | Every request of a talk carried the same id, speech and model calls alike, and every model call carried `"sort": "throughput"` |
| The new log lines | Written as above; the totals add up to the task's time |
| The phone's part of one scripted task: 19 calls, 10 of them actions | Without the action changes 20.2 to 22.2 s over 6 runs, mean 21.2. With them 18.2 to 19.9 s over 7 runs, mean 19.1 |
| One action (open an app, tap, Back) | Mean 1,865 ms before, 1,656 after. A Back that changed the screen: median 1,491 ms before, 1,199 after |
| The wait for the recorder's picture | Before: the full 200 ms on 5 of 12 and 5 of 10 actions, and no picture kept for them. After: on 3 of 70 actions |
| Recordings of that task | 8 or 9 pictures for its 10 actions, with and without the change |
| The snapshot in the reply that opens the screen | A task of 10 calls, 4 of them actions with a snapshot after each, took 6 replies. At one call a reply it takes 11. A snapshot straight after an action took 10 to 110 ms, and once 668 |

One more run with the changes, the first after an install, took 22.3 s. Its log was overwritten before it was saved, so
it is not in the means. The emulator draws its screens slowly, and its figures are not the S24's: there the wait for
the screen after an action was about 1 s of each action.

## Not checked

- **The S24.** It has not run this build. Still to come: three spoken tasks on the build it has, the signed build, the
  same three tasks with Debug mode on, and the exported log.
- **OpenRouter itself.** The stand-in answered every call in 0.4 s. Whether a talk now stays with one provider, how
  many tokens come from the cache and how long a call takes will be in the S24's log as `by=`, `cached=` and `ms=`.
  OpenRouter reorders providers for requests with tools by itself, and its documents say this can go against keeping a
  session with one provider. If the log shows a talk moving between providers, `"sort": "price"` is the documented way
  to turn that off.
- **Whether the model follows the two new lines** of the prompt. The log shows it: `calls=2` on a model line, and no
  reply whose only call is `get_page_snapshot` after a change.
- **The target of 0.8 s for a Back** that changes the screen. It was 1.1 to 1.2 s on the S24.

## Left for a decision

- Reasoning effort. It is the provider's default on the phone and in the extension. Lowering it may speed up every
  call and may cost quality. The log's `reasoning=` shows how much of each reply it is.
- The waits at the end of a sentence. They are the extension's.
- What an action takes outside the four parts of its `acted` line: on the emulator 0.1 s for most, and 0.3 to 0.8 s
  for a tap. Before every call the screen guard reads the screen itself, apart from the action's own reading, and
  after a tap or an app's opening some 0.15 to 0.3 s pass before the answer leaves. Neither was touched. On the S24
  the sum of both is the `call` line's time less the `acted` line's four parts.
- The extension could name its provider preference the same way.
