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
 * - `AGENTS.md` stays under 8 KiB in UTF-8 bytes so task manuals stay out of the always-loaded rules (until 2026-12-15
 *   the bound was the 32 KiB Codex reads), and no second root rules file (`.claude/CLAUDE.md`, `CLAUDE.local.md`,
 *   `AGENTS.override.md`) stands beside it;
 * - the protected sources survive every shortening: `AGENTS.md` and each Copilot agent name every one of them, and
 *   `AGENTS.md` still says the clean-room process ended as the development model on 2026-12-15 while the protection,
 *   the provenance evidence and the implementation conditions did not;
 * - the workflow has one copy, `docs/clean-room/agent-workflow.md`: `AGENTS.md` routes a change through a pull request
 *   the owner or an agent may merge by rebase after green, the local gate before committing, `pnpm worktree:land` without a proof suite, and
 *   the affected suites as the pull request's remote checks — each named exactly as `.github/workflows/ci.yml` names
 *   its job — and keeps the orchestrated build's local stop and confirmed resume;
 * - no active guide (outside a `## History` section and a skill's `CHANGELOG.md`) instructs a direct push to `main`,
 *   reserves PR integration for the owner, or sends a reader to a clean-room record removed on 2026-10-26;
 * - every repository path `AGENTS.md` and the workflow name, as a link or as inline code, exists;
 * - `.claude/settings.json` is tracked and wires the agent advisor (`tools/agent-advisor/`, R-126) to the four events
 *   it needs: a call that succeeded, a call that failed, a call about to run (where a stop earned on a failure is
 *   delivered), and a user prompt, which starts the nudge series over.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFile } from './check-record-links.mjs';

const root = join(import.meta.dirname, '..');
const portable = join(root, '.agents', 'skills');
const routers = join(root, '.claude', 'skills');
const rules = join(root, '.claude', 'rules');
const agentsMd = join(root, 'AGENTS.md');
const workflowMd = join(root, 'docs', 'clean-room', 'agent-workflow.md');
const copilotAgents = join(root, '.github', 'agents');
const ciYml = join(root, '.github', 'workflows', 'ci.yml');

/** The sources `AGENTS.md` protects; each stays named wherever the boundary is stated. */
const PROTECTED = [
  'https://github.com/Concrete-Dynamics/Rotaris-legacy',
  'https://github.com/theUpsider/Rotaris',
  'e7093dda',
  'D:\\Development\\Apps\\Rotaris-cleanroom-sealed\\',
];

/** Prose with its line breaks folded, so a wrapped sentence reads whole. */
const folded = (file: string): string => readFileSync(file, 'utf8').replace(/\s+/g, ' ');

/** Markdown files under `dir`, recursively. */
const markdownUnder = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
        d.isDirectory() ? markdownUnder(join(dir, d.name)) : d.name.endsWith('.md') ? [join(dir, d.name)] : [],
      )
    : [];

/** The guides an agent acts on: the rules, the workflow, every skill file but its `CHANGELOG.md`, the scoped rules and Copilot's agents. */
const activeGuides = (): string[] => [
  agentsMd,
  workflowMd,
  ...markdownUnder(portable).filter((f) => !f.endsWith('CHANGELOG.md')),
  ...markdownUnder(routers),
  ...markdownUnder(rules),
  ...markdownUnder(copilotAgents),
];

