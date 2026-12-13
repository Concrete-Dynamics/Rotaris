/* Shared interactive behavior for Rotaris Settings > Review directions:
 *  - Body-level position:fixed info popover (hover + keyboard focus, Esc closes)
 *  - Live toggle switches with dependent locked-field unlocking
 *  - Segmented radio groups and dirty-state Save bar counter
 */
(() => {
  'use strict';

  // ── Body-level fixed info popover (never clipped by scroll containers) ──
  const popover = document.createElement('div');
  popover.className = 'info-popover';
  popover.id = 'rt-info-popover';
  popover.setAttribute('role', 'tooltip');
  popover.innerHTML =
    '<p class="info-popover__explain"></p>' +
    '<div class="info-popover__meta">' +
    '  <code class="info-popover__key"></code>' +
    '  <span class="info-popover__default"></span>' +
    '</div>';
  document.body.appendChild(popover);

  const explainEl = popover.querySelector('.info-popover__explain');
  const keyEl = popover.querySelector('.info-popover__key');
  const defEl = popover.querySelector('.info-popover__default');
  let activeTrigger = null;

  function placePopover(trigger) {
    const r = trigger.getBoundingClientRect();
    const pad = 12;
    const gap = 8;
    const pw = popover.offsetWidth || 340;
    const ph = popover.offsetHeight || 100;
    let left = r.right - pw;
    if (left < pad) left = Math.min(r.left, window.innerWidth - pw - pad);
    if (left + pw > window.innerWidth - pad) left = window.innerWidth - pw - pad;
    let top = r.bottom + gap;
    if (top + ph > window.innerHeight - pad) top = Math.max(pad, r.top - ph - gap);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  function openPopover(trigger) {
    if (activeTrigger && activeTrigger !== trigger) {
      activeTrigger.setAttribute('aria-expanded', 'false');
    }
    activeTrigger = trigger;
    explainEl.textContent = trigger.dataset.explain || '';
    keyEl.textContent = trigger.dataset.key || '';
    const def = trigger.dataset.default || '';
    const scope = trigger.dataset.scope ? ` · ${trigger.dataset.scope}` : '';
    defEl.textContent = def ? `Vorgabe: ${def}${scope}` : scope.replace(/^ · /, '');
    trigger.setAttribute('aria-expanded', 'true');
    popover.classList.add('is-open');
    placePopover(trigger);
  }

  function closePopover() {
    if (!activeTrigger) return;
    activeTrigger.setAttribute('aria-expanded', 'false');
    activeTrigger = null;
    popover.classList.remove('is-open');
  }

  document.querySelectorAll('.info-btn').forEach((btn) => {
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'rt-info-popover');
    btn.addEventListener('mouseenter', () => openPopover(btn));
    btn.addEventListener('focus', () => openPopover(btn));
    btn.addEventListener('mouseleave', () => {
      if (document.activeElement !== btn) closePopover();
    });
    btn.addEventListener('blur', () => closePopover());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (activeTrigger === btn && popover.classList.contains('is-open')) closePopover();
      else openPopover(btn);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePopover();
  });
  window.addEventListener('scroll', () => {
    if (activeTrigger) placePopover(activeTrigger);
  }, true);
  window.addEventListener('resize', () => {
    if (activeTrigger) placePopover(activeTrigger);
  });

  // ── Dirty counter & SaveBar wiring ──
  const statusEl = document.querySelector('[data-save-status]');
  const saveBtn = document.querySelector('[data-save-btn]');
  const discardBtn = document.querySelector('[data-discard-btn]');
  let dirtyCount = Number(statusEl?.dataset.initialDirty || 2);

  function updateDirty(delta) {
    dirtyCount = Math.max(0, dirtyCount + delta);
    if (!statusEl) return;
    if (dirtyCount === 0) {
      statusEl.textContent = 'Gespeichert';
      statusEl.classList.add('is-clean');
      if (saveBtn) saveBtn.disabled = true;
      if (discardBtn) discardBtn.disabled = true;
    } else {
      statusEl.textContent = dirtyCount === 1 ? '1 ungespeicherte Änderung' : `${dirtyCount} ungespeicherte Änderungen`;
      statusEl.classList.remove('is-clean');
      if (saveBtn) saveBtn.disabled = false;
      if (discardBtn) discardBtn.disabled = false;
    }
  }

  // ── Real switches + dependent locked fields ──
  function syncDependencies(controllerId, isOn) {
    document.querySelectorAll(`[data-depends-on="${controllerId}"]`).forEach((row) => {
      row.classList.toggle('rule-row--locked', !isOn);
      row.classList.toggle('axis-row--locked', !isOn);
      row.querySelectorAll('input, select, button.toggle').forEach((ctrl) => {
        ctrl.disabled = !isOn;
      });
    });
  }

  document.querySelectorAll('button[role="switch"]').forEach((sw) => {
    sw.addEventListener('click', () => {
      if (sw.disabled) return;
      const next = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(next));
      if (sw.id) syncDependencies(sw.id, next);
      updateDirty(1);
    });
  });

  // Quick-unlock buttons (e.g., "Enable audit" inside locked notice)
  document.querySelectorAll('[data-enable-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.enableSwitch);
      if (!target) return;
      target.setAttribute('aria-checked', 'true');
      syncDependencies(target.id, true);
      target.focus();
      updateDirty(1);
    });
  });

  // ── Segmented radio groups ──
  document.querySelectorAll('[role="radiogroup"]').forEach((group) => {
    const opts = [...group.querySelectorAll('[role="radio"]')];
    opts.forEach((opt) => {
      opt.addEventListener('click', () => {
        opts.forEach((o) => o.setAttribute('aria-checked', String(o === opt)));
        if (group.dataset.filterGroup) applyWorkbenchFilter(opt.dataset.filter || 'all');
        else updateDirty(1);
      });
    });
  });

  // ── Direction 2: Stage pipeline selection ──
  const stageBtns = [...document.querySelectorAll('[data-stage-btn]')];
  stageBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const stage = btn.dataset.stageBtn;
      stageBtns.forEach((b) => {
        b.setAttribute('aria-selected', String(b === btn));
        b.classList.toggle('is-focused', b === btn);
      });
      document.querySelectorAll('[data-stage-section]').forEach((sec) => {
        sec.classList.toggle('is-highlighted', sec.dataset.stageSection === stage);
      });
    });
  });

  // ── Direction 3: Check row selection & rule filtering ──
  const checkRows = [...document.querySelectorAll('[data-check-row]')];
  const inspName = document.getElementById('insp-name');
  const inspCmd = document.getElementById('insp-cmd');
  const inspRole = document.getElementById('insp-role');
  const inspSev = document.getElementById('insp-sev');
  const inspTimeout = document.getElementById('insp-timeout');
  const inspCwd = document.getElementById('insp-cwd');
  const inspPattern = document.getElementById('insp-pattern');

  checkRows.forEach((row) => {
    row.addEventListener('click', () => {
      checkRows.forEach((r) => {
        r.setAttribute('aria-selected', String(r === row));
        r.classList.toggle('is-focused', r === row);
      });
      if (inspName) inspName.value = row.dataset.name || '';
      if (inspCmd) inspCmd.value = row.dataset.cmd || '';
      if (inspRole) inspRole.value = row.dataset.role || 'test';
      if (inspSev) inspSev.value = row.dataset.sev || 'blocking';
      if (inspTimeout) inspTimeout.value = row.dataset.timeout || '600';
      if (inspCwd) inspCwd.value = row.dataset.cwd || '';
      if (inspPattern) inspPattern.value = row.dataset.pattern || '';
    });
  });

  function applyWorkbenchFilter(mode) {
    document.querySelectorAll('[data-rule-item]').forEach((item) => {
      const tags = (item.dataset.ruleItem || '').split(' ');
      const show = mode === 'all' || tags.includes(mode);
      item.hidden = !show;
    });
  }

  const ruleSearch = document.getElementById('rule-filter');
  if (ruleSearch) {
    ruleSearch.addEventListener('input', () => {
      const q = ruleSearch.value.trim().toLowerCase();
      document.querySelectorAll('[data-rule-item]').forEach((item) => {
        item.hidden = q !== '' && !item.textContent.toLowerCase().includes(q);
      });
    });
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', () => updateDirty(-dirtyCount));
  }
  if (discardBtn) {
    discardBtn.addEventListener('click', () => updateDirty(-dirtyCount));
  }
})();
