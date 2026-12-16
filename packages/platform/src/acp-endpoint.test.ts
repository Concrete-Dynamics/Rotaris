import { afterEach, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acpEndpointRecordPath, mintAcpToken, placeAcpEndpoint, readAcpEndpointRecord, releaseAcpPlacement, removeAcpEndpointRecord, tokensEqual, writeAcpEndpointRecord } from './acp-endpoint.js';
import { posixProtector } from './protection.js';

const made: string[] = [];
const scratch = (): string => { const d = mkdtempSync(join(tmpdir(), 'acp-endpoint-')); made.push(d); return d; };
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });

const posixOnly = process.platform === 'win32' ? it.skip : it;

/** PD-MCP-006 clause 3 / ADR-0069 point 3: an owner-private address, a token, and the record a bridge reads. */
describe('the ACP endpoint record and address', () => {
  it('mints a 32-byte token as base64url and compares tokens in constant time', () => {
    const a = mintAcpToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(mintAcpToken()).not.toBe(a);
    expect(tokensEqual(a, a)).toBe(true);
    expect(tokensEqual(a, `${a.slice(0, -1)}x`)).toBe(a.endsWith('x'));
    expect(tokensEqual(a, a.slice(1))).toBe(false);
    expect(tokensEqual('', '')).toBe(false);
  });

  posixOnly('writes the record owner-only, reads it back, and removes it', async () => {
    const data = scratch();
    const record = { v: 1 as const, address: '/run/user/1/rotaris-acp-9-ab.sock', token: mintAcpToken(), pid: 9, startedAt: '2026-12-16T00:00:00.000Z' };
    const written = await writeAcpEndpointRecord(data, record, posixProtector());
    expect(written.ok).toBe(true);
    const path = acpEndpointRecordPath(data);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(data, 'acp')).mode & 0o777).toBe(0o700);
    expect(readAcpEndpointRecord(data)).toEqual({ state: 'readable', record });
    removeAcpEndpointRecord(data);
    expect(existsSync(path)).toBe(false);
    expect(readAcpEndpointRecord(data)).toEqual({ state: 'absent' });
  });

  it('reads a malformed or other-version record as unreadable, never as a record', () => {
    const data = scratch();
    mkdirSync(join(data, 'acp'));
    writeFileSync(acpEndpointRecordPath(data), '{"v":2,"address":"/x","token":"t","pid":1,"startedAt":"s"}');
    expect(readAcpEndpointRecord(data).state).toBe('unreadable');
    writeFileSync(acpEndpointRecordPath(data), 'not json');
    expect(readAcpEndpointRecord(data).state).toBe('unreadable');
  });

  it('names a pipe on Windows with an unpredictable part and never a TCP address', () => {
    const p = placeAcpEndpoint({ platform: 'win32', pid: 42, dataDir: 'C:\\Users\\u\\AppData\\Local\\rotaris\\data', tempDir: 'C:\\Temp', runtimeDir: undefined });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.placement.address).toMatch(/^\\\\\.\\pipe\\rotaris-acp-[0-9a-f]{16}-42-[0-9a-f]{16}$/);
    expect(p.placement.ownDir).toBeNull();
  });

  posixOnly('places the socket in a private runtime directory when one is given, else in a fresh 0700 directory', () => {
    const runtime = scratch();
    chmodSync(runtime, 0o700);
    const inRuntime = placeAcpEndpoint({ platform: 'linux', pid: 7, dataDir: '/d', tempDir: tmpdir(), runtimeDir: runtime });
    expect(inRuntime.ok && inRuntime.placement.address.startsWith(`${runtime}/rotaris-acp-7-`)).toBe(true);
    expect(inRuntime.ok && inRuntime.placement.ownDir).toBeNull();

    const open = scratch();
    chmodSync(open, 0o755);
    const temp = scratch();
    const fallback = placeAcpEndpoint({ platform: 'linux', pid: 7, dataDir: '/d', tempDir: temp, runtimeDir: open });
    expect(fallback.ok).toBe(true);
    if (!fallback.ok) return;
    expect(fallback.placement.ownDir).not.toBeNull();
    expect(statSync(fallback.placement.ownDir!).mode & 0o777).toBe(0o700);
    expect(fallback.placement.address).toBe(join(fallback.placement.ownDir!, 'acp.sock'));
    releaseAcpPlacement(fallback.placement);
    expect(existsSync(fallback.placement.ownDir!)).toBe(false);
  });

  posixOnly('refuses a relative runtime directory and ignores an empty one', () => {
    const temp = scratch();
    const r = placeAcpEndpoint({ platform: 'linux', pid: 7, dataDir: '/d', tempDir: temp, runtimeDir: 'relative/dir' });
    expect(r.ok && r.placement.ownDir !== null).toBe(true);
    const e = placeAcpEndpoint({ platform: 'linux', pid: 7, dataDir: '/d', tempDir: temp, runtimeDir: '' });
    expect(e.ok && e.placement.ownDir !== null).toBe(true);
    if (r.ok) releaseAcpPlacement(r.placement);
    if (e.ok) releaseAcpPlacement(e.placement);
  });

  it('keeps the token out of every path it names', () => {
    const p = placeAcpEndpoint({ platform: 'win32', pid: 1, dataDir: 'C:\\d', tempDir: 'C:\\t', runtimeDir: undefined });
    expect(p.ok && !p.placement.address.includes('token')).toBe(true);
  });
});
