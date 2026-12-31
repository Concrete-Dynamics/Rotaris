[Product directives](../directives.md) › PD-SHELL-024

<a id="pd-shell-024"></a>

### PD-SHELL-024 — the interface speaks through message catalogues, in a language chosen in Settings

1. **What is translated.** Every text a person reads in the interface SHALL come from a catalogue: what the windows draw, their
   accessible names, the application's own notices and native dialogs, and window titles. A catalogue is one JSON file per language, keyed by stable ids.
2. **What is not.** Logs, technical error details, what a model reads or writes, the replies of the MCP and ACP surfaces, the reasons passed
   on from the run host, the workspace service, a provider or a tool, requirement ids, and names stay as they are.
3. **The choice.** Settings › Appearance SHALL offer the language under "Every window": "Same as the system", then each language the
   build carries, named in itself. Without a choice the operating system's preferred languages decide; English is the last resort.
   It is a preference of the user and not of a workspace, as the theme is.
4. **Live.** A choice SHALL apply to every open window at once, without a restart and without losing what is typed. A notice already
   raised keeps the words it was raised with.
5. **Counts** are formed by the language's own plural rules, never by appending a letter.
6. **Numbers and dates** in the interface SHALL be written the way the chosen language writes them, dates in a stated time zone. English keeps the
   grouping comma of REQ-SHELL-044 and the day-first date the notification bell has always written.
7. **A missing message** is drawn in English and reported once in the window's console, never drawn as its id.
8. **The languages.** English alone, for now. A development build also offers a pseudo-language, longer than English and
   accented, which shows a text outside the catalogue and a layout that cannot take a longer one. No release offers it.

**Why, and what it costs.** Issue #192 asks for it: until now every text was an English literal in the code, so no second language
was possible. The owner chose to build the ground first and to move everything in one change. What it costs: a text is
read by its id in the code, and a new one is written in the catalogue first. `pnpm lint` holds the two together.

> **Extends:** REQ-SHELL-044, REQ-CONFIG-400

The preference store's key table (domain 12, Data & Formats) gains `interface/language`. REQ-SHELL-044 stands for English. The Interface controls gain a sixth.
That the language is the user's and not a workspace's, and that requirement ids stay untranslated, are the
implementer's answers to the issue's open questions and open to the owner.

*Raised by the owner, 2026-12-24 (issue #192); logged as [RQ-20261224-8NEC37](../request-records/rq-20261224-8nec37.md).*
