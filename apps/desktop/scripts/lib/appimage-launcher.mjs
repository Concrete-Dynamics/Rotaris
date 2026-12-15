// @ts-check
/**
 * The AppImage launcher check (RQ-20261215-F05A3Q; ADR-0054 part 6's note of 2026-12-15). An AppImage is read as DATA
 * and never run: not the image, not its runtime, not its AppRun. The check reads the file's bytes once, names them by
 * SHA-256 and judges exactly those bytes:
 *
 *   1. the path is a regular file, not a symbolic link (a link is refused, not followed);
 *   2. the bytes before the squashfs are the static runtime app-builder-lib's toolset 1.0.3 carries (`APPROVED_RUNTIME`),
 *      so no other runtime and no wrapper starts the image;
 *   3. the squashfs's root holds exactly one regular `AppRun`, exactly one desktop entry — a regular `rotaris.desktop` —
 *      and a regular `rotaris`, the executable the launcher starts;
 *   4. `AppRun` is byte for byte the approved launcher (`appimage-launcher.AppRun`, pinned by `APPROVED_LAUNCHER.sha256`),
 *      which never disables Chromium's sandbox, and the desktop entry's one Exec line is `AppRun %U` (REQ-STARTUP-024's
 *      entry), so nothing outside the launcher adds a switch to a start.
 *
 * The squashfs is read in this process (`readSquashfsRoot`, the on-disk format 4.0 squashfs-tools writes): GitHub's
 * ubuntu-24.04 image, where the Linux package is built, carries no `unsquashfs`. A reading that cannot be made — no file,
 * a short image, an unknown compressor, an inode the reader does not know — is a refusal, never a pass. Used by the build
 * hook (`artifactBuildCompleted`) on every AppImage it produces, and by linux-acceptance-proof before its scratch profile
 * and its first launch.
 */
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync, zstdDecompressSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));

/** The approved launcher: the file beside this module, and the digest it must have. */
export const APPROVED_LAUNCHER = Object.freeze({
  file: join(here, 'appimage-launcher.AppRun'),
  sha256: 'b58e7d5208b0379cf18b6cf915ddba0df2b7a837b0973c2e0d32f174fd552491',
});

/**
 * The static runtime app-builder-lib 26.18.0 prepends with `toolsets.appimage: "1.0.3"`: `runtimes/runtime-x64` of the
 * archive whose digest `out/toolsets/linux.js` pins (measured from that archive 2026-12-15).
 */
export const APPROVED_RUNTIME = Object.freeze({
  toolset: '1.0.3',
  archive: 'appimage-tools-runtime-20251108.tar.gz',
  archiveSha256: '84021a78ee214ae6fd33a2d62a92ba25542dd10bc86bf117a9b2d0bba44e7665',
  member: 'runtimes/runtime-x64',
  bytes: 944632,
  sha256: '2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d',
});

/**
 * The switches the launcher refuses: those Chromium's `sandbox/policy/switches.cc` defines to disable a sandbox, or all
 * of them (read 2026-12-15; `disable-landlock-sandbox`, Android only, left out), `no-sandbox` being the one Electron
 * documents. Matched as Chromium reads a switch on POSIX: after `--` or `-`, up to an `=`.
 */
export const SANDBOX_DISABLING_SWITCHES = Object.freeze(['no-sandbox', 'disable-setuid-sandbox', 'disable-namespace-sandbox', 'disable-seccomp-filter-sandbox', 'disable-gpu-sandbox', 'disable-webnn-compiler-sandbox']);

/**
 * The arguments of `argv` that are one of `SANDBOX_DISABLING_SWITCHES`, read as the launcher reads them: `--` or `-`,
 * the name, an optional `=value`; anywhere in the vector, a `--` separator included. @param {readonly string[]} argv
 */
export function disablingSwitches(argv) {
  return argv.filter((arg) => {
    const name = arg.startsWith('--') ? arg.slice(2) : arg.startsWith('-') ? arg.slice(1) : null;
    if (name === null) return false;
    const at = name.indexOf('=');
    return SANDBOX_DISABLING_SWITCHES.includes(at < 0 ? name : name.slice(0, at));
  });
}

