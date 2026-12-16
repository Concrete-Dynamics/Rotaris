import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmdirSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { join, posix } from 'node:path';
import { guardedRead, replaceDocument } from './document.js';
import { socketPathLimit } from './instance.js';
import type { Protector } from './protection.js';

/**
 * THE ACP ENDPOINT'S ADDRESS AND RECORD (PD-MCP-006 clause 3; ADR-0069 point 3). The running instance serves the ACP link
 * on an endpoint only the same user can reach — a Unix domain socket in a directory only the user can enter, or a named
 * pipe — and never on a TCP or HTTP port. Switching ACP on mints a per-exposure token and writes the endpoint record,
 * `<data>/acp/endpoint.json`, owner-only through the product's one protection adapter (`0600`/`0700` on POSIX, the
 * owner-only ACL on Windows, each read back). A bridge (`rotaris --acp`) reads the record and presents the token as its
 * first frame; reading an owner-only file is what proves the caller is the user, and the token binds the connection to
 * the exposure in force. The token is never written anywhere else, and never into a path.
 */

export const ACP_ENDPOINT_RECORD_VERSION = 1 as const;

export interface AcpEndpointRecord {
  readonly v: typeof ACP_ENDPOINT_RECORD_VERSION;
  /** The socket path or pipe name the endpoint listens on. */
  readonly address: string;
  /** The exposure's token, 32 random bytes as base64url. */
  readonly token: string;
  /** The running instance's main process. */
  readonly pid: number;
  readonly startedAt: string;
}

/** `<data>/acp/endpoint.json`. */
export function acpEndpointRecordPath(dataDir: string): string {
  return join(dataDir, 'acp', 'endpoint.json');
}

/** A per-exposure token: 32 random bytes, base64url (43 characters). */
export function mintAcpToken(random: (n: number) => Buffer = randomBytes): string {
  return random(32).toString('base64url');
}

/** Constant-time equality of two tokens; unequal lengths and empty tokens are unequal. */
export function tokensEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  if (x.byteLength === 0 || x.byteLength !== y.byteLength) return false;
  return timingSafeEqual(x, y);
}

export interface AcpPlacementInput {
  readonly platform: NodeJS.Platform;
  readonly pid: number;
  /** The data directory, hashed into a pipe name so two installations with two data directories never share one. */
  readonly dataDir: string;
  /** A shared temporary directory, below which a fresh `0700` directory is made when no private runtime directory serves. */
  readonly tempDir: string;
  /** `XDG_RUNTIME_DIR` as the launch read it. */
  readonly runtimeDir: string | undefined;
  /** For tests: the unpredictable part. */
  readonly nonce?: string | undefined;
}

export interface AcpPlacement {
  readonly address: string;
  /** The private directory this placement made and owns; removed with the socket. Null for a pipe or a runtime directory. */
  readonly ownDir: string | null;
}

/**
 * Whether `dir` is a directory only this user can enter: owned by this process's user, and no group or other bit set.
 * `XDG_RUNTIME_DIR` is `0700` by the specification's own rule, but a value is read, not trusted.
 */
function isPrivateDirectory(dir: string): boolean {
  try {
    const s = statSync(dir);
    const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
    return s.isDirectory() && (s.mode & 0o077) === 0 && (uid === -1 || s.uid === uid);
  } catch {
    return false;
  }
}

/**
 * Where this exposure's endpoint listens. Windows: a named pipe whose name carries the data directory's hash, the pid
 * and eight random bytes. POSIX: a socket in `XDG_RUNTIME_DIR` when it is absolute, private and short enough for
 * `sun_path`; otherwise a socket in a fresh `0700` directory below the temporary directory (`mkdtemp`, a name nobody could
 * have taken first), which the placement owns and `releaseAcpPlacement` removes.
 */
