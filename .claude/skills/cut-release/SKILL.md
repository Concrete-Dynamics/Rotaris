---
name: cut-release
description: 'Cut a Rotaris release end to end when the owner asks for one: land the version and the key-record row on main by a pull request, dispatch the release workflow with pnpm release:owner cut <tag> --publish, follow the run through build, signing, tag, draft and publication, and report the published release. Use when the owner says "make a new release", "release v0.2.0", "cut rc13", "ship the next rc", or asks to publish a draft. Never start or publish a release unasked.'
argument-hint: '<tag, for example v0.1.0rc13; empty for the next rc>'
---

Read and follow `.agents/skills/cut-release/SKILL.md`, the repository's canonical portable workflow.