export const DESKTOP_FILE = 'rotaris.desktop';
export const EXECUTABLE = 'rotaris';
/** The desktop entry's one Exec line: the launcher, and the directory a file manager hands over (REQ-STARTUP-024). */
export const DESKTOP_EXEC = 'Exec=AppRun %U';

/**
 * The image's open: read only, never through a final symbolic link (`ELOOP`), never waiting on a FIFO. A flag the platform
 * lacks — Windows has neither, and checks no AppImage — is 0.
 */
const READ_NOFOLLOW = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

/** @param {Buffer | string} b */
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

/** The approved launcher's bytes, refused when the file is not the pinned one. @param {string} [file] */
export function approvedLauncherBytes(file = APPROVED_LAUNCHER.file) {
  const bytes = readFileSync(file);
  const digest = sha256(bytes);
  if (digest !== APPROVED_LAUNCHER.sha256) throw new Error(`${file} is not the approved launcher: sha256 ${digest}, pinned ${APPROVED_LAUNCHER.sha256}`);
  return bytes;
}

// ── The squashfs, read as data ───────────────────────────────────────────────────────────────────────────────────────

const MAGIC = 0x73717368; // "hsqs"
/** The compressors the static runtime's images use (app-builder-lib writes gzip or zstd for it). */
const COMPRESSORS = /** @type {Record<number, 'gzip' | 'zstd'>} */ ({ 1: 'gzip', 6: 'zstd' });
const METADATA_BLOCK = 8192;
const NO_FRAGMENT = 0xffffffff;
/** The largest file the check reads out of an image: a launcher or a desktop entry, never the application. */
const MAX_READ = 1024 * 1024;
const ENTRY_TYPES = /** @type {Record<number, string>} */ ({ 1: 'directory', 2: 'file', 3: 'symlink', 4: 'block device', 5: 'character device', 6: 'fifo', 7: 'socket' });

/** @typedef {{ name: string, type: string, ref: bigint }} RootEntry */
/** @typedef {{ compressor: 'gzip' | 'zstd', entries: RootEntry[], read: (name: string) => Buffer }} SquashfsRoot */

/**
 * The root directory of the squashfs `fs` (its superblock at byte 0): every entry's name and type, and `read`, which
 * returns one regular file's bytes. Throws on anything it cannot read exactly.
 * @param {Buffer} fs
 * @returns {SquashfsRoot}
 */
