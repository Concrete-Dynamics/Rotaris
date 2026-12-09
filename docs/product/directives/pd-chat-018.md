[Product directives](../directives.md) › PD-CHAT-018

<a id="pd-chat-018"></a>

### PD-CHAT-018 — Up and Down walk the prompt history only from the composer's top and bottom lines

In the composer, **Up** SHALL walk the prompt history (REQ-CHAT-016) only while the caret stands on the text's **top
visual line**, and **Down** only while it stands on the **bottom visual line**. Anywhere else the key is the field's
own: it moves the caret one line and leaves both the text and the walk where they are. A visual line is a line as the
field draws it, so a logical line the field wraps is several, and Up on its lower rows moves the caret a row. A
one-line text stands on both lines, so a single-line composer walks exactly as before.

- **A selection** that spans characters keeps both keys the field's, and so does Up or Down held with Shift, Alt,
  Control or Command (selection extension and the platform's own caret moves).
- **Where a recall leaves the caret.** An Up recall places the caret at the **start** of the recalled text, so the
  next Up walks on rather than climbing the recalled entry's lines; a Down recall, and the draft restored past the
  newest entry, place it at the **end**, so the next Down walks on.
- Everything else REQ-CHAT-016 states governs unchanged: the order, the saved draft, the clamp at the oldest entry
  and the reset on any other keypress. A key the field keeps is neither a walk step nor a reset.

**Why, and what it costs.** The owner, 2026-12-09: in a multi-line prompt Up replaced the text with the previous prompt
instead of moving the caret up a line, and recall should happen only from the top line. A long prompt could not be
navigated by keyboard without losing it to the history. What this costs is REQ-CHAT-016's unconditional Up and Down
and its "every recall places the cursor at the end of the text" for an Up recall. The pop-up's own Up and Down
(REQ-CHAT-026) are untouched.

> **Narrows:** REQ-CHAT-016

*Raised by the owner, 2026-12-09; logged as [R-144](../requests.md#r-144).*
