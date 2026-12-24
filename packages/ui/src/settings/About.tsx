import { t } from '@rotaris/i18n';
import { Msg } from '../i18n.js';
import { useState } from 'react';
import type { UpdateAboutState } from '@rotaris/contracts';
import { Hint, SettingsTitle } from './page.js';
import { Button as DesignButton, StatusDot, layoutContractAttributes, type StatusDotState, type UiLayoutContract } from '../design-system/index.js';
import { DiagnosticsCard, type DiagnosticsCardProps } from './DiagnosticsCard.js';

/**
 * The About page (REQ-CONFIG-398, REQ-SHELL-138..143, PD-SHELL-020). It renders from **local data alone** — no network
 * request is made to draw it (REQ-SHELL-139) — and it opens with no workspace, no provider and no authentication present,
 * which is why the palette's shortcut-less "About & Legal" entry can reach it at any time (REQ-SHELL-138, REQ-SHELL-049).
 *
 * Six ruled regions laid on a twelve-column raster field without card boxes (PD-SHELL-020; docs/design/README/08 R3/R4):
 *  - Product (span 7): Version, Installation, Build, Publisher, Security contact (REQ-SHELL-140);
 *  - Updates (span 5): Version in channel, Channel, Check policy, Last checked, status dot + words, and the applicable
 *    update action such as `Restart now` (PD-SHELL-020, PD-SHELL-018, REQ-STARTUP-111/114/121);
 *  - Legal documents (span 7): the five document links in REQ-SHELL-141's order opening in the system browser;
 *  - Licensing (span 5): Product license, the selectable license statement, component licenses note, `Open third-party
 *    licenses` and REQ-SHELL-142's absent-bundle caption;
 *  - Diagnostics (span 5): segmented Off/Light/Deep capture level, selectable output folder, `Capture diagnostics`,
 *    `Choose folder`, `Open run directory` (REQ-SHELL-163, PD-STARTUP-011, PD-SHELL-020);
 *  - Network activity (span 7): scannable ruled summary rows plus REQ-STARTUP-160 / PD-STARTUP-006 / REQ-STARTUP-180's
 *    four static disclosure paragraphs, readable in place with zero hosts named.
 */

/** REQ-SHELL-140: fixed values, stated by the requirement rather than configured. */
export const PUBLISHER = () => t('settings.about.concreteDynamicsUGHaftungsbeschrNkt');
export const SECURITY_CONTACT = 'security@concrete-dynamics.com';
export const PRODUCT_LICENCE = 'GPL-3.0-only';
/** PD-SHELL-020: fixed read-only display of the product's public GitHub release feed (REQ-STARTUP-105, REQ-STARTUP-111). */
export const DEFAULT_UPDATE_CHANNEL = () => t('settings.about.gitHubReleasesConcreteDynamicsRotaris');
/** REQ-SHELL-141: the five documents, in order, under one base. */
export const LEGAL_BASE = 'https://rotaris.ai';
export const LEGAL_DOCUMENTS: readonly { readonly name: string; readonly path: string }[] = [
  { get name() { return t('settings.about.privacyPolicy'); }, path: '/privacy' },
  { name: 'EULA', path: '/eula' },
  { name: 'Terms / AGB', path: '/terms' },
  { get name() { return t('settings.about.acceptableUsePolicy'); }, path: '/acceptable-use' },
  { name: 'Withdrawal / Widerrufsbelehrung', path: '/widerruf' },
];
/**
 * REQ-STARTUP-160: the application's own statement of what it puts on the network, the three things the requirement has it
 * say, in the implementation's words. Static text in the bundle, so it reads with every outbound request blocked; it names
 * no host, endpoint or request the startup document does not require. The setup statement follows PD-STARTUP-006 (OQ-261,
 * ruled 2026-10-13 under R-072): it names the moments this build carries — a tool's first use — and names first-launch
 * machine setup, cache warm-up and the tool-archive hosts only in a build that carries REQ-STARTUP-060 onward or
 * REQ-STARTUP-064's warm-up; the change that builds either restores the matching words. Until 2026-10-14 it named all three
 * moments and the archive hosts, which this build never contacts.
 */
