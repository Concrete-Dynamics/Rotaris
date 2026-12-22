## An image sent with a follow-up is lost when its run rests before its first iteration

A follow-up with an image launches a run whose launch content holds the image. When that run comes to rest before an
iteration starts, no agent's conversation holds the message yet. The Continue action launches the last request again from its
text and passes no attachments, so the model never sees the image. Nothing tells the user.

Reproduced on `7fe585db1` with a scripted model on 2026-12-22: a completed session, `prompt(sid, 'look at this', [image])`, a user's
pause accepted before the first iteration, then `continueSession(sid, 'continue')`. The one request the continue makes holds
text parts only. The image is still in the session's files and on the message's row.

Since `PD-ORCH-027` a run limit reaches the same path without a race: a follow-up sent to a session that rests at its limit
with no iteration open rests at once, and the continue after the raise asks without the image. A follow-up sent while an
iteration is open keeps it, because the message is recorded in the resumed root's conversation.

## Specs

`REQ-SESSION-110` and `REQ-MONITOR-125` have a continue take up the last request as it stands. The restart after a failed
authentication already sends that request with its images (OQ-182); the continue does not.

## Relevant files

- `packages/engine/src/sessions.ts`: `continueSessionHeld` passes `[]` as `launchContinuation`'s `attachmentContent`.
  `lastPromptOf` reads the images back with `readBackAttachments` for a restart, which a repair can use too.
- `packages/engine/src/run/run.ts`: `start` rests at the head of its loop, before any root is built.
