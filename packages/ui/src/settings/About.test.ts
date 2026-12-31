import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { UpdateAboutState } from '@rotaris/contracts';
import {
  AboutSettings,
  DEFAULT_UPDATE_CHANNEL,
  LEGAL_DOCUMENTS,
  NETWORK_DISCLOSURE,
  NO_THIRD_PARTY_BUNDLE,
  formatCheckedAt,
  updateStatusDisplay,
  type AboutUpdatesProps,
} from './About.js';

/**
 * REQ-SHELL-142's caption, inside `pnpm check`: the built-app measurement (settings-proof's computed-size assertion) is the
 * evidence; this pins the two facts it rests on, so the regression that set the caption in the browser's default size —
 * a bare `text-secondary`, which sets a colour and no size — fails a unit test and not only a proof.
 */
const css = readFileSync(new URL('../shell.css', import.meta.url), 'utf8');
const fontSizeOf = (selector: string): string | undefined => {
  const rule = new RegExp(`^${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'm').exec(css);
  return rule?.[1] !== undefined ? /font-size:\s*(var\(--[a-z0-9-]+)/.exec(rule[1])?.[1] : undefined;
};
const ok = async () => ({ ok: true as const });
const draw = (
  thirdPartyLicenses: boolean,
  info: 'present' | 'absent' | 'standalone' = 'present',
  updates?: AboutUpdatesProps,
) => renderToStaticMarkup(createElement(AboutSettings, {
  info: info === 'absent'
    ? null
    : { version: '0.1.0', build: '4e2797bb', standalone: info === 'standalone', thirdPartyLicenses },
  onOpenExternal: ok,
  onOpenThirdPartyLicenses: ok,
  ...(updates === undefined ? {} : { updates }),
}));
// The server renderer escapes an apostrophe; the text the reader sees is the decoded one.
const decoded = (html: string): string => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

const makeUpdates = (patch: Partial<UpdateAboutState> = {}): AboutUpdatesProps => ({
  state: {
    channel: DEFAULT_UPDATE_CHANNEL(),
    policy: 'activation',
    latestVersion: '0.1.0rc14',
    checkedAt: '2026-12-11T14:02:00.000Z',
    status: 'up-to-date',
    version: null,
    measured: null,
    inPlace: false,
    canRetry: false,
    canOpenReleasePage: false,
    ...patch,
  },
  onRestart: ok,
  onInstall: ok,
  onCancel: ok,
  onOpenReleasePage: ok,
});

describe('the About licensing caption (REQ-SHELL-142)', () => {
  it('states that the build carries no third-party bundle, in the caption class and not a bare colour class', () => {
    const html = draw(false);
    const caption = /<p class="([^"]*)" data-testid="licenses-caption">([^<]*)<\/p>/.exec(html);
    expect(caption?.[2]).toBe(NO_THIRD_PARTY_BUNDLE());
    expect(caption?.[1]).toBe('about__caption');
  });

  it('is set at the licence line\'s own type token, `.about__value`\'s, named and never a literal size', () => {
    expect(fontSizeOf('.about__caption')).toBe('var(--rt-text-sm');
    expect(fontSizeOf('.about__caption')).toBe(fontSizeOf('.about__value'));
  });

  it('is absent when the build carries the bundle', () => {
    expect(draw(true)).not.toContain('data-testid="licenses-caption"');
  });
});

/**
 * PD-SHELL-020 (R-147): Settings › About as a twelve-column raster of ruled regions — Product, Updates, Legal documents,
 * Licensing, Diagnostics and Network activity — with local-only rendering (REQ-SHELL-139) and all REQ-SHELL-140..142 facts.
 */
describe('the About raster layout and Updates region (PD-SHELL-020)', () => {
  it('renders the ruled raster regions, all five Product facts and all five Legal links in REQ-SHELL-141 order', () => {
    const html = decoded(draw(true, 'standalone'));
    expect(html).toContain('class="about-grid"');
    for (const testid of ['about-product', 'about-updates', 'about-legal', 'about-licensing', 'network-disclosure']) {
      expect(html).toContain(`data-testid="${testid}"`);
    }
    const factNames = [...html.matchAll(/data-testid="about-row" data-name="([^"]+)"/g)].map((m) => m[1]);
    expect(factNames).toEqual(['Version', 'Installation', 'Build', 'Publisher', 'Security contact']);
    const legalLabels = [...html.matchAll(/data-testid="legal-link"[^>]*>(?:<i[^>]*><\/i>)?([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(legalLabels).toEqual(LEGAL_DOCUMENTS.map((d) => d.name));
  });

  it('shows the ready state with Restart now when an update is ready to restart', () => {
    const html = decoded(draw(true, 'standalone', makeUpdates({ status: 'ready', version: '0.1.0rc14', inPlace: true })));
    expect(html).toContain('data-testid="about-update-version">v0.1.0rc14<');
    expect(html).toContain('data-testid="about-update-channel">' + DEFAULT_UPDATE_CHANNEL() + '<');
    expect(html).toContain('data-testid="about-update-policy">On each window activation<');
    expect(html).toContain('data-status="ready"');
    expect(html).toContain('Ready to restart');
    expect(html).toContain('data-testid="about-update-restart"');
    expect(html).toContain('>Restart now<');
  });

  it('shows the matching action for downloading, available, link-available, failed and up-to-date states', () => {
    const downloading = draw(true, 'standalone', makeUpdates({ status: 'downloading', version: '0.2.0', measured: '12 MB / 48 MB' }));
    expect(downloading).toContain('Downloading (12 MB / 48 MB)');
    expect(downloading).toContain('is-pulsing');
    expect(downloading).toContain('data-testid="about-update-cancel"');

    const available = draw(true, 'standalone', makeUpdates({ status: 'available', version: '0.2.0' }));
    expect(available).toContain('data-testid="about-update-install"');
    expect(available).toContain('>Update now<');

    const link = draw(true, 'standalone', makeUpdates({ status: 'link-available', version: '0.2.0', canOpenReleasePage: true }));
    expect(link).toContain('data-testid="about-update-release-page"');
    expect(link).toContain('Open release page');

    const failedRetryable = draw(true, 'standalone', makeUpdates({ status: 'failed', canRetry: true }));
    expect(failedRetryable).toContain('data-testid="about-update-install"');
    expect(failedRetryable).toContain('>Try again<');

    const failedTerminal = draw(true, 'standalone', makeUpdates({ status: 'failed', canRetry: false }));
    expect(failedTerminal).not.toContain('data-testid="about-update-install"');

    const upToDate = draw(true, 'standalone', makeUpdates({ status: 'up-to-date' }));
    expect(upToDate).toContain('Up to date');
    expect(upToDate).not.toContain('data-testid="about-update-restart"');
    expect(upToDate).not.toContain('data-testid="about-update-install"');
  });

  it('falls back to static local defaults when main has not answered yet', () => {
    const pkgHtml = draw(false, 'present');
    expect(pkgHtml).toContain('Not checked in this build');
    expect(pkgHtml).toContain('Standalone builds only');

    const standaloneHtml = draw(false, 'standalone');
    expect(standaloneHtml).toContain('On each window activation');
    expect(standaloneHtml).toContain('Waiting for check');
  });

  it('formats checked timestamps for same day, earlier days and absent/invalid values', () => {
    const now = new Date(2026, 11, 11, 15, 0, 0);
    const sameDay = new Date(2026, 11, 11, 9, 5, 0).toISOString();
    const earlier = new Date(2026, 11, 10, 22, 15, 0).toISOString();
    expect(formatCheckedAt(null, now)).toBe('—');
    expect(formatCheckedAt(undefined, now)).toBe('—');
    expect(formatCheckedAt('not-a-date', now)).toBe('—');
    expect(formatCheckedAt(sameDay, now)).toBe('Today 09:05');
    expect(formatCheckedAt(earlier, now)).toBe('2026-12-10 22:15');
  });

  it('keeps StatusDot within the single lifecycle family across all update statuses', () => {
    const lifecycle = new Set(['run', 'wait', 'done', 'fail', 'idle']);
    const statuses: readonly UpdateAboutState['status'][] = [
      'ready', 'downloading', 'available', 'link-available', 'handed-off', 'failed', 'up-to-date', 'unchecked', 'not-updatable',
    ];
    for (const status of statuses) {
      const display = updateStatusDisplay({ ...makeUpdates().state!, status });
      expect(lifecycle.has(display.dot)).toBe(true);
      expect(display.label.length).toBeGreaterThan(0);
    }
  });
});

/**
 * REQ-STARTUP-160: the application itself discloses its network activity on About & Legal — static text, drawn from the
 * bundle alone, never behind a modal, an interstitial, a checkbox or a hover, and naming no host. The built app's reading at
 * REQ-SHELL-022's minimum window size is `settings-proof`'s (`docs/archive/defects/the-about-page-carries-no-network-activity-disclosure.md`).
 */
describe('the network-activity disclosure on About & Legal (REQ-STARTUP-160)', () => {
  const section = (html: string): string => /<section[^>]*data-testid="network-disclosure"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[0] ?? '';
  const statements = Object.values(NETWORK_DISCLOSURE);

  it('is a labelled section of the surface carrying the four statements as plain paragraphs (REQ-STARTUP-160\'s three, REQ-STARTUP-180\'s one)', () => {
    const html = section(draw(false));
    expect(html).not.toBe('');
    expect(html).toMatch(/aria-labelledby="about-network-heading"/);
    expect(html).toMatch(/<h2 class="about__sect-h" id="about-network-heading">(?:<i[^>]*><\/i>)?Network activity<\/h2>/);
    const paragraphs = [...html.matchAll(/<p class="about__value" data-testid="network-disclosure-statement">([^<]*)<\/p>/g)].map((m) => decoded(m[1] ?? ''));
    expect(paragraphs).toEqual(statements);
  });

  it('reads from the bundle alone: drawn before main has answered with any fact about the build', () => {
    expect(decoded(section(draw(false, 'absent')))).toContain(NETWORK_DISCLOSURE.updates);
  });

  it('needs nothing dismissed, accepted or hovered: no dialog, details, checkbox, button or tooltip inside it', () => {
    const html = section(draw(true));
    expect(html).not.toBe('');
    expect(html).not.toMatch(/<(dialog|details|summary|input|button)\b|role="dialog"|\btitle="|\b(?<!aria-)hidden(?:\b|=)/);
  });

  it('states the setup clause as PD-STARTUP-006 has it: a tool\'s first use, the package registry that serves it, only what the machine lacks', () => {
    const s = NETWORK_DISCLOSURE.setup;
    for (const part of ['first time a tool is needed', 'may', 'package registr', 'does not already have it']) expect(s).toContain(part);
    // PD-STARTUP-006 (OQ-261): this build carries neither machine setup (REQ-STARTUP-060 onward) nor REQ-STARTUP-064's cache
    // warm-up, so the statement names neither moment nor the tool-archive hosts. A build that carries machine setup or the
    // warm-up restores the matching words, and flips these assertions, in the same commit.
    for (const absent of ['first launch', 'warming caches', 'tool archives']) expect(s).not.toContain(absent);
  });

  it('states the update check: a supported standalone build, each window activation, not able to be turned off (REQ-STARTUP-105/111/114)', () => {
    const s = NETWORK_DISCLOSURE.updates;
    for (const part of ['supported standalone build', 'release endpoint', 'newer release', 'each time one of its windows is activated', 'cannot be turned off']) expect(s).toContain(part);
  });

  it('states the background download as REQ-STARTUP-180 has it, with UD-1\'s metered skip (PD-STARTUP-008)', () => {
    const s = NETWORK_DISCLOSURE.download;
    for (const part of ['newer release', 'supported standalone build', 'downloads it in the background', 'the host that serves', 'installs it the next time Rotaris starts', 'when you restart it', 'metered', 'Update now']) expect(s).toContain(part);
  });

  it('states what the requests can expose and what they never carry', () => {
    const s = NETWORK_DISCLOSURE.exposure;
    for (const part of ['IP address', 'never carry', 'project files', 'prompt text', 'provider credentials']) expect(s).toContain(part);
  });

  it('names no host, endpoint or address of any kind anywhere in the section', () => {
    const plain = decoded(section(draw(false))).replace(/<[^>]+>/g, ' ');
    for (const text of [...statements, plain]) {
      expect(text).not.toMatch(/:\/\/|\bwww\.|\.(com|org|io|net|ai|dev)\b|github|npmjs|pypi|api\./i);
    }
  });
});
