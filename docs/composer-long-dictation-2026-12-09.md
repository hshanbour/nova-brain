# Composer dictation repair — 9 December 2026

Scope: original connected Preview branch, parent b94d023. Live Voice, speaker
profiles, avatar, customer automation, worker and provider bindings unchanged.
Rollback: restore the owner Preview alias to dpl_AxX5TngxLij76K58wfXVmRXKkojs.

## Confirmed incident

Edge's actual composer error was `durationSeconds must be between 0.2 and 30.`
Vercel recorded POST /api/voice/transcribe at 20:04:16.896 GMT, request
4b92491c-9bd3-4cdf-b5ed-b8c18a0093f0, durationSeconds 30.34. The composer's
30,000ms stop timer measured elapsed wall time after stopping and submitted the
whole recording to the bounded live-Voice service. It also unnecessarily invoked
speaker recognition. No evidence of an actual three-second limit was found.

## Replacement

- Separate authenticated, same-origin /api/composer/dictation. No agent call,
  memory write, speaker assertion, conversation submission, or private retrieval.
- Continuous mono PCM AudioWorklet capture, 16kHz averaging resampling. No
  recorder restarts or global duration timer. Prefer pauses of 300ms after 20s;
  by 55s cut at the quietest interval in the last five seconds. Every PCM sample
  belongs to exactly one section. Sub-200ms final speech is zero padded, not lost.
- Server derives duration from validated WAV frames, maximum 60s/section, not a
  client-provided whole-recording duration. Uses the existing OpenAI key and
  gpt-transcribe model. No provider retry loop.
- Ordered local queue persists audio and successful results in workspace-scoped
  IndexedDB. Failure blocks later transcript insertion without stopping capture.
  Explicit retry reuses committed results. Download combines exact PCM sections.
  Audio never enters Git, public assets, analytics, logs or application storage.
- Recovery survives reload in this origin/browser. Explicit discard, or expiry
  cleanup on the next visit after seven days. It is not a server backup and can
  be removed by browser/site-data cleanup. Local storage failure stops recording
  with an error; keep the tab open and download retained in-memory audio.
- Timer measures captured audio. Stop flushes the worklet, closes all tracks,
  and waits for pending transcription. No automatic Send. User edits remain;
  new transcript text appends. Explicit composer dictation supports 60,000
  characters per chat message; longer drafts remain intact for manual splitting.

## Verification and limits

Targeted tests reproduce the incident, verify an eleven-minute synthetic PCM
stream sample-for-sample, 48/44.1kHz stereo resampling, short-tail handling,
Arabic/English ordering, repetitions, failure/retry/reload, controller timer,
microphone release/no auto-submit, and account/origin isolation. Existing live
Voice and legacy composer regression checks remain separate evidence.

These tests do not prove speech-recognition word accuracy. Without a natural
pause, a forced section boundary can still affect ASR interpretation; retained
audio and editable text remain the recovery path. Genuine Edge microphone
checks (>3s and >=10min mixed Arabic/English) are still required at this checkpoint.
Recording needs an awake device and open tab. Browser suspension or device
disconnection stops capture explicitly; already persisted sections survive.
Available browser storage bounds duration; no ten-minute app cutoff exists.
