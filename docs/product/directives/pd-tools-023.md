[Product directives](../directives.md) › PD-TOOLS-023

<a id="pd-tools-023"></a>

### PD-TOOLS-023 — read_file can show an agent a workspace image

An agent using the Rotaris tool loop and a model declaring image input MUST receive a permitted
`read_file` of PNG, JPEG, GIF or WebP as a whole image on its next model step, even with a line limit.
Use the attachment signatures and limits (10 MiB each, ten images and 25 MiB per step). A model without
image input or a read beyond those limits MUST get an explanation. Other binaries keep their refusal.
Only a description goes into the record. A text-only fallback MUST be told the image is unavailable.

**Why, and what it costs.** A verifier needs pixels to assess a render. This sends the requested file
to the agent's model and costs image tokens. A later step must read it again to inspect it again.

> **Narrows:** REQ-TOOLS-134

*Requested 2026-12-20 in [RQ-20261220-8F8FSM](../request-records/rq-20261220-8f8fsm.md).*
