import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { PROJECT_CHAT_ASK_MAX, PROJECT_CHAT_MAX_PARALLEL, type ProjectChatEntry, type SessionListItemPayload } from '@rotaris/contracts';
import { Button as DesignButton, Card as DesignCard, layoutContractAttributes, StatusDot as DesignStatusDot, Tag as DesignTag, TextArea as DesignTextArea, type UiLayoutContract } from './design-system/index.js';

/**
 * PD-ORCH-023 clause 6 (R-135): the project chat as the Overview draws it. One card, three bands: the sessions the chat
 * started that are still in flight, the ledger, and the composer. Everything here is a pure function of the ledger and
 * the session list the Overview already holds; the card names no workspace and starts nothing itself — `onPost` hands
 * the ask to main, and a session is opened through the Overview's own `onOpenSession` (REQ-MONITOR-171's switcher).
 */
export const PROJECT_CHAT_KICKER = 'Project chat';
export const PROJECT_CHAT_PLACEHOLDER = 'Say what you want built. Each piece of work gets a session of its own.';
export const PROJECT_CHAT_EMPTY = 'Nothing asked yet. An ask starts a session, and the chat reports here when it ends.';
export const PROJECT_CHAT_READ_FAILED = 'The project chat could not be read.';
export const PROJECT_CHAT_UI: UiLayoutContract = { id: 'overview-project-chat', relations: [{ kind: 'spacing-token', property: 'gap', token: '--rt-space-3' }] };

/** One row of the in-flight band: a spawn that waits, or one whose session has not been reported yet. */
export interface ProjectChatFlight {
  readonly seq: number;
  readonly title: string;
  readonly sessionId: string | null;
  readonly state: 'queued' | 'starting' | 'running' | 'waiting' | 'idle';
}

/**
 * The in-flight band, oldest first. A started spawn leaves it when the ledger holds its report; until then its state is
 * the live session row's (clause 6's join): busy is `running`, a provider wait is `waiting`, a row that is not busy is
 * `idle`, and a session the list does not show yet is `starting`.
 */
export function projectChatFlights(entries: readonly ProjectChatEntry[], sessions: readonly SessionListItemPayload[]): readonly ProjectChatFlight[] {
  const reported = new Set(entries.filter((e) => e.kind === 'report' && e.sessionId !== null).map((e) => e.sessionId));
  const rows = new Map(sessions.map((s) => [s.sessionId, s]));
  const flights: ProjectChatFlight[] = [];
  for (const e of entries) {
    if (e.kind !== 'spawn') continue;
    const title = e.title ?? e.text;
    if (e.spawnState === 'queued') flights.push({ seq: e.seq, title, sessionId: null, state: 'queued' });
    else if (e.spawnState === 'started' && e.sessionId !== null && !reported.has(e.sessionId)) {
      const row = rows.get(e.sessionId);
      flights.push({ seq: e.seq, title, sessionId: e.sessionId, state: row === undefined ? 'starting' : row.status === 'waiting' ? 'waiting' : row.busy ? 'running' : 'idle' });
    }
  }
  return flights;
}

const FLIGHT_DOT: Record<ProjectChatFlight['state'], 'run' | 'wait' | 'idle'> = { queued: 'idle', starting: 'run', running: 'run', waiting: 'wait', idle: 'idle' };
const FLIGHT_TAG: Record<ProjectChatFlight['state'], 'run' | 'wait' | 'neutral'> = { queued: 'neutral', starting: 'run', running: 'run', waiting: 'wait', idle: 'neutral' };

/** A report's tone from the run's terminal status: `completed` is done, a cancel or a stop reads neutral, the rest failed. */
export function projectChatReportTone(status: string | null): 'done' | 'fail' | 'neutral' {
  if (status === 'completed') return 'done';
  if (status === 'cancelled' || status === 'stopped' || status === 'suspended') return 'neutral';
  return 'fail';
}

const WHO: Record<ProjectChatEntry['kind'], string> = { ask: 'You', reply: 'Coordinator', spawn: 'Session', report: 'Report', notice: 'Notice' };

export interface ProjectChatProps {
  readonly entries: readonly ProjectChatEntry[];
  /** `loading` only until the first read settles; a later read keeps the entries on screen. */
  readonly state: 'idle' | 'loading' | 'error';
  readonly error?: string | null | undefined;
  readonly sessions: readonly SessionListItemPayload[];
  readonly focusedSessionId: string | null;
  /** Records the ask and routes it; the refusal's sentence when it could not be recorded, and the text is kept in the box. */
  readonly onPost: (text: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  readonly onOpenSession: (sessionId: string) => void;
  readonly onRefresh: () => void;
  readonly reducedMotion?: boolean | undefined;
}

export function ProjectChatCard(props: ProjectChatProps) {
  const { entries, state, error = null, sessions, focusedSessionId, reducedMotion = false } = props;
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const flights = useMemo(() => projectChatFlights(entries, sessions), [entries, sessions]);
  const running = flights.filter((f) => f.state !== 'queued').length;
  const queued = flights.length - running;
  const log = useRef<HTMLOListElement | null>(null);
  const last = entries.at(-1)?.seq ?? 0;
  // The ledger band scrolls on its own, and a new entry is the reason to look at its end.
  useEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [last]);

