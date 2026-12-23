## checkpoint-proof's second launch can start no run although its prompt reads as submitted

On the Linux proofs job of CI (run 51218213030), 2026-12-23, `checkpoint-proof` went red once with "rows after iteration 2: [[1,1,"iteration"]]" on
the head `5ae61bbfb`, and passed when the same job was run again on the same head. The kept artifact of the red run shows that its
second launch, `capture-2`, which resumes the session and types "Edit the notes.", started no run at all in the 90 s the proof
waits for a result: main's log has one `configuration: loaded` line, no classification and no model call. The green run has two and
ended after four seconds. So the checkpoint was not lost; the iteration it belongs to never began.

The log's line "the prompt was submitted" does not show the opposite. `installFinish` (`probe.ts`) writes it when it reads an empty
composer 500 ms after the typed events were handed over, and that also holds where the text never reached the composer: the case it
was made for, a short prompt typed between two reads, and a prompt typed into nothing look alike to it.

**Not known.** Which of the two happened: the events going to a composer that was not yet there or not focused after the resume, or
an accepted Enter whose prompt was dropped. The proof keeps no reading that tells them apart. The changes of that head concern runs
with a run profile, which this proof has none of, and its predecessor and the two heads after it passed; that makes the change an
unlikely cause and does not rule it out. This is not the fixed-offset red of
[checkpoint-and-sessions-proofs-time-their-steps-by-fixed-offsets-a-slower-git-outruns](checkpoint-and-sessions-proofs-time-their-steps-by-fixed-offsets-a-slower-git-outruns.md),
where the step happens later than the proof looks: here it did not happen in 90 s.

## Specs

None shown to be broken. If an accepted prompt was dropped, REQ-CHAT-011 is: a prompt sent in a loaded session with no run is
recorded and starts one. Not repaired. A repair of the harness would write "submitted" only once the composer was seen to hold the text or
the transcript holds the prompt's row, and would fail with "the prompt was never taken" otherwise, which also settles the open question.

## Relevant files

- `apps/desktop/scripts/checkpoint-proof.mjs` — `capture-2`, the launch that resumes and prompts, and the check that failed.
- `apps/desktop/src/main/capture/probe.ts` — `watchSubmission`, whose line is written without the text having been seen.
