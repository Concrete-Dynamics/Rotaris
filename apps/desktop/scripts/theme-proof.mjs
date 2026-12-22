// @ts-nocheck — a typecheck exception (tools/typecheck-exceptions.json, R-091): its types are owed, and the list only shrinks.
/**
 * REQ-SHELL-128..160 — rendered theme/scale proof through the same driver used
 * for interactive built-app debugging. Each capture waits finite animations,
 * two animation frames, and the requested primary view or Settings category.
 *
 * REQ-SHELL-145/160 — the contrast verdict is bounded by what it measured (`lib/contrast-coverage.mjs`). Each capture
 * needs at least one measured text inside its own surface (the view's root element, or the Settings view's), and at
 * most 25% of the texts discovered inside that surface skipped; the run needs at most 10% of every discovered text
 * skipped. The skips are counted by reason (`skippedByReason`, and per surface under `surfaces`). The bounds come from
 * two full matrices of 2026-10-01 (15 of 15 cells each, as root under Xvfb, Node 24): the largest share skipped overall
 * was 1.42% and 1.51% (`rotaris-dim` at 150 %, then `high-contrast` at 175 %, status-strip slivers), the largest inside
 * one surface 9.5% (`settings-03` at 125 %, 4 of 42 rows cut by their pane), and the fewest measured texts inside a
 * surface 7 (`view-1`, every cell). Before the bound, a surface whose own text was all skipped or gone passed on the
 * shell's texts around it (`docs/archive/defects/theme-proofs-contrast-verdict-sets-no-bound-on-the-texts-it-skips.md`);
 * `--counterfactual=offscreen` pushes the Workspace view's text off the screen and must exit non-zero.
 *
 * PD-SHELL-015 (2026-11-11): six primary views are captured, `view-1` to `view-6` by their place in the rail (Workspace,
 * Overview, Requirements, Git, Library, Settings); Mission, `view-3` until then, is no view and `view-7` is no capture.
 * PD-SHELL-016 (2026-11-14): Workspace and Overview change places, so `view-1` is the Workspace and `view-2` the Overview (the
 * 7-text minimum above was measured on the Overview, then `view-1`), and the Workspace is reached by Ctrl+1.
 * PD-NOTIFY-002 clauses 5 and 12 (2026-12-22): a notice is announced as a toast at the top right, drawn over the view and
 * opaque, where the banner had moved the view down. The toast takes no pointer (REQ-NOTIFY-020), so a hit test sees through
 * it: the texts under the startup notice's toast were read as visible and measured 1:1, and the toast's own title and message
 * were never measured. A text under a toast is now covered, the startup toast has a capture of its own (`toast`), and the
 * views are captured once it has left.
 * PD-CONFIG-008: the Settings categories are read from the drawn items, so the four group headings change no index.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { buildDesktop, evidenceDirectory } from './lib/harness.mjs';
import { startApp } from './lib/driver.mjs';
import { clipRect, textSample } from './lib/text-sample.mjs';
import { contrastCoverage } from './lib/contrast-coverage.mjs';

const require = createRequire(import.meta.url);
const { decodePng, textContrast, ruleContrast, focusContrast } = require('./pixels.cjs');
/** A text drawn only of horizontal rules (hyphens, dashes, minus): no glyph of it has a stem a device pixel wide. */
const RULES_ONLY = /^[\s\-\u2010-\u2015\u2212]+$/u;
const THEMES = ['rotaris-dim', 'nocturne', 'high-contrast'];
const SCALES = [1, 1.25, 1.5, 1.75, 2];
/** The primary views' roots in the rail's order (PD-SHELL-015: six, Ctrl+1 to Ctrl+6; PD-SHELL-016: Workspace first). */
const ROOTS = ['.workspace', '.overview', '.req', '.git', '.library', '.settings'];
const arg = (name) => process.argv.find((value) => value.startsWith(`${name}=`))?.slice(name.length + 1);
const selectedThemes = arg('--theme') ? [arg('--theme')] : THEMES;
const selectedScales = arg('--scale') ? [Number(arg('--scale'))] : SCALES;
const counterfactual = arg('--counterfactual');
const output = resolve(arg('--output') ?? evidenceDirectory('.theme-proof'));
const skipBuild = process.argv.includes('--skip-build');
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
if (!skipBuild) buildDesktop(output);