export const NETWORK_DISCLOSURE = {
  /**
   * PD-STARTUP-006 over REQ-STARTUP-160's first statement: a tool server's pinned package fetched by its package runner when
   * that server first starts (PD-STARTUP-005), and a language's server provisioned by the bundled code-intelligence runtime
   * at that language's first use (REQ-STARTUP-159, REQ-STARTUP-058's second list). No host is named.
   */
  get setup() { return t('settings.about.theFirstTimeAToolIs'); },
  /** REQ-STARTUP-105, REQ-STARTUP-111, REQ-STARTUP-114. */
  get updates() { return t('settings.about.aSupportedStandaloneBuildAsksThe'); },
  /**
   * REQ-STARTUP-180 (PD-STARTUP-008; R-117): the background download, and UD-1's metered skip. No host is named
   * (REQ-STARTUP-160).
   */
  get download() { return t('settings.about.whenThatEndpointNamesANewer'); },
  /** REQ-STARTUP-160's third statement. */
  get exposure() { return t('settings.about.likeAnyConnectionTheseRequestsCan'); },
} as const;

/** REQ-SHELL-142: the caption when no notices file is bundled with the build. */
export const NO_THIRD_PARTY_BUNDLE = () => t('settings.about.thisBuildDoesNotCarryA');

/** PD-SHELL-020: containment contract evaluated by `pnpm ui-audit`. */
const ABOUT_GRID_LAYOUT: UiLayoutContract = {
  id: 'about-grid',
  relations: [{ kind: 'containment', target: 'settings-body' }],
};

export interface AboutInfo {
  readonly version: string;
  /** REQ-SHELL-140: absent when the bundled asset is missing or unreadable. */
  readonly build: string | null;
  /** REQ-SHELL-140: "Standalone build" for a frozen build, "Package installation" otherwise. */
  readonly standalone: boolean;
  /** REQ-SHELL-142: whether a notices file is bundled with this build. */
  readonly thirdPartyLicenses: boolean;
}

type Outcome = { ok: true } | { ok: false; reason: string };

/** PD-SHELL-020: the Updates region's local state and callbacks, supplied by the renderer root. */
export interface AboutUpdatesProps {
  readonly state: UpdateAboutState | null;
  readonly onRestart: () => Promise<Outcome>;
  readonly onInstall: () => Promise<Outcome>;
  readonly onCancel: () => Promise<Outcome>;
  readonly onOpenReleasePage: () => Promise<Outcome>;
}

export interface AboutSettingsProps {
  readonly info: AboutInfo | null;
  readonly onOpenExternal: (url: string) => Promise<Outcome>;
  readonly onOpenThirdPartyLicenses: () => Promise<Outcome>;
  /** PD-SHELL-020: the Updates region; falls back to static local defaults when omitted (e.g. isolated tests). */
  readonly updates?: AboutUpdatesProps | undefined;
  /** REQ-SHELL-163 / PD-SHELL-020: the diagnostics region; absent where the root that draws the page offers no capture. */
  readonly diagnostics?: DiagnosticsCardProps | undefined;
}

