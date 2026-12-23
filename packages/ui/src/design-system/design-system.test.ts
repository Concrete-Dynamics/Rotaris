import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement, type FunctionComponent, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as design from './index.js';
import { classes, componentClass } from './shared.js';

/**
 * What a unit test can prove about this layer is what the MARKUP says: the element chosen, the
 * classes kept, the role, the accessible name, the state attribute, and the native attributes a
 * caller passed through. Pointer, keyboard and focus behaviour is proven against the built
 * product (`pnpm layout-proof`, `pnpm ui-audit`, `pnpm theme-proof`) because this repository has
 * no DOM in vitest, and a fake one would be a second opinion about a document that does not exist.
 */
const render = (component: unknown, props: Record<string, unknown>, ...children: ReactNode[]) =>
  renderToStaticMarkup(createElement(component as FunctionComponent<Record<string, unknown>>, props, ...children));

describe('production design-system layer', () => {
  it('exports the approved inventory through one subpath', () => {
    expect(Object.keys(design)).toEqual(expect.arrayContaining([
      'Button', 'Kbd', 'SegmentedControl', 'StatusDot', 'Tag', 'ToggleSwitch',
      'Input', 'TextArea', 'Select', 'SearchableSelect', 'Checkbox', 'Card', 'KpiCard', 'SectionLabel',
      'ContextRing', 'MeterBar', 'Sparkline', 'Table',
      'Dialog', 'Spinner', 'Tooltip', 'Acknowledgement',
      'Tabs', 'NavRail', 'CommandPalette',
      'ConfirmDialog', 'EmptyState', 'LogPanel', 'PageHeader', 'TableCard',
    ]));
  });

  it('marks every component it renders, so the rendered audit can name it', () => {
    const marked: readonly [string, unknown, Record<string, unknown>][] = [
      ['Button', design.Button, {}],
      ['StatusDot', design.StatusDot, {}],
      ['Tag', design.Tag, {}],
      ['ToggleSwitch', design.ToggleSwitch, { checked: false, onChange: () => undefined, label: 'Auto' }],
      ['SegmentedControl', design.SegmentedControl, { options: [{ value: 'a', label: 'A' }], value: 'a', onChange: () => undefined, label: 'Scope' }],
      ['Kbd', design.Kbd, {}],
      ['Input', design.Input, {}],
      ['TextArea', design.TextArea, {}],
      ['Select', design.Select, {}],
      ['SearchableSelect', design.SearchableSelect, { value: '', options: [], ariaLabel: 'Model', onChange: () => undefined }],
      ['Checkbox', design.Checkbox, { label: 'Run isolated' }],
      ['Card', design.Card, {}],
      ['KpiCard', design.KpiCard, { title: 'Runs', value: 4 }],
      ['SectionLabel', design.SectionLabel, {}],
      ['Sparkline', design.Sparkline, { values: [1, 2], label: 'Tokens' }],
      ['MeterBar', design.MeterBar, { value: 1, label: 'Context' }],
      ['ContextRing', design.ContextRing, { value: 1, label: 'Context' }],
      ['Table', design.Table, {}],
      ['Dialog', design.Dialog, { title: 'Confirm' }],
      ['Tooltip', design.Tooltip, { content: 'Hint' }],
      ['Acknowledgement', design.Acknowledgement, { title: 'Copied' }],
      ['AcknowledgementStack', design.AcknowledgementStack, {}],
      ['Spinner', design.Spinner, {}],
      ['Tabs', design.Tabs, { tabs: [], value: '', onChange: () => undefined, label: 'Tabs' }],
      ['NavRail', design.NavRail, { items: [], active: '', onChange: () => undefined }],
      ['CommandPalette', design.CommandPalette, { open: true, query: '', onQueryChange: () => undefined, items: [], onSelect: () => undefined, onClose: () => undefined }],
      ['TableCard', design.TableCard, { title: 'Sessions' }],
      ['PageHeader', design.PageHeader, { title: 'Overview' }],
      ['EmptyState', design.EmptyState, { title: 'Nothing yet' }],
      ['LogPanel', design.LogPanel, {}],
    ];
    for (const [name, component, props] of marked) {
      expect(render(component, props), name).toContain(`data-ui-component="${name}"`);
    }
  });

  describe('docked-strip shells (PD-CHAT-001 revision 2)', () => {
    it('marks the strip shells, so the rendered audit can name them', () => {
      expect(render(design.StripActionButton, { icon: 'ph-paperclip', ariaLabel: 'Attach images' })).toContain('data-ui-component="StripActionButton"');
      expect(render(design.SendPill, { shortLabel: 'Run', sendName: 'Start run. Control Enter submits from anywhere in the window.' })).toContain('data-ui-component="SendPill"');
    });

    it('the send pill carries the spec wording as its accessible name, never as visible copy', () => {
      const markup = render(design.SendPill, { shortLabel: 'Run', sendName: 'Start run. Control Enter submits from anywhere in the window.' });
      expect(markup).toContain('aria-label="Start run. Control Enter submits from anywhere in the window."');
      expect(markup).toContain('>Run<');
      expect(markup).not.toContain('>Start run<');
    });

    it('the strip shell of the searchable picker reads the display map over the chip text', () => {
      const options = [{ value: 'medium', label: 'medium' }, { value: 'high', label: 'high' }];
      const chip = render(design.SearchableSelect, { value: 'medium', options, ariaLabel: 'Reasoning effort', onChange: () => undefined });
      const strip = render(design.SearchableSelect, { value: 'medium', options, ariaLabel: 'Reasoning effort', onChange: () => undefined, strip: { icon: 'ph-brain', labels: { medium: 'Medium' } } });
      expect(chip).toContain('>medium<');
      expect(strip).toContain('>Medium<');
      expect(strip).toContain('strip-btn');
    });

    it('the strip shell of the popover menu reads the display map over the chip value', () => {
      const options = [{ value: 'auto', label: 'Auto' }, { value: 'plan', label: 'Plan' }];
      const chip = render(design.PopoverMenu, { value: 'Auto', options, ariaLabel: 'Mode', onChoose: () => undefined });
      const strip = render(design.PopoverMenu, { value: 'Auto', options, ariaLabel: 'Mode', onChoose: () => undefined, strip: { labels: { Auto: 'Auto' } } });
      expect(chip).toContain('>Auto<');
      expect(strip).toContain('>Auto<');
      expect(strip).toContain('strip-btn');
    });

    it('iconOnly keeps the value mounted for the probes while the compact state hides it', () => {
      const options = [{ value: 'medium', label: 'medium' }, { value: 'high', label: 'high' }];
      const strip = render(design.SearchableSelect, { value: 'medium', options, ariaLabel: 'Reasoning effort', onChange: () => undefined, strip: { icon: 'ph-brain', iconOnly: true } });
      expect(strip).toContain('>medium<');
      const menu = render(design.PopoverMenu, { value: 'auto', options: [{ value: 'auto', label: 'Auto' }], ariaLabel: 'Mode', onChoose: () => undefined, strip: { iconOnly: true } });
      expect(menu).toContain('>auto<');
    });

    it('names a hinted option by its label alone, with the hint as its description (REQ-CHAT-007)', () => {
      const options = [
        { value: 'auto', label: 'Auto', hint: 'start at once' },
        { value: 'plan', label: 'Plan first', hint: 'plan gate first' },
      ];
      const markup = render(design.PopoverMenu, { value: 'auto', options, ariaLabel: 'Mode', onChoose: () => undefined, defaultOpen: true });
      expect(markup).toContain('role="menuitemradio"');
      expect(markup).toContain('aria-labelledby=');
      // The name points at the label span, never at a fused label+hint string.
      expect(markup).toContain('class="chip-menu__label"');
      expect(markup).toContain('class="chip-menu__hint"');
      expect(markup).toContain('aria-describedby=');
      expect(markup).not.toContain('aria-label="Auto');
      expect(markup).not.toContain('aria-label="Plan first');
    });

    it('names a hinted SearchableSelect row by its label and describes it by its hint, never the two run together (REQ-MONITOR-194)', () => {
      const options = [
        { value: 'alpha', label: 'alpha', hint: 'provider reported insufficient quota in this session' },
        { value: 'beta', label: 'beta' },
      ];
      const markup = render(design.SearchableSelect, { value: '', options, ariaLabel: 'Change model', onChange: () => undefined, defaultOpen: true });
      const alpha = markup.slice(markup.lastIndexOf('<div', markup.indexOf('data-value="alpha"')), markup.indexOf('data-value="alpha"') + 40);
      const labelId = /aria-labelledby="([^"]+)"/.exec(alpha)?.[1];
      const hintId = /aria-describedby="([^"]+)"/.exec(alpha)?.[1];
      expect(labelId).toBeDefined();
      expect(hintId).toBeDefined();
      expect(markup).toContain(`id="${labelId}">alpha</span>`);
      expect(markup).toContain(`id="${hintId}">provider reported insufficient quota in this session</span>`);
      const beta = markup.slice(markup.lastIndexOf('<div', markup.indexOf('data-value="beta"')), markup.indexOf('data-value="beta"') + 40);
      expect(beta).not.toContain('aria-labelledby');
      expect(beta).not.toContain('aria-describedby');
    });

    it('carries no description on an option with no hint', () => {
      const markup = render(design.PopoverMenu, {
        value: 'a', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
        ariaLabel: 'Mode', onChoose: () => undefined, defaultOpen: true,
      });
      expect(markup).toContain('role="menuitemradio"');
      expect(markup).toContain('aria-labelledby=');
      expect(markup).not.toContain('aria-describedby=');
      expect(markup).not.toContain('chip-menu__hint');
    });
  });

  /*
   * The repair of docs/archive/defects/the-design-tags-kinds-name-classes-the-adopted-stylesheet-does-not-define.md
   * (acceptance A40): half the Tag's kinds named classes the adopted sheet does not define, a className replaced the
   * foundation, and the StatusDot's kind was read by no stylesheet. The kinds and states are the design components'
   * own (`docs/design/system/components/core/Tag.d.ts`, `StatusDot.d.ts`), and each must paint.
   */
  describe('Tag and StatusDot draw the language\'s tones (docs/design/README.md §1.3, §2, §7)', () => {
    const adopted = readFileSync(fileURLToPath(new URL('../../../../docs/design/system/components.css', import.meta.url)), 'utf8');
    const shell = readFileSync(fileURLToPath(new URL('../shell.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

    it('every Tag kind is a tone the adopted stylesheet defines, and they are the design Tag\'s seven', () => {
      expect([...design.TAG_KINDS]).toEqual(['accent', 'neutral', 'outline', 'run', 'wait', 'done', 'fail']);
      for (const kind of design.TAG_KINDS) {
        expect(render(design.Tag, { kind }), kind).toContain(`class="tag tag-${kind}"`);
        expect(adopted, kind).toMatch(new RegExp(`(^|\\n)\\.tag-${kind}\\{`));
      }
      expect(render(design.Tag, {})).toContain('class="tag tag-neutral"');
    });

    it('a className joins the Tag\'s foundation and its tone, as the design Tag composes them, rather than replacing them', () => {
      expect(render(design.Tag, { kind: 'run', className: 'improvement-activity' })).toContain('class="tag tag-run improvement-activity"');
      expect(render(design.Tag, { className: 'mono' })).toContain('class="tag tag-neutral mono"');
    });

    it('every StatusDot state paints the token the design StatusDot gives it — `idle` the info colour docs/design/README.md §4.1 resolves it to — below any surface\'s own dot rule', () => {
      const tokens: Record<string, string> = { run: '--rt-run', wait: '--rt-wait', done: '--rt-done', fail: '--rt-fail', ok: '--rt-ok', warn: '--rt-warn', idle: '--rt-info-500' };
      expect([...design.STATUS_DOT_STATES]).toEqual(Object.keys(tokens));
      for (const state of design.STATUS_DOT_STATES) {
        expect(render(design.StatusDot, { state }), state).toContain(`data-state="${state}"`);
        // `:where` keeps the rule at the specificity of `.status-dot` alone, so a surface that paints its dot
        // otherwise (`.improvement-activity .status-dot`, the tag's ink) still does.
        expect(shell, state).toContain(`.status-dot:where([data-state='${state}']) { background: var(${tokens[state]}); }`);
      }
      expect(render(design.StatusDot, {})).toContain('data-state="idle"');
    });
  });

  describe('Button', () => {

    it('draws each variant and size through the foundation class', () => {
      expect(render(design.Button, { variant: 'primary' }, 'Save')).toContain('class="btn btn-primary"');
      expect(render(design.Button, { variant: 'danger', size: 'compact' }, 'Delete')).toContain('class="btn btn-danger btn-compact"');
      expect(render(design.Button, {}, 'Discard')).toContain('class="btn btn-secondary"');
    });

    it('keeps a specialised product class exactly, which is what preserves a selector', () => {
      const markup = render(design.Button, { className: 'nav-item' }, 'Workspace');
      expect(markup).toContain('class="nav-item"');
      expect(markup).toContain('type="button"');
    });

    it('does not repeat a foundation class a migrated caller already carried', () => {
      expect(render(design.Button, { className: 'btn btn-primary btn-compact' }, 'Save'))
        .toContain('class="btn btn-primary btn-compact"');
    });

    it('forwards native attributes and stays a button by default', () => {
      const markup = render(design.Button, {
        'data-testid': 'term-clear', disabled: true, 'aria-pressed': true, title: 'Clear', tabIndex: -1,
      }, 'Clear');
      expect(markup).toContain('data-testid="term-clear"');
      expect(markup).toContain('disabled=""');
      expect(markup).toContain('aria-pressed="true"');
      expect(markup).toContain('tabindex="-1"');
      expect(markup).toContain('type="button"');
    });

    it('submits only when the caller asks for it', () => {
      expect(render(design.Button, { type: 'submit' }, 'Send')).toContain('type="submit"');
    });

    it('draws an icon as decoration, never as an accessible name', () => {
      const markup = render(design.Button, { icon: 'ph-copy', 'aria-label': 'Copy' }, null);
      expect(markup).toContain('aria-hidden="true"');
      expect(markup).toContain('aria-label="Copy"');
    });
  });

  describe('state and accessible names', () => {
    it('publishes ToggleSwitch state as a switch with one name', () => {
      const on = render(design.ToggleSwitch, { checked: true, onChange: () => undefined, label: 'Open automatically' });
      expect(on).toContain('role="switch"');
      expect(on).toContain('aria-checked="true"');
      expect(on).toContain('aria-label="Open automatically"');
      expect(on).toContain('class="toggle is-on"');
      const off = render(design.ToggleSwitch, { checked: false, onChange: () => undefined, label: 'Open automatically' });
      expect(off).toContain('aria-checked="false"');
      expect(off).not.toContain('is-on');
    });

    it('lets a caller name a ToggleSwitch by visible text instead, and never carries two names', () => {
      const markup = render(design.ToggleSwitch, {
        checked: false, onChange: () => undefined, label: 'Open automatically', 'aria-labelledby': 'term-auto-open-label',
      });
      expect(markup).toContain('aria-labelledby="term-auto-open-label"');
      expect(markup).not.toContain('aria-label=');
    });

    it('draws a switch that is off with a visible track, and gives it a 24 px target at its drawn size', () => {
      const css = readFileSync(fileURLToPath(new URL('../shell.css', import.meta.url)), 'utf8');
      // The adopted off track is `--rt-surface-2` on the ground, which no reader can find; the strong boundary is held at 3:1.
      expect(css).toMatch(/\.toggle:not\(\.is-on\) \{ box-shadow: inset 0 0 0 var\(--rt-hairline-width\) var\(--rt-boundary-strong\); \}/);
      // 18 px drawn plus a space step above and below is the target; the switch itself keeps its size.
      expect(css).toMatch(/\.toggle::before \{ content: ''; position: absolute; inset: calc\(-1 \* var\(--rt-space-1\)\) 0; \}/);
    });

    it('marks the selected tab and the current nav item', () => {
      const tabs = render(design.Tabs, {
        tabs: [{ value: 'prompts', label: 'Prompts' }, { value: 'artifacts', label: 'Artifacts' }],
        value: 'artifacts', onChange: () => undefined, label: 'Library tabs',
      });
      expect(tabs).toContain('role="tablist"');
      expect(tabs).toContain('aria-label="Library tabs"');
      expect(tabs).toContain('class="tab"');
      expect(tabs).toContain('class="tab is-active"');
      expect(tabs).toContain('aria-selected="false"');
      expect((tabs.match(/aria-selected="true"/g) ?? []).length).toBe(1);

      const counted = render(design.Tabs, {
        tabs: [
          { value: 'prompts', label: 'Prompts', count: 2, accessibleName: 'Prompts', description: '2 matching rows', dataTab: 'prompts', testId: 'library-tab' },
          { value: 'artifacts', label: 'Artifacts', count: 0, accessibleName: 'Artifacts', description: '0 matching rows', dataTab: 'artifacts', testId: 'library-tab' },
        ],
        value: 'prompts', onChange: () => undefined, label: 'Library sections',
      });
      expect(counted).toContain('aria-label="Prompts"');
      expect(counted).toContain('aria-description="2 matching rows"');
      expect(counted).toContain('<span class="tab__count mono" aria-hidden="true">2</span>');
      expect(counted).toContain('<span class="tab__count mono" aria-hidden="true">0</span>');
      expect(counted).toContain('data-tab="prompts"');

      const rail = render(design.NavRail, {
        items: [{ id: 'overview', icon: 'ph-gauge', label: 'Overview' }, { id: 'workspace', icon: 'ph-terminal', label: 'Workspace' }],
        active: 'workspace', onChange: () => undefined,
      });
      expect(rail).toContain('aria-label="Primary views"');
      expect(rail).toContain('class="nav-item is-active"');
      expect((rail.match(/aria-current="page"/g) ?? []).length).toBe(1);
    });

    it('gives a meter its bounds and a spinner and sparkline their names', () => {
      const meter = render(design.MeterBar, { value: 30, max: 120, label: 'Context used' });
      expect(meter).toContain('role="meter"');
      expect(meter).toContain('aria-valuemin="0"');
      expect(meter).toContain('aria-valuemax="120"');
      expect(meter).toContain('aria-valuenow="30"');
      expect(meter).toContain('width:25%');
      expect(render(design.Spinner, { label: 'Loading sessions' })).toContain('aria-label="Loading sessions"');
      expect(render(design.Sparkline, { values: [1, 4, 2], label: 'Tokens per turn' })).toContain('aria-label="Tokens per turn"');
    });

    // OQ-540 (the §4.1 amendment of 2026-11-03): below two values the box is drawn, the name stated, and no series drawn.
    it.each([[[]], [[7]]])('draws the explicit empty sparkline at %j — box, name, no series', (values) => {
      const markup = render(design.Sparkline, { values, label: 'Tokens per turn', emptyLabel: 'No token history yet' });
      expect(markup).toContain('viewBox="0 0 160 22"');
      expect(markup).toContain('role="img"');
      expect(markup).toContain('aria-label="No token history yet"');
      expect(markup).toContain('data-empty="true"');
      expect(markup).toContain('class="sparkline__axes"');
      expect(markup).not.toContain('polyline');
      expect(markup).not.toContain('Tokens per turn');
    });

    // OQ-539: one series, stroked by the component's own class and never by an attribute a caller could pass.
    it('draws two or more values as one series inside the specimen box, with no stroke attribute', () => {
      const markup = render(design.Sparkline, { values: [0, 10], label: 'Tokens' });
      expect(markup).toContain('<polyline class="sparkline__series" points="0,21 160,1">');
      expect(markup).not.toContain('stroke');
      expect(markup).not.toContain('data-empty');
    });

    it('draws KpiCard as its specimen: the baseline row, the trend slot, further lines, and an honoured accented flag', () => {
      const markup = render(design.KpiCard, { title: 'Tokens', value: '336', unit: 'tok', sparkline: 'TREND', footer: 'FOOT' }, 'LINE');
      expect(markup).toBe('<div class="card card-accented" data-ui-component="KpiCard"><div class="card-kicker">Tokens</div><div class="kpi-row"><span class="kpi-value">336</span><span class="kpi-unit">tok</span></div>TRENDLINE<div class="card-meta">FOOT</div></div>');
      expect(render(design.KpiCard, { title: 'Tokens', value: 1, accented: false })).not.toContain('card-accented');
    });

    it('clamps a meter rather than drawing outside itself', () => {
      expect(render(design.MeterBar, { value: 400, max: 100, label: 'Context' })).toContain('width:100%');
      expect(render(design.MeterBar, { value: -4, max: 100, label: 'Context' })).toContain('width:0%');
      expect(render(design.MeterBar, { value: 4, max: 0, label: 'Context' })).toContain('width:0%');
    });

    it('names a dialog by its own title and marks it modal', () => {
      const markup = render(design.Dialog, { title: 'Discard changes?' }, 'This cannot be undone.');
      expect(markup).toContain('role="dialog"');
      expect(markup).toContain('aria-modal="true"');
      const labelled = /aria-labelledby="([^"]+)"/.exec(markup)?.[1];
      expect(labelled).toBeTypeOf('string');
      expect(markup).toContain(`id="${labelled}" class="dialog-title">Discard changes?`);
    });

    it('draws nothing when a dialog or palette is closed', () => {
      expect(render(design.Dialog, { open: false, title: 'Hidden' })).toBe('');
      expect(render(design.CommandPalette, { open: false, query: '', onQueryChange: () => undefined, items: [], onSelect: () => undefined, onClose: () => undefined })).toBe('');
    });
  });

  describe('forms', () => {
    it('keeps the element the semantics need, and pairs a label with its field', () => {
      expect(render(design.TextArea, { rows: 4, value: 'draft', onChange: () => undefined })).toContain('<textarea');
      expect(render(design.Input, { type: 'file', accept: '.png' })).toContain('type="file"');
      const labelled = render(design.Input, { label: 'Worktree name', name: 'worktree' });
      expect(labelled).toContain('<label class="field">');
      expect(labelled).toContain('<span class="field-label">Worktree name</span>');
      expect(labelled).toContain('name="worktree"');
    });

    it('renders options from data with stable values and keeps a disabled one disabled', () => {
      const markup = render(design.Select, {
        label: 'Model', value: 'b', onChange: () => undefined,
        options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C', disabled: true }],
      });
      expect(markup).toContain('<option value="a">A</option>');
      expect(markup).toContain('<option value="c" disabled="">C</option>');
      expect(markup).toContain('class="input select"');
    });

    it('draws the searchable picker as a closed combobox trigger carrying the bare value', () => {
      const markup = render(design.SearchableSelect, {
        value: 'b', ariaLabel: 'Model for tester', onChange: () => undefined,
        options: [{ value: '', label: 'Unset (built-in)' }, { value: 'a', label: 'a' }, { value: 'b', label: 'b' }],
      });
      expect(markup).toContain('data-ui-component="SearchableSelect"');
      expect(markup).toContain('aria-haspopup="listbox"');
      expect(markup).toContain('aria-expanded="false"');
      expect(markup).toContain('aria-label="Model for tester"');
      expect(markup).toContain('data-value="b"');
      // The bare identifier is the visible text — never a decorated label (REQ-CONFIG-432).
      expect(markup).toContain('>b<');
      expect(markup).not.toContain('searchable-select-panel');
    });

    it('names the full value on the trigger tooltip, so a truncated control still reads whole', () => {
      const long = 'openai-compatible--vllm/qwen3.8-flash-next';
      const markup = render(design.SearchableSelect, {
        value: long, ariaLabel: 'Agent model', onChange: () => undefined,
        options: [{ value: long, label: long }],
      });
      expect(markup).toContain(`title="${long}"`);
      const explicit = render(design.SearchableSelect, {
        value: long, ariaLabel: 'Agent model', title: 'Custom reason', onChange: () => undefined,
        options: [{ value: long, label: long }],
      });
      expect(explicit).toContain('title="Custom reason"');
      const withheld = render(design.SearchableSelect, {
        value: 'm', ariaLabel: 'Agent model', onChange: () => undefined,
        options: [{ value: 'm', label: 'm', unavailableReason: 'switched off' }],
      });
      expect(withheld).toContain('title="switched off"');
    });

    it('a closed label names the closed trigger, and the opened list keeps the row\'s words (PD-CONFIG-020 clause 2)', () => {
      const options = [{ value: '', label: 'Leave as configured (claude-sonnet-5-5)' }, { value: 'claude-sonnet-5-5', label: 'claude-sonnet-5-5' }];
      const closed = render(design.SearchableSelect, { value: '', options, ariaLabel: 'Model for retrospective_model', onChange: () => undefined, closedLabel: 'claude-sonnet-5-5' });
      expect(closed).toContain('<span class="chip-menu__value">claude-sonnet-5-5</span>');
      expect(closed).toContain('title="claude-sonnet-5-5"');
      expect(closed).toContain('data-value=""');
      expect(closed).not.toContain('Leave as configured');
      const opened = render(design.SearchableSelect, { value: '', options, ariaLabel: 'Model for retrospective_model', onChange: () => undefined, closedLabel: 'claude-sonnet-5-5', defaultOpen: true });
      expect(opened).toMatch(/<span class="chip-menu__label"[^>]*>Leave as configured \(claude-sonnet-5-5\)<\/span>/);
      // Without one, the trigger shows the chosen row's words, as before.
      expect(render(design.SearchableSelect, { value: '', options, ariaLabel: 'Model', onChange: () => undefined })).toContain('<span class="chip-menu__value">Leave as configured (claude-sonnet-5-5)</span>');
    });
  });

  describe('SearchableSelect — the searchable model picker (REQ-CONFIG-427..433)', () => {
    it('filters case-insensitively over value and label, keeping the caller order', () => {
      const options = [
        { value: 'small_model', label: 'small_model' },
        { value: 'openai-compatible--vllm/qwen3.8-flash-next', label: 'openai-compatible--vllm/qwen3.8-flash-next' },
        { value: 'openai-compatible--openrouter/anthropic/claude-haiku-latest', label: 'openai-compatible--openrouter/anthropic/claude-haiku-latest' },
      ];
      expect(design.filterSearchableOptions(options, '')).toEqual(options);
      expect(design.filterSearchableOptions(options, '  QWEN  ').map((o) => o.value)).toEqual(['openai-compatible--vllm/qwen3.8-flash-next']);
      // Slot-first order survives filtering (REQ-CONFIG-339).
      expect(design.filterSearchableOptions(options, 'model').map((o) => o.value)).toEqual(['small_model']);
      expect(design.filterSearchableOptions(options, 'openai-compatible').map((o) => o.value)).toEqual([
        'openai-compatible--vllm/qwen3.8-flash-next',
        'openai-compatible--openrouter/anthropic/claude-haiku-latest',
      ]);
      expect(design.filterSearchableOptions(options, 'no-such-model')).toEqual([]);
    });

    it('filters over the hint too, so a tier is found by the model it names (PD-CONFIG-011 revision 2)', () => {
      const options = [
        { value: 'large_model', label: 'Large tier', hint: 'claude-opus-5-6' },
        { value: 'medium_model', label: 'Medium tier', hint: 'claude-sonnet-5-6' },
        { value: 'claude-opus-5-6', label: 'claude-opus-5-6' },
      ];
      expect(design.filterSearchableOptions(options, 'OPUS').map((o) => o.value)).toEqual(['large_model', 'claude-opus-5-6']);
      expect(design.filterSearchableOptions(options, 'sonnet').map((o) => o.value)).toEqual(['medium_model']);
    });

    const grouped = [
      { value: '', label: 'Inherited (Medium tier)' },
      { value: 'large_model', label: 'Large tier', hint: 'claude-opus-5-6', group: 'Tiers' },
      { value: 'medium_model', label: 'Medium tier', hint: 'claude-sonnet-5-6', group: 'Tiers' },
      { value: 'claude-opus-5-6', label: 'claude-opus-5-6', group: 'Specific model' },
      { value: 'gpt-6.3', label: 'gpt-6.3', group: 'Specific model' },
    ];
    const open = (value: string) => render(design.SearchableSelect, { value, options: grouped, ariaLabel: 'Model for tester', onChange: () => undefined, defaultOpen: true });

    it('searchable select draws group headings that are not options', () => {
      const markup = open('medium_model');
      const headings = [...markup.matchAll(/<div class="searchable-select__group" role="presentation"[^>]*>([^<]*)<\/div>/g)].map((m) => m[1]);
      expect(headings).toEqual(['Tiers', 'Specific model']);
      expect(markup.match(/role="option"/g)).toHaveLength(grouped.length);
      // Each heading stands directly before the first option of its group, and the ungrouped first entry before both.
      expect(markup.indexOf('data-value=""')).toBeLessThan(markup.indexOf('>Tiers<'));
      expect(markup.indexOf('>Tiers<')).toBeLessThan(markup.indexOf('data-value="large_model"'));
      expect(markup.indexOf('data-value="medium_model"')).toBeLessThan(markup.indexOf('>Specific model<'));
      expect(markup.indexOf('>Specific model<')).toBeLessThan(markup.indexOf('data-value="claude-opus-5-6"'));
    });

    it('the saved option carries a check', () => {
      const markup = open('medium_model');
      expect(markup.match(/ph-check/g)).toHaveLength(1);
      const row = markup.slice(markup.indexOf('data-value="medium_model"'), markup.indexOf('data-value="claude-opus-5-6"'));
      expect(row).toContain('<span class="chip-menu__check" aria-hidden="true"><i class="ph ph-check"></i></span>');
      // Every row keeps the check's column, so the labels stand on one edge whether or not a row is the current value.
      expect(markup.match(/class="chip-menu__check"/g)).toHaveLength(grouped.length);
    });

    it('the active option carries data-active and a sign class', () => {
      const markup = open('medium_model');
      expect(markup.match(/data-active="true"/g)).toHaveLength(1);
      const first = markup.slice(markup.lastIndexOf('<div', markup.indexOf('data-value=""')), markup.indexOf('>', markup.indexOf('data-value=""')));
      expect(first).toContain('data-active="true"');
      expect(first).toMatch(/class="[^"]*\bis-active\b[^"]*"/);
      // The sign is drawn besides the tint, in a token held at 3:1 on the menu's surface in every theme
      // (contracts/src/theme/static-contrast.ts, "focus on --rt-surface").
      const css = readFileSync(fileURLToPath(new URL('../shell.css', import.meta.url)), 'utf8');
      expect(css).toMatch(/\.searchable-select__option\[data-active\] \{[^}]*box-shadow: inset var\(--rt-focus-ring-width\) 0 0 var\(--rt-focus\)/);
    });

    it('debounces the filter interval at the product filter precedent', () => {
      expect(design.FILTER_DEBOUNCE_MS).toBe(150);
    });

    it('caps the visible rows at the slash popup figure', () => {
      expect(design.SEARCHABLE_SELECT_MAX_ROWS).toBe(8);
      // Eight rows of 24 px (a 16 px line and the item's 4 px above and below) are 192 px: three of the 64 px step. Two
      // showed five rows, and the four tiers of a persona's picker hid every specific model below them.
      const css = readFileSync(fileURLToPath(new URL('../shell.css', import.meta.url)), 'utf8');
      expect(css).toMatch(/\.searchable-select__list \{[^}]*max-height: calc\(var\(--rt-space-16\) \* 3\)/);
    });

    it('the highlight falls back to the first usable row once filtering leaves fewer rows than the one marked', () => {
      const rows = [{ value: 'a', label: 'a' }, { value: 'b', label: 'b' }, { value: 'c', label: 'c' }];
      expect(design.searchableHighlight(rows, 2)).toBe(2);
      // Opened on its third row, then narrowed to one: the one row is marked, so Enter chooses it.
      expect(design.searchableHighlight(rows.slice(0, 1), 2)).toBe(0);
      expect(design.searchableHighlight([{ value: 'x', label: 'x', unavailableReason: 'off' }, ...rows.slice(1, 2)], 2)).toBe(1);
      expect(design.searchableHighlight([{ value: 'x', label: 'x', unavailableReason: 'off' }, ...rows], 0)).toBe(1);
      expect(design.searchableHighlight([], 3)).toBe(0);
      // The arrows move from the row that is marked, not from the index the filter left behind.
      expect(design.searchableStep(rows.slice(0, 2), design.searchableHighlight(rows.slice(0, 2), 2), 1)).toBe(1);
      expect(design.searchableStep([rows[0]!, { value: 'x', label: 'x', unavailableReason: 'off' }, rows[1]!], 0, 1)).toBe(2);
      expect(design.searchableStep(rows, 0, -1)).toBe(2);
      // Enter and the highlight read the same index.
      const source = readFileSync(fileURLToPath(new URL('./searchable-select.tsx', import.meta.url)), 'utf8');
      expect(source).toMatch(/const effectiveActive = searchableHighlight\(filtered, active\);/);
      expect(source).toMatch(/if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); choose\(effectiveActive\); \}/);
    });

    it('anchors an upward panel above its trigger, never over it', () => {
      const source = readFileSync(fileURLToPath(new URL('./searchable-select.tsx', import.meta.url)), 'utf8');
      expect(source).toMatch(/panelPlacement\(\s*\{ left: r\.left, top: r\.top, bottom: r\.bottom, width: r\.width \}/);
    });

    it('names its value with its label where asked, for a trigger that cuts the value short', () => {
      const long = 'openai-compatible--openrouter-personal/qwen/qwen4-coder-480b-instruct';
      const markup = render(design.SearchableSelect, { value: long, options: [{ value: long, label: long }], ariaLabel: 'Model for small_model', onChange: () => undefined, nameWithValue: true });
      const id = /<button[^>]*\bid="([^"]+)"/.exec(markup)?.[1] ?? '';
      expect(id).not.toBe('');
      expect(markup).toContain(`aria-labelledby="${id} ${id}-value"`);
      expect(markup).toContain(`<span class="chip-menu__value" id="${id}-value">${long}</span>`);
      // The label the proofs find the control by stays, and the whole identifier is the tooltip.
      expect(markup).toContain('aria-label="Model for small_model"');
      expect(markup).toContain(`title="${long}"`);
      expect(render(design.SearchableSelect, { value: long, options: [{ value: long, label: long }], ariaLabel: 'Model', onChange: () => undefined })).not.toContain('aria-labelledby');
    });

    it('suffixes an unavailable row in words, overridable per vocabulary', () => {
      const unavailable = render(design.SearchableSelect, {
        value: 'm', ariaLabel: 'Agent model', onChange: () => undefined,
        options: [{ value: 'm', label: 'm', unavailableReason: 'switched off' }],
      });
      // Closed trigger shows the suffixed text — the bare id never round-trips decorated (REQ-CONFIG-432).
      expect(unavailable).toContain('m — unavailable');
      const withheld = render(design.SearchableSelect, {
        value: 'm', ariaLabel: 'Agent model', onChange: () => undefined,
        options: [{ value: 'm', label: 'm', unavailableReason: 'quota', suffix: 'withheld: quota' }],
      });
      expect(withheld).toContain('m — withheld: quota');
    });

    /*
     * The repair of the-composers-next-run-chip-cannot-choose-the-excluded-key-it-already-shows (REQ-MONITOR-194): a row the
     * caller marks `rechoosable` fires its choice even when it is the current value; every other row keeps the native select's
     * same-value suppression, so no other selector changes. `choose` decides by `choiceFires` alone.
     */
    it('fires a choice of the current value only for a row marked rechoosable, and never for an unavailable row (REQ-MONITOR-194)', () => {
      expect(design.choiceFires({ value: 'beta', label: 'beta' }, 'alpha')).toBe(true);
      expect(design.choiceFires({ value: 'alpha', label: 'alpha' }, 'alpha')).toBe(false);
      expect(design.choiceFires({ value: 'alpha', label: 'alpha', hint: 'provider reported insufficient quota in this session', rechoosable: true }, 'alpha')).toBe(true);
      expect(design.choiceFires({ value: 'alpha', label: 'alpha', rechoosable: true }, 'beta')).toBe(true);
      expect(design.choiceFires({ value: 'delta', label: 'delta', unavailableReason: 'region', rechoosable: true }, 'delta')).toBe(false);
      expect(design.choiceFires({ value: 'delta', label: 'delta', unavailableReason: 'region' }, 'alpha')).toBe(false);
      // The source: `choose` fires through `choiceFires`, not a same-value comparison of its own.
      const source = readFileSync(fileURLToPath(new URL('./searchable-select.tsx', import.meta.url)), 'utf8');
      expect(source).toMatch(/if \(choiceFires\(option, value\)\) onChange\(option\.value\);/);
      expect(source).not.toMatch(/if \(option\.value !== value\) onChange/);
    });
  });

  describe('Checkbox — OQ-57, drawn from parts the language declares', () => {
    it('keeps the native input and puts its label beside it, on one row', () => {
      const markup = render(design.Checkbox, { label: 'Run in an isolated Git worktree', checked: true, readOnly: true, 'data-testid': 'start-session-isolation' });
      expect(markup).toContain('type="checkbox"');
      expect(markup).toContain('checked=""');
      expect(markup).toContain('data-testid="start-session-isolation"');
      expect(markup).toContain('class="check"');
      expect(markup.indexOf('check__input')).toBeLessThan(markup.indexOf('check__label'));
      expect(markup).toContain('Run in an isolated Git worktree');
    });

    it('draws no label where the row already names it, and says so in the class', () => {
      const markup = render(design.Checkbox, { 'aria-label': 'Select session alpha for trajectory export' });
      expect(markup).toContain('check--bare');
      expect(markup).not.toContain('check__label');
      expect(markup).toContain('aria-label="Select session alpha for trajectory export"');
    });

    it('carries a disabled state onto the control itself, never onto a drawn stand-in', () => {
      expect(render(design.Checkbox, { label: 'Locked', disabled: true })).toContain('disabled=""');
    });
  });

  describe('patterns', () => {
    it('keeps a card’s own product class and adds its kicker and footer', () => {
      const markup = render(design.Card, { className: 'card settings__fatal', title: 'Unresolved', footer: 'Workspace file' }, 'Body');
      expect(markup).toContain('class="card settings__fatal"');
      expect(markup).toContain('<div class="card-kicker">Unresolved</div>');
      expect(markup).toContain('<div class="card-meta">Workspace file</div>');
    });

    it('offers a bounded confirmation, cancel first and focused', () => {
      const markup = render(design.ConfirmDialog, {
        title: 'Delete session?', danger: true, confirmLabel: 'Delete', onConfirm: () => undefined, onCancel: () => undefined,
      }, 'The transcript is removed.');
      expect(markup.indexOf('btn-secondary')).toBeLessThan(markup.indexOf('btn-danger'));
      expect(markup).toContain('autofocus=""');
      expect(markup).toContain('Delete');
    });

    it('keys a log line by its own time and position', () => {
      const markup = render(design.LogPanel, { lines: [{ time: '12:00:01', level: 'warn', text: 'Retrying' }] });
      expect(markup).toContain('class="log-level log-level-warn"');
      expect(markup).toContain('Retrying');
    });

    it('draws its own body when the shorthand is not used', () => {
      expect(render(design.EmptyState, {}, 'Own body')).toContain('Own body');
      expect(render(design.PageHeader, {}, 'Own header')).toContain('Own header');
      expect(render(design.LogPanel, {}, 'Own lines')).toContain('Own lines');
    });

    it('takes the shorthand when it is given, and titles win over a body', () => {
      const markup = render(design.EmptyState, { title: 'No sessions yet', hint: 'Start one from the composer.' }, 'ignored');
      expect(markup).toContain('class="empty-state-title">No sessions yet<');
      expect(markup).toContain('Start one from the composer.');
      expect(markup).not.toContain('ignored');
      expect(markup).not.toContain('empty-state-action');
    });

    it('stands its action in the adopted slot below the hint, and draws no slot without one (the Overview audit of 2026-11-02, item 12)', () => {
      const markup = render(design.EmptyState, { title: 'No sessions yet', hint: 'Start one from the composer.', action: 'Open Workspace' });
      expect(markup).toContain('Start one from the composer.</div><div class="empty-state-action">Open Workspace</div>');
    });
  });

  describe('layout contracts', () => {
    it('serializes layout relationships for the rendered audit', () => {
      const attributes = design.layoutContractAttributes({
        id: 'header-actions',
        relations: [{ kind: 'align-x', target: 'content', edge: 'right' }, { kind: 'hit-test' }],
      });
      expect(attributes['data-ui']).toBe('header-actions');
      expect(JSON.parse(attributes['data-ui-contract'] ?? '[]')).toEqual([
        { kind: 'align-x', target: 'content', edge: 'right' },
        { kind: 'hit-test' },
      ]);
    });

    it('publishes nothing when a component has no contract', () => {
      expect(design.layoutContractAttributes(undefined)).toEqual({});
      expect(render(design.Button, {}, 'Plain')).not.toContain('data-ui-contract');
    });

    it('puts the contract on the component root, where the probe reads it', () => {
      const markup = render(design.Table, { ui: { id: 'agents', relations: [{ kind: 'viewport-scroll', axis: 'x', expected: false }] } });
      expect(markup).toContain('data-ui="agents"');
      expect(markup).toContain('viewport-scroll');
    });
  });

  describe('the two class helpers', () => {
    it('drops empty values and keeps the first of each token', () => {
      expect(classes('btn', false, undefined, null, '', 'btn-primary')).toBe('btn btn-primary');
      expect(classes('btn btn-primary', 'btn')).toBe('btn btn-primary');
      expect(classes('  spaced   out  ')).toBe('spaced out');
    });

    it('lets a caller’s class replace the foundation outright', () => {
      expect(componentClass(undefined, 'card')).toBe('card');
      expect(componentClass('   ', 'card')).toBe('card');
      expect(componentClass('card settings__fatal', 'card')).toBe('card settings__fatal');
    });
  });
});
