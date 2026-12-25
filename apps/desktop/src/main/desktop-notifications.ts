import { t } from '@rotaris/i18n';
import { isBusy, isParkedStatus, presentationStatus, STATUS_LABELS, type NoticeEntry, type SessionRecord, type UpdateState } from '@rotaris/contracts';
import { redact } from '@rotaris/kernel';
import { projectNameOf } from './project-name.js';
import type { RunEndingPublication } from './run-failure-notice.js';

/**
 * PD-NOTIFY-004 — what the desktop is told while no window of Rotaris has focus: a run that waits for its user, a run that
 * ended, a published error, an update that is ready. Decided here and shown by the port, so a test pins every case without a
 * desktop.
 *
 * Clause 2: the headline, the project's name and the session's name, and nothing else, since a locked screen may show it.
 */

/** The identity electron-builder gives the installed Start Menu shortcut (`appId`); Windows shows a notification only for one it knows. */
export const APP_USER_MODEL_ID = 'dev.rotaris.desktop';

export interface DesktopNotificationTarget {
  /** Null: the notification concerns no project. */
  readonly project: string | null;
  readonly sessionId: string | null;
}

export interface DesktopNotificationsDeps {
  /** Clause 4: the switch, read at each event. */
  readonly enabled: () => boolean;
  /** Whether a window of Rotaris has focus, or none has opened yet: starting Rotaris is the user's own act. */
  readonly attended: () => boolean;
  /** The session's name as the sidebar shows it; null where it cannot be read. */
  readonly sessionName: (project: string, sessionId: string) => Promise<string | null>;
  /** Clause 5: shows it where the platform can, and says nothing where it cannot. */
  readonly show: (notification: { readonly title: string; readonly body: string }, pressed: () => void) => void;
  /** Clause 3. */
  readonly open: (target: DesktopNotificationTarget) => Promise<void>;
  readonly log: (message: string, level?: 'warn') => void;
}

/** An absolute path of either kind, two segments or more: a slash command is none. */
const PATH = /(?:^|[\s("'`“])(?:[A-Za-z]:[\\/]|\\\\|~?\/[^\s/]+\/)\S/;

/**
 * Clause 2 for an error's title: masked, its first line, its project by name. Most titles are fixed words; one that still
 * carries a path says no more than that something failed, since a path cannot be cut out of a sentence reliably.
 */
function headlineOf({ title, project }: Pick<NoticeEntry, 'title' | 'project'>): string {
  const [first = ''] = redact(title).split('\n');
  const named = project === null ? first : first.replaceAll(project, projectNameOf(project));
  return PATH.test(named) ? t('main.desktopNotifications.somethingFailedInRotaris') : named;
}

/** What a run waits for, or null: an approval, a question or a plan decision. */
function waitsFor(session: Pick<SessionRecord, 'pendingApprovals' | 'pendingQuestions' | 'planGate'>): string | null {
  if (session.pendingApprovals.length > 0) return t('main.desktopNotifications.aRunNeedsYourApproval');
  if (session.pendingQuestions.length > 0) return t('main.desktopNotifications.aRunHasAQuestionFor');
  return session.planGate === null ? null : t('main.desktopNotifications.aPlanWaitsForYourDecision');
}

export function createDesktopNotifications(deps: DesktopNotificationsDeps) {
  /** The sessions already told to be waiting: a second request beside an open one is the same wait. */
  const waiting = new Set<string>();
  let lastRank = 0;
  let readyVersion: string | null = null;

  const tell = async (title: string, target: DesktopNotificationTarget): Promise<void> => {
    if (deps.attended() || !deps.enabled()) return;
    const { project, sessionId } = target;
    const session = project === null || sessionId === null ? null : await deps.sessionName(project, sessionId).catch(() => null);
    const body = [project === null ? null : projectNameOf(project), session].filter((part) => part !== null).join(' · ');
    deps.show({ title, body }, () => {
      deps.open(target).catch((cause: unknown) => { deps.log(`desktop notification: "${title}" could not be opened (${String(cause)})`, 'warn'); });
    });
  };

  return {
    /** A session's newest state: tells once when its run starts to wait. */
    async session(session: Pick<SessionRecord, 'id' | 'workspaceRoot' | 'pendingApprovals' | 'pendingQuestions' | 'planGate'>): Promise<void> {
      const headline = waitsFor(session);
      if (headline === null) { waiting.delete(session.id); return; }
      if (waiting.has(session.id)) return;
      waiting.add(session.id);
      await tell(headline, { project: session.workspaceRoot, sessionId: session.id });
    },
    /**
     * A run came to rest. One that parked waits and has not ended; one whose ending publishes an error is told by that error, so
     * a failure is told once. `onScreen`: a window shows the session, which is when its failure publishes an error
     * (`RunFailurePublisher`).
     */
    async ended(sessionId: string, project: string | undefined, executionStatus: string, publication: RunEndingPublication, onScreen: boolean): Promise<void> {
      if (isBusy(executionStatus) || isParkedStatus(executionStatus)) return;
      const publishesError = publication.kind === 'reported' || (onScreen && (publication.kind === 'failure' || publication.notice.severity === 'error'));
      if (publishesError) return;
      const state = publication.kind === 'failure' ? 'failed' : presentationStatus(executionStatus);
      await tell(t('main.desktopNotifications.run', { statusLabels: STATUS_LABELS[state].toLowerCase() }), { project: project ?? null, sessionId });
    },
    /** A notice was announced. One held back for a window is announced again later, at the rank it already had. */
    async notice(entry: NoticeEntry): Promise<void> {
      if (entry.rank <= lastRank) return;
      lastRank = entry.rank;
      if (entry.severity !== 'error') return;
      await tell(headlineOf(entry), { project: entry.project, sessionId: entry.sessionId === '' ? null : entry.sessionId });
    },
    async update(state: UpdateState): Promise<void> {
      if (state.phase !== 'ready' || state.version === readyVersion) return;
      readyVersion = state.version ?? null;
      await tell(`Rotaris ${state.version ?? ''} is ready`.replace('  ', ' '), { project: null, sessionId: null });
    },
  };
}
export type DesktopNotifications = ReturnType<typeof createDesktopNotifications>;