/** Formats an ISO-8601 UTC timestamp for the Updates "Last checked" row, or an em dash when absent/unparseable. */
export function formatCheckedAt(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  const sameDay = parsed.getFullYear() === now.getFullYear()
    && parsed.getMonth() === now.getMonth()
    && parsed.getDate() === now.getDate();
  if (sameDay) return t('settings.about.today', { hh, mm });
  const yyyy = parsed.getFullYear();
  const mo = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mo}-${dd} ${hh}:${mm}`;
}

/** PD-SHELL-020 + REQ-SHELL-149: status dot state and words for the Updates region (never colour alone). */
export function updateStatusDisplay(state: UpdateAboutState): { readonly dot: StatusDotState; readonly label: string } {
  switch (state.status) {
    case 'ready':
      return { dot: 'done', label: state.inPlace ? t('settings.about.readyToRestart') : t('settings.about.readyToInstall') };
    case 'downloading':
      return { dot: 'run', label: state.measured ? t('settings.about.downloading', { measured: state.measured }) : t('settings.about.downloading2') };
    case 'available':
    case 'link-available':
      return { dot: 'wait', label: state.version ? t('settings.about.vAvailable', { version: state.version }) : t('settings.about.updateAvailable') };
    case 'handed-off':
      return { dot: 'done', label: t('settings.about.installerStarted') };
    case 'failed':
      return { dot: 'fail', label: t('settings.about.updateNotInstalled') };
    case 'up-to-date':
      return { dot: 'done', label: t('settings.about.upToDate') };
    case 'unchecked':
      return { dot: 'idle', label: t('settings.about.waitingForCheck') };
    case 'not-updatable':
      return { dot: 'idle', label: t('settings.about.standaloneBuildsOnly') };
  }
}

function defaultUpdatesState(info: AboutInfo | null): UpdateAboutState {
  const standalone = info?.standalone === true;
  return {
    channel: DEFAULT_UPDATE_CHANNEL(),
    policy: standalone ? 'activation' : 'none',
    latestVersion: null,
    checkedAt: null,
    status: standalone ? 'unchecked' : 'not-updatable',
    version: null,
    measured: null,
    inPlace: false,
    canRetry: false,
    canOpenReleasePage: false,
  };
}

function ProductFact({ name, value, mono = false }: { readonly name: string; readonly value: string; readonly mono?: boolean }) {
  return (
    <div className="about__fact" data-testid="about-row" data-name={name} data-value={value}>
      <span className="about__fact-k">{name}</span>
      {/* REQ-SHELL-140: selectable, and announced as "{name}: {value}". */}
      <span className={mono ? 'about__value about__value--mono' : 'about__value'} aria-label={`${name}: ${value}`}>{value}</span>
    </div>
  );
}

export function AboutSettings({ info, onOpenExternal, onOpenThirdPartyLicenses, updates, diagnostics }: AboutSettingsProps) {
  // REQ-SHELL-141: one caption at a time, and a later success hides whatever the last failure said.
  const [linkError, setLinkError] = useState<string | null>(null);
  const [noticesError, setNoticesError] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const open = async (name: string, url: string) => {
    const r = await onOpenExternal(url);
    setLinkError(r.ok ? null : t('settings.about.couldNotOpenABrowserFor', { name, url }));
  };
  const openNotices = async () => {
    const r = await onOpenThirdPartyLicenses();
    setNoticesError(r.ok ? null : t('settings.about.couldNotOpenTheThirdParty'));
  };
  const runUpdate = async (act: () => Promise<Outcome>) => {
    const r = await act();
    setUpdateError(r.ok ? null : r.reason);
  };

  const updateState = updates?.state ?? defaultUpdatesState(info);
  const statusDisplay = updateStatusDisplay(updateState);
  const channelVersion = updateState.latestVersion !== null ? `v${updateState.latestVersion}` : '—';

  return (
    <div className="settings__section about">
      <SettingsTitle>{t('settings.about.about')}</SettingsTitle>

      <div className="about-grid" {...layoutContractAttributes(ABOUT_GRID_LAYOUT)}>
        {/* 1. Product (span 7) — REQ-SHELL-140 */}
        <section className="about__sect about__sect--7" aria-labelledby="about-product-heading" data-testid="about-product">
          <h2 className="about__sect-h" id="about-product-heading">
            <Msg id="settings.about.product" values={{ i: <i className="ph ph-cube" aria-hidden="true" /> }} />
          </h2>
          <div className="about__facts about__facts--2">
            <ProductFact name={t('settings.about.version')} value={info ? `v${info.version}` : 'v—'} mono />
            <ProductFact name={t('settings.about.installation')} value={info?.standalone ? t('settings.about.standaloneBuild') : t('settings.about.packageInstallation')} />
            {/* REQ-SHELL-140: an em dash where the bundled build asset is absent or unreadable. */}
            <ProductFact name={t('settings.about.build')} value={info?.build ?? '—'} mono />
            <ProductFact name={t('settings.about.publisher')} value={PUBLISHER()} />
            <ProductFact name={t('settings.about.securityContact')} value={SECURITY_CONTACT} mono />
          </div>
        </section>

        {/* 2. Updates (span 5) — PD-SHELL-020, REQ-STARTUP-111/114/121, PD-SHELL-018 */}
        <section className="about__sect about__sect--5" aria-labelledby="about-updates-heading" data-testid="about-updates">
          <h2 className="about__sect-h" id="about-updates-heading">
            <Msg id="settings.about.updates" values={{ i: <i className="ph ph-arrows-clockwise" aria-hidden="true" /> }} />
          </h2>
          <div className="about__facts">
            <div className="about__fact">
              <span className="about__fact-k">{t('settings.about.versionInChannel')}</span>
              <span className="about__value about__value--mono" data-testid="about-update-version">{channelVersion}</span>
            </div>
            <div className="about__fact">
              <span className="about__fact-k">{t('settings.about.channel')}</span>
              <span className="about__value" data-testid="about-update-channel">{updateState.channel}</span>
            </div>
            <div className="about__fact">
              <span className="about__fact-k">{t('settings.about.check')}</span>
              <div className="about__fact-v">
                <span className="about__value" data-testid="about-update-policy">
                  {updateState.policy === 'activation' ? t('settings.about.onEachWindowActivation') : t('settings.about.notCheckedInThisBuild')}
                </span>
                <Hint about={t('settings.about.updateCheck')}>
                  <Msg id="settings.about.aSupportedStandaloneBuildChecksThe" values={{ code: <code className="mono">{t('settings.about.updatesDismissedVersion')}</code> }} />
                </Hint>
              </div>
            </div>
            <div className="about__fact">
              <span className="about__fact-k">{t('settings.about.lastChecked')}</span>
              <span className="about__value about__value--mono" data-testid="about-update-checked">{formatCheckedAt(updateState.checkedAt)}</span>
            </div>
          </div>
          <div className="about__act">
            <span className="about__status" data-testid="about-update-status" data-status={updateState.status}>
              <StatusDot state={statusDisplay.dot} pulse={updateState.status === 'downloading'} />
              <span>{statusDisplay.label}</span>
            </span>
            {updates !== undefined && updateState.status === 'ready' && (
              <DesignButton
                type="button"
                variant="ghost"
                size="compact"
                className="about__act-end"
                data-testid="about-update-restart"
                onClick={() => { void runUpdate(updates.onRestart); }}
              >
                {t('settings.about.restartNow')}
              </DesignButton>
            )}
            {updates !== undefined && updateState.status === 'downloading' && (
              <DesignButton
                type="button"
                variant="ghost"
                size="compact"
                className="about__act-end"
                data-testid="about-update-cancel"
                onClick={() => { void runUpdate(updates.onCancel); }}
              >
                {t('common.cancel')}
              </DesignButton>
            )}
            {updates !== undefined && (updateState.status === 'available' || (updateState.status === 'failed' && updateState.canRetry)) && (
              <DesignButton
                type="button"
                variant="ghost"
                size="compact"
                className="about__act-end"
                data-testid="about-update-install"
                onClick={() => { void runUpdate(updates.onInstall); }}
              >
                {updateState.status === 'failed' ? t('settings.about.tryAgain') : t('settings.about.updateNow')}
              </DesignButton>
            )}
            {updates !== undefined && updateState.status === 'link-available' && updateState.canOpenReleasePage && (
              <DesignButton
                type="button"
                variant="ghost"
                size="compact"
                iconRight="ph-arrow-square-out"
                className="about__act-end"
                data-testid="about-update-release-page"
                onClick={() => { void runUpdate(updates.onOpenReleasePage); }}
              >
                {t('settings.about.openReleasePage')}
              </DesignButton>
            )}
          </div>
          {updateError && <p className="composer__error" role="alert" data-testid="about-update-error">{updateError}</p>}
        </section>

        {/* 3. Legal documents (span 7) — REQ-SHELL-141 */}
        <section className="about__sect about__sect--7" aria-labelledby="about-legal-heading" data-testid="about-legal">
          <h2 className="about__sect-h" id="about-legal-heading">
            <Msg id="settings.about.legalDocuments" values={{ i: <i className="ph ph-scales" aria-hidden="true" /> }} />
          </h2>
          <div className="about__links">
            {LEGAL_DOCUMENTS.map(({ name, path }) => {
              const url = `${LEGAL_BASE}${path}`;
              return (
                <DesignButton
                  key={path}
                  type="button"
                  variant="link"
                  icon="ph-arrow-square-out"
                  data-testid="legal-link"
                  data-url={url}
                  aria-label={t('settings.about.open', { name })}
                  aria-description={t('settings.about.opensInTheSystemBrowser', { url })}
                  title={t('settings.about.opensInTheSystemBrowser2', { url })}
                  onClick={() => { void open(name, url); }}
                >
                  {name}
                </DesignButton>
              );
            })}
          </div>
          <p className="about__note">{t('settings.about.eachDocumentOpensInTheSystem')}</p>
          {linkError && <p className="composer__error" role="alert" data-testid="legal-error">{linkError}</p>}
        </section>

        {/* 4. Licensing (span 5) — REQ-SHELL-142 */}
        <section className="about__sect about__sect--5" aria-labelledby="about-licensing-heading" data-testid="about-licensing">
          <h2 className="about__sect-h" id="about-licensing-heading">
            <Msg id="settings.about.licensing" values={{ i: <i className="ph ph-certificate" aria-hidden="true" /> }} />
          </h2>
          <div className="about__facts">
            <div className="about__fact">
              <span className="about__fact-k">{t('settings.about.productLicense')}</span>
              <span className="about__value about__value--mono">{PRODUCT_LICENCE}</span>
            </div>
          </div>
          <p className="about__value about__licence-statement">{t('settings.about.rotarisIsLicensedUnderTheLicense', { productLicence: PRODUCT_LICENCE })}</p>
          <p className="about__note">{t('settings.about.bundledComponentsCarryMITApache2')}</p>
          <div className="about__act">
            <DesignButton
              type="button"
              variant="secondary"
              data-testid="licenses-open"
              aria-label={t('settings.about.openThirdPartyLicenses')}
              aria-description={t('settings.about.opensTheThirdPartyLicenseBundle')}
              title={t('settings.about.opensTHIRDPARTYLICENSESTxtFrom')}
              onClick={() => { void openNotices(); }}
            >
              {t('settings.about.openThirdPartyLicenses')}
            </DesignButton>
          </div>
          {/* The control stays reachable whether or not a bundle exists (REQ-SHELL-143); the caption says which it is. It is
              secondary text at the licence line's own scale (`.about__caption`, `--rt-text-sm`). */}
          {info !== null && !info.thirdPartyLicenses && <p className="about__caption" data-testid="licenses-caption">{NO_THIRD_PARTY_BUNDLE()}</p>}
          {noticesError && <p className="composer__error" role="alert" data-testid="licenses-error">{noticesError}</p>}
        </section>

        {/* 5. Diagnostics (span 5) — REQ-SHELL-163, PD-STARTUP-011, PD-SHELL-020 */}
        {diagnostics !== undefined && <DiagnosticsCard {...diagnostics} />}

        {/* 6. Network activity (span 7) — REQ-STARTUP-160, PD-STARTUP-006, REQ-STARTUP-180.
            Present as delivered and read in place — no modal, interstitial, checkbox, button, title or hidden attribute,
            and it depends on no fact main supplies, so it draws before `info` arrives and with the network blocked. */}
        <section
          className={diagnostics !== undefined ? 'about__sect about__sect--7' : 'about__sect about__sect--12'}
          aria-labelledby="about-network-heading"
          data-testid="network-disclosure"
        >
          <h2 className="about__sect-h" id="about-network-heading">
            <Msg id="settings.about.networkActivity" values={{ i: <i className="ph ph-globe-hemisphere-west" aria-hidden="true" /> }} />
          </h2>
          <ul className="about__rows">
            <li className="about__net-row">
              <span className="about__net-k">{t('settings.about.toolProvisioning')}</span>
              <span className="about__net-v">{t('settings.about.packageRegistriesOnFirstUse')}</span>
            </li>
            <li className="about__net-row">
              <span className="about__net-k">{t('settings.about.updates2')}</span>
              <span className="about__net-v">{t('settings.about.releaseEndpointOncePerWindowActivation')}</span>
            </li>
            <li className="about__net-row">
              <span className="about__net-k">{t('settings.about.neverSent')}</span>
              <span className="about__net-v">{t('settings.about.projectFilesPromptTextProviderCredentials')}</span>
            </li>
          </ul>
          <div className="about__disclosure-notes">
            <p className="about__value" data-testid="network-disclosure-statement">{NETWORK_DISCLOSURE.setup}</p>
            <p className="about__value" data-testid="network-disclosure-statement">{NETWORK_DISCLOSURE.updates}</p>
            <p className="about__value" data-testid="network-disclosure-statement">{NETWORK_DISCLOSURE.download}</p>
            <p className="about__value" data-testid="network-disclosure-statement">{NETWORK_DISCLOSURE.exposure}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
