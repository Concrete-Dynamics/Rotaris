/**
 * Linux packaging is wired through package-platform.mjs (ADR-0066, 2026-11-06); macOS stays prepared only.
 * IC-3 binds macOS alone. PD-STARTUP-001 still excludes both keys from publication.
 * The original R-080 preparation is now used by pnpm package on linux/x64; the Windows path is unchanged.
 * These configurations are held against their requirements by platform-targets.test.ts:
 *
 *   macos-arm64   REQ-STARTUP-014 (identifier `ai.rotaris.app`), REQ-STARTUP-022 (a compressed disk image, native ARM64
 *                 only, its volume `Rotaris <version>`, an /Applications link), REQ-STARTUP-023 (no code signature, no
 *                 notarization)
 *   linux-x86_64  REQ-STARTUP-024 (an AppImage that runs unextracted on unmodified Ubuntu 24.04; its desktop entry),
 *                 ESC-11 option (b): the stable line pins the static runtime explicitly
 *
 * Names are the authority's and are written as literals, as `artifact-names.mjs` writes the installer's, because
 * electron-builder's `${version}` is the version normalised (`0.1.0rc1` → `0.1.0-rc1`); so is the disk image's volume
 * name, which REQ-STARTUP-022 makes carry the version.
 *
 * WHAT IS NOT DECIDED HERE (Linux: ADR-0066 AC-1..AC-4; macOS: IC-3): whether the static runtime launches on a host that never had
 * `libfuse.so.2` (spike 12); the two artifacts' first paint (spike 17); ADR-0056's load proof on a macOS and a Linux
 * runner, whose Linux wiring still awaits execution; the instance claim on both. OQ-450 asks what REQ-STARTUP-014's
 * lower-case bundle name and REQ-STARTUP-023's "no code signature" mean for an ARM64 bundle. The icon is O-4's.
 *
 * Plain ESM, like `artifact-names.mjs`, importing the naming authority by path.
 */
import { artifactName, parseReleaseVersion } from '../../../../tools/release-naming/src/index.ts';

/**
 * Per platform key: the artifact kind, the GitHub-hosted runner the release matrix would use, the configuration keys the
 * artifact's name is written to, and the configuration merged over `electron-builder.yml`.
 *
 * The runners: REQ-STARTUP-025 builds the AppImage against the oldest supported base, so the Linux runner is pinned to
 * Ubuntu 24.04 rather than `ubuntu-latest`, which moves; REQ-STARTUP-022's native ARM64 build needs an Apple-silicon
 * runner, pinned for the same reason.
 */
export const PREPARED_TARGETS = Object.freeze({
  'macos-arm64': {
    kind: 'dmg',
    runner: 'macos-15',
    nameKeys: ['mac.artifactName', 'dmg.artifactName'],
    alsoNames: [],
    config: {
      mac: {
        target: [{ target: 'dmg', arch: ['arm64'] }],
        // REQ-STARTUP-014.
        appId: 'ai.rotaris.app',
        category: 'public.app-category.developer-tools',
        // REQ-STARTUP-023: no code signature and no notarization ticket. `null` skips signing outright (OQ-450 (b)).
        identity: null,
        notarize: false,
      },
      dmg: {
        // REQ-STARTUP-022: compressed, with the drag-to-install link to /Applications beside the bundle.
        format: 'UDZO',
        contents: [
          { x: 130, y: 220 },
          { x: 410, y: 220, type: 'link', path: '/Applications' },
        ],
      },
    },
  },
  'linux-x86_64': {
    kind: 'appimage',
    runner: 'ubuntu-24.04',
    nameKeys: ['linux.artifactName', 'appImage.artifactName'],
    // PD-STARTUP-013: the Debian package the same electron-builder run makes beside the AppImage, named by the authority.
    alsoNames: [{ key: 'deb.artifactName', kind: 'deb' }],
    config: {
      // ESC-11, option (b): the stable line (app-builder-lib 26.15.3) admits `toolsets.appimage` "1.0.3", the static
      // runtime that needs no `libfuse.so.2`. Its default, "0.0.0", is the legacy FUSE 2 runtime, and with it the tool
      // writes `--no-sandbox` into the desktop entry's Exec line unconditionally (`AppImageTarget.js`); with "1.0.3" it
      // writes none. The AppRun it generates added the switch wherever `unshare -Ur true` failed, which is not the
      // behaviour ESC-11 chose (ADR-0054 part 6's note of 2026-12-15): `patches/app-builder-lib@26.18.0.patch` makes it
      // write a launcher that never disables the sandbox, and the build hook refuses an image carrying any other
      // (`lib/appimage-launcher.mjs`). 26.x labels "1.0.3" a beta; spike 12 measures it on a host that never had the
      // legacy library (ADR-0066 AC-1).
      toolsets: { appimage: '1.0.3' },
      linux: {
        target: [{ target: 'AppImage', arch: ['x64'] }, { target: 'deb', arch: ['x64'] }],
        // REQ-STARTUP-024's categories, `Development;IDE;`. electron-builder writes this value into `Categories=` over the
        // desktop entry's own, and appends the closing semicolon: with 'Development' alone the first package read
        // `Categories=Development;` (2026-11-17).
        category: 'Development;IDE',
        // The Debian package's control fields (PD-STARTUP-013). A package without a maintainer is refused by the tool.
        maintainer: 'Concrete Dynamics <info@concrete-dynamics.com>',
        vendor: 'Concrete Dynamics',
        synopsis: 'Carries a coding task to a result in your project folder with a team of AI agents',
        description: 'A desktop application that carries a task through to a result in your project folder with a team of AI agents you can watch, steer and stop.',
        // The packed executable's name. Left to electron-builder it is derived from the package's name, `@rotaris/desktop`,
        // and came out `@rotarisdesktop` at the Linux build's first execution (2026-11-17, ADR-0066): the fuse check, which
        // reads `linux-unpacked/rotaris`, found no executable and refused the build. The name is the product's, lower case.
        executableName: 'rotaris',
        // REQ-STARTUP-024's application icon. electron-builder's icon tool reads PNG, SVG and ICNS and refused the
        // Windows `icon.ico` at the first execution; `resources/icons/` holds the same seven images (O-4's, 16 to 256 px),
        // taken out of that file one by one and written as `<size>x<size>.png`, the set the tool expects of a directory.
        icon: 'resources/icons',
        // REQ-STARTUP-024's desktop entry. Exec is electron-builder's (`AppRun %U`): `%U` passes the directory a file
        // manager hands over, which REQ-STARTUP-041 (a) reads as the opened workspace; `inode/directory` is what makes
        // a folder's "open with" offer the application at all.
        desktop: {
          entry: {
            Type: 'Application',
            Name: 'Rotaris',
            Terminal: 'false',
            Categories: 'Development;IDE;',
            MimeType: 'inode/directory;',
          },
        },
      },
    },
  },
});

