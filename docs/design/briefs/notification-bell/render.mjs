// Renders `notification-bell.mock.html` to the PNGs beside it, with the product's own stylesheets and the tokens of
// `themes.ts`, projected into `.ui-review/notification-bell/tokens.css` (git-ignored). Design only (PD-NOTIFY-002).
//   node docs/design/briefs/notification-bell/render.mjs [scene …]      Needs Node 24 and google-chrome on PATH.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const { resolveTheme, themeCustomProperties } = await import(pathToFileURL(join(repo, 'packages/contracts/src/theme/themes.ts')).href);
const out = join(repo, '.ui-review/notification-bell');
mkdirSync(out, { recursive: true });
const lines = Object.entries(themeCustomProperties(resolveTheme('rotaris-dim'))).map(([name, value]) => `  ${name}: ${value};`);
writeFileSync(join(out, 'tokens.css'), `:root {\n${lines.join('\n')}\n  color-scheme: dark;\n}\n`);

/** Scene → window size; 1000×680 is the minimum window. */
const SCENES = { panel: [1400, 900], 'corner-top': [1000, 680], 'corner-bottom': [1000, 680], rest: [1400, 900], empty: [1400, 900], minimum: [1000, 680], elsewhere: [1400, 900] };
const wanted = process.argv.slice(2);
const page = pathToFileURL(join(here, 'notification-bell.mock.html')).href;
for (const [scene, [width, height]] of Object.entries(SCENES)) {
  if (wanted.length > 0 && !wanted.includes(scene)) continue;
  const png = join(here, `notification-bell-${scene}.png`);
  execFileSync('google-chrome', [
    '--headless=new', '--hide-scrollbars', '--allow-file-access-from-files', '--force-device-scale-factor=1',
    '--virtual-time-budget=1500', `--window-size=${width},${height}`, `--screenshot=${png}`, `${page}?scene=${scene}`,
  ], { stdio: 'ignore', timeout: 20_000 });
  console.log(png);
}