export function readSquashfsRoot(fs) {
  if (fs.length < 96) throw new Error(`the squashfs is cut short: ${fs.length} bytes, short of its superblock`);
  if (fs.readUInt32LE(0) !== MAGIC) throw new Error('no squashfs magic where the runtime ends');
  const major = fs.readUInt16LE(28);
  const minor = fs.readUInt16LE(30);
  if (major !== 4 || minor !== 0) throw new Error(`squashfs ${major}.${minor}, not 4.0`);
  const compressor = COMPRESSORS[fs.readUInt16LE(20)];
  if (compressor === undefined) throw new Error(`squashfs compressor ${fs.readUInt16LE(20)}, neither gzip (1) nor zstd (6)`);
  const blockSize = fs.readUInt32LE(12);
  if (blockSize < 4096 || blockSize > 1 << 20 || 2 ** fs.readUInt16LE(22) !== blockSize) throw new Error(`squashfs block size ${blockSize} does not hold`);
  const fragments = fs.readUInt32LE(16);
  const end = u64(fs, 40);
  if (end > fs.length) throw new Error(`the squashfs says it uses ${end} bytes, the image holds ${fs.length} after the runtime`);
  const inodeTable = u64(fs, 64);
  const directoryTable = u64(fs, 72);
  const fragmentTable = u64(fs, 80);
  const rootRef = fs.readBigUInt64LE(32);

  /** @param {number} at @param {number} length */
  const span = (at, length) => {
    if (at < 0 || length < 0 || at + length > end) throw new Error(`a read of ${length} bytes at ${at} leaves the squashfs's ${end}`);
    return fs.subarray(at, at + length);
  };
  /** @param {Buffer} data @param {number} limit */
  const inflate = (data, limit) => {
    try {
      return compressor === 'gzip' ? inflateSync(data, { maxOutputLength: limit }) : zstdDecompressSync(data, { maxOutputLength: limit });
    } catch (e) {
      throw new Error(`a ${compressor} block does not decompress: ${/** @type {Error} */ (e).message}`);
    }
  };
  /** `length` bytes of the metadata blocks starting at `table + block`, from `offset` into the first. @param {number} table @param {number} block @param {number} offset @param {number} length */
  const metadata = (table, block, offset, length) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let have = 0;
    let at = table + block;
    let skip = offset;
    while (have < length) {
      const header = span(at, 2).readUInt16LE(0);
      const size = header & 0x7fff;
      if (size === 0) throw new Error(`an empty metadata block at ${at}`);
      const stored = span(at + 2, size);
      const data = header & 0x8000 ? stored : inflate(stored, METADATA_BLOCK);
      if (skip > data.length) throw new Error(`an offset of ${skip} into a metadata block of ${data.length} bytes`);
      chunks.push(data.subarray(skip));
      have += data.length - skip;
      skip = 0;
      at += 2 + size;
    }
    return Buffer.concat(chunks).subarray(0, length);
  };
  /** @param {bigint} ref @param {number} length */
  const inode = (ref, length) => metadata(inodeTable, Number(ref >> 16n), Number(ref & 0xffffn), length);

  // An inode is read to its own length and no further: the root's is the last of its table.
  const rootType = inode(rootRef, 2).readUInt16LE(0);
  /** @type {{ block: number, offset: number, size: number }} */
  let listingAt;
  if (rootType === 1) {
    const head = inode(rootRef, 32);
    listingAt = { block: head.readUInt32LE(16), size: head.readUInt16LE(24), offset: head.readUInt16LE(26) };
  } else if (rootType === 8) {
    const head = inode(rootRef, 40);
    listingAt = { size: head.readUInt32LE(20), block: head.readUInt32LE(24), offset: head.readUInt16LE(34) };
  } else throw new Error(`the root inode is of type ${rootType}, not a directory`);
  if (listingAt.size < 3) throw new Error(`the root directory's size ${listingAt.size} is below the 3 every directory counts`);
  const listing = listingAt.size === 3 ? Buffer.alloc(0) : metadata(directoryTable, listingAt.block, listingAt.offset, listingAt.size - 3);

  /** @type {RootEntry[]} */
  const entries = [];
  for (let at = 0; at < listing.length;) {
    if (at + 12 > listing.length) throw new Error('the root directory ends inside a header');
    const count = listing.readUInt32LE(at) + 1;
    const start = listing.readUInt32LE(at + 4);
    at += 12;
    if (count > 256) throw new Error(`a directory header counts ${count} entries, more than the 256 one may`);
    for (let i = 0; i < count; i += 1) {
      if (at + 8 > listing.length) throw new Error('the root directory ends inside an entry');
      const offset = listing.readUInt16LE(at);
      const typeId = listing.readUInt16LE(at + 4);
      const nameSize = listing.readUInt16LE(at + 6) + 1;
      at += 8;
      if (at + nameSize > listing.length) throw new Error('the root directory ends inside a name');
      const name = listing.toString('utf8', at, at + nameSize);
      at += nameSize;
      const type = ENTRY_TYPES[typeId];
      if (type === undefined) throw new Error(`the root entry ${JSON.stringify(name)} has type ${typeId}`);
      if (name.includes('/') || name.includes('\0') || name === '.' || name === '..') throw new Error(`the root holds an entry named ${JSON.stringify(name)}`);
      entries.push({ name, type, ref: (BigInt(start) << 16n) | BigInt(offset) });
    }
  }

  /** @param {string} name */
  const read = (name) => {
    const found = entries.filter((e) => e.name === name);
    const [only] = found;
    if (found.length !== 1 || only?.type !== 'file') throw new Error(`the root holds no single regular file ${name}`);
    const ref = only.ref;
    const type = inode(ref, 2).readUInt16LE(0);
    let blocksStart = 0, size = 0, fragment = 0, fragmentOffset = 0, listAt = 0;
    if (type === 2) {
      const head = inode(ref, 32);
      blocksStart = head.readUInt32LE(16); fragment = head.readUInt32LE(20); fragmentOffset = head.readUInt32LE(24); size = head.readUInt32LE(28); listAt = 32;
    } else if (type === 9) {
      const head = inode(ref, 56);
      blocksStart = u64(head, 16); size = u64(head, 24); fragment = head.readUInt32LE(44); fragmentOffset = head.readUInt32LE(48); listAt = 56;
    } else throw new Error(`${name}'s inode is of type ${type}, not a regular file`);
    if (size > MAX_READ) throw new Error(`${name} is ${size} bytes, more than the ${MAX_READ} this check reads`);
    const whole = fragment === NO_FRAGMENT ? Math.ceil(size / blockSize) : Math.floor(size / blockSize);
    const sizes = inode(ref, listAt + 4 * whole).subarray(listAt);
    /** @type {Buffer[]} */
    const parts = [];
    let at = blocksStart;
    for (let i = 0; i < whole; i += 1) {
      const word = sizes.readUInt32LE(4 * i);
      const stored = word & 0xffffff;
      const expected = Math.min(blockSize, size - i * blockSize);
      if (stored === 0) { parts.push(Buffer.alloc(expected)); continue; }
      const raw = span(at, stored);
      const data = word & 0x1000000 ? raw : inflate(raw, blockSize);
      if (data.length !== expected) throw new Error(`${name}'s block ${i} holds ${data.length} bytes, ${expected} expected`);
      parts.push(data);
      at += stored;
    }
    if (fragment !== NO_FRAGMENT) {
      if (fragment >= fragments) throw new Error(`${name} names fragment ${fragment} of ${fragments}`);
      const pointer = u64(span(fragmentTable + 8 * Math.floor(fragment / 512), 8), 0);
      const entry = metadata(pointer, 0, (fragment % 512) * 16, 16);
      const word = entry.readUInt32LE(8);
      const raw = span(u64(entry, 0), word & 0xffffff);
      const data = word & 0x1000000 ? raw : inflate(raw, blockSize);
      const tail = size - whole * blockSize;
      if (fragmentOffset + tail > data.length) throw new Error(`${name}'s tail leaves its fragment`);
      parts.push(data.subarray(fragmentOffset, fragmentOffset + tail));
    }
    const bytes = Buffer.concat(parts);
    if (bytes.length !== size) throw new Error(`${name} read ${bytes.length} bytes, its inode says ${size}`);
    return bytes;
  };

  return { compressor, entries, read };
}

