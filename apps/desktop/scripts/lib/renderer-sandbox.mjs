// @ts-check
/**
 * The renderer sandbox as Linux's `/proc` shows it, for linux-acceptance-proof (RQ-20261215-F05A3Q). Read while a
 * launch is up, from the processes that launch started: the spawned process and every descendant of it by parent pid;
 * since 2026-12-16 (RQ-20261216-K5ETNZ) once on each of the installed package's five launches. Nothing here writes to a process, signals one or reads its memory; `/proc/<pid>/{stat,status,cmdline}`
 * and, where the kernel lets this user read it, `/proc/<pid>/ns/pid`.
 *
 * What it requires of the launched tree:
 *
 *   - exactly one browser process: the packaged executable (`rotaris`), no `--type=`;
 *   - at least one renderer (`--type=renderer`), and of EVERY renderer read: `Seccomp: 2` (a seccomp filter) with more
 *     filters than the browser carries (`Seccomp_filters`, so a filter a container put on everything does not count),
 *     `NoNewPrivs: 1`, and a PID namespace below the browser's (`NSpid` one or more levels deeper; where both `ns/pid`
 *     links can be read they must differ too);
 *   - no process of the tree carrying a switch Chromium defines to disable a sandbox (`disablingSwitches`);
 *   - where the caller names the invoking user's uid (the installed package's launches): no process of the tree running
 *     as root by any of its four uids, and the browser running as that user with no effective capability — the
 *     application is never a privileged one, whatever the installation did for its sandbox helper.
 *
 * A field that cannot be read is a failure, never a pass. And a pass is EVIDENCE, not a guarantee: it says what the
 * kernel reported for the renderers present at that moment — the seccomp, no_new_privs and PID-namespace layers of
 * Chromium's sandbox engaged on them — and nothing of a renderer started later, of what a filter permits, of the other
 * namespaces, of the GPU or utility processes' sandboxes, or of the sandbox's correctness. `LIMITS` says so in the report.
 */
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { EXECUTABLE, disablingSwitches } from './appimage-launcher.mjs';

export const LIMITS = 'evidence read once from /proc while the launch was up: the renderers present then carried a seccomp filter beyond the browser\'s, no_new_privs and a PID namespace below the browser\'s. It is not a guarantee: it says nothing of renderers started later, of what the filter permits, of the other namespaces, of the GPU or utility processes\' sandboxes, or of the sandbox\'s correctness.';

/**
 * @typedef {{ seccomp: number | null, seccompFilters: number | null, noNewPrivs: number | null, nspid: number[] | null, uids: number[] | null, capEff: string | null }} Status
 * @typedef {{ pid: number, ppid: number, argv: string[] | null, status: Status | null, pidNs: string | null }} ProcEntry
 */

/** `pid` and `ppid` of a `/proc/<pid>/stat` line; the command name may hold spaces and parentheses. @param {string} text */
export function parseStat(text) {
  const close = text.lastIndexOf(')');
  const pid = Number(text.slice(0, text.indexOf(' ')));
  const fields = close < 0 ? [] : text.slice(close + 2).split(' ');
  const ppid = Number(fields[1]);
  if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(ppid) || ppid < 0) throw new Error(`an unreadable stat line: ${JSON.stringify(text.slice(0, 80))}`);
  return { pid, ppid };
}

/** The fields of `/proc/<pid>/status` this reading uses; an absent or malformed one is `null`. @param {string} text @returns {Status} */
export function parseStatus(text) {
  /** @type {Record<string, string>} */
  const fields = {};
  for (const line of text.split('\n')) {
    const at = line.indexOf(':');
    if (at > 0) fields[line.slice(0, at)] = line.slice(at + 1).trim();
  }
  const int = (/** @type {string} */ key) => (fields[key] !== undefined && /^\d+$/.test(fields[key]) ? Number(fields[key]) : null);
  const nspid = fields['NSpid'];
  const uid = fields['Uid'];
  const capEff = fields['CapEff'];
  return {
    seccomp: int('Seccomp'),
    seccompFilters: int('Seccomp_filters'),
    noNewPrivs: int('NoNewPrivs'),
    nspid: nspid !== undefined && /^\d+(?:\s+\d+)*$/.test(nspid) ? nspid.split(/\s+/).map(Number) : null,
    // Real, effective, saved and filesystem uid, as the kernel writes them.
    uids: uid !== undefined && /^\d+\s+\d+\s+\d+\s+\d+$/.test(uid) ? uid.split(/\s+/).map(Number) : null,
    capEff: capEff !== undefined && /^[0-9a-f]+$/i.test(capEff) ? capEff.toLowerCase() : null,
  };
}

