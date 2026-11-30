---
name: cut-release
description: 'Cut a Rotaris release from the terminal when the owner asks for one: set the version and the key-record row, land them on main, push the tag, approve the release environment with pnpm release:owner approve --wait, follow the run to its draft, and publish only on the owner''s word. Use when the owner says "release v0.2.0", "cut rc11", "ship the next rc", or asks to approve or publish a tag. Never start, approve or publish a release unasked.'
argument-hint: '<tag, for example v0.1.0rc11>'
---

Read and follow `.agents/skills/cut-release/SKILL.md`, the repository's canonical portable workflow.