/** A little-endian u64 as a number, refused past what a number holds exactly. @param {Buffer} b @param {number} at */
function u64(b, at) {
  const v = b.readBigUInt64LE(at);
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`a 64-bit field at ${at} holds ${v}, past any image this check reads`);
  return Number(v);
}

// ── What the image must hold ─────────────────────────────────────────────────────────────────────────────────────────

/** Problems of the runtime: the bytes before the squashfs against the pinned static runtime. @param {Buffer} bytes @param {{ bytes: number, sha256: string }} [pin] */
export function runtimeProblems(bytes, pin = APPROVED_RUNTIME) {
  if (bytes.length <= pin.bytes) return [`the image is ${bytes.length} bytes, no longer than the approved static runtime's ${pin.bytes}`];
  const digest = sha256(bytes.subarray(0, pin.bytes));
  return digest === pin.sha256 ? [] : [`the first ${pin.bytes} bytes are not the approved static runtime (sha256 ${digest}, approved ${pin.sha256}): another runtime or a wrapper`];
}

/** Problems of the image root: one regular AppRun, one desktop entry and that a regular rotaris.desktop, one regular rotaris. @param {{ name: string, type: string }[]} entries */
export function entryProblems(entries) {
  /** @type {string[]} */
  const problems = [];
  const kinds = (/** @type {{ name: string, type: string }[]} */ list) => list.map((e) => `${e.name} (${e.type})`).join(', ');
  for (const name of ['AppRun', EXECUTABLE]) {
    const found = entries.filter((e) => e.name === name);
    if (found.length !== 1 || found[0]?.type !== 'file') problems.push(`the root holds ${found.length === 0 ? `no ${name}` : kinds(found)}; exactly one regular file ${name} is required`);
  }
  const desktops = entries.filter((e) => e.name.endsWith('.desktop'));
  if (desktops.length !== 1 || desktops[0]?.name !== DESKTOP_FILE || desktops[0]?.type !== 'file') problems.push(`the root holds ${desktops.length === 0 ? 'no desktop entry' : kinds(desktops)}; exactly one regular ${DESKTOP_FILE} is required`);
  return problems;
}

