/**
 * The agent configuration has one copy of everything (AGENTS.md, "Agent harnesses — one set of files"). The rules are
 * the root `AGENTS.md`, which Codex loads, and Claude Code where no `CLAUDE.md` stands in or above the checkout; the
 * skills are `.agents/skills/<name>/`, which Codex discovers and Claude Code 2.1.310 does not, so Claude reaches each
 * through a router at `.claude/skills/<name>/SKILL.md`;
 * the path-scoped rules are `.claude/rules/`, which only Claude Code loads by path, so `AGENTS.md` indexes them.
 *
 * This pins what keeps that from drifting:
 * - every portable skill has its router, and the router's `name`, `description` and `argument-hint` are the canonical
 *   file's own and it points at that file (run-autopsy had none until 2026-10-13,
 *   `docs/archive/defects/the-run-autopsy-skill-has-no-claude-skills-router.md`; this file was `skill-routers.test.ts`
 *   until 2026-10-26, which pinned the router but let its description differ);
 * - a router carries no instructions of its own, and no router stands without a canonical skill;
 * - the repository has no root `CLAUDE.md` (the owner, 2026-10-27): one beside `AGENTS.md` is what Claude Code reads
 *   instead of it, so any text there is a second copy of the rules, and the one `CLAUDE.md` above the checkout that hid
 *   `AGENTS.md` from Claude Code (the Linux agent host's) was removed on 2026-10-27, so discovery reaches it again
 *   (`docs/defects/claude-code-sessions-under-an-ancestor-claude-md-load-no-repository-rules.md`);
 * - every file in `.claude/rules/` is path-scoped: one there without `paths:` frontmatter loads eagerly at session
 *   start and would be a second, silent route to the rules — the shape measured and dropped on 2026-10-27, and not
 *   kept;
 * - every path-scoped rule is named in `AGENTS.md`'s index, for the harnesses that do not load them;
 * - `AGENTS.md` stays within 8,192 UTF-8 bytes (since 2026-12-15, when the clean-room process ended and its history
 *   left the file for `docs/development/workflow.md` and git; until then the bound was the 32 KiB Codex reads), and
 *   no second root file (`CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.override.md`) stands beside it;
 * - the protected sources survive the shortening: `AGENTS.md` and every Copilot agent name each one;
 * - no active guide instructs a direct push to `main` (a squash-merged pull request is the only way in), and none
 *   sends a reader to a removed clean-room record or a local scratch file as a rule; the one exemption is the
 *   orchestrated-build skill's protected text ("Improving this skill" and `references/skill-review.md`), the owner's
 *   alone to change, which still states the inactive push landing: it is exempt only while it is byte for byte the
 *   pinned text, so an edit to it, or a direct push written anywhere else, fails;
 * - every repository path `AGENTS.md` and the workflow name, as a link or as inline code, exists;
 * - `.claude/settings.json` is tracked and wires the agent advisor (`tools/agent-advisor/`, R-126) to the four events
 *   it needs: a call that succeeded, a call that failed, a call about to run (where a stop earned on a failure is
 *   delivered), and a user prompt, which starts the nudge series over.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFile } from './check-record-links.mjs';

const root = join(import.meta.dirname, '..');
const portable = join(root, '.agents', 'skills');
const routers = join(root, '.claude', 'skills');
const rules = join(root, '.claude', 'rules');
const agentsMd = join(root, 'AGENTS.md');
const workflowMd = join(root, 'docs', 'development', 'workflow.md');
const redirectMd = join(root, 'docs', 'clean-room', 'agent-workflow.md');
const copilotAgents = join(root, '.github', 'agents');

/** The sources `AGENTS.md` protects; each must stay named wherever the boundary is stated. */
const PROTECTED = [
  'https://github.com/Concrete-Dynamics/Rotaris-legacy',
  'https://github.com/theUpsider/Rotaris',
  'e7093dda',
  'D:\\Development\\Apps\\Rotaris-cleanroom-sealed\\',
];

/**
 * The orchestrated-build skill's protected passages (its SKILL.md, "Improving this skill": an edit to them is a
 * proposal to the owner). They state the clean-room era's push landing, which the skill no longer launches (its
 * SKILL.md, "Inactive since 2026-12-15"). Each is pinned by the SHA-256 of its exact text, from `from` to the end of
 * the file, and the scans below skip it only while it matches.
 */
const LEGACY = [
  { file: '.agents/skills/orchestrated-build/SKILL.md', from: '## Improving this skill', sha256: '11a45ff93cc851f38dd804857ad0fb1ad55aa4b580445fc2fe23ece07af23438' },
  { file: '.agents/skills/orchestrated-build/references/skill-review.md', from: '', sha256: '0bbfebadb2d0e38e0964da5076e91a9740f4faedaf00e31dd32762d5144eb478' },
];

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** A pinned passage of `text`, from its marker to the end; null when the marker is missing. */
const passageOf = (text: string, from: string): string | null => {
  const at = from === '' ? 0 : text.indexOf(from);
  return at < 0 ? null : text.slice(at);
};

