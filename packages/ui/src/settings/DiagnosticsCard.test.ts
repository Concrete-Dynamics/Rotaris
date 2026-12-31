import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DiagnosticsCardState } from '@rotaris/contracts';
import { AboutSettings } from './About.js';
import {
  DIAGNOSTICS_LOG_EXCLUDES,
  DIAGNOSTICS_LOG_INCLUDES,
  DIAGNOSTICS_LOG_SCOPE,
  DIAGNOSTICS_TAKES_EFFECT,
  DiagnosticsCard,
  captureSentence,
  fallbackSentence,
} from './DiagnosticsCard.js';

/**
 * REQ-SHELL-163 (narrowed by PD-SHELL-020, extended by PD-STARTUP-011): the About page's diagnostics region — named,
 * keyboard-reachable controls; the segmented level control offers exactly Off, Light and Deep and shows Off where nothing
 * is stored; the folder in force as selectable text paired with Choose folder; Capture diagnostics for immediate snapshot
 * capture; Open run directory enabled while this window has an active or on-demand run directory; and the words saying a
 * change reaches windows opened afterwards.
 */
const ok = async () => ({ ok: true as const });
const draw = (state: DiagnosticsCardState | null, withCapture = true) => renderToStaticMarkup(createElement(DiagnosticsCard, {
  state,
  onLevel: ok,
  onChooseFolder: ok,
  ...(withCapture ? { onCapture: ok } : {}),
  onOpenRunDirectory: ok,
}));
const OFF: DiagnosticsCardState = { level: 'off', folder: 'C:\\ws\\.rotaris\\diagnostics\\rotaris', folderChosen: false, capture: { state: 'off' } };
const decoded = (html: string) => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