/** `/proc/<pid>/cmdline` as its arguments. @param {Buffer | string} raw */
export function parseCmdline(raw) {
  const text = typeof raw === 'string' ? raw : raw.toString('utf8');
  const parts = text.split('\0');
  if (parts.at(-1) === '') parts.pop();
  // Electron 45 on Linux rewrites a child’s argv as one process title. Only recognise
  // that complete form, never a space-containing argument of a normal launch. Keep
  // all visible switches for the same disabling-switch check as NUL-separated argv.
  const [title] = parts;
  if (parts.length === 1 && title !== undefined) {
    const at = title.indexOf(' -');
    if (at > 0 && basename(title.slice(0, at)) === EXECUTABLE) {
      return [title.slice(0, at), ...title.slice(at + 1).split(/\s+/)];
    }
  }
  return parts;
}

/** A read that failed because the process is gone (`ENOENT`, `ESRCH`), not because it could not be read. @param {unknown} e */
const vanished = (e) => ['ENOENT', 'ESRCH'].includes(/** @type {{ code?: string }} */ (e)?.code ?? '');

/**
 * @typedef {{ entries: ProcEntry[], unreadable: { pid: number | null, reason: string }[] }} ProcReading
 */

/**
 * Every process `/proc` lists, read as data. Only a process gone between the listing and the read is passed over. A
 * stat that cannot be read or parsed for any other reason leaves that process's parent unknown, so whether it belongs
 * to the launch is unknown: it is listed in `unreadable`, which fails the evidence, and so does a `/proc` that cannot be
 * listed. Another field that cannot be read is `null`, which the evidence counts against a process of the tree.
 * `root` is `/proc` but in the tests.
 * @param {string} [root]
 * @returns {ProcReading}
 */
export function readProcEntries(root = '/proc') {
  /** @type {ProcReading} */
  const reading = { entries: [], unreadable: [] };
  let names;
  try {
    names = readdirSync(root).filter((n) => /^\d+$/.test(n));
  } catch (e) {
    reading.unreadable.push({ pid: null, reason: `${root} cannot be listed: ${/** @type {Error} */ (e).message}` });
    return reading;
  }
  for (const name of names) {
    const dir = join(root, name);
    let text;
    try {
      text = readFileSync(join(dir, 'stat'), 'utf8');
    } catch (e) {
      if (!vanished(e)) reading.unreadable.push({ pid: Number(name), reason: `its stat cannot be read: ${/** @type {Error} */ (e).message}` });
      continue;
    }
    let stat;
    try {
      stat = parseStat(text);
    } catch (e) {
      reading.unreadable.push({ pid: Number(name), reason: /** @type {Error} */ (e).message });
      continue;
    }
    if (stat.pid !== Number(name)) {
      reading.unreadable.push({ pid: Number(name), reason: `its stat names pid ${stat.pid}` });
      continue;
    }
    const attempt = (/** @type {() => any} */ read) => { try { return read(); } catch { return null; } };
    reading.entries.push({
      pid: stat.pid,
      ppid: stat.ppid,
      argv: attempt(() => parseCmdline(readFileSync(join(dir, 'cmdline')))),
      status: attempt(() => parseStatus(readFileSync(join(dir, 'status'), 'utf8'))),
      pidNs: attempt(() => readlinkSync(join(dir, 'ns', 'pid'))),
    });
  }
  return reading;
}

/** `root` and every process descending from it by parent pid. @param {readonly ProcEntry[]} entries @param {number} root */
export function launchedTree(entries, root) {
  const children = new Map();
  for (const e of entries) children.set(e.ppid, [...(children.get(e.ppid) ?? []), e]);
  const tree = [];
  const seen = new Set();
  const queue = entries.filter((e) => e.pid === root);
  while (queue.length > 0) {
    const e = /** @type {ProcEntry} */ (queue.shift());
    if (seen.has(e.pid)) continue;
    seen.add(e.pid);
    tree.push(e);
    queue.push(...(children.get(e.pid) ?? []));
  }
  return tree;
}

const typeOf = (/** @type {string[]} */ argv) => argv.find((a) => a.startsWith('--type='))?.slice('--type='.length) ?? null;
const summary = (/** @type {ProcEntry} */ e) => ({ pid: e.pid, type: e.argv === null ? null : typeOf(e.argv), ...(e.status ?? {}), pidNs: e.pidNs });