/** A guide's text as the scans read it: a pinned passage removed only while it is exactly the pinned text. */
const activeText = (file: string): string => {
  const text = readFileSync(file, 'utf8');
  const pinned = LEGACY.find((entry) => join(root, entry.file) === file);
  if (pinned === undefined) return text;
  const passage = passageOf(text, pinned.from);
  return passage !== null && sha256(passage) === pinned.sha256 ? text.slice(0, text.length - passage.length) : text;
};

/** Markdown files under `dir`, recursively. */
const markdownUnder = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
        d.isDirectory() ? markdownUnder(join(dir, d.name)) : d.name.endsWith('.md') ? [join(dir, d.name)] : [],
      )
    : [];

/**
 * The guides an agent acts on: the rules, the workflow and its old address, every skill file but the history each
 * skill keeps in `CHANGELOG.md`, the path-scoped rules and Copilot's agents.
 */
const activeGuides = (): string[] => [
  agentsMd,
  workflowMd,
  redirectMd,
  ...markdownUnder(portable).filter((f) => !f.endsWith('CHANGELOG.md')),
  ...markdownUnder(routers),
  ...markdownUnder(rules),
  ...markdownUnder(copilotAgents),
];

/** The text before a file's `## … History` section, which may name what was. */
const beforeHistory = (text: string): string => text.split(/^##\s+(?:\d+\.\s+)?History\b/m)[0] ?? text;

/**
 * Repository paths written as inline code: a span with a slash, no placeholder, glob or URL, ending in a file
 * extension or a directory slash.
 */
const inlinePaths = (text: string): string[] =>
  [...text.matchAll(/`([^`\n]+)`/g)]
    .map((m) => m[1] ?? '')
    .filter((span) => /\/[^/]/.test(span) && !/[<>{}*\s:~|]/.test(span) && !span.startsWith('-') && /(?:\.[A-Za-z]{1,5}|\/)$/.test(span));

const frontmatter = (file: string): { fields: Record<string, string>; body: string } => {
  const text = readFileSync(file, 'utf8');
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!block) return { fields: {}, body: text };
  const fields: Record<string, string> = {};
  for (const line of block[1]!.split('\n')) {
    const m = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (m?.[1] !== undefined) fields[m[1]] = m[2] ?? '';
  }
  return { fields, body: text.slice(block[0].length) };
};

const skillDirs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'SKILL.md')))
    .map((d) => d.name);

const skills = skillDirs(portable);

describe('the portable skills and their .claude/skills routers', () => {
  it('finds the portable skills', () => {
    expect(skills).toContain('run-autopsy');
    expect(skills).toContain('orchestrated-build');
  });

  it.each(skills)('%s has a router that carries the canonical fields and points at the canonical file', (name) => {
    const router = join(routers, name, 'SKILL.md');
    expect(existsSync(router), `.claude/skills/${name}/SKILL.md is missing`).toBe(true);
    const own = frontmatter(join(portable, name, 'SKILL.md')).fields;
    const routed = frontmatter(router);
    expect(routed.fields.name).toBe(name);
    expect(routed.fields.description, 'a router describes the skill in the canonical words').toBe(own.description);
    expect(routed.fields['argument-hint']).toBe(own['argument-hint']);
    expect(routed.body).toContain(`.agents/skills/${name}/SKILL.md`);
  });

  it.each(skills)('%s: its router is a pointer, with no instructions of its own', (name) => {
    const body = frontmatter(join(routers, name, 'SKILL.md')).body.trim();
    expect(body.split('\n'), 'a router body is one line').toHaveLength(1);
    expect(readdirSync(join(routers, name)), 'a router directory holds SKILL.md alone').toEqual(['SKILL.md']);
  });

  it('no router stands without a canonical skill', () => {
    expect(skillDirs(routers).sort()).toEqual([...skills].sort());
  });
});

describe('the rules have one home', () => {
  it('has no root CLAUDE.md, which Claude Code would read in place of AGENTS.md', () => {
    expect(existsSync(join(root, 'CLAUDE.md')), 'the rules are AGENTS.md alone (the owner, 2026-10-27)').toBe(false);
  });

  it.each(['.claude/CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.override.md'])('has no second root rules file: %s', (file) => {
    expect(existsSync(join(root, file)), `${file} would be read beside or instead of AGENTS.md`).toBe(false);
  });

  it('keeps AGENTS.md within 8,192 UTF-8 bytes', () => {
    expect(Buffer.byteLength(readFileSync(agentsMd, 'utf8'), 'utf8')).toBeLessThanOrEqual(8192);
  });

  it('keeps the protected sources in AGENTS.md and the instruction for a task that seems to need one', () => {
    const text = readFileSync(agentsMd, 'utf8');
    for (const source of PROTECTED) expect(text, `AGENTS.md no longer protects ${source}`).toContain(source);
    expect(text).toContain('any transcript, scratchpad, or report produced by an agent that read the above');
    expect(text.replace(/\s+/g, ' ')).toContain('it does not: raise the gap as an open question');
  });

  it.each(readdirSync(copilotAgents).filter((f) => f.endsWith('.agent.md')))('%s keeps the protected sources and defers to AGENTS.md', (file) => {
    const text = readFileSync(join(copilotAgents, file), 'utf8');
    for (const source of PROTECTED) expect(text, `${file} no longer protects ${source}`).toContain(source);
    expect(text).toContain('AGENTS.md');
  });

  it('routes every change through a squash-merged pull request and forbids an agent the push to main', () => {
    const text = readFileSync(agentsMd, 'utf8').replace(/\s+/g, ' ');
    expect(text).toContain('`main` changes only by a squash merge of a pull request');
    expect(text).toContain('No agent merges, pushes `main` or force-pushes');
    expect(text).toContain('Missing, unknown or red evidence blocks the merge');
    expect(text).toContain('judged by a person, never by a model');
    // The remote gate is `pnpm check`'s static stages and one test run with coverage; the proofs are a job of their own,
    // which a plan with an unresolved path fails however the pull request argues it.
    expect(text).toContain("the gate runs `pnpm check`'s static stages and the tests once, with coverage; a separate job runs the proofs the plan names");
    expect(text).toContain('a written reason never turns a check green');
    expect(text).toContain('`--pr <number>` only once the pull request is published');
    // What was checked (B, H, tree T) is not the squash commit: the tree is compared after the merge.
    expect(text).toContain('The squash commit is a new commit, not the one checked: its parent must be B and its tree T');
  });

  it('records the owner\'s process decision once, in the workflow, and asserts no GitHub setting', () => {
    const text = readFileSync(workflowMd, 'utf8');
    const at = text.indexOf("## The owner's process decision of 2026-12-15");
    expect(at, 'the decision section is missing').toBeGreaterThan(0);
    const section = text.slice(at, text.indexOf('\n## ', at + 1)).replace(/\s+/g, ' ');
    for (const part of ['**A — the clean-room process ends.**', '**B — what counts as checked.**', '**C — which obligations end.**']) {
      expect(section, part).toContain(part);
    }
    expect(section).toContain('and in no register');
    expect(section).toContain('no GitHub setting, and it does not assert one');
    expect(section).toContain('it is not the commit that was checked');
  });

  it('has no active guide that instructs a direct push to main', () => {
    // The commands, and the prose the clean-room workflow used for them ("lands by a rebase and a fast-forward push").
    const push = /HEAD:main\b|git push(?: [-\w]+)* origin main\b|fast-forward push|may push `?main\b/i;
    const offenders = activeGuides()
      .filter((file) => file !== redirectMd)
      .flatMap((file) =>
        beforeHistory(activeText(file))
          .split('\n')
          .map((line, i) => ({ line, at: `${file.slice(root.length + 1)}:${i + 1}` }))
          .filter(({ line }) => push.test(line))
          .map(({ at }) => at),
      );
    expect(offenders).toEqual([]);
  });

  it('has no active guide that lets an agent merge a pull request: only the owner squash-merges', () => {
    // cut-release read "squash-merged by the owner, or on the owner's word for it" and "the owner squash-merges it …, or
    // tells you to" until 2026-12-15's review: a merge the owner may delegate is a merge an agent performs. The prose is
    // read with its line breaks folded, so a wrapped sentence is read whole.
    const merge = /on the owner's word|or tells you to\b|open and merge a pull request|\bgh pr merge\b|\b(?:and|then) (?:squash-)?merge (?:it|the pull request)\b/i;
    const offenders = activeGuides()
      .filter((file) => file !== redirectMd)
      .filter((file) => merge.test(beforeHistory(activeText(file)).replace(/\s+/g, ' ')))
      .map((file) => file.slice(root.length + 1));
    expect(offenders).toEqual([]);
  });

  it('sends no reader to a removed clean-room record or a local scratch file as a rule', () => {
    const offenders = activeGuides()
      .filter((file) => file !== redirectMd)
      .filter((file) => /docs\/clean-room\/|\.scratchpad\.md|specification-gate\.md|architecture-gate\.md|reference-record\.md|zone-policy\.md/.test(beforeHistory(activeText(file))))
      .map((file) => file.slice(root.length + 1));
    expect(offenders).toEqual([]);
  });

  it.each(LEGACY.map((entry) => [entry.file, entry]))('keeps the protected, inactive passage of %s word for word', (_name, entry) => {
    const passage = passageOf(readFileSync(join(root, entry.file), 'utf8'), entry.from);
    expect(passage, `${entry.file} lost its marker ${entry.from}`).not.toBeNull();
    expect(sha256(passage ?? ''), `${entry.file}: the protected text changed — a proposal to the owner, not an edit`).toBe(entry.sha256);
  });

  it('exempts exactly the pinned passages: a direct push beside them is still found', () => {
    const file = join(root, LEGACY[0]!.file);
    const text = readFileSync(file, 'utf8');
    expect(activeText(file).length, 'the pinned passage is what the scans skip').toBeLessThan(text.length);
    expect(passageOf(text, LEGACY[0]!.from), 'the exemption exists because the passage states the push landing').toMatch(/fast-forward push/);
    expect(activeText(file), 'the rest of the skill states no push landing').not.toMatch(/fast-forward push|HEAD:main\b/);
  });

  it('keeps the old workflow address as a pointer to the one workflow, not a second copy', () => {
    const text = readFileSync(redirectMd, 'utf8');
    expect(text).toContain('](../development/workflow.md)');
    expect(text.split('\n').length, 'the redirect holds no rules of its own').toBeLessThan(30);
    expect(text).not.toMatch(/pnpm worktree:land|git push/);
  });

  it.each([agentsMd, workflowMd, redirectMd].map((f) => [f.slice(root.length + 1), f]))('%s names only paths that exist, as links and as inline code', (_name, file) => {
    expect(checkFile(file), 'a dangling link').toEqual([]);
    const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
    const missing = inlinePaths(text).filter((p) => !existsSync(join(root, p)) && !existsSync(join(dirname(file), p)));
    expect(missing, 'an inline path that names nothing').toEqual([]);
  });

  it('indexes every path-scoped rule in AGENTS.md', () => {
    const text = readFileSync(agentsMd, 'utf8');
    const files = readdirSync(rules).filter((f) => f.endsWith('.md'));
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) expect(text, `AGENTS.md does not index .claude/rules/${file}`).toContain(`\`.claude/rules/${file}\``);
  });

  it('keeps every .claude/rules/ file path-scoped, so none is a second route to the rules', () => {
    const files = readdirSync(rules).filter((f) => f.endsWith('.md'));
    for (const file of files) {
      const text = readFileSync(join(rules, file), 'utf8');
      expect(/^---\n[\s\S]*?\n---\n/.test(text), `.claude/rules/${file} carries no frontmatter`).toBe(true);
      expect(text, `.claude/rules/${file} has no paths: frontmatter, so it would load eagerly`).toContain('paths:');
    }
  });
});