/** The text before a file's `## History` section, which may say what was. */
const beforeHistory = (text: string): string => text.split(/^##\s+History\b/m)[0] ?? text;

/** Each active guide whose text before its history matches `pattern`, as a repository path. */
const guidesMatching = (pattern: RegExp): string[] =>
  activeGuides()
    .filter((file) => pattern.test(beforeHistory(readFileSync(file, 'utf8')).replace(/\s+/g, ' ')))
    .map((file) => file.slice(root.length + 1));

/** Repository paths written as inline code: a span with a slash, no placeholder, glob or URL, ending in an extension or a slash. */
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

  it('keeps mandatory context under 8 KiB', () => {
    expect(Buffer.byteLength(readFileSync(agentsMd, 'utf8'), 'utf8')).toBeLessThan(8 * 1024);
  });

  it.each(['.claude/CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.override.md'])('has no second root rules file: %s', (file) => {
    expect(existsSync(join(root, file)), `${file} would be read beside or instead of AGENTS.md`).toBe(false);
  });

  it('keeps every protected source in AGENTS.md, and the instruction for a task that seems to need one', () => {
    const text = readFileSync(agentsMd, 'utf8');
    for (const source of PROTECTED) expect(text, `AGENTS.md no longer protects ${source}`).toContain(source);
    expect(text).toContain('any transcript, scratchpad, or report produced by an agent that read the above');
    expect(folded(agentsMd)).toContain('If a task seems to require one of those sources, it does not. Raise the gap as an open question');
  });

  it.each(readdirSync(copilotAgents).filter((f) => f.endsWith('.agent.md')))('%s keeps every protected source and defers to AGENTS.md', (file) => {
    const text = readFileSync(join(copilotAgents, file), 'utf8');
    for (const source of PROTECTED) expect(text, `${file} no longer protects ${source}`).toContain(source);
    expect(text).toContain('AGENTS.md');
  });

  it('states the product model and that the protection, the provenance and the conditions did not end', () => {
    // The owner, 2026-12-15: product development, not a reconstruction of the earlier implementation.
    const text = folded(agentsMd);
    expect(text).toContain('Since 2026-12-15 (the owner) Rotaris is developed as a product');
    expect(text).toContain('Source protection, provenance evidence, history and the implementation conditions did not end.');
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

describe('the workflow has one copy and the evidence is remote', () => {
  const agents = folded(agentsMd);
  const workflow = folded(workflowMd);

  it('keeps the workflow at docs/clean-room/agent-workflow.md, with no second copy', () => {
    expect(existsSync(join(root, 'docs', 'development')), 'a second workflow beside agent-workflow.md').toBe(false);
    expect(agents).toContain('[the workflow](docs/clean-room/agent-workflow.md)');
    expect(workflow).toMatch(/^# Agent workflow/);
  });

  it('allows the owner and agents to rebase-merge only after green checks and reviews', () => {
    for (const guide of [agents, workflow]) {
      expect(guide).toContain('The owner or an agent may merge a PR by rebase only when all required checks are green and required reviews and manual checks have passed.');
      expect(guide).toContain('Never push directly to `main`, force blindly or create a merge commit.');
    }
  });

  it('rebases an owned PR topic on the same branch and pull request under an explicit lease, never a replacement or blind force', () => {
    expect(workflow).toContain('An owned PR topic whose base moved or that conflicts keeps its branch and pull request');
    expect(workflow).toContain('explicit lease pinned to the verified pre-rebase remote head and the verified local head');
    expect(workflow).toContain('git push --force-with-lease=refs/heads/<branch>:<verified pre-rebase remote head sha> origin <verified local head sha>:refs/heads/<branch>');
    expect(workflow).toContain('A fast-forward of the published branch uses a normal push (`git push origin <branch>`), never a force.');
    expect(workflow).toContain('never use a blind `--force`');
    expect(workflow).toContain('never overwrite unseen remote commits');
    expect(workflow).toContain('fresh remote checks and review');
    expect(workflow).toContain('`--pr` only reads: for a stale test merge it says to wait for GitHub to recompute it, and for an unverified or conflicting head it points to `pnpm worktree:land` rather than printing a push.');
    expect(workflow).toContain('its builders and reviewers rebase only unpublished bundle branches and never publish');
    expect(workflow).not.toMatch(/use a fresh branch|publish a fresh branch|open a new pull request for it|verified again on a fresh branch/i);
  });

  it('has no active guide that requires a fresh branch or new PR to rebase an owned PR topic', () => {
    expect(
      guidesMatching(
        /published branch is never rewritten|never rewrite a published branch|fresh branch.*(?:new|replacement) (?:pull request|PR)|(?:fresh branch|new pull request).*rebas/i,
        // The orchestrated build's own page says it of a bundle, which is no owned PR topic (the next case pins that).
      ).filter((file) => !(file.includes('orchestrated-build') && file.endsWith('repository.md'))),
    ).toEqual([]);
  });

  it('excludes every orchestrated bundle from the owned-topic update, inside the workflow and outside it', () => {
    const skill = folded(join(portable, 'orchestrated-build', 'SKILL.md'));
    const repository = folded(join(portable, 'orchestrated-build', 'references', 'repository.md'));
    expect(skill).toContain('The owner or an agent may rebase-merge after all required reviews and manual checks pass and `pnpm worktree:land --pr <n>` reads ready. Resume with `--runs` after.');
    expect(skill).toContain('A new head needed: keep the old work, use a fresh plan for the rest. Never force.');
    expect(skill).toContain('Nothing is forced or reset. Only an unpublished bundle branch may be rebased onto main;');
    expect(repository).toContain('Never undo a commit you did not make; never force, reset or rewrite a shared branch.');
    expect(repository).toContain('Use rebase, never a merge commit or force.');
    expect(repository).toContain('A stale or conflicting bundle PR is not updated in place, inside or outside this workflow: its `verifiedHead` stays and the work takes a fresh plan (SKILL.md §4); a published branch is never rewritten.');
    for (const page of [skill, repository]) expect(page).not.toMatch(/explicit lease|force-with-lease|owned PR topic/i);
    expect(workflow).toContain("No orchestrated bundle's branch or pull request is an owned PR topic in the sense above, for anyone, inside or outside that workflow: after handoff it keeps its journaled `verifiedHead`, it is never rebased in place or force-pushed, and a head that must change takes a fresh plan.");
    expect(workflow).toContain("(never an `orchestrated-build` bundle's, below)");
    expect(workflow).toContain("(never an orchestrated bundle's)");
  });

  it('keeps the local gate before committing and takes the proof suites off the local path', () => {
    expect(agents).toContain('Run `pnpm check` before committing');
    expect(agents).toContain('`pnpm worktree:land` rebases onto `origin/main` and runs the full gate on that exact head; it runs no proof suite and never pushes.');
    expect(agents).toContain('`pnpm proofs:run --smoke`, a scenario or `--plan` is optional diagnosis, never merge evidence');
    expect(workflow).toContain('Local proof runs are diagnosis, never the evidence a merge relies on');
  });

  it('names the remote checks exactly as ci.yml names its jobs, and the dispatch a planned installed-package acceptance needs', () => {
    const jobs = [...readFileSync(ciYml, 'utf8').matchAll(/^ {4}name: (.+)$/gm)].map((m) => m[1]!.trim());
    for (const job of ['gate (pnpm check)', 'proofs (affected suites, linux-x86_64)', 'package (linux-x86_64, development)']) {
      expect(agents, `AGENTS.md does not name ${job}`).toContain(`\`${job}\``);
      expect(workflow, `the workflow does not name ${job}`).toContain(`\`${job}\``);
      expect(jobs, `ci.yml has no job named ${job}`).toContain(job);
    }
    expect(agents).toContain('`pnpm worktree:land --pr <n>` reads that evidence for the current test merge; missing, pending or red evidence blocks.');
    expect(agents).toContain('explicit PR items a person judges, never a model');
    expect(workflow).toContain("The installed Debian package's acceptance criteria (ADR-0066)");
    expect(readFileSync(ciYml, 'utf8')).toContain("name: The installed Debian package's acceptance criteria (ADR-0066)");
  });

  it('keeps the orchestrated build active: it stops locally and resumes only on a confirmed integration', () => {
    expect(agents).toContain('`orchestrated-build` stops at `awaiting-pr` with independent review: `render --runs` must confirm the merged PR before dependent work or acceptance.');
  });

  it('keeps the historical provenance apart from the day-to-day workflow', () => {
    const text = readFileSync(workflowMd, 'utf8');
    expect(text).toMatch(/^## Product development, and what stays from the clean room$/m);
    expect(text).toMatch(/^## History$/m);
    expect(beforeHistory(text), 'the clean-room landing is history, not a step').not.toMatch(/fast-forward push|HEAD:main\b/);
  });

  it('has no active guide that instructs a direct push to main', () => {
    expect(guidesMatching(/HEAD:main\b|git push(?: [-\w]+)* origin main\b|fast-forward push|may push `?main\b/i)).toEqual([]);
  });

  it('has no active guide that reserves PR integration for the owner', () => {
    expect(guidesMatching(/\bthe owner integrates\b|\bno agent merges\b|\bonly the owner (?:may|can) merge\b/i)).toEqual([]);
  });

  it('sends no reader to a clean-room record removed on 2026-10-26', () => {
    expect(guidesMatching(/specification-gate\.md|architecture-gate\.md|reference-record\.md|zone-policy\.md|clean-room\/provenance\.md/)).toEqual([]);
  });

  it.each([agentsMd, workflowMd].map((f) => [f.slice(root.length + 1), f]))('%s names only paths that exist, as links and as inline code', (_name, file) => {
    expect(checkFile(file), 'a dangling link').toEqual([]);
    const text = readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
    const missing = inlinePaths(text).filter((p) => !existsSync(join(root, p)) && !existsSync(join(dirname(file), p)));
    expect(missing, 'an inline path that names nothing').toEqual([]);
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