/** The macOS volume name REQ-STARTUP-022 fixes: `Rotaris <version>`, the declared text, never the normalised one. */
/** @param {string} version */
export function dmgVolumeName(version) {
  return `Rotaris ${parseReleaseVersion(version).version}`;
}

/** @param {Record<string, any>} target @param {string} dotted @param {unknown} value */
function setPath(target, dotted, value) {
  const [section = '', field = ''] = dotted.split('.');
  target[section] = { ...(target[section] ?? {}), [field]: value };
}

/**
 * The configuration a build host for `platform` would run with: `base` (the parsed `electron-builder.yml`) with the
 * prepared sections merged over it section by section, and the artifact's name — and, for the disk image, its volume
 * name — written as literals from the declared `version`. A new object; `base` is not touched. A name already present
 * in `base` is refused, as `configurationWithNames` refuses one, so no `${version}` template can return through here.
 * `windows-x64` is not prepared, it is live: its configuration is `artifact-names.mjs`'s.
 * @param {Record<string, any>} base the parsed `electron-builder.yml`
 * @param {string} platform
 * @param {string} version
 */
export function preparedConfiguration(base, platform, version) {
  const target = PREPARED_TARGETS[/** @type {keyof typeof PREPARED_TARGETS} */ (platform)];
  if (!target) throw new Error(`"${platform}" has no prepared configuration; the prepared platform keys are ${Object.keys(PREPARED_TARGETS).join(', ')}`);
  const declared = parseReleaseVersion(version).version;
  const out = { ...base };
  for (const [section, value] of Object.entries(target.config)) {
    out[section] = value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...(base[section] ?? {}), ...value } : value;
  }
  const name = artifactName(declared, target.kind);
  for (const key of target.nameKeys) {
    const [section = '', field = ''] = key.split('.');
    const present = base[section] && base[section][field];
    if (present !== undefined && present !== null) throw new Error(`REQ-STARTUP-031: the configuration already sets ${key} ("${present}"); the artifact names are rendered from the declared version and composed nowhere else`);
    setPath(out, key, name);
  }
  for (const extra of target.alsoNames ?? []) {
    const [section = '', field = ''] = extra.key.split('.');
    const present = base[section] && base[section][field];
    if (present !== undefined && present !== null) throw new Error(`REQ-STARTUP-031: the configuration already sets ${extra.key} ("${present}"); the artifact names are rendered from the declared version and are not written in the configuration`);
    setPath(out, extra.key, artifactName(declared, extra.kind));
  }
  if (target.kind === 'dmg') setPath(out, 'dmg.title', dmgVolumeName(declared));
  return out;
}
