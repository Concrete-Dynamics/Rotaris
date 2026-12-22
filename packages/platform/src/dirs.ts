import { homedir } from 'node:os';
import { posix, win32 } from 'node:path';

/**
 * REQ-STARTUP-145 — per-user directories for the application name `rotaris`.
 *
 * Three separate per-user stores, not interchangeable (constraint D-04): a
 * configuration directory, a different data directory, and a preference
 * store whose key set is closed (the last is main's, ADR-0042).
 *
 * "Which per-user location is meant": where a platform offers a replicated
 * location and a machine-local one, THIS is the machine-local one, and it
 * governs over the platform's own default. On Windows that is
 * `%LOCALAPPDATA%`, never `%APPDATA%` (roaming). Conformance is decided by
 * the directories the product actually writes to, so this module is the only
 * source of them and the composition roots never call `app.getPath` for data.
 */
export interface UserDirs {
  /** The user edits what lives here (global configuration). */
  readonly config: string;
  /** Machine-local, never replicated: workspace stores, credentials, the instance record, the machine identifier. */
  readonly data: string;
}

export interface DirEnv {
  readonly platform: NodeJS.Platform;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
}

export function resolveUserDirs(e: DirEnv = { platform: process.platform, env: process.env, home: homedir() }): UserDirs {
  const name = 'rotaris';
  // The platform is a PARAMETER, so the separator is decided by IT and never by the host the code happens to run
  // on. Reading `node:path`'s host-bound `join` here made the Windows answer depend on whether the caller was
  // running Windows, which is the one thing a platform parameter exists to take out of the question.
  const { join } = e.platform === 'win32' ? win32 : posix;
  switch (e.platform) {
    case 'win32': {
      const local = localAppDataDirectory(e.env['LOCALAPPDATA'], join(e.home, 'AppData', 'Local'));
      // Both under the LOCAL profile: the roaming half is exactly what the requirement excludes.
      // REQ-CONFIG-001 spells the global configuration scope `%LOCALAPPDATA%\rotaris\rotaris\`; until 2026-09-29 this
      // answered `rotaris\config`, a name the requirement never spells (repaired under R-067;
      // `docs/archive/defects/the-windows-global-configuration-directory-is-not-the-one-req-config-001-spells.md`).
      // No earlier directory is adopted (REQ-STARTUP-145; REQ-CONFIG-058, withdrawn: there is no earlier name). The data directory is the sibling `rotaris\data`, so the two stay
      // different directories (D-04).
      return { config: join(local, name, name), data: join(local, name, 'data') };
    }
    case 'darwin':
      return {
        config: join(e.home, 'Library', 'Application Support', name),
        // ~/Library/Application Support may be synchronised by the platform's own account features;
        // ~/Library/Caches is purgeable. The machine-local, non-purgeable choice is the data directory
        // under Application Support with the sync attribute handled at store creation (IC-3 item 4).
        data: join(e.home, 'Library', 'Application Support', name, 'data'),
      };
    // Every other platform takes the XDG layout (R-091 names them, so a platform the runtime adds is placed on purpose).
    case 'aix': case 'android': case 'freebsd': case 'haiku': case 'linux': case 'openbsd': case 'sunos': case 'cygwin': case 'netbsd':
    default: {
      const config = xdgBaseDirectory(e.env['XDG_CONFIG_HOME'], join(e.home, '.config'));
      const data = xdgBaseDirectory(e.env['XDG_DATA_HOME'], join(e.home, '.local', 'share'));
      return { config: join(config, name), data: join(data, name) };
    }
  }
}

/**
 * An XDG base-directory variable's value, or its default where the XDG Base Directory Specification says the variable does
 * not name one: "either not set or empty" takes the default, and "all paths set in these environment variables must be
 * absolute. If an implementation encounters a relative path in any of these variables it should consider the path invalid
 * and ignore it." The one reading of the configuration and data homes, so `resolveUserDirs` and `resolvePreferenceRoot` never
 * part over them. Until finacc3 the first read the variables with `??` and the second with `||`, so `XDG_CONFIG_HOME=` put
 * the configuration directory at the relative path `rotaris` while the preference store fell back to `~/.config`
 * (`docs/archive/defects/an-empty-xdg-config-home-puts-the-configuration-directory-at-a-relative-path.md`); until fin30 a
 * relative value was still used as it stood, so the per-user directories landed under the working directory
 * (`docs/archive/defects/a-relative-xdg-config-home-or-xdg-data-home-is-used-as-it-stands.md`). The variables are read off
 * Windows and macOS alone, so "absolute" is POSIX's: a Windows spelling such as `D:/x` names nothing a POSIX launch can resolve.
 * `XDG_CONFIG_HOME` and `XDG_DATA_HOME` are two of REQ-STARTUP-147's platform-convention directory variables (amended
 * 2026-10-13, OQ-247): each locates a directory and decides nothing else.
 */
export function xdgBaseDirectory(value: string | undefined, fallback: string): string {
  return value === undefined || value === '' || !posix.isAbsolute(value) ? fallback : value;
}