export function placeAcpEndpoint(input: AcpPlacementInput): { readonly ok: true; readonly placement: AcpPlacement } | { readonly ok: false; readonly reason: string } {
  const nonce = input.nonce ?? randomBytes(8).toString('hex');
  if (input.platform === 'win32') {
    const h = createHash('sha256').update(input.dataDir).digest('hex').slice(0, 16);
    return { ok: true, placement: { address: `\\\\.\\pipe\\rotaris-acp-${h}-${input.pid}-${nonce}`, ownDir: null } };
  }
  const limit = socketPathLimit(input.platform);
  const runtime = input.runtimeDir;
  if (runtime !== undefined && runtime !== '' && posix.isAbsolute(runtime) && isPrivateDirectory(runtime)) {
    const address = posix.join(runtime, `rotaris-acp-${input.pid}-${nonce}.sock`);
    if (Buffer.byteLength(address, 'utf8') <= limit) return { ok: true, placement: { address, ownDir: null } };
  }
  let own: string;
  try {
    own = mkdtempSync(posix.join(input.tempDir, 'rotaris-acp-'));
  } catch (cause) {
    return { ok: false, reason: `no private directory could be made for the ACP endpoint below ${input.tempDir}: ${String(cause)}` };
  }
  const address = posix.join(own, 'acp.sock');
  if (Buffer.byteLength(address, 'utf8') > limit) {
    rmdirSync(own);
    return { ok: false, reason: `the ACP endpoint's socket path would be longer than ${limit} bytes: ${address}` };
  }
  return { ok: true, placement: { address, ownDir: own } };
}

/** Removes what a placement left: the socket file (POSIX) and the private directory it made, never recursively. */
export function releaseAcpPlacement(placement: AcpPlacement): void {
  if (placement.address.startsWith('\\\\.\\pipe\\')) return;
  try { unlinkSync(placement.address); } catch { /* already gone */ }
  if (placement.ownDir !== null) {
    try { rmdirSync(placement.ownDir); } catch { /* not empty or gone: left for the temporary directory's own cleanup */ }
  }
}

/** Writes the record owner-only: the `acp` directory `0700`, the file `0600` before a byte of it is written. */
export async function writeAcpEndpointRecord(dataDir: string, record: AcpEndpointRecord, protector: Protector): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> {
  const dir = join(dataDir, 'acp');
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch (cause) {
    return { ok: false, reason: `the ACP directory could not be made: ${String(cause)}` };
  }
  const protectedDir = await protector.protect(dir, 'directory');
  if (!protectedDir.ok) return { ok: false, reason: `the ACP directory could not be made owner-only: ${protectedDir.error.headline}` };
  const written = await replaceDocument(acpEndpointRecordPath(dataDir), `${JSON.stringify(record)}\n`, { protector });
  return written.ok ? { ok: true } : { ok: false, reason: `the ACP endpoint record could not be written: ${written.error.headline}` };
}

function decodeRecord(raw: string): AcpEndpointRecord {
  const r = JSON.parse(raw) as Partial<AcpEndpointRecord>;
  if (r.v !== ACP_ENDPOINT_RECORD_VERSION || typeof r.address !== 'string' || r.address === '' || typeof r.token !== 'string' || r.token === '' || typeof r.pid !== 'number' || typeof r.startedAt !== 'string') {
    throw new Error('not an ACP endpoint record of this version');
  }
  return { v: r.v, address: r.address, token: r.token, pid: r.pid, startedAt: r.startedAt };
}

export type AcpEndpointRecordRead = { readonly state: 'absent' } | { readonly state: 'readable'; readonly record: AcpEndpointRecord } | { readonly state: 'unreadable'; readonly reason: string };

/** Reads the record; a record of another version or shape reads as unreadable, never as a record. */
export function readAcpEndpointRecord(dataDir: string): AcpEndpointRecordRead {
  const read = guardedRead(acpEndpointRecordPath(dataDir), decodeRecord);
  if (read.state === 'absent') return { state: 'absent' };
  if (read.state === 'unreadable') return { state: 'unreadable', reason: read.reason };
  return { state: 'readable', record: read.value };
}

/** Deletes the record, which revokes nothing by itself: the endpoint forgets the token when it unbinds. */
export function removeAcpEndpointRecord(dataDir: string): void {
  rmSync(acpEndpointRecordPath(dataDir), { force: true });
}