/**
 * The renderer-sandbox evidence of the tree a launch started at `root`. A process whose stat could not be read leaves
 * the tree's extent unknown and fails it, whatever the rest shows. With `uid`, the tree is also held to run unprivileged
 * as that user (the header).
 * @param {{ entries: readonly ProcEntry[], unreadable?: readonly { pid: number | null, reason: string }[] }} reading
 * @param {number | null} root the spawned process's pid, or null when it was never known
 * @param {{ uid?: number }} [options]
 */
export function rendererSandboxEvidence({ entries, unreadable = [] }, root, { uid } = {}) {
  /** @type {string[]} */
  const problems = unreadable.map((u) => `${u.pid === null ? '/proc' : `process ${u.pid}`}: ${u.reason}; whether it belongs to the launch is unknown`);
  const tree = root === null ? [] : launchedTree(entries, root);
  const result = (/** @type {object} */ extra) => ({ held: problems.length === 0, problems, root, processes: tree.length, ...extra, limits: LIMITS });
  if (tree.length === 0) {
    problems.push(root === null ? 'the launch\'s pid was never known' : `no process of the launch (pid ${root}) was alive to read`);
    return result({ browser: null, renderers: [] });
  }

  for (const e of tree) {
    if (e.argv === null) { problems.push(`process ${e.pid}'s command line cannot be read`); continue; }
    const found = disablingSwitches(e.argv);
    if (found.length > 0) problems.push(`process ${e.pid} (${typeOf(e.argv) ?? 'no --type'}) carries ${found.join(' ')}`);
  }
  if (uid !== undefined) {
    for (const e of tree) {
      const uids = e.status?.uids ?? null;
      if (uids === null) problems.push(`process ${e.pid}'s Uid cannot be read`);
      else if (uids.includes(0)) problems.push(`process ${e.pid} (${e.argv === null ? 'unknown' : typeOf(e.argv) ?? 'no --type'}) runs as root (Uid ${uids.join(' ')})`);
    }
  }

  const browsers = tree.filter((e) => e.argv !== null && typeOf(e.argv) === null && basename(e.argv[0] ?? '') === EXECUTABLE);
  const renderers = tree.filter((e) => e.argv !== null && typeOf(e.argv) === 'renderer');
  const [browser] = browsers;
  if (browsers.length !== 1 || browser === undefined) {
    problems.push(`the launch holds ${browsers.length} browser processes of ${EXECUTABLE}, not one`);
    return result({ browser: null, renderers: renderers.map(summary) });
  }
  const b = browser.status;
  if (b === null || b.seccompFilters === null || b.nspid === null) problems.push(`the browser ${browser.pid}'s Seccomp_filters or NSpid cannot be read`);
  if (uid !== undefined) {
    if (b !== null && b.uids !== null && b.uids.some((u) => u !== uid)) problems.push(`the browser ${browser.pid} runs as Uid ${b.uids.join(' ')}, not the invoking user's ${uid}`);
    if (b === null || b.capEff === null) problems.push(`the browser ${browser.pid}'s CapEff cannot be read`);
    else if (!/^0+$/.test(b.capEff)) problems.push(`the browser ${browser.pid} holds effective capabilities (CapEff ${b.capEff})`);
  }
  if (renderers.length === 0) problems.push('the launch holds no renderer process');

  for (const r of renderers) {
    const s = r.status;
    if (s === null) { problems.push(`renderer ${r.pid}'s status cannot be read`); continue; }
    if (s.seccomp !== 2) problems.push(`renderer ${r.pid}: Seccomp ${s.seccomp ?? 'unreadable'}, not 2 (a filter)`);
    if (s.seccompFilters === null) problems.push(`renderer ${r.pid}: Seccomp_filters cannot be read`);
    else if (b !== null && b.seccompFilters !== null && s.seccompFilters <= b.seccompFilters) problems.push(`renderer ${r.pid}: ${s.seccompFilters} seccomp filters, none beyond the browser's ${b.seccompFilters}`);
    if (s.noNewPrivs !== 1) problems.push(`renderer ${r.pid}: NoNewPrivs ${s.noNewPrivs ?? 'unreadable'}, not 1`);
    if (s.nspid === null) problems.push(`renderer ${r.pid}: NSpid cannot be read`);
    else if (b !== null && b.nspid !== null && s.nspid.length <= b.nspid.length) problems.push(`renderer ${r.pid}: in the browser's PID namespace depth (NSpid ${s.nspid.join(' ')} beside ${b.nspid.join(' ')})`);
    if (r.pidNs !== null && browser.pidNs !== null && r.pidNs === browser.pidNs) problems.push(`renderer ${r.pid}: the browser's PID namespace (${r.pidNs})`);
  }
  return result({ browser: summary(browser), renderers: renderers.map(summary) });
}
