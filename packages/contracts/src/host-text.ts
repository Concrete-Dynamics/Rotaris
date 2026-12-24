/**
 * PD-SHELL-024: the fixed phrases the run host and the workspace service send as text, in the interface language.
 *
 * Those processes write English: the same text goes to a model, a log or the store. A surface draws it through these
 * functions. A phrase none of them knows is returned as it came, so a phrase added there is shown in English and never
 * lost; `tools/host-text.test.ts` runs the producers themselves against this file.
 */
import { t } from '@rotaris/i18n';
import type { CostQualifier } from './channels.js';

/** "5m ago", "5 minutes ago": `relativeTime` of the engine and `ageLabel` of the workspace service. */
export function relativeTimeText(text: string): string {
  if (text === 'just now') return t('contracts.hostText.justNow');
  const short = /^(\d+)([mhd]) ago$/.exec(text);
  if (short) {
    const n = Number(short[1]);
    return short[2] === 'm' ? t('contracts.hostText.minutesShort', { n }) : short[2] === 'h' ? t('contracts.hostText.hoursShort', { n }) : t('contracts.hostText.daysShort', { n });
  }
  const long = /^(\d+) (minute|hour|day|month|year)s? ago$/.exec(text);
  if (!long) return text;
  const n = Number(long[1]);
  switch (long[2]) {
    case 'minute': return t('contracts.hostText.minutes', { n });
    case 'hour': return t('contracts.hostText.hours', { n });
    case 'day': return t('contracts.hostText.days', { n });
    case 'month': return t('contracts.hostText.months', { n });
    case undefined: default: return t('contracts.hostText.years', { n });
  }
}

/** The figure stays `formatAmount`'s; the words round it are the qualifier's. */
export function costLabelText(label: { readonly text: string; readonly qualifier: CostQualifier }): string {
  if (label.text === 'price not established') return t('contracts.hostText.priceNotEstablished');
  const figure = /^(?:at least )?((?:< )?[\d.,]+)/.exec(label.text)?.[1];
  if (figure === undefined) return label.text;
  switch (label.qualifier) {
    case 'incomplete': return t('contracts.hostText.costIncomplete', { figure });
    case 'configured': return t('contracts.hostText.costConfigured', { figure });
    case 'reported': return t('contracts.hostText.costReported', { figure });
    case 'unknown': return label.text;
  }
}

/** How a run ended (REQ-ORCH-082's five arms). A failure's own reason and a stop reason's identifier are kept as they are. */
export function runSummaryText(text: string): string {
  if (text === "The run came to rest at the user's request.") return t('contracts.hostText.runRested');
  if (text === 'The run completed.') return t('contracts.hostText.runCompleted');
  let m = /^The run ended without resolving any task \((.+)\)\.$/.exec(text);
  if (m) return t('contracts.hostText.runResolvedNothing', { reason: m[1] === 'no stop reason recorded' ? t('contracts.hostText.noStopReason') : m[1]! });
  m = /^The run completed with failures: (\d+) completed, (\d+) abandoned\.$/.exec(text);
  if (m) return t('contracts.hostText.runCompletedWithFailures', { completed: Number(m[1]), abandoned: Number(m[2]) });
  m = /^The run failed: (\d+) tasks? abandoned\.$/.exec(text);
  if (m) return t('contracts.hostText.runAbandoned', { n: Number(m[1]) });
  m = /^The run failed: ([^]+)$/.exec(text);
  return m ? t('contracts.hostText.runFailed', { reason: m[1]! }) : text;
}

/** A requirement card's alert (REQ-TRACE-245). A blocker's own reason is a person's or an agent's text. */
export function requirementAlertText(text: string): string {
  if (text === 'Awaiting review: the specification moved while the run was in flight.') return t('contracts.hostText.alertMoved');
  if (text.startsWith('Delivery record unreadable (')) return t('contracts.hostText.alertUnreadable');
  let m = /^Missing evidence: (.+)\.$/.exec(text);
  if (m) return t('contracts.hostText.alertMissing', { kind: obligationWord(m[1]!) });
  m = /^Verification failing: (.+)\.$/.exec(text);
  if (m) return t('contracts.hostText.alertFailing', { kind: obligationWord(m[1]!) });
  m = /^Specification changed since it was accepted \(accepted (\w+), now (\w+)\)\.$/.exec(text);
  if (m) return t('contracts.hostText.alertChanged', { accepted: m[1]!, now: m[2]! });
  m = /^Delivery record unsupported \(schema version (.+)\); its delivery history is unavailable for that reason\.$/.exec(text);
  if (m) return t('contracts.hostText.alertUnsupported', { version: m[1]! });
  m = /^Blocked \((.+?)\): ([^]*)$/.exec(text);
  if (m) return t('contracts.hostText.alertBlockedKind', { kind: m[1]!, reason: m[2]! });
  m = /^Blocked: ([^]*)$/.exec(text);
  return m ? t('contracts.hostText.alertBlocked', { reason: m[1]! }) : text;
}
function obligationWord(kind: string): string {
  switch (kind) {
    case 'implementation-trace': return t('contracts.hostText.obligationTrace');
    case 'covering-test': return t('contracts.hostText.obligationTest');
    case 'verification': return t('contracts.hostText.obligationVerification');
    default: return kind;
  }
}