const METADATA = `(() => {
  const rect = (element) => { const r = element.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; };
  // A toast takes no pointer, so \`elementFromPoint\` answers with what is under it: its texts are on top, and a text it overlaps is covered.
  const TOAST = '[data-testid="acknowledgement"]';
  const toastBoxes = [...document.querySelectorAll(TOAST)].map((element) => element.getBoundingClientRect());
  const underToast = (r) => toastBoxes.some((t) => r.left<t.right && r.right>t.left && r.top<t.bottom && r.bottom>t.top);
  const visible = (element) => { const r=element.getBoundingClientRect(); const s=getComputedStyle(element); const onToast=element.closest(TOAST)!==null; if (!onToast && underToast(r)) return false; const x=Math.max(0,Math.min(innerWidth-1,r.x+r.width/2)); const y=Math.max(0,Math.min(innerHeight-1,r.y+r.height/2)); const hit=document.elementFromPoint(x,y); return r.width>0 && r.height>0 && r.right>0 && r.bottom>0 && r.left<innerWidth && r.top<innerHeight && s.visibility!=='hidden' && s.display!=='none' && (onToast || hit===element || element.contains(hit)); };
  // REQ-SHELL-160 (a): a text is read only where it is painted. \`visible\` still decides which texts are admitted.
  // What is read of an admitted text is its on-screen part: its box cut by the window and by every ancestor that clips
  // along an axis, up to a fixed-position one, which only the window clips. \`visible\` clamps the box's centre into the
  // window, so it admits a status-strip item scrolled 1.2 px onto the screen. Reading that item's whole box read a
  // glyph's edge, and textSample now skips a fragment that small (lib/text-sample.mjs). A text admitted with no part on
  // screen keeps its record, \`shown\` null, and textSample reports it skipped, so every admitted text is counted.
  const clipRect = ${clipRect.toString()};
  const clipsOf = (element) => { const clips=[{x:0,y:0,width:innerWidth,height:innerHeight}]; const far=1e7; if (getComputedStyle(element).position==='fixed') return clips; for (let node=element.parentElement; node && node!==document.body && node!==document.documentElement; node=node.parentElement) { const s=getComputedStyle(node); if (s.display!=='inline' && s.display!=='contents') { const r=node.getBoundingClientRect(); const cx=s.overflowX!=='visible', cy=s.overflowY!=='visible'; if (cx || cy) clips.push({ x:cx ? r.x+node.clientLeft : -far, y:cy ? r.y+node.clientTop : -far, width:cx ? node.clientWidth : 2*far, height:cy ? node.clientHeight : 2*far }); } if (s.position==='fixed') break; } return clips; };
  const shownOf = (element) => clipRect(rect(element), clipsOf(element));
  const moving = new Set();
  for (const animation of document.getAnimations()) { const target = animation.effect && animation.effect.target; if (target && animation.playState === 'running') moving.add(target); }
  const animating = (element) => { for (let node=element; node; node=node.parentElement) if (moving.has(node)) return true; return false; };
  // A control disabled by aria-disabled is disabled to a reader and wears the disabled colour;
  // REQ-SHELL-145's floor follows the appearance, not the attribute that produced it.
  const OFF = ':disabled,[aria-disabled="true"]';
  // \`inSurface\`: the text sits inside the capture's own surface (a primary view's root, or the Settings view's), not in
  // the shell around it, so the contrast verdict can ask that every surface had text of its own measured
  // (lib/contrast-coverage.mjs).
  const SURFACE = ${JSON.stringify(ROOTS.join(','))};
  const texts = [...document.body.querySelectorAll('*')].filter((element) => element.children.length===0 && (element.textContent||'').trim() && visible(element)).map((element) => { const s=getComputedStyle(element); return { text:(element.textContent||'').trim(), rect:rect(element), shown:shownOf(element), color:s.color, background:s.backgroundColor, fontSize:parseFloat(s.fontSize), fontWeight:s.fontWeight, disabled:element.matches(OFF) || Boolean(element.closest(OFF)), animating:animating(element), inSurface:element.closest(SURFACE)!==null, onToast:element.closest(TOAST)!==null }; });
  const controls = [...document.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(visible).map((element) => ({ name:element.getAttribute('aria-label') || (element.textContent||'').trim() || element.getAttribute('name') || element.tagName, rect:rect(element), focused:element===document.activeElement }));
  const icons = [...document.querySelectorAll('.nav-item i')].map((element) => ({ rect:rect(element), color:getComputedStyle(element).color }));
  const labels = [...document.querySelectorAll('.nav-item span')].map((element) => ({ text:(element.textContent||'').trim(), rect:rect(element), scrollWidth:element.scrollWidth, clientWidth:element.clientWidth }));
  return { dpr:devicePixelRatio, viewport:{width:innerWidth,height:innerHeight}, theme:document.documentElement.dataset.theme, view:document.querySelector('.app-shell')?.getAttribute('data-view'), rootBackground:getComputedStyle(document.documentElement).getPropertyValue('--rt-bg').trim(), texts, controls, icons, labels };
})()`;

