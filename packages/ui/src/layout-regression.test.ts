import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEMES } from '@rotaris/contracts';
import { statusStripSandboxItem, stripItems, type StripFacts } from './composer.js';

const css = readFileSync(new URL('./shell.css', import.meta.url), 'utf8');

function rule(selector: string): string {
  return [...css.matchAll(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]+)\\}`, 'g'))]
    .map((match) => match[1] ?? '').join(' ');
}

describe('minimum-window layout regressions', () => {
  it('lets the Permissions roles table give up width at its parts instead of overflowing its pane (PD-CONFIG-015 revision 2 §2)', () => {
    // The lead's run of 2026-12-23: every cell held to one line wanted 1142 px in a 1101 px pane and 701 in 661, and the
    // Tools words broke one to a line beside a half-empty role column.
    expect(rule('.perm-matrix__row td')).not.toContain('white-space: nowrap');
    expect(rule('.perm-matrix th')).not.toContain('white-space: nowrap');
    expect(rule('.perm-matrix .perm-cell__sub')).toContain('display: block');
    expect(rule('.perm-chan')).toContain('white-space: nowrap');
    const narrow = /@container \(max-width: 47\.5rem\) \{([\s\S]*?)\n\}/u.exec(css)?.[1] ?? '';
    expect(narrow).toMatch(/\.perm-matrix__role \{[^}]*flex-direction: column/u);
    expect(narrow).toMatch(/\.perm-tools__count \{[^}]*position: absolute[^}]*clip: rect\(0, 0, 0, 0\)/u);
  });

  it('keeps the Outside access column on one line, its heading and its words (review built-permissions-1, minor 1)', () => {
    // At 1000x680 the column wrapped its heading and "workspace only" in every row. Held whole it is about 93 px of a
    // 661 px pane, taken from the Tools column, which keeps a role's four channels on two lines. The Read-only and Publish
    // columns' origin stays free to break: held whole as well they would want about 40 px the pane does not have.
    expect(rule('.perm-matrix th:last-child, .perm-matrix__row td:last-child')).toContain('white-space: nowrap');
    expect(rule('.perm-matrix .perm-cell__sub')).not.toContain('white-space: nowrap');
  });

  it('stands the comparison\'s explanation control beside its operation and gives the call the cell\'s whole width (review built-permissions-1, finding 2)', () => {
    // The control took a column beside both lines: at 1000x680 the call read `curl https://api.stripe.com/v1/cha…`, and at
    // 1440x900 the control stood against the Restricted column, away from the operation it explains.
    expect(rule('.perm-cmp__call')).toContain('grid-column: 1 / -1');
    const info = rule('.perm-cmp__ex > .settings__info');
    expect(info).toContain('grid-row: 1;');
    expect(info).toContain('justify-self: start');
    // Pulled into the cell's padding at the compact size, it adds no height to the operation's line.
    expect(info).toContain('height: var(--rt-space-6)');
    expect(info).toContain('margin: calc(-1 * var(--rt-space-1)) 0');
  });

  it('lets the workspace action row wrap while retaining its left edge', () => {
    expect(rule('.composer__actions')).toContain('justify-content: flex-start');
    expect(rule('.composer__actions')).toContain('flex-wrap: wrap');
    expect(rule('.composer__chips')).toContain('flex-wrap: wrap');
  });

  it('shrinks the strip\'s path link and branch item from their measured basis with no end ellipsis (REQ-WORKSPACE-149 rule 2)', () => {
    // Before the repair both were ordinary items: `text-overflow: ellipsis` cut a deep path at its END and the folder name
    // was lost (docs/archive/defects/the-status-strips-workspace-path-elides-at-its-end-not-its-middle.md).
    const middle = rule(".status-strip__item[data-middle='1']");
    expect(middle).toContain('flex: 0 1 var(--status-strip-label-basis, auto)');
    expect(middle).toContain('min-width: 0');
    expect(middle).toContain('box-sizing: border-box');
    expect(middle).toContain('text-overflow: clip');
    expect(rule('.status-strip__suffix')).toContain('flex: none');
  });

  it('lets the path link give up its width before a branch name does, and hides a link whose label rule 2 hid (REQ-WORKSPACE-149 rule 2)', () => {
    // With equal shrink factors a long path took the branch name's share in proportion to its basis and squeezed `main` to
    // `m…` or nothing at 1180 px while the row had room for it (the verifier of the 2026-10-03 repair round).
    const link = rule(".status-strip__link[data-middle='1']");
    const factor = Number(/flex-shrink:\s*([0-9.e+]+)/u.exec(link)?.[1]);
    expect(factor).toBeGreaterThanOrEqual(1_000_000);
    // The branch item keeps the ordinary factor, so once the path is at nothing the branch name shrinks rather than overflow.
    expect(rule(".status-strip__item[data-middle='1']")).toMatch(/flex: 0 1 /u);
    expect(rule(".status-strip__link[data-label-hidden='1']")).toContain('visibility: hidden');
  });

  it('colours the strip\'s branch icon with the accent token, so a theme change re-renders it (REQ-SHELL-042)', () => {
    expect(rule('.status-strip__icon')).toContain('color: var(--rt-accent)');
    expect(rule('.status-strip__icon')).toContain('flex: none');
  });

  it('makes status items and checkpoint columns keyboard-reachable through horizontal scrolling', () => {
    expect(rule('.status-strip')).toContain('overflow-x: auto');
    expect(rule('.git__table-scroll')).toContain('overflow-x: auto');
    expect(rule('.git__checkpoint-table')).toContain('min-width: 560px');
  });

  it('gives the worktree columns their content floor and the card the scroll that reaches it', () => {
    // Measured live at 1000x680: the six columns that cannot give way need 56 + 64 + 52 + 52 + 76 + 64 px,
    // and Branch elides (UIR-002) into whatever is left. `width: 100%` alone guaranteed the card never
    // scrolled, so the last column's overflow — 12 px — was simply outside the box. The figures are spelled
    // in `ch` because each floor is a word, and the adopted language takes no literal pixel.
    // The table's minimum is the four fixed columns' 46ch, the State column's floor and the Branch column's (63ch until
    // 2026-10-04: State a fixed 10ch, the next case says why it is not, and Branch 7ch, which cut its heading under Session
    // at 1000x680; then `55ch + State`, Branch a fixed 9ch, which its base row's two tags took whole — the Branch case below).
    // 2026-11-10 (R-097): the 46ch read 34ch plus the Files column, which is a floor now and no longer a fixed width — the
    // next case but one says why. The sum at the floors is the 46ch it was, so the minimum-window figure above still holds.
    expect(rule('.git__worktree-table')).toContain('min-width: calc(34ch + max(12ch, var(--git-files-fit, 12ch)) + max(10ch, var(--git-state-fit, 10ch)) + max(9ch, var(--git-branch-fit, 9ch)))');
    expect(rule('.git__col-actions')).toContain('width: 9ch');
    expect(rule('.git-card--table')).toContain('overflow-x: auto');
  });

  it('sizes the Files column to its widest figure over a 12ch floor, drawn whole on one line (REQ-GIT-077, REQ-GIT-079)', () => {
    // A fixed 12ch held `+0 -0 / 0` and not a real worktree's `+5300 -431 / 102`, which measured 115 px of text in the
    // 92 px cell at 1440x900 and ran 24 px under the row's delete button (docs/design/briefs/git.md, audit item 1). The
    // measured width arrives as `--git-files-fit` (GitView's `filesColumnFit`); the figure never wraps, so it measures its
    // own text — the State column's rule, for the same fault.
    expect(rule('.git__col-files')).toContain('width: max(12ch, var(--git-files-fit, 12ch))');
    expect(rule('.git__col-files')).not.toMatch(/width:\s*12ch\s*(;|$)/u);
    expect(rule('.git__files-figure')).toContain('display: inline-block');
    expect(rule('.git__files-figure')).toContain('white-space: nowrap');
  });

  it('sizes the State column to its widest phrase over a 10ch floor, drawn whole on one line (REQ-GIT-109)', () => {
    // A fixed 10ch held `idle · ready` and not a bound row's `completed · ready`, which ran on under the Ahead figure at
    // 1440x900 (docs/archive/defects/the-git-views-worktree-state-cell-overruns-the-ahead-column.md). The measured width
    // arrives as `--git-state-fit` (GitView's `stateColumnFit`); the phrase never wraps, so it measures its own text.
    expect(rule('.git__col-state')).toContain('width: max(10ch, var(--git-state-fit, 10ch))');
    expect(rule('.git__col-state')).not.toMatch(/width:\s*10ch\s*(;|$)/u);
    expect(rule('.git__state-phrase')).toContain('display: inline-block');
    expect(rule('.git__state-phrase')).toContain('white-space: nowrap');
  });

  it('lets the Branch cell fill its column rather than a 22ch cap inside it (REQ-GIT-109, UIR-002)', () => {
    // The cell is a flex box, not a table cell, so the cap held it to 158px of a 302px column at 1440x900 and cut the base
    // row's `main` to `ma…` beside its tags. Session is a real table cell and keeps its cap.
    // Read through grouped selectors too: the cap sat on `.git__cell-branch, .git__cell-session`, which `rule` does not see.
    const bodies = (selector: string) => [...css.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/([^{}]+)\{([^}]*)\}/gu)]
      .filter((m) => (m[1] ?? '').split(',').some((s) => s.trim() === selector)).map((m) => m[2] ?? '');
    expect(bodies('.git__cell-branch').length).toBeGreaterThan(0);
    expect(bodies('.git__cell-branch').join(' ')).not.toContain('max-width');
    expect(bodies('.git__cell-session').join(' ')).toContain('max-width: 22ch');
  });

  it('keeps the Branch cell a table cell with its line inside it, the tags whole and the name eliding to a floor (UIR-002, REQ-GIT-077)', () => {
    // Until 2026-10-04 the cell was itself the flex box: wrapped in an anonymous cell, it stopped short of its row's height
    // and background, and at 1000x680 the base row's tags took its 9ch whole, leaving `main` no pixel
    // (docs/archive/defects/the-git-views-base-row-hides-its-branch-name-behind-its-tags-at-the-minimum-window.md).
    const bodies = (selector: string) => [...css.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/([^{}]+)\{([^}]*)\}/gu)]
      .filter((m) => (m[1] ?? '').split(',').some((s) => s.trim() === selector)).map((m) => m[2] ?? '');
    expect(bodies('.git__cell-branch').join(' ')).not.toMatch(/display\s*:/u);
    expect(rule('.git__branch-line')).toContain('display: flex');
    expect(rule('.git__branch-line')).toContain('flex-wrap: nowrap');
    expect(rule('.git__branch-line .tag')).toContain('flex: 0 0 auto');
    expect(rule('.git__cell-branch .git__branch-name')).toContain('min-width: 2ch');
    expect(rule('.git__cell-branch .git__branch-name')).toContain('text-overflow: ellipsis');
  });

  it('breaks an unbroken token in the sidebar Project section\'s failure hint inside the column (REQ-WORKSPACE-113)', () => {
    // "Last run failed: {message}" carries the failed task's raw output, and one token of it — measured live as
    // `[8996:1001/041354.004464:ERROR:dbus/bus.cc:406]` — has no break opportunity. The hint ran 60 px past the
    // sidebar (scrollWidth 295 in a 235 px box) and gave the column a horizontal scrollbar.
    expect(rule('.agents__project .settings__hint')).toContain('overflow-wrap: anywhere');
  });

  it('breaks an unbroken token in a task\'s text inside the plan column (REQ-SHELL-022)', () => {
    // A task's text is the rename control, and a token in it with no break opportunity — the live run's quoted
    // `printf "LINE-%03d xxxx…"` — ran past the sidebar. Measured in the built app by `layout-proof` section 6: a
    // 200-character token's content 1273 px wide in a 189 px box, the sidebar's scrollWidth 1307 against 259.
    expect(rule('.todo-task__text')).toContain('overflow-wrap: anywhere');
  });

  it('keeps each session row\'s Open inside the Sessions dialog under a long workspace path (REQ-SHELL-022/126, REQ-SESSION-118)', () => {
    // The table is `width: 100%` but sizes itself to its columns' least widths, and the Session cell's workspace path
    // broke only at its hyphens, so its longest unbroken run set the column's floor; the Branch cell did not break at
    // all. Measured in the built app at 1440x900 under a workspace path holding a 111-character run: the table 1123 px
    // wide in an 878 px scroll box, the row's Open at 1279-1328 against the box's right edge at 1160, so the
    // checkpoint proof's click on it (scenario 9, a worktree path and a `rotaris/session/<uuid>` branch) landed on
    // nothing. Every cell that carries a path or a branch now breaks anywhere, so no column's floor is a string's length.
    expect(rule('.session-browser__detail')).toContain('overflow-wrap: anywhere');
    expect(rule('.session-browser__name')).toContain('overflow-wrap: anywhere');
    const branch = rule('.session-browser__table td[data-testid="session-row-branch"]');
    expect(branch).toContain('overflow-wrap: anywhere');
    expect(branch).not.toContain('white-space: nowrap');
  });

  it('fits the status strip to the 1000x680 minimum by REQ-SHELL-047\'s thresholds, not by scrolling (REQ-MONITOR-051)', () => {
    // Measured by fin8 at 1000x680 before the repair: scrollWidth 1026 against clientWidth 1000 with an unconfined session
    // focused, 1167 with a confined one. The strip held four items REQ-SHELL-038 does not list and hid nothing at any
    // width. Now the list is REQ-SHELL-038's, the spacer between the branch and the flags gives its slack back first, and
    // the path goes below 1180 px and the background count below 1080 px; `overflow-x: auto` stays the last resort only.
    const facts: StripFacts = {
      workspace: { label: '~/work/rotaris', path: '/home/u/work/rotaris', open: () => undefined },
      branch: { text: 'main', title: 'Branch this workspace is on: main.' },
      safety: { circuitBreakerArmed: true, unsavedSettings: false, outsideWorkspace: false, mode: 'mode: ask' },
      sandbox: statusStripSandboxItem({ sandboxed: true, sandboxBackend: 'bubblewrap' }),
      model: { name: 'scripted', label: 'model: scripted' },
      tokens: 0, cost: null, backgroundSessions: 0,
    };
    const ids = (w: number) => stripItems(w, facts).flatMap((i) => (i.kind === 'spacer' ? ['spacer'] : [i.testId]));
    expect(ids(1400)).toEqual(['strip-workspace', 'strip-branch', 'spacer', 'strip-circuit-breaker', 'strip-redaction', 'strip-file-access', 'strip-sandbox', 'strip-mode', 'strip-model', 'strip-tokens', 'strip-background']);
    expect(ids(1180)).toContain('strip-workspace');
    expect(ids(1179)).not.toContain('strip-workspace');
    expect(ids(1080)).toContain('strip-background');
    expect(ids(1079)).not.toContain('strip-background');
    expect(ids(1000)).toEqual(['strip-branch', 'spacer', 'strip-circuit-breaker', 'strip-redaction', 'strip-file-access', 'strip-sandbox', 'strip-mode', 'strip-model', 'strip-tokens']);
    expect(rule('.status-strip__spacer')).toContain('flex: 1 1 0');
    expect(rule('.status-strip__spacer')).toContain('min-width: 0');
    expect(rule('.status-strip')).toContain('gap: var(--rt-space-3)');
  });
  it('sets a folded rail\'s heading so a seven-letter label fits the eight-character rail on one line (REQ-TRACE-310, REQ-TRACE-309)', () => {
    // The rail is eight `ch` of its own font plus its 4 px margin a side; the heading had been drawn as a section kicker —
    // uppercase and tracked at --rt-tracking-label — and seven tracked capitals are wider than eight `ch`, so
    // `overflow-wrap: anywhere` broke "Blocked" as "BLOCKE / D" (docs/archive/defects/the-folded-blocked-rail-breaks-its-label-inside-the-word.md).
    // Measured on the built rail by requirements-proof's `fold` stage; this pins the rules that measurement depends on.
    expect(rule('.req-rail')).toContain('width: calc(8ch + 8px + 2 * var(--rt-hairline-width))');
    expect(rule('.req-rail')).toContain('padding: 4px');
    const heading = rule('.req-rail__heading');
    expect(heading).not.toMatch(/text-transform:\s*uppercase/u);
    expect(heading).not.toMatch(/letter-spacing:/u);
    expect(heading).toContain('-webkit-line-clamp: 2');
    // A label longer than the rail still wraps (at its space first) onto at most two lines and then elides.
    expect(heading).toContain('overflow: hidden');
    expect(heading).toContain('overflow-wrap: anywhere');
  });

  it('keeps a persona on one line in the Mission table, so a hyphenated name never breaks at its hyphen (REQ-MONITOR-274)', () => {
    // Measured 2026-10-13 in the built app at 1440x900: with no wrapping rule the table's automatic layout gave the persona
    // column 65 to 71 px and "coding-agent" read "coding-" over "agent"
    // (docs/archive/defects/the-mission-tables-persona-cell-breaks-a-hyphenated-persona-over-two-lines.md). A persona is one
    // identifier, and the design material draws it on one line wherever it draws one.
    expect(rule('.agent-table__persona')).toContain('white-space: nowrap');
  });

  it('bounds the persona cell, so a long configured persona is cut with an ellipsis rather than widening the table (REQ-MONITOR-274)', () => {
    // fin36's review: with no bound the cell's min-content width is the whole name, which the table's automatic layout never
    // narrows, so a long `personas:` name scrolled the card sideways
    // (docs/archive/defects/a-long-persona-name-widens-the-mission-table-past-its-card.md). The bound clears every built-in
    // persona ("requirements-engineer", 21 characters, the longest) and matches the activity cell's ellipsis beside it.
    const persona = rule('.agent-table__persona');
    expect(persona).toContain('max-width: 24ch');
    expect(persona).toContain('overflow: hidden');
    expect(persona).toContain('text-overflow: ellipsis');
  });

  it('holds a Settings category to one axis: a label column, and a caption on a line of its own under its control (R-097; REQ-CONFIG-268, REQ-CONFIG-320)', () => {
    // docs/design/briefs/settings.md, audit items 1 and 2: a row was one wrapping line, so Runtime's 19 rows put their first
    // control at 16 different x and a caption ran 1042 px. The label takes a column built from the token; the caption takes
    // the whole line (a 100% basis is what breaks the line at every pane width) and is padded to the field edge and the
    // measure, so its text stands under the control it describes.
    const rows = ':is(.settings__section, .settings__card, .settings__actions) > .settings__action';
    expect(rule('.settings__body')).toContain('--settings-label-column: calc(2 * var(--rt-label-column))');
    expect(rule(`${rows} > :is(label, span):first-child:not(.settings__hint)`)).toContain('flex: 0 0 var(--settings-label-column)');
    const caption = rule(`${rows} > .settings__hint`);
    expect(caption).toContain('flex: 0 0 100%');
    expect(caption).toContain('padding-left: calc(var(--settings-label-column) + var(--rt-space-3))');
    // The measure is the token itself: OQ-535 ruled that it keeps its 340 px, and the caption was first built at twice it.
    expect(caption).toContain('var(--rt-prose-measure)');
    expect(caption).not.toContain('2 * var(--rt-prose-measure)');
  });

  it('keeps a file, a key or a path named in the board\'s empty state on one line unless it is longer than the hint (UIR-310)', () => {
    const name = rule('.req-empty .empty-state-hint .mono');
    expect(name).toContain('display: inline-block');
    expect(name).toContain('max-width: 100%');
    expect(name).toContain('overflow-wrap: anywhere');
  });

  it('keeps a provider row\'s action cell a table cell that takes its row of controls whole (UIR-308, UIR-309; REQ-CONFIG-367)', () => {
    // docs/design/briefs/settings.md, "Critique 2026-11-11": the cell carried `.settings__action`, a wrapping flex line, so
    // it was no table cell: its rule stood 17 px above the first cell's at 1400x900, and at 1000x680 its 252 px squeezed
    // "Sign out" onto two lines (60x36 px beside 24 px neighbours). Neither rule may come back as a flex or a grid box.
    const cell = rule('.providers-card__table td.provider-row__action-cell');
    expect(cell).toContain('width: 0');
    expect(cell).toContain('white-space: nowrap');
    expect(cell).not.toMatch(/display:/);
    const control = rule('.provider-row__actions > .btn');
    expect(control).toContain('flex: none');
    expect(control).toContain('white-space: nowrap');
  });

  it('lets a provider row\'s first cell give way: it never widens the table, the identifier yields first and then the name is cut (UIR-407)', () => {
    const first = rule('.providers-card__table td:first-child');
    expect(first).toContain('width: 100%');
    expect(first).toContain('max-width: 0');
    const name = rule('.provider-row__status > .provider-row__name');
    expect(name).toContain('flex: 0 1 auto');
    expect(name).toContain('min-width: 0');
    expect(name).toContain('text-overflow: ellipsis');
    // A ratio, not an order: at 999 the name lost 0.1 px of 180 and drew its ellipsis (UIR-501).
    expect(rule('.provider-row__status > .settings__origin')).toContain('flex: 0 1000000 auto');
    expect(rule('.provider-row__status > .provider-row__word')).toContain('flex: none');
    expect(rule('.provider-row__status > .provider-row__word')).toContain('padding-left: 0');
  });

  it('stands a table card\'s actions at the end of its head, as the adopted TableCard does (REQ-CONFIG-329, UIR-403)', () => {
    expect(rule('.table-card-head > .card-kicker')).toContain('margin-right: auto');
  });

  it('keeps a control\'s name whole inside a sentence of the board (UIR-412)', () => {
    expect(rule('.req-whole')).toContain('white-space: nowrap');
  });

  it('bounds the Requirements board body\'s empty state inside the body at the minimum window (R-097; REQ-SHELL-022)', () => {
    // docs/design/briefs/requirements-board.md, audit item 1: `.empty-state` is `align-self: center`, and in a 133 px body
    // its 224 px overflowed both ways — 45 px over the adoption strip, 45 px over the foot, two controls covered
    // (`ui-audit` STACKING x2). Auto margins centre while there is room and collapse to the start when there is none.
    expect(rule('.req-body:has(> .req-empty)')).toContain('overflow-y: auto');
    expect(rule('.req-body:has(> .req-empty)')).toContain('padding-block: var(--rt-space-4)');
    expect(rule('.req-body > .req-empty')).toContain('align-self: flex-start');
    expect(rule('.req-body > .req-empty')).toContain('margin: auto');
  });

  it('keeps the run header\'s end group whole: it never shrinks and no label in it breaks (R-097; REQ-CHAT-078, REQ-LIBRARY-125)', () => {
    // docs/design/briefs/transcript-rows.md, audit item 1: with the improvement indicator shown at 1440x900 "Compress
    // context" broke onto two lines and the model selector stood above the reasoning selector.
    expect(rule('.run-header')).toContain('flex-wrap: wrap');
    expect(rule('.run-header__end')).toContain('flex: none');
    expect(rule('.run-header__end')).toContain('margin-left: auto');
    expect(rule('.run-header .run-controls')).toContain('flex-wrap: nowrap');
    expect(rule('.run-header__compress')).toContain('white-space: nowrap');
  });

  it('stands a prompt card\'s actions at the card\'s foot whether its list is empty or not, and draws the tabs in the adopted face (R-097; REQ-LIBRARY-103)', () => {
    // docs/design/briefs/library.md, audit items 1 and 2: the actions take the free space above them, and the empty state
    // keeps the size of its sentence — stretching it to the list's region was UIR-007's and UIR-016's fault, built again
    // and read back by the 2026-11-10 critique (its finding 5). A `button.tab` inherits the face and keeps the adopted size and weight.
    expect(rule('.library-card > .library-card__actions')).toContain('margin-top: auto');
    expect(rule('.library__empty')).toContain('flex: 0 0 auto');
    expect(rule('.library-card > .library__empty')).toBe('');
    expect(rule('.tabs .tab')).toContain('font-family: inherit');
    expect(rule('.tabs .tab')).not.toContain('font: inherit');
  });

  it('gives every titled primary view one inset (R-097; REQ-SHELL-023)', () => {
    // docs/design/briefs/overview/04-audit-2026-11-10.md, item 1: the page title moved by up to 4 px sideways and 16 px
    // vertically between views. One block inset, one inline inset; the Requirements board carries the inline one per band.
    const inset = 'padding: var(--rt-space-4) var(--rt-space-5)';
    // PD-SHELL-015: Mission is not a view, so it has no page frame; its two cards are the Overview's (PD-MONITOR-009).
    expect(rule('.mission')).toBe('');
    expect(rule('.library')).toContain(inset);
    expect(rule('.overview')).toMatch(/padding: var\(--rt-space-4(, 16px)?\) var\(--rt-space-5(, 20px)?\)/u);
    expect(rule('.git')).toMatch(/padding: var\(--rt-space-4(, 16px)?\) var\(--rt-space-5(, 20px)?\)/u);
    expect(rule('.req')).toContain('padding-top: var(--rt-space-4)');
    expect(rule('.req-header')).toContain('padding: 0 var(--rt-space-5) var(--rt-space-2)');
  });

  it('holds emphasis to the medium weight and centres the session browser\'s empty sentence (R-097, findings 3 and 11 of the 2026-11-10 critique)', () => {
    // §1.4: "Nothing in the system goes above 500". A bare `strong` took the browser's `bolder`; the empty sentence's one
    // spanning cell is also `td:last-child`, whose rule right-aligned it 545 px from the table's first heading.
    expect(css).toMatch(/^strong \{ font-weight: var\(--rt-weight-medium\); \}$/mu);
    const empty = rule('.session-browser__table td.session-browser__empty');
    expect(empty).toContain('text-align: center');
    expect(empty).toContain('width: auto');
    expect(empty).toContain('white-space: normal');
  });
});

describe('the tokens the stylesheet reads', () => {
  it('are all defined by every theme, except the four a defect note lists', () => {
    // A rule that reads an undefined token is dropped without an error: the notification panel drew at 667 px that way.
    const read = new Set([...css.matchAll(/var\((--rt-[\w-]+)\)/g)].map((m) => m[1] ?? ''));
    const local = new Set([...css.matchAll(/(--rt-[\w-]+)\s*:/g)].map((m) => m[1] ?? ''));
    for (const theme of THEMES) {
      const defined = JSON.stringify(theme);
      expect([...read].filter((t) => !local.has(t) && !defined.includes(`"${t}"`)).sort(), theme.name)
        // docs/defects/four-style-tokens-are-read-by-the-stylesheet-and-defined-nowhere.md
        .toEqual(['--rt-surface-3', '--rt-text-lg', '--rt-text-primary', '--rt-warning-300']);
    }
  });
});