/**
 * `LOCALAPPDATA`'s value, or `<home>\AppData\Local` where it names no directory: unset, empty, or relative (`rel`, or `C:rel`,
 * which is relative to drive C's current directory). The one reading of it, so `resolveUserDirs` and `resolvePreferenceRoot`
 * never part over it. Until fin30 both took it with `??`, so `set LOCALAPPDATA=` put the configuration directory, the data
 * directory and the preference store at `rotaris\rotaris`, `rotaris\data` and `Rotaris\Rotaris`, relative to the working
 * directory (`docs/archive/defects/an-empty-localappdata-puts-the-per-user-directories-at-a-relative-path.md`). REQ-STARTUP-145's
 * per-user location is never one relative to wherever the application happened to be started.
 * `LOCALAPPDATA` is one of REQ-STARTUP-147's platform-convention directory variables (amended 2026-10-13, OQ-247): it
 * locates the machine-local per-user root and decides nothing else.
 *
 * "Absolute" here is fully qualified: a drive letter and a separator (`C:\x`), or a UNC share (`\\server\share\x`). Until
 * fin34 it was `win32.isAbsolute`, which also accepts a value rooted at no drive (`\Local`) — absolute to whichever drive
 * the process's working directory is on, so it moved with the working drive.
 */
const FULLY_QUALIFIED_WINDOWS = /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/;
export function localAppDataDirectory(value: string | undefined, fallback: string): string {
  return value === undefined || value === '' || !FULLY_QUALIFIED_WINDOWS.test(value) ? fallback : value;
}

/** Fixed sub-locations inside the data directory. Fixed-length by construction where a path budget matters (ADR-0058 c.13). */
export function dataLayout(dirs: UserDirs, platform: NodeJS.Platform = process.platform) {
  // The platform is a PARAMETER for the same reason `resolveUserDirs` takes one: the spelling of a
  // sub-location is decided by the platform the answer is FOR, not by the host the code runs on. In
  // production the two always agree (every caller passes no platform). A bare host-bound `join` here
  // spelled the Windows answer with POSIX separators whenever the question was asked off Windows.
  const { join } = platform === 'win32' ? win32 : posix;
  return {
    workspaces: join(dirs.data, 'workspaces'),
    instanceRecord: join(dirs.data, 'instance.json'),
    /**
     * PD-WORKSPACE-011 — the general workspace: the one folder the product keeps for work that belongs to no project
     * (clearing up the computer, installing an application). A launch that carries no folder and remembers none opens on it,
     * where REQ-SHELL-010 (c) opened the directory the application happened to be started in. Machine-local and per user
     * (REQ-STARTUP-145), and never a place the user's own files already are. This is the single spelling of where it is;
     * whether a given folder IS it is asked with `samePath` against this answer.
     */
    generalWorkspace: join(dirs.data, 'general-workspace'),
    /**
     * The update path's per-user directory (REQ-STARTUP-171, REQ-STARTUP-178; PD-STARTUP-008): the pending update's record
     * `pending.json` and its `<version>/` directory (the exact manifest and signature bytes, the verified asset, a download's
     * `.partial` while it runs), and an earlier build's `installer-handoff.json` until the cleanup removes it. Main's alone.
     */
    updates: join(dirs.data, 'updates'),
    /** PD-NOTIFY-003: the notification bell's entries, kept across restarts. Main's alone. */
    notices: join(dirs.data, 'notices.json'),
    machineId: join(dirs.data, 'machine-id'),
    // REQ-PROVIDER-014 fixes `tokens/`; the name reserved here before the store was built was `credentials`,
    // which no requirement names — corrected when ADR-0029 was first executed (Part K, 2026-09-05).
    tokens: join(dirs.data, 'tokens'),
    /**
     * PD-CONFIG-010: the dictation endpoint's bearer, in its own directory beside the credential store and never within it —
     * REQ-PROVIDER-063's shape for a bearer token that is not a provider credential, and for the reason it states there.
     */
    dictation: join(dirs.data, 'dictation'),
    /**
     * Chromium's own profile — `Local State`, `Preferences`, the caches, local and session storage, `Crashpad` — which
     * every launch writes. REQ-STARTUP-145 decides conformance by the directories the product actually writes to, and
     * Electron's default (`$XDG_CONFIG_HOME/<name>` taken as it stands, `%APPDATA%\<name>` on Windows, the roaming profile)
     * is not one of them, so main places it here, under the machine-local data directory, before `app` is ready
     * (`placeChromiumProfile`, `apps/desktop/src/main/chromium-profile.ts`;
     * `docs/archive/defects/electrons-own-profile-is-written-outside-the-per-user-directories.md`).
     */
    chromiumProfile: join(dirs.data, 'chromium'),
  } as const;
}

/** Per-workspace state lives at `<workspace>/.rotaris/` and nowhere else (D-03). */
export const WORKSPACE_SCOPE_DIR = '.rotaris' as const;
export const WORKSPACE_ID_FILE = 'workspace-id' as const;