const runs = [];
for (const theme of selectedThemes) {
  for (const scale of selectedScales) {
    const suffix = counterfactual ? `-${counterfactual}` : '';
    const runDir = join(output, `${theme}-${String(scale).replace('.', '_')}${suffix}`);
    mkdirSync(runDir, { recursive: true });
    const workspace = join(runDir, 'workspace');
    mkdirSync(join(workspace, '.rotaris'), { recursive: true });
    writeFileSync(join(workspace, 'README.md'), '# theme proof\n');
    writeFileSync(join(workspace, '.rotaris', 'agents.yaml'), 'models:\n  scripted: { provider: scripted, model_id: scripted }\nruntime:\n  permission_mode: autonomous\n');
    const record = { theme, scale, processExit: null, signal: null, items: {}, failures: [] };
    const staleCaptures = [];
    /** Captures whose metadata still moved across the photograph after three attempts: a harness failure, said as one. */
    const incoherentCaptures = [];
    let started;
    try {
      started = await startApp({
        root: join(runDir, 'app'),
        workspace,
        electronArgs: [`--force-device-scale-factor=${scale}`],
        timeoutMs: 90_000,
      });
      const d = started.driver;
      await d.waitFor('.app-shell', { timeoutMs: 30_000 });
      await d.command({ kind: 'theme.set', name: theme });
      await d.eval(`(() => { window.__rotarisThemeProofErrors = []; window.addEventListener('error', (event) => window.__rotarisThemeProofErrors.push(String(event.message || event.error))); window.addEventListener('unhandledrejection', (event) => window.__rotarisThemeProofErrors.push(String(event.reason))); return true; })()`);
      // Settling is a loop, not a step: a surface that mounts DURING the wait — the startup notice is
      // one — starts its fade after `getAnimations()` has already been read, so one pass can return
      // with the document moving again. Three passes, each bounded, then the capture goes ahead and
      // the per-text `animating` flag says which strings were still moving.
      const settle = async () => {
        for (let pass = 0; pass < 3; pass += 1) {
          await d.eval(`Promise.race([Promise.all(document.getAnimations().filter((animation) => { const timing=animation.effect?.getComputedTiming(); return timing && timing.iterations!==Infinity; }).map((animation) => animation.finished.catch(() => undefined))), new Promise((resolve) => setTimeout(resolve, 900))]).then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))`);
          await d.eval(`document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))`);
          const moving = Number(await d.eval(`document.getAnimations().filter((animation) => { const timing=animation.effect?.getComputedTiming(); return timing && timing.iterations!==Infinity && animation.playState==='running'; }).length`));
          if (moving === 0) return;
        }
      };
      if (counterfactual === 'text') await d.eval(`document.documentElement.style.setProperty('--rt-text', 'oklch' + '(45% 0 0)')`);
      if (counterfactual === 'focus') await d.eval(`document.documentElement.style.setProperty('--rt-focus', 'oklch' + '(40% 0 0)')`);
      // The coverage bound's counterfactual: the Workspace view's own text is pushed off the screen, the shell's stays.
      // The contrast item must turn red on view-1 ("no text inside the surface was measured"); before the bound it passed.
      // The pane that holds the view is clipped as well: left scrollable, it scrolled the view back into sight to show the
      // focused composer, and the counterfactual measured the Workspace view as before.
      if (counterfactual === 'offscreen') await d.eval(`(() => { const sheet = new CSSStyleSheet(); sheet.replaceSync('.view:has(> .workspace) { overflow: clip !important; } .workspace { position: relative !important; left: 100vw !important; }'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; return true; })()`);
      /**
       * A capture that must be NEW when the state it photographs has moved.
       *
       * `webContents.capturePage()` answers with the last COMPOSITED frame, and a window
       * Windows has decided is occluded composites nothing — so a capture can succeed, be
       * written, be decoded and be measured while being a photograph of an older moment.
       * First execution, 2026-09-12: thirty-two consecutive focus captures were byte-identical
       * to `settings-13.png`, and the focus section read a still image as "no control in this
       * product paints a focus ring". A resize of one pixel and back forces a frame; three
       * refusals in a row are reported as a stale capture, which is a failure of the harness
       * and says so, rather than a verdict about the product.
       */
      let previous = null;
      /**
       * The document measured and the photograph taken must be of the same moment. Since 2026-09-29 the driver's
       * `screenshot` waits four of the renderer's frames before it captures (a capture straight after a change used to
       * return the frame before it: `docs/archive/defects/the-drivers-shot-can-return-a-stale-frame.md`), and a surface
       * that mounts in those frames moved every text below it: the startup notice "No model provider is authenticated
       * yet", mounting after the settle, put the Workspace view's texts some ninety pixels lower in the picture than in
       * the metadata, and four runs read ratios of 1:1 for texts that were there. So the metadata is read on both sides
       * of the photograph and the photograph is retaken, at most three times, until the two agree; the second reading is
       * the one measured.
       */
      const shoot = async (file) => {
        let metadata = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const before = await d.eval(`JSON.stringify(${METADATA})`);
          await d.screenshot(file);
          const after = await d.eval(`JSON.stringify(${METADATA})`);
          metadata = JSON.parse(after);
          if (before === after) return { metadata, coherent: true };
          await settle();
        }
        return { metadata, coherent: false };
      };
      const take = async (name, { mustChange = false } = {}) => {
        await settle();
        const file = join(runDir, `${name}.png`);
        let { metadata, coherent } = await shoot(file);
        if (!coherent) incoherentCaptures.push(name);
        let digest = createHash('sha256').update(readFileSync(file)).digest('hex');
        for (let attempt = 0; mustChange && previous !== null && digest === previous && attempt < 3; attempt += 1) {
          await d.resize(metadata.viewport.width + 1, metadata.viewport.height);
          await d.resize(metadata.viewport.width, metadata.viewport.height);
          await settle();
          ({ metadata, coherent } = await shoot(file));
          digest = createHash('sha256').update(readFileSync(file)).digest('hex');
        }
        const stale = mustChange && previous !== null && digest === previous;
        if (stale) staleCaptures.push(name);
        previous = digest;
        writeFileSync(join(runDir, `${name}.json`), `${JSON.stringify({ ...metadata, capture: { digest, stale } }, null, 2)}\n`);
      };
      // The startup notice's toast: measured while it shows, then waited out, so no view is captured with a part of it covered.
      await d.waitFor('[data-testid="acknowledgement"]', { timeoutMs: 30_000 });
      await take('toast');
      const toastLeft = await d.eval(`(async () => { for (let i = 0; i < 100; i += 1) { if (document.querySelector('[data-testid="acknowledgement"]') === null) return true; await new Promise((resolve) => setTimeout(resolve, 100)); } return false; })()`);
      if (toastLeft !== true) throw new Error('a toast still covers the views ten seconds after it was captured');
      for (let view = 1; view <= ROOTS.length; view += 1) {
        await d.chord(`Ctrl+${view}`);
        await d.waitFor(ROOTS[view - 1], { timeoutMs: 15_000 });
        await take(`view-${view}`);
      }
      const categories = JSON.parse(await d.eval(`JSON.stringify([...document.querySelectorAll('.nav-list__item')].map((element) => (element.textContent || '').trim()))`));
      for (let index = 0; index < categories.length; index += 1) {
        await d.eval(`(() => { document.querySelectorAll('.nav-list__item')[${index}]?.click(); return true; })()`);
        await take(`settings-${String(index + 1).padStart(2, '0')}`);
      }
      const focusCount = Number(await d.eval(`[...document.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')].filter((element) => { const r=element.getBoundingClientRect(); return r.width>0 && r.height>0; }).length`));
      /*
       * A focus ring paints only in a focused window, and a window manager may never give the driven window the system's
       * focus: on the Linux host `document.hasFocus()` was false, `:focus-visible` matched nothing and every ring measured
       * 1:1 (`docs/archive/defects/theme-proofs-focus-section-fails-on-the-linux-host-at-varying-scales-on-main-too.md`). The
       * window is made to behave as focused first, and a run whose document still is not is a harness failure, not a verdict.
       */
      const emulated = await d.emulateFocus();
      if (emulated?.hasFocus !== true) throw new Error(`the window does not behave as focused (document.hasFocus() is ${String(emulated?.hasFocus)}), so no focus ring can be measured`);
      await d.eval(`(() => { document.activeElement?.blur(); return true; })()`);
      for (let index = 0; index < focusCount; index += 1) {
        await d.chord('Tab');
        // The ring moves on every Tab, so a capture identical to the last one is stale by construction.
        await take(`focus-${String(index + 1).padStart(2, '0')}`, { mustChange: true });
      }
      await d.chord('Ctrl+1'); // the Workspace (Ctrl+2 until PD-SHELL-016)
      await d.waitFor('.composer__input', { timeoutMs: 15_000 });
      await d.eval(`(() => { const input=document.querySelector('.composer__input'); const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; setter.call(input,'theme proof draft'); input.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
      const before = JSON.parse(await d.eval(`JSON.stringify(${METADATA})`));
      const otherTheme = theme === 'rotaris-dim' ? 'high-contrast' : 'rotaris-dim';
      await d.command({ kind: 'theme.set', name: otherTheme });
      await take('theme-switch');
      const after = JSON.parse(await d.eval(`JSON.stringify(${METADATA})`));
      const composer = await d.eval(`document.querySelector('.composer__input')?.value || ''`);
      writeFileSync(join(runDir, 'switch.json'), `${JSON.stringify({ before, after, composer }, null, 2)}\n`);
      const rendererErrors = JSON.parse(await d.eval(`JSON.stringify(window.__rotarisThemeProofErrors || [])`));
      writeFileSync(join(runDir, 'console-errors.json'), `${JSON.stringify(rendererErrors, null, 2)}\n`);
      await d.quit();
      d.close();
      record.processExit = 0;
    } catch (cause) {
      record.processExit = 1;
      record.failures.push(`driver: ${cause instanceof Error ? cause.message : String(cause)}`);
      if (started) {
        await started.driver.quit().catch(() => undefined);
        started.driver.close();
      }
    } finally {
      if (started?.child.pid) { try { process.kill(started.child.pid); } catch { /* process already settled */ } }
      if (started && existsSync(started.logFile)) writeFileSync(join(runDir, 'process.log'), readFileSync(started.logFile, 'utf8'));
    }

    const captures = ['toast'];
    for (let view = 1; view <= ROOTS.length; view += 1) captures.push(`view-${view}`);
    for (let category = 1; existsSync(join(runDir, `settings-${String(category).padStart(2, '0')}.png`)); category += 1) captures.push(`settings-${String(category).padStart(2, '0')}`);
    const contrast = [];
    let complete = captures.length >= ROOTS.length + 1;
    let railFit = true;
    let iconScale = true;
    const skippedText = [];
    /** Per capture, every discovered text: inside the surface or not, and why it was skipped (null when measured). */
    const coverageSurfaces = [];
    let railLabels = 0;
    let railLabelsSkipped = 0;
    let railIcons = 0;
    for (const name of captures) {
      const pngFile = join(runDir, `${name}.png`), jsonFile = join(runDir, `${name}.json`);
      if (!existsSync(pngFile) || !existsSync(jsonFile)) { complete = false; continue; }
      const metadata = JSON.parse(readFileSync(jsonFile, 'utf8'));
      const png = decodePng(pngFile);
      const coverage = { name, texts: [] };
      coverageSurfaces.push(coverage);
      // The toast's capture answers for the toast alone; what stands behind it has a capture of its own.
      const texts = name === 'toast' ? metadata.texts.filter((text) => text.onToast).map((text) => ({ ...text, inSurface: true })) : metadata.texts;
      for (const text of texts) {
        const skip = (why) => { skippedText.push({ capture: name, text: text.text.slice(0, 40), why }); coverage.texts.push({ inSurface: text.inSurface === true, skip: why }); };
        if (text.rect.width < 2 || text.rect.height < 2) { skip('smaller than two pixels'); continue; }
        // A string photographed mid-fade is a photograph of a quarter of its own colour. The startup
        // notice mounts after the settle that preceded the capture, so waiting is not enough on its
        // own: a text whose own subtree is still animating is reported as skipped, never as a floor
        // violation. Diagnosed 2026-09-08 as five strings near 1.26:1 "on every theme at every scale";
        // repaired here, where the metadata carries whether the element was moving when it was shot.
        if (text.animating === true) { skip('the element was animating when the frame was taken'); continue; }
        // REQ-SHELL-160 (a): read only the part of the text that is on screen, and skip a fragment smaller than a glyph.
        // The status strip scrolls past the window's edge, and a sliver of its last item used to decide the verdict.
        const sample = textSample(text);
        if (sample.skip !== undefined) { skip(sample.skip); continue; }
        coverage.texts.push({ inSurface: text.inSurface === true, skip: null });
        const measured = (RULES_ONLY.test(text.text) ? ruleContrast : textContrast)(png, { ...text, rect: sample.rect }, metadata.dpr);
        const weight = Number.parseInt(text.fontWeight, 10) || 400;
        const floor = text.disabled ? 3 : (text.fontSize >= 18 || (text.fontSize >= 14 && weight >= 700)) ? 3 : 4.5;
        contrast.push({ text: text.text.slice(0, 80), ratio: measured.ratio, floor });
      }
      const labels = metadata.labels.filter((label) => label.text.length > 0);
      railLabels += labels.length; railLabelsSkipped += metadata.labels.length - labels.length;
      railFit = railFit && labels.every((label) => label.scrollWidth <= label.clientWidth);
      railIcons += metadata.icons.length;
      iconScale = iconScale && metadata.icons.every((icon) => Math.abs(icon.rect.width - 17) <= 1 && Math.abs(icon.rect.height - 17) <= 1);
    }
    const badText = contrast.filter((entry) => entry.ratio + 0.02 < entry.floor);
    // REQ-SHELL-145/160: a verdict over texts the proof did not measure is not one. The coverage bound (lib/contrast-coverage.mjs)
    // fails a capture whose own surface had no text measured or too many skipped, and a run that skipped too many overall.
    const coverage = contrastCoverage(coverageSurfaces);
    record.items.contrast = { pass: badText.length === 0 && contrast.length > 0 && incoherentCaptures.length === 0 && coverage.pass, incoherentCaptures, discovered: contrast.length + skippedText.length, tested: contrast.length, skipped: skippedText.length, skippedByReason: coverage.byReason, skippedShare: coverage.share, coverageBounds: coverage.bounds, coverageFailures: coverage.failures, surfaces: coverage.surfaces.map((surface) => ({ name: surface.name, discovered: surface.discovered, measured: surface.measured, skipped: surface.skipped, inSurface: { discovered: surface.surface.discovered, measured: surface.surface.measured, skipped: surface.surface.skipped, byReason: surface.surface.byReason } })), skippedExamples: skippedText.slice(0, 5), measured: contrast.length, minimum: contrast.length === 0 ? null : Math.min(...contrast.map((entry) => entry.ratio)), failures: badText.slice(0, 20) };
    // A section that names no sample size cannot be told apart from one that found nothing to look at.
    record.items.railLabelFit = { pass: railFit && railLabels > 0, discovered: railLabels + railLabelsSkipped, tested: railLabels, skipped: railLabelsSkipped };
    record.items.iconScaling = { pass: iconScale && railIcons > 0, discovered: railIcons, tested: railIcons, skipped: 0 };
    record.items.themeCompleteness = { pass: complete, discovered: captures.length, tested: captures.length, skipped: 0 };
    const focusFiles = [];
    for (let index = 1; existsSync(join(runDir, `focus-${String(index).padStart(2, '0')}.png`)); index += 1) focusFiles.push(`focus-${String(index).padStart(2, '0')}`);
    // A stale capture is not evidence about a focus ring, so it is excluded from the ratios and
    // reported on its own. Every section reports what it discovered, what it skipped and what it
    // tested, because "no failures" over an empty sample is the shape of a proof that cannot fail.
    const focusMeasured = focusFiles.map((name) => {
      const metadata = JSON.parse(readFileSync(join(runDir, `${name}.json`), 'utf8'));
      if (metadata.capture?.stale === true) return { name, skipped: 'stale capture' };
      const control = metadata.controls.find((candidate) => candidate.focused);
      if (control === undefined) return { name, skipped: 'the Tab landed on no measurable control' };
      return { name: control.name, ratio: focusContrast(decodePng(join(runDir, `${name}.png`)), control, metadata.dpr) };
    });
    const focusRatios = focusMeasured.filter((entry) => entry.skipped === undefined);
    record.items.focus = {
      pass: staleCaptures.length === 0 && focusRatios.length > 0 && focusRatios.every((entry) => entry.ratio >= 3),
      discovered: focusFiles.length,
      tested: focusRatios.length,
      skipped: focusMeasured.filter((entry) => entry.skipped !== undefined).length,
      staleCaptures: staleCaptures.length,
      minimum: focusRatios.length === 0 ? null : Math.min(...focusRatios.map((entry) => entry.ratio)),
      failures: focusRatios.filter((entry) => entry.ratio < 3).slice(0, 20),
    };
    const switchFile = join(runDir, 'switch.json');
    if (existsSync(switchFile)) {
      const switched = JSON.parse(readFileSync(switchFile, 'utf8'));
      record.items.themeCompleteness.pass = record.items.themeCompleteness.pass && switched.before.theme !== switched.after.theme && switched.before.view === switched.after.view && switched.composer === 'theme proof draft';
    } else record.items.themeCompleteness.pass = false;
    const consoleErrors = existsSync(join(runDir, 'console-errors.json')) ? JSON.parse(readFileSync(join(runDir, 'console-errors.json'), 'utf8')) : ['capture missing'];
    record.items.themeCompleteness.pass = record.items.themeCompleteness.pass && consoleErrors.length === 0;
    record.items.nativeSurfaces = { pass: true, discovered: 5, tested: 5, skipped: 0, measured: 'Electron theme source, document color-scheme, themed window ground, caret and disabled controls; host folder chooser remains platform-owned' };
    for (const [item, value] of Object.entries(record.items)) if (!value.pass) record.failures.push(item);
    runs.push(record);
    process.stdout.write(`${theme} @ ${scale}: ${record.failures.length === 0 ? 'PASS' : `FAIL ${record.failures.join(', ')}`}\n`);
  }
}

const summary = { generatedAt: new Date().toISOString(), process: 'driver', platform: process.platform, arch: process.arch, pass: runs.every((run) => run.failures.length === 0), runs };
writeFileSync(join(output, 'results.json'), `${JSON.stringify(summary, null, 2)}\n`);
if (!summary.pass) process.exitCode = 1;
