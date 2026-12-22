[Product directives](../directives.md) › PD-NOTIFY-003

<a id="pd-notify-003"></a>

### PD-NOTIFY-003 — the bell's entries are kept across restarts, for 30 days and 200 per project

The entries of [`PD-NOTIFY-002`](pd-notify-002.md#pd-notify-002) SHALL be kept in the user's machine-local application data and SHALL be listed again
after a restart, read or unread as they were.

1. **Bounds.** An entry is dropped once it is 30 days old or once its project holds more than 200, the oldest read ones
   first. The entries of no project count as one project. An entry stating a condition still holding is not dropped.
2. **After a restart** an entry offers its action only where that action opens something: a session, a view, a Settings
   category, the project's setup, a Library tab, a review. An action that acts on the process that raised it — retry, restart, install or
   cancel an update, save settings — is not offered.
3. **Conditions.** A condition is known only to the process that found it. An entry whose condition was open when Rotaris
   ended is listed as from an earlier start and is not open; the product publishes it again if it still finds it, and the
   new entry then takes the earlier one's place. So does a notice of no session that repeats an unread one word for word.
4. **What is written.** Title, message and detail pass the product's redaction before they are written. Removing an entry
   removes it from the file.
5. **A file that cannot be read or written** SHALL never stop a launch or a publication: the list starts empty or stays in
   memory, and one line says so in the application log.

**Why, and what it costs.** The owner wants to read what happened yesterday. The file belongs to the application and not to
a project's store, because a store that cannot be opened is one of the things a notice reports. What it costs: technical
detail, paths included, stays on the machine for up to 30 days after the process that wrote it.

**Built, 2026-12-22.** `main/notice-history.ts` keeps `<data>/notices.json`; its test restarts the store over a real file.

> **Supersedes:** REQ-NOTIFY-027

*Raised by the owner, 2026-12-21; logged as [RQ-20261221-2XWN99](../request-records/rq-20261221-2xwn99.md).*