describe('the agent advisor is wired into Claude Code', () => {
  type Entry = { matcher?: string; hooks: { type: string; command: string; timeout?: number }[] };
  const file = join(root, '.claude', 'settings.json');
  const hooks = (JSON.parse(readFileSync(file, 'utf8')) as { hooks: Record<string, Entry[]> }).hooks;

  it('is carried by a fresh clone: git does not ignore .claude/settings.json', () => {
    const ignored = spawnSync('git', ['check-ignore', '-q', '.claude/settings.json'], { cwd: root });
    expect(ignored.status, 'git check-ignore exits 1 for a path that is not ignored').toBe(1);
  });

  it.each(['PostToolUse', 'PostToolUseFailure', 'PreToolUse', 'UserPromptSubmit'])('runs on %s, for every tool, and can never fail the call', (event) => {
    const entries = hooks[event] ?? [];
    const advisor = entries.filter((entry) => entry.hooks.some((hook) => hook.command.includes('tools/agent-advisor/advisor.mjs')));
    expect(advisor, `${event} does not call the advisor`).toHaveLength(1);
    expect(advisor[0]!.matcher ?? '', 'a matcher would hide tools from the advisor').toMatch(/^\*?$/);
    const hook = advisor[0]!.hooks[0]!;
    expect(hook.type).toBe('command');
    expect(hook.command, 'the hook answers 0 whatever the script does').toMatch(/\|\| true$/);
    expect(existsSync(join(root, 'tools', 'agent-advisor', 'advisor.mjs'))).toBe(true);
  });

  it('gives a tool-call hook longer than the review may take', async () => {
    const { REVIEW_TIMEOUT_MS } = await import('./agent-advisor/advisor.mjs');
    for (const event of ['PostToolUse', 'PostToolUseFailure']) {
      expect(hooks[event]![0]!.hooks[0]!.timeout! * 1000, event).toBeGreaterThan(REVIEW_TIMEOUT_MS);
    }
  });
});