  const send = async () => {
    const ask = text.trim();
    if (ask === '' || posting) return;
    setPosting(true);
    const outcome = await props.onPost(ask);
    setPosting(false);
    setRefusal(outcome.ok ? null : outcome.reason);
    if (outcome.ok) setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
  };
  const open = (sessionId: string | null, label: string) => sessionId === null ? <span className="pchat__title">{label}</span>
    : <DesignButton type="button" className="btn btn-link pchat__title" title={sessionId} onClick={() => props.onOpenSession(sessionId)}>{label}</DesignButton>;

  return (
    <DesignCard className="card ov-card pchat" role="region" aria-label={PROJECT_CHAT_KICKER} data-testid="project-chat" {...layoutContractAttributes(PROJECT_CHAT_UI)}>
      <div className="ov-card__head">
        <span className="card-kicker">{PROJECT_CHAT_KICKER}</span>
        <span className="card-meta" data-testid="project-chat-counts"><span><span className="mono">{running}</span> of <span className="mono">{PROJECT_CHAT_MAX_PARALLEL}</span> running{queued > 0 && <> · <span className="mono">{queued}</span> queued</>}</span></span>
      </div>
      {flights.length > 0 && (
        <ul className="pchat__flights" aria-label="Sessions in flight" data-testid="project-chat-flights">
          {flights.map((f) => (
            <li key={f.seq} className="pchat__flight" data-state={f.state} data-session={f.sessionId ?? ''}>
              <DesignStatusDot state={FLIGHT_DOT[f.state]} pulse={(f.state === 'running' || f.state === 'starting') && !reducedMotion} />
              {open(f.sessionId, f.title)}
              {f.sessionId !== null && f.sessionId === focusedSessionId && <DesignTag kind="accent">focused</DesignTag>}
              <DesignTag kind={FLIGHT_TAG[f.state]}>{f.state}</DesignTag>
            </li>
          ))}
        </ul>
      )}
      {state === 'error' ? (
        <div className="ov-card__failed" role="alert" data-testid="project-chat-failed">
          <p className="card-body">{PROJECT_CHAT_READ_FAILED}</p>
          {error && <pre className="ov-card__failed-detail mono">{error}</pre>}
          <DesignButton type="button" className="btn btn-secondary btn-compact" onClick={props.onRefresh}>Read again</DesignButton>
        </div>
      ) : entries.length === 0 ? (
        <p className="card-body pchat__empty" data-testid="project-chat-empty">{state === 'loading' ? 'Reading the project chat…' : PROJECT_CHAT_EMPTY}</p>
      ) : (
        <ol className="pchat__log" ref={log} tabIndex={0} aria-label="Project chat entries" data-testid="project-chat-log">
          {entries.map((e) => (
            <li key={e.seq} className={`pchat__entry pchat__entry--${e.kind}`} data-kind={e.kind} data-seq={e.seq}>
              <span className="pchat__who card-kicker">{WHO[e.kind]}</span>
              <div className="pchat__what">
                {e.kind === 'spawn' ? (
                  <div className="pchat__line">
                    {open(e.spawnState === 'started' ? e.sessionId : null, e.title ?? e.text)}
                    <DesignTag kind={e.spawnState === 'refused' ? 'fail' : e.spawnState === 'started' ? 'outline' : 'neutral'} data-testid="project-chat-spawn-state">{e.spawnState ?? 'queued'}</DesignTag>
                  </div>
                ) : e.kind === 'report' ? (
                  <>
                    <div className="pchat__line">
                      {open(e.sessionId, e.title ?? 'Session')}
                      <DesignTag kind={projectChatReportTone(e.status)} data-testid="project-chat-report-status">{e.status ?? 'ended'}</DesignTag>
                      {e.stopReason && <span className="card-meta mono">{e.stopReason}</span>}
                      {e.cost && <span className="card-meta mono">{e.cost}</span>}
                    </div>
                    {e.text !== '' && <p className="pchat__text">{e.text}</p>}
                  </>
                ) : <p className="pchat__text">{e.text}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="pchat__composer">
        <DesignTextArea className="input pchat__input" rows={2} value={text} maxLength={PROJECT_CHAT_ASK_MAX} placeholder={PROJECT_CHAT_PLACEHOLDER} aria-label="Ask the project chat" disabled={posting}
          onChange={(e) => setText(e.currentTarget.value)} onKeyDown={onKey} data-testid="project-chat-input" />
        <DesignButton type="button" className="btn btn-secondary" disabled={posting || text.trim() === ''} onClick={() => { void send(); }} data-testid="project-chat-send">{posting ? 'Routing…' : 'Send'}</DesignButton>
      </div>
      {refusal && <p className="overview__error" role="alert" data-testid="project-chat-refusal">{refusal}</p>}
    </DesignCard>
  );
}