/**
 * Problems of the desktop entry: LF text with one group, `[Desktop Entry]`, and one Exec key, `Exec=AppRun %U`. A
 * second group (a desktop action carries an Exec of its own) or a second Exec, localised or not, is refused.
 * @param {Buffer} bytes
 */
export function desktopProblems(bytes) {
  if (bytes.includes(0x0d) || bytes.includes(0x00)) return ['the desktop entry holds a carriage return or a NUL'];
  const lines = bytes.toString('utf8').split('\n').filter((l) => l.trim() !== '' && !l.startsWith('#'));
  /** @type {string[]} */
  const problems = [];
  const groups = lines.filter((l) => l.startsWith('['));
  if (groups.length !== 1 || lines[0] !== '[Desktop Entry]') problems.push(`the desktop entry's groups are ${JSON.stringify(groups)}; exactly [Desktop Entry], first, is required`);
  const execs = lines.filter((l) => /^Exec\s*[[=]/.test(l));
  if (execs.length !== 1 || execs[0] !== DESKTOP_EXEC) problems.push(`the desktop entry's Exec lines are ${JSON.stringify(execs)}; exactly ${JSON.stringify(DESKTOP_EXEC)} is required`);
  return problems;
}

/**
 * @typedef {{ ok: boolean, problems: string[], file: string, sha256: string | null, bytes: number | null, compressor: string | null, appRunSha256: string | null, desktopSha256: string | null }} Verdict
 */

/**
 * The verdict on one AppImage, read once and named by its SHA-256. `runtime` is the pinned runtime but in the tests.
 * @param {string} file
 * @param {{ runtime?: { bytes: number, sha256: string } }} [options]
 * @returns {Verdict}
 */
export function verifyAppImageLauncher(file, { runtime = APPROVED_RUNTIME } = {}) {
  /** @type {Verdict} */
  const verdict = { ok: false, problems: [], file, sha256: null, bytes: null, compressor: null, appRunSha256: null, desktopSha256: null };
  const refuse = (/** @type {string[]} */ problems) => { verdict.problems.push(...problems); return verdict; };
  const notRegular = `${file} is not a regular file (a symbolic link or another kind is refused, not followed)`;
  const unreadable = (/** @type {unknown} */ e) => `${file} is not a regular file the check can read: ${/** @type {Error} */ (e).message}`;
  // One descriptor, opened without following a final link and without waiting on a FIFO, is what is judged and read.
  let fd;
  try {
    fd = openSync(file, READ_NOFOLLOW);
  } catch (e) {
    const code = /** @type {{ code?: string }} */ (e).code;
    return refuse([code === 'ELOOP' || code === 'EMLINK' ? notRegular : unreadable(e)]);
  }
  let bytes;
  try {
    if (!fstatSync(fd).isFile()) return refuse([notRegular]);
    bytes = readFileSync(fd);
  } catch (e) {
    return refuse([unreadable(e)]);
  } finally {
    closeSync(fd);
  }
  verdict.sha256 = sha256(bytes);
  verdict.bytes = bytes.length;
  const runtimeFound = runtimeProblems(bytes, runtime);
  if (runtimeFound.length > 0) return refuse(runtimeFound);
  try {
    const root = readSquashfsRoot(bytes.subarray(runtime.bytes));
    verdict.compressor = root.compressor;
    const layout = entryProblems(root.entries);
    if (layout.length > 0) return refuse(layout);
    const appRun = root.read('AppRun');
    const desktop = root.read(DESKTOP_FILE);
    verdict.appRunSha256 = sha256(appRun);
    verdict.desktopSha256 = sha256(desktop);
    /** @type {string[]} */
    const problems = [];
    if (!appRun.equals(approvedLauncherBytes())) problems.push(`AppRun is not the approved launcher (sha256 ${verdict.appRunSha256}, approved ${APPROVED_LAUNCHER.sha256})`);
    problems.push(...desktopProblems(desktop));
    if (problems.length > 0) return refuse(problems);
  } catch (e) {
    return refuse([`the image cannot be read: ${/** @type {Error} */ (e).message}`]);
  }
  verdict.ok = true;
  return verdict;
}