/** Whose task plan is shown (REQ-CHAT-086). */
export function planSourceText(text: string): string {
  if (text === 'Planner plan') return t('contracts.hostText.planPlanner');
  if (text === 'Agent plan') return t('contracts.hostText.planAgent');
  const child = /^Child plan — ([^]+)$/.exec(text);
  return child ? t('contracts.hostText.planChild', { name: child[1]! }) : text;
}

/** The provider layer's own sentences: what a sign-in asks, how it ended, and a provider's state. Its technical reasons are kept as they are. */
const PROVIDER_PHRASES: Readonly<Record<string, () => string>> = {
  'Rotaris will use the Claude Code tool installed and signed in on this computer. Nothing is pasted here, and Rotaris never sees or stores your Claude sign-in.': () => t('contracts.hostText.provider.instruction'),
  'Claude Code is not installed on this computer, or is not on the search path Rotaris was started with. Install Claude Code, sign in to it with your Claude subscription, then authenticate again.': () => t('contracts.hostText.provider.notInstalled'),
  'Claude Code is installed but not signed in. Open Claude Code, sign in with your Claude subscription, then authenticate again.': () => t('contracts.hostText.provider.notSignedIn'),
  'Claude Code is signed in with an API key or a cloud provider, not with a Claude subscription, so runs would be billed there. Sign in to Claude Code with your Claude subscription, then authenticate again.': () => t('contracts.hostText.provider.notASubscription'),
  'Claude Code (subscription) takes no key: it uses the Claude Code tool signed in on this computer. Press Authenticate instead.': () => t('contracts.hostText.provider.noKey'),
  'Sign in with ChatGPT to authenticate Codex.': () => t('contracts.hostText.provider.codexPrompt'),
  'Sign in to Rotaris Cloud in your browser.': () => t('contracts.hostText.provider.cloudPrompt'),
  'Authentication is managed by model configuration.': () => t('contracts.hostText.provider.managed'),
  'Label must contain at least one letter or number.': () => t('contracts.hostText.provider.labelEmpty'),
  'Cancelled by user': () => t('contracts.hostText.provider.cancelled'),
  'Authentication timed out': () => t('contracts.hostText.provider.timedOut'),
  'Stored token cannot be refreshed; re-authentication required': () => t('contracts.hostText.provider.cannotRefresh'),
  'The credential store is being updated; try the action again in a moment.': () => t('contracts.hostText.provider.storeBusy'),
  'API key is required.': () => t('contracts.hostText.provider.keyRequired'),
  'This provider is not available.': () => t('contracts.hostText.provider.notAvailable'),
  'no models discovered.': () => t('contracts.hostText.provider.noModels'),
  'Not authenticated.': () => t('contracts.hostText.provider.notAuthenticated'),
  'Authentication required': () => t('contracts.hostText.provider.required'),
  'Authentication expired; re-authentication required.': () => t('contracts.hostText.provider.expired'),
  'Code shown here, entered at the provider': () => t('ui.stateWords.signIn.deviceCode'),
  'Sign in on a browser page': () => t('ui.stateWords.signIn.browser'),
  'Paste an API key': () => t('ui.stateWords.signIn.apiKey'),
  'Custom endpoint — model traffic is sent to the base URL you enter below.': () => t('contracts.hostText.provider.customHint'),
  'Rotaris invokes the Claude Agent SDK installed locally; traffic goes through that SDK.': () => t('contracts.hostText.provider.localHint'),
};
type Read = Readonly<Record<string, string>>;
const PROVIDER_SENTENCES: readonly (readonly [RegExp, (r: Read) => string])[] = [
  [/^Rotaris-managed cloud service — destination: (?<host>.*)\.$/, (r) => t('contracts.hostText.provider.cloudHint', { host: r['host']! })],
  [/^Direct provider API — (?<operator>.*), destination: (?<host>.*)\.$/, (r) => t('contracts.hostText.provider.directHint', { operator: r['operator']!, host: r['host']! })],
  [/^Replace the existing provider instance '(?<name>.+)'\?$/, (r) => t('contracts.hostText.provider.replace', { name: r['name']! })],
  [/^(?<name>.+) signs in with "(?<method>.+)", not with a pasted key\.$/, (r) => t('contracts.hostText.provider.notWithKey', { name: r['name']!, method: providerText(r['method']!) })],
  [/^(?<name>.+) signs in with "(?<method>.+)"\. Start its sign-in, complete it at the provider, then confirm here\.$/, (r) => t('contracts.hostText.provider.startSignIn', { name: r['name']!, method: providerText(r['method']!) })],
  [/^(?<name>.+) signs in with "(?<method>.+)"\.$/, (r) => t('contracts.hostText.provider.signsInWith', { name: r['name']!, method: providerText(r['method']!) })],
  [/^Authentication is managed by model configuration\. Re-authenticate (?<name>.+) by correcting the key its model configuration names, then retry\.$/, (r) => t('contracts.hostText.provider.byConfiguration', { name: r['name']! })],
  [/^(?<name>.+) uses the Claude Code tool signed in on this computer\. Sign in to Claude Code with your Claude subscription, then check it here\.$/, (r) => t('contracts.hostText.provider.usesClaudeCode', { name: r['name']! })],
  [/^Enter a new API key for (?<name>.+)\. It is validated with the provider's model catalog endpoint before it is saved\.$/, (r) => t('contracts.hostText.provider.enterKey', { name: r['name']! })],
  [/^(?<name>.+) does not sign in with an API key\.$/, (r) => t('contracts.hostText.provider.noKeySignIn', { name: r['name']! })],
  [/^A key is required for (?<name>.+)\.$/, (r) => t('contracts.hostText.provider.keyRequiredFor', { name: r['name']! })],
  [/^Validation failed for (?<name>.+?): (?<reason>[^]+)$/, (r) => t('contracts.hostText.provider.validationFailed', { name: r['name']!, reason: providerText(r['reason']!) })],
  [/^Validated (?<name>.+); discovered (?<n>\d+) models?\.$/, (r) => t('contracts.hostText.provider.validated', { name: r['name']!, n: Number(r['n']) })],
  [/^Saved the key for (?<name>.+)\.$/, (r) => t('contracts.hostText.provider.savedKey', { name: r['name']! })],
  [/^(?<name>.+) is signed in on this computer; it offers (?<n>\d+) models?\.$/, (r) => t('contracts.hostText.provider.signedInHere', { name: r['name']!, n: Number(r['n']) })],
  [/^Signed out of (?<name>.+)\.$/, (r) => t('contracts.hostText.provider.signedOut', { name: r['name']! })],
  [/^(?<name>.+) was not signed in; nothing to do\.$/, (r) => t('contracts.hostText.provider.nothingToDo', { name: r['name']! })],
  [/^Sign-out of (?<name>.+?) failed: (?<reason>[^]+)$/, (r) => t('contracts.hostText.provider.signOutFailed', { name: r['name']!, reason: providerText(r['reason']!) })],
  [/^Deleted user-defined provider (?<name>.+)\.$/, (r) => t('contracts.hostText.provider.deleted', { name: r['name']! })],
  [/^(?<name>.+) authentication is expired\.$/, (r) => t('contracts.hostText.provider.isExpired', { name: r['name']! })],
  [/^(?<name>.+) is missing an API key\.$/, (r) => t('contracts.hostText.provider.missingKey', { name: r['name']! })],
  [/^(?<name>.+) is not authenticated\.$/, (r) => t('contracts.hostText.provider.isNotAuthenticated', { name: r['name']! })],
  [/^(?<name>.+) is not available\.$/, (r) => t('contracts.hostText.provider.isNotAvailable', { name: r['name']! })],
];
export function providerText(text: string): string {
  if (Object.hasOwn(PROVIDER_PHRASES, text)) return PROVIDER_PHRASES[text]!();
  for (const [pattern, say] of PROVIDER_SENTENCES) {
    const m = pattern.exec(text);
    if (m) return say(m.groups ?? {});
  }
  return text;
}