describe('REQ-SHELL-163 / PD-SHELL-020: the diagnostics region', () => {
  it('names the segmented level control "Diagnostics capture" and offers exactly Off, Light and Deep', () => {
    const html = draw(OFF);
    const seg = /<div[^>]*role="group"[^>]*aria-label="Diagnostics capture"[^>]*data-testid="diagnostics-level"[^>]*>([\s\S]*?)<\/div>/.exec(html);
    expect(seg).not.toBeNull();
    const labels = [...(seg?.[1] ?? '').matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(labels).toEqual(['Off', 'Light', 'Deep']);
  });

  it('shows Off as active when nothing is stored, and before main has answered', () => {
    for (const html of [draw(OFF), draw(null)]) {
      expect(html).toMatch(/<button[^>]*class="[^"]*seg-opt[^"]*is-active[^"]*"[^>]*aria-pressed="true"[^>]*>Off<\/button>/);
    }
    const light = draw({ ...OFF, level: 'light' });
    expect(light).toMatch(/<button[^>]*class="[^"]*seg-opt[^"]*is-active[^"]*"[^>]*aria-pressed="true"[^>]*>Light<\/button>/);
  });

  it('shows the folder in force as selectable text in a control named "Diagnostics output folder" paired with Choose folder', () => {
    const html = draw(OFF);
    const field = /<input[^>]*aria-label="Diagnostics output folder"[^>]*>/.exec(html)?.[0] ?? '';
    expect(field).toContain('readOnly=""');
    expect(field).toContain(`value="${OFF.folder}"`);
    expect(field).not.toContain('tabindex="-1"');
    expect(html).toMatch(/<button[^>]*data-testid="diagnostics-choose-folder"[^>]*>Choose folder<\/button>/);
  });

  it('offers Capture diagnostics as a primary button when onCapture is wired, enabled even while continuous capture is off', () => {
    const btn = (html: string) => /<button[^>]*data-testid="diagnostics-capture-now"[^>]*>([^<]*)<\/button>/.exec(html);
    const ready = btn(draw(OFF));
    expect(ready?.[0]).toContain('btn-primary');
    expect(ready?.[0]).not.toContain('disabled');
    expect(ready?.[1]).toBe('Capture diagnostics');
    expect(btn(draw(null))?.[0]).toContain('disabled=""');
    expect(btn(draw(OFF, false))).toBeNull();
  });

  it('enables Open run directory when this window has an active capture or an on-demand snapshot', () => {
    const button = (html: string) => /<button[^>]*data-testid="diagnostics-open-run"[^>]*>/.exec(html)?.[0] ?? '';
    expect(button(draw(OFF))).toContain('disabled=""');
    expect(button(draw({ ...OFF, level: 'light', capture: { state: 'inactive', level: 'light', reason: 'unwritable' } }))).toContain('disabled=""');
    const active = draw({ ...OFF, level: 'light', capture: { state: 'active', level: 'light', runDirectory: 'C:\\out\\20261103T101112Z-42' } });
    expect(button(active)).not.toContain('disabled');
    expect(button(active)).toContain('aria-label="Open this window&#x27;s diagnostics run directory"');
    const onDemand = draw({
      ...OFF,
      lastCapture: {
        runDirectory: 'C:\\out\\20261211T140200Z-42',
        snapshotFile: 'snapshots/0001-manual-capture.json',
        capturedAt: '2026-12-11T14:02:00.000Z',
      },
    });
    expect(button(onDemand)).not.toContain('disabled');
  });

  it('says in words that a change reaches windows opened afterwards, not the capture running here', () => {
    expect(decoded(draw(OFF))).toContain(DIAGNOSTICS_TAKES_EFFECT());
    expect(DIAGNOSTICS_TAKES_EFFECT()).toMatch(/windows opened from now on/);
  });

  it('says what this window\'s capture is doing, an inactive one with its reason, and an on-demand snapshot path', () => {
    expect(captureSentence({ ...OFF, capture: { state: 'active', level: 'deep', runDirectory: 'D:\\r' } })).toBe('This window captures at deep into D:\\r.');
    expect(captureSentence({ ...OFF, capture: { state: 'inactive', level: 'light', reason: 'the folder is read-only.' } })).toContain('the folder is read-only.');
    expect(captureSentence({
      ...OFF,
      lastCapture: {
        runDirectory: 'D:\\snap',
        snapshotFile: 'snapshots/0001-manual-capture.json',
        capturedAt: '2026-12-11T14:02:00.000Z',
      },
    })).toBe('Captured a diagnostics snapshot into D:\\snap.');
    const activeWithSnap = draw({
      ...OFF,
      level: 'light',
      capture: { state: 'active', level: 'light', runDirectory: 'D:\\r' },
      lastCapture: {
        runDirectory: 'D:\\r',
        snapshotFile: 'snapshots/0001-manual-capture.json',
        capturedAt: '2026-12-11T14:02:00.000Z',
      },
    });
    expect(activeWithSnap).toContain('data-testid="diagnostics-last-snapshot"');
    expect(activeWithSnap).toContain('snapshots/0001-manual-capture.json');
  });

  it('says in words what a run directory holds, at every level (PD-STARTUP-011)', () => {
    for (const level of ['off', 'light', 'deep'] as const) {
      const html = decoded(draw({ ...OFF, level }));
      expect(html).toContain(DIAGNOSTICS_LOG_SCOPE());
      expect(html).toContain(DIAGNOSTICS_LOG_INCLUDES());
      expect(html).toContain(DIAGNOSTICS_LOG_EXCLUDES());
    }
    expect(DIAGNOSTICS_LOG_SCOPE()).toMatch(/this application's log for every open window/);
    expect(DIAGNOSTICS_LOG_INCLUDES()).toMatch(/folder paths and error messages/);
    expect(DIAGNOSTICS_LOG_EXCLUDES()).toMatch(/no conversation, model output or file contents/);
  });

  it('shows the per-user default as the folder in force for a window with no workspace (PD-STARTUP-011)', () => {
    const perUser = '/home/u/.local/share/rotaris/diagnostics/rotaris';
    const html = decoded(draw({ ...OFF, level: 'light', folder: perUser, folderChosen: false }));
    expect(/<input[^>]*aria-label="Diagnostics output folder"[^>]*>/.exec(html)?.[0]).toContain(`value="${perUser}"`);
    expect(html).toMatch(/Output folder \(the default\)/);
    expect(html).not.toMatch(/No folder/);
  });

  it('says in words that the workspace\'s own folder could not be written, and names the cause, where the per-user folder was taken (PD-STARTUP-011 revision 2)', () => {
    const perUser = 'C:\\Users\\u\\AppData\\Roaming\\Rotaris\\diagnostics\\rotaris';
    const fallback = { from: 'C:\\notes.txt\\.rotaris\\diagnostics\\rotaris', cause: 'C:\\notes.txt is not an existing folder' };
    const state: DiagnosticsCardState = { ...OFF, level: 'light', folder: perUser, fallback, capture: { state: 'active', level: 'light', runDirectory: `${perUser}\\20261104T101112Z-42` } };
    const sentence = fallbackSentence(state);
    expect(sentence).toMatch(/workspace's own folder could not be written/);
    expect(sentence).toContain(fallback.cause);
    expect(sentence).toContain('per-user folder');
    const html = decoded(draw(state));
    expect(html).toContain(`data-testid="diagnostics-fallback">${sentence}</p>`);
    expect(/<input[^>]*aria-label="Diagnostics output folder"[^>]*>/.exec(html)?.[0]).toContain(`value="${perUser}"`);
  });

  it('never says the diagnostics go to the per-user folder where that folder could not be created either and the capture is inactive (PD-STARTUP-011 revision 2)', () => {
    const perUser = 'C:\\blocked\\diagnostics\\rotaris';
    const fallback = { from: 'C:\\notes.txt\\.rotaris\\diagnostics\\rotaris', cause: 'C:\\notes.txt is not an existing folder' };
    const reason = `Diagnostics could not create a run directory in ${perUser}: ENOTDIR, after the workspace's own folder ${fallback.from} could not be written (${fallback.cause}). This window opened without them.`;
    const state: DiagnosticsCardState = { ...OFF, level: 'light', folder: perUser, fallback, capture: { state: 'inactive', level: 'light', reason } };
    const sentence = fallbackSentence(state);
    expect(sentence).toMatch(/workspace's own folder could not be written/);
    expect(sentence).toContain(fallback.cause);
    expect(sentence).toContain('tried the per-user folder');
    expect(sentence).not.toMatch(/diagnostics go to/);
    const html = decoded(draw(state));
    expect(html).toContain(`data-testid="diagnostics-fallback">${sentence}</p>`);
    expect(html).toContain(`data-testid="diagnostics-capture">${captureSentence(state)}</p>`);
    expect(captureSentence(state)).toContain(perUser);
  });

  it('says nothing of a fallback where the window took its workspace\'s own folder', () => {
    expect(fallbackSentence(OFF)).toBe('');
    expect(fallbackSentence(null)).toBe('');
    expect(draw(OFF)).not.toContain('data-testid="diagnostics-fallback"');
  });

  it('is drawn on the About page when the root offers it, and not otherwise', () => {
    const about = (diagnostics: boolean) => renderToStaticMarkup(createElement(AboutSettings, {
      info: null, onOpenExternal: ok, onOpenThirdPartyLicenses: ok,
      ...(diagnostics ? { diagnostics: { state: OFF, onLevel: ok, onChooseFolder: ok, onCapture: ok, onOpenRunDirectory: ok } } : {}),
    }));
    expect(about(true)).toContain('data-testid="diagnostics-card"');
    expect(about(false)).not.toContain('data-testid="diagnostics-card"');
  });
});
