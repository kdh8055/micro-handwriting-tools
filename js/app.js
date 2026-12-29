(function () {
  const { STORAGE_KEY, MAX_LINES_PER_SET, NUM_SETS, MAX_CHARS_PER_LINE } = MH.CONSTANTS;
  const eng = MH.engine;
  const exp = MH.exporter;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function createEmptySets() {
    return Array.from({ length: NUM_SETS }, () => ({ a: '', b: '', customA: false, customB: false }));
  }

  function createDefaultState() {
    const sets = createEmptySets();
    sets[0] = {
      a: MH.CORE_VOCAB.latin.slice(0, 8).join('\n'),
      b: MH.CORE_VOCAB.korean.slice(0, 8).join('\n'),
      customA: false,
      customB: false
    };
    return {
      uiLang: 'en',
      uiTheme: 'light',
      uiMode: 'basic',
      lineTheme: 'gray',
      activeSide: 'A',
      paper: 'A4',
      orientation: 'portrait',
      layout: 'single',
      leftRole: 'cue',
      topBotMode: 'duplicate',
      splitRatio: 20,
      rowGap: 3.2,
      modelCount: 1,
      traceCount: 'auto',
      traceStyle: 'faded',
      traceOpacity: 24,
      autoFill: true,
      fadeLongLine: false,
      memo: 'off',
      showHeader: true,
      title: 'Handwriting Practice Sheet',
      showSubtitle: true,
      subtitle: 'Name: ___________________   Date: __________',
      showFooter: true,
      zoom: 1,
      fitMode: true,
      activePageIndex: 0,
      activeSetIdx: 0,
      activePresetIdx: 0,
      activeBiPresetIdx: null,
      biFlipped: false,
      includeAllSets: true,
      sets,
      sideA: { scriptId: 'latin', gridType: 'fourline', fontId: 'edu', cellSize: 12, cellGap: true },
      sideB: { scriptId: 'korean', gridType: 'sq-cross', fontId: 'notosanskr', cellSize: 12.5, cellGap: true }
    };
  }

  function normalizeSets(rawSets) {
    const def = createDefaultState().sets;
    if (!Array.isArray(rawSets)) return def;
    return Array.from({ length: NUM_SETS }, (_, i) => {
      const src = rawSets[i] || { a: '', b: '', customA: false, customB: false };
      const clipLines = (str) => String(str || '').replace(/\r\n/g, '\n').split('\n').slice(0, MAX_LINES_PER_SET).map(l => Array.from(l).slice(0, MAX_CHARS_PER_LINE).join(''));
      return {
        a: clipLines(src.a).join('\n'),
        b: clipLines(src.b).join('\n'),
        customA: Boolean(src.customA),
        customB: Boolean(src.customB)
      };
    });
  }

  function normalizeSide(rawSide, defSide) {
    const merged = { ...defSide, ...(rawSide || {}) };
    if (merged.cellGap === undefined) {
      merged.cellGap = eng.getScript(merged.scriptId).defaultCellGap;
    }
    return merged;
  }

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const def = createDefaultState();
      return {
        ...def,
        ...parsed,
        sets: normalizeSets(parsed.sets),
        sideA: normalizeSide(parsed.sideA, def.sideA),
        sideB: normalizeSide(parsed.sideB, def.sideB)
      };
    } catch {
      return null;
    }
  }

  let state = loadSavedState() || createDefaultState();
  let renderedPages = [];
  let overflowReport = Array.from({ length: NUM_SETS }, () => ({ a: new Set(), b: new Set(), misA: new Set(), misB: new Set() }));
  const isComposingMap = { single: false, a: false, b: false };
  let scrollSpyRaf = null;
  let confirmResolver = null;

  let saveTimer = null;
  function persistState() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
    }, 220);
  }

  function t(key, vars = null) {
    const dict = MH.I18N[state.uiLang] || MH.I18N.en;
    let str = dict[key] !== undefined ? dict[key] : (MH.I18N.en[key] || key);
    if (vars) Object.keys(vars).forEach(k => { str = str.replaceAll(`{${k}}`, String(vars[k])); });
    return str;
  }

  let toastTimer = null;
  function showToast(msg, isWarn = false) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('warn', Boolean(isWarn));
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), isWarn ? 3200 : 2400);
  }

  /* Custom theme-matched confirmation modal (replaces native confirm()) */
  function askConfirm(message, title = null, okLabel = null, note = null) {
    return new Promise((resolve) => {
      if (confirmResolver) confirmResolver(false);
      confirmResolver = resolve;
      $('#confirmTitle').textContent = title || t('confirmTitle');
      $('#confirmMessage').textContent = message;
      const noteEl = $('#confirmNote');
      if (note) {
        noteEl.textContent = note;
        noteEl.style.display = 'block';
      } else {
        noteEl.style.display = 'none';
      }
      $('#btnConfirmCancel').textContent = t('confirmCancel');
      $('#btnConfirmOk').textContent = okLabel || t('confirmOk');
      $('#confirmModal').classList.add('open');
      setTimeout(() => $('#btnConfirmOk').focus(), 20);
    });
  }

  function resolveConfirm(result) {
    $('#confirmModal').classList.remove('open');
    if (confirmResolver) {
      const fn = confirmResolver;
      confirmResolver = null;
      fn(Boolean(result));
    }
  }

  function getEditingSideCfg() {
    return (eng.isDualScriptMode(state) && state.activeSide === 'B') ? state.sideB : state.sideA;
  }
  function getActiveSet() { return state.sets[state.activeSetIdx]; }

  function applyThemeAndMode() {
    document.documentElement.setAttribute('data-theme', state.uiTheme === 'dark' ? 'dark' : 'light');
    $('#appRoot').dataset.uiMode = state.uiMode === 'detail' ? 'detail' : 'basic';
    syncSeg('#segUiMode', state.uiMode);
  }

  function applyLanguage() {
    $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    $('#mTabEdit').textContent = t('mEdit');
    $('#mTabPreview').textContent = t('mPreview');
    $$('.lang-btn').forEach(b => b.classList.toggle('active', b.dataset.lang === state.uiLang));
  }

  function syncSeg(selector, val) {
    $$(selector + ' button').forEach(b => b.classList.toggle('active', b.dataset.val === val));
  }

  function renderRatioSeg() {
    const wrap = $('#segRatio');
    const opts = MH.RATIO_OPTIONS[state.leftRole] || MH.RATIO_OPTIONS.cue;
    if (!opts.includes(state.splitRatio)) state.splitRatio = state.leftRole === 'cue' ? 20 : 50;
    wrap.innerHTML = opts.map(v =>
      `<button type="button" data-val="${v}" class="${state.splitRatio === v ? 'active' : ''}">${v} : ${100 - v}</button>`
    ).join('');
    wrap.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        state.splitRatio = Number(btn.dataset.val);
        wrap.querySelectorAll('button').forEach(b => b.classList.toggle('active', Number(b.dataset.val) === state.splitRatio));
        renderWorkspace();
        persistState();
      });
    });
  }

  function renderScriptButtons() {
    const grid = $('#scriptGrid');
    const dual = eng.isDualScriptMode(state);
    const activeId = getEditingSideCfg().scriptId;
    const idA = state.sideA.scriptId;
    const idB = state.sideB.scriptId;
    const partnerId = dual ? (state.activeSide === 'B' ? idA : idB) : null;

    grid.innerHTML = MH.SCRIPTS.map(sc => {
      const isActive = sc.id === activeId;
      const isPartner = dual && !isActive && sc.id === partnerId;

      let badgesHtml = '';
      if (dual) {
        const list = [];
        if (sc.id === idA) list.push(`<span class="tile-badge ${state.activeSide === 'A' ? 'primary-badge' : 'partner-badge'}">A</span>`);
        if (sc.id === idB) list.push(`<span class="tile-badge ${state.activeSide === 'B' ? 'primary-badge' : 'partner-badge'}">B</span>`);
        if (list.length) badgesHtml = `<span class="tile-badges">${list.join('')}</span>`;
      }

      return `
        <button type="button" class="script-btn${isActive ? ' active' : ''}${isPartner ? ' partner' : ''}" data-script="${sc.id}">
          ${badgesHtml}
          <span class="script-glyph" style="font-family:${sc.glyphFont}">${sc.glyph}</span>
          <span class="script-name">${sc.name}</span>
        </button>
      `;
    }).join('');

    grid.querySelectorAll('.script-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const sc = eng.getScript(btn.dataset.script);
        const cfg = getEditingSideCfg();
        cfg.scriptId = sc.id;
        cfg.gridType = sc.defaultGrid;
        cfg.fontId = sc.fonts[0].id;
        cfg.cellSize = sc.defaultSize;
        cfg.cellGap = sc.defaultCellGap;

        const activeSet = getActiveSet();
        if (!dual) {
          if (!activeSet.customA) {
            activeSet.a = sc.presets[0].text;
            state.activePresetIdx = 0;
          }
        } else {
          const sideKey = state.activeSide === 'B' ? 'b' : 'a';
          const customKey = state.activeSide === 'B' ? 'customB' : 'customA';
          const otherKey = state.activeSide === 'B' ? 'a' : 'b';
          if (!activeSet[customKey]) {
            const targetCount = Math.min(MAX_LINES_PER_SET, Math.max(8, eng.getLines(activeSet[otherKey]).length || 8));
            activeSet[sideKey] = (MH.CORE_VOCAB[sc.id] || sc.presets[0].text.split('\n')).slice(0, targetCount).join('\n');
          }
          syncMatchedBiPreset();
        }

        syncSidebarUI();
        renderWorkspace();
        persistState();
      });
    });
  }

  function syncMatchedBiPreset() {
    const a = state.sideA.scriptId;
    const b = state.sideB.scriptId;
    const found = MH.BILINGUAL_PRESETS.findIndex(p => (p.sideA === a && p.sideB === b) || (p.sideA === b && p.sideB === a));
    if (found >= 0) {
      const p = MH.BILINGUAL_PRESETS[found];
      state.activeBiPresetIdx = found;
      state.biFlipped = (p.sideA === b && p.sideB === a);
    } else {
      state.activeBiPresetIdx = null;
      state.biFlipped = false;
    }
  }

  function swapSidesAB() {
    if (!eng.isDualScriptMode(state)) return;
    const tmpCfg = state.sideA;
    state.sideA = state.sideB;
    state.sideB = tmpCfg;
    state.sets.forEach(s => {
      const tmpT = s.a; s.a = s.b; s.b = tmpT;
      const tmpC = s.customA; s.customA = s.customB; s.customB = tmpC;
    });
    syncMatchedBiPreset();
    syncSidebarUI();
    renderWorkspace();
    persistState();
    showToast(t('toastSwapped'));
  }

  function renderBiPresets() {
    const dual = eng.isDualScriptMode(state);
    const wrapBox = $('#biPresetWrap');
    wrapBox.style.display = dual ? 'flex' : 'none';
    if (!dual) return;

    syncMatchedBiPreset();
    const chipRow = $('#biPresetChips');
    chipRow.innerHTML = MH.BILINGUAL_PRESETS.map((p, idx) => {
      const isActive = state.activeBiPresetIdx === idx;
      const lbl = (isActive && state.biFlipped) ? `${p.codeB} + ${p.codeA}` : `${p.codeA} + ${p.codeB}`;
      return `<button type="button" class="chip bilingual ${isActive ? 'active' : ''}" data-bipreset="${idx}">${lbl}</button>`;
    }).join('');

    chipRow.querySelectorAll('[data-bipreset]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.bipreset);
        const p = MH.BILINGUAL_PRESETS[idx];
        const matchesPair =
          (state.sideA.scriptId === p.sideA && state.sideB.scriptId === p.sideB) ||
          (state.sideA.scriptId === p.sideB && state.sideB.scriptId === p.sideA);

        // If ALL sets are empty, even clicking the active pair auto-fills fresh sample words!
        const allEmpty = state.sets.every(s => !s.a.trim() && !s.b.trim());
        const pairLabel = `${p.codeA} + ${p.codeB}`;
        if (matchesPair && !allEmpty) {
          swapSidesAB();
          return;
        }
        if (matchesPair && allEmpty) {
          const scCurA = eng.getScript(state.sideA.scriptId);
          const scCurB = eng.getScript(state.sideB.scriptId);
          state.sets[0] = {
            a: MH.CORE_VOCAB[scCurA.id].slice(0, 8).join('\n'),
            b: MH.CORE_VOCAB[scCurB.id].slice(0, 8).join('\n'),
            customA: false,
            customB: false
          };
          state.activeSetIdx = 0;
          state.activePageIndex = 0;
          syncSidebarUI();
          renderWorkspace();
          persistState();
          showToast(t('toastBiRefilled', { pair: pairLabel }));
          return;
        }

        // Switching to a DIFFERENT pair -> clear ALL sets S1–S5 & fill Set 1 only (no leftover mismatch storms!)
        const hasCustom = state.sets.some(s => s.customA || s.customB);
        const hasExtraSets = state.sets.slice(1).some(s => s.a.trim() || s.b.trim());
        if (hasCustom || hasExtraSets) {
          const ok = await askConfirm(t('confirmSwitchBiPreset', { pair: pairLabel }));
          if (!ok) return;
        }

        const scA = eng.getScript(p.sideA);
        const scB = eng.getScript(p.sideB);
        state.sideA = { scriptId: scA.id, gridType: scA.defaultGrid, fontId: scA.fonts[0].id, cellSize: scA.defaultSize, cellGap: scA.defaultCellGap };
        state.sideB = { scriptId: scB.id, gridType: scB.defaultGrid, fontId: scB.fonts[0].id, cellSize: scB.defaultSize, cellGap: scB.defaultCellGap };
        if (p.leftRole) state.leftRole = p.leftRole;
        if (p.ratio) state.splitRatio = p.ratio;
        state.activeBiPresetIdx = idx;
        state.biFlipped = false;

        // Reset ALL 5 sets cleanly and populate Set 1 only
        state.sets = createEmptySets();
        state.sets[0] = {
          a: MH.CORE_VOCAB[scA.id].slice(0, 8).join('\n'),
          b: MH.CORE_VOCAB[scB.id].slice(0, 8).join('\n'),
          customA: false,
          customB: false
        };
        state.activeSetIdx = 0;
        state.activePageIndex = 0;

        syncSidebarUI();
        renderWorkspace();
        persistState();
        showToast(t('toastBiSwitched', { pair: pairLabel }));
      });
    });
  }

  function renderSinglePresets() {
    const dual = eng.isDualScriptMode(state);
    const wrap = $('#singlePresetChips');
    wrap.style.display = dual ? 'none' : 'flex';
    if (dual) return;

    const sc = eng.getScript(state.sideA.scriptId);
    wrap.innerHTML = sc.presets.map((p, idx) =>
      `<button type="button" class="chip ${state.activePresetIdx === idx ? 'active' : ''}" data-preset="${idx}">${p.label}</button>`
    ).join('');
    wrap.querySelectorAll('[data-preset]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.preset);
        const setObj = getActiveSet();
        if (setObj.customA && state.activePresetIdx !== idx) {
          const ok = await askConfirm(t('confirmSwitchSinglePreset', { n: state.activeSetIdx + 1 }));
          if (!ok) return;
        }
        const scObj = eng.getScript(state.sideA.scriptId);
        setObj.a = scObj.presets[idx].text;
        setObj.customA = false;
        state.activePresetIdx = idx;
        syncSidebarUI();
        renderWorkspace();
        persistState();
      });
    });
  }

  function renderPresets() {
    renderBiPresets();
    renderSinglePresets();
  }

  function renderGutter(gutterEl, warnSet, misSet) {
    const startNum = state.activeSetIdx * MAX_LINES_PER_SET + 1;
    let html = '';
    for (let i = 0; i < MAX_LINES_PER_SET; i++) {
      const num = String(startNum + i).padStart(2, '0');
      const cls = (misSet && misSet.has(i)) ? ' mismatch' : ((warnSet && warnSet.has(i)) ? ' warn' : '');
      html += `<div class="gutter-num${cls}">${num}</div>`;
    }
    gutterEl.innerHTML = html;
  }

  function updateCellGapVisibility() {
    const cfg = getEditingSideCfg();
    const isCueSide = state.layout === 'side' && state.activeSide === 'A' && state.leftRole === 'cue';
    const enabled = eng.isSquareGrid(cfg.gridType) && !isCueSide;
    const dual = eng.isDualScriptMode(state);
    const wrap = $('#cellGapWrap');
    const chk = $('#chkCellGap');
    const scopeTag = $('#cellGapScopeTag');

    wrap.classList.toggle('is-disabled', !enabled);
    chk.disabled = !enabled;
    $('#lblCellGapText').textContent = dual
      ? t('chkCellGapSide', { side: state.activeSide })
      : t('chkCellGap');
    scopeTag.style.display = enabled ? 'none' : 'inline';
    chk.checked = cfg.cellGap !== undefined ? Boolean(cfg.cellGap) : (cfg.scriptId !== 'numbers');
  }

  function updateMaxColsHint() {
    const cfg = getEditingSideCfg();
    const m = eng.getLayoutMetrics(state);
    const w = (state.layout === 'side') ? (state.activeSide === 'B' ? m.rightW : m.leftW) : m.contentW;
    if (eng.isSquareGrid(cfg.gridType) && !(state.layout === 'side' && state.activeSide === 'A' && state.leftRole === 'cue')) {
      const cols = Math.max(1, Math.floor(w / cfg.cellSize));
      $('#maxColsHint').textContent = t('maxColsFmt', { n: cols });
    } else {
      $('#maxColsHint').textContent = '';
    }
  }

  function syncDiagnosticsUI() {
    overflowReport = eng.computeAllSetDiagnostics(state);
    const dual = eng.isDualScriptMode(state);
    const activeRep = overflowReport[state.activeSetIdx];

    if (dual) {
      renderGutter($('#gutterA'), activeRep.a, activeRep.misA);
      renderGutter($('#gutterB'), activeRep.b, activeRep.misB);
    } else {
      renderGutter($('#gutterSingle'), activeRep.a, activeRep.misA);
    }

    $$('#setSlots .slot-btn').forEach((btn, idx) => {
      const r = overflowReport[idx];
      const hasWarn = r.a.size > 0 || r.b.size > 0 || r.misA.size > 0 || r.misB.size > 0;
      btn.classList.toggle('has-warn', hasWarn);
    });

    const ovParts = [], misParts = [];
    overflowReport.forEach((r, sIdx) => {
      const base = sIdx * MAX_LINES_PER_SET + 1;
      const aList = Array.from(r.a).sort((x, y) => x - y).map(i => (dual ? `A:${base + i}` : `${base + i}`));
      const bList = dual ? Array.from(r.b).sort((x, y) => x - y).map(i => `B:${base + i}`) : [];
      if (aList.length || bList.length) ovParts.push(`S${sIdx + 1}(${[...aList, ...bList].join(',')})`);

      const maList = Array.from(r.misA).sort((x, y) => x - y).map(i => (dual ? `A:${base + i}` : `${base + i}`));
      const mbList = dual ? Array.from(r.misB).sort((x, y) => x - y).map(i => `B:${base + i}`) : [];
      if (maList.length || mbList.length) misParts.push(`S${sIdx + 1}(${[...maList, ...mbList].join(',')})`);
    });

    const ovBar = $('#overflowBar');
    if (ovParts.length) {
      ovBar.classList.add('visible');
      $('#overflowMsg').textContent = `⚠ ${t('warnOverflow', { summary: ovParts.join(' · ') })}`;
    } else {
      ovBar.classList.remove('visible');
    }

    const misBar = $('#mismatchBar');
    if (misParts.length) {
      misBar.classList.add('visible');
      $('#mismatchMsg').textContent = `? ${t('warnMismatch', { summary: misParts.join(' · ') })}`;
    } else {
      misBar.classList.remove('visible');
    }

    updateMaxColsHint();
  }

  function syncContentInputs() {
    const dual = eng.isDualScriptMode(state);
    const setObj = getActiveSet();
    $('#sec4Label').textContent = dual ? t('sec4Dual') : t('sec4Single');
    $('#btnBlankSet').textContent = t('btnClearSet', { n: state.activeSetIdx + 1 });

    $('#inputWrapSingle').style.display = dual ? 'none' : 'block';
    $('#inputWrapDual').style.display = dual ? 'grid' : 'none';

    if (dual) {
      if ($('#inputA').value !== setObj.a) $('#inputA').value = setObj.a;
      if ($('#inputB').value !== setObj.b) $('#inputB').value = setObj.b;
      const scA = eng.getScript(state.sideA.scriptId);
      const scB = eng.getScript(state.sideB.scriptId);
      $('#colLabelA').innerHTML = `A · <span class="col-glyph" style="font-family:${scA.glyphFont}">${scA.glyph}</span> ${scA.name}`;
      $('#colLabelB').innerHTML = `B · <span class="col-glyph" style="font-family:${scB.glyphFont}">${scB.glyph}</span> ${scB.name}`;
      $('#countA').textContent = `${eng.getLines(setObj.a).length}/${MAX_LINES_PER_SET}`;
      $('#countB').textContent = `${eng.getLines(setObj.b).length}/${MAX_LINES_PER_SET}`;
    } else {
      if ($('#inputSingle').value !== setObj.a) $('#inputSingle').value = setObj.a;
    }

    let totalAll = 0;
    $$('#setSlots .slot-btn').forEach((btn, idx) => {
      const cnt = eng.getSetLineCount(state, state.sets[idx]);
      totalAll += cnt;
      btn.classList.toggle('active', idx === state.activeSetIdx);
      btn.classList.toggle('has-data', cnt > 0);
    });
    const activeCnt = eng.getSetLineCount(state, setObj);
    $('#setCountInfo').textContent = `Set ${state.activeSetIdx + 1}: ${activeCnt}/${MAX_LINES_PER_SET} · Total ${totalAll}/${MAX_LINES_PER_SET * NUM_SETS}`;
  }

  function syncSidebarUI() {
    applyThemeAndMode();
    applyLanguage();
    const dual = eng.isDualScriptMode(state);
    if (!dual) state.activeSide = 'A';

    $('#chkHeader').checked = state.showHeader;
    $('#chkSubtitle').checked = Boolean(state.showSubtitle);
    $('#chkFooter').checked = state.showFooter;
    $('#inputTitle').value = state.title;
    $('#inputTitle').disabled = !state.showHeader;
    $('#inputSubtitle').value = state.subtitle !== undefined ? state.subtitle : 'Name: ___________________   Date: __________';
    $('#inputSubtitle').disabled = !state.showSubtitle;

    $('#tabSideA').classList.toggle('active', state.activeSide === 'A');
    $('#tabSideB').classList.toggle('active', dual && state.activeSide === 'B');
    $('#tabSideB').disabled = !dual;
    $('#btnSwapSides').disabled = !dual;
    $('#pillA').textContent = eng.getScript(state.sideA.scriptId).glyph;
    $('#pillB').textContent = eng.getScript(state.sideB.scriptId).glyph;

    const cfg = getEditingSideCfg();
    const sc = eng.getScript(cfg.scriptId);
    $('#activeScriptHint').textContent = sc.fullName;
    $('#gridSectionTitle').textContent = '5. Tracing & Grid';
    const sideBadge = $('#gridSideBadge');
    sideBadge.style.display = dual ? 'inline-block' : 'none';
    if (dual) sideBadge.textContent = state.activeSide === 'A' ? t('sideBadgeA') : t('sideBadgeB');

    $('#dualOptions').style.display = state.layout !== 'single' ? 'flex' : 'none';
    $('#leftRoleWrap').style.display = state.layout === 'side' ? 'flex' : 'none';
    $('#splitRatioWrap').style.display = state.layout === 'side' ? 'flex' : 'none';
    $('#topBotRoleWrap').style.display = state.layout === 'topbot' ? 'flex' : 'none';
    renderRatioSeg();

    syncSeg('#segPaper', state.paper);
    syncSeg('#segOrient', state.orientation);
    syncSeg('#segLayout', state.layout);
    syncSeg('#segLeftRole', state.leftRole);
    syncSeg('#segTopBotMode', state.topBotMode);
    syncSeg('#segModelCount', String(state.modelCount));
    syncSeg('#segTraceCount', String(state.traceCount));
    syncSeg('#segMemo', state.memo);

    $$('#segLineTheme .swatch-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.lineTheme));

    $('#selGridType').value = cfg.gridType;
    $('#selFont').innerHTML = sc.fonts.map(f =>
      `<option value="${f.id}" ${f.id === cfg.fontId ? 'selected' : ''}>${f.label}</option>`
    ).join('');
    $('#rngCellSize').value = cfg.cellSize;
    $('#valCellSize').textContent = `${cfg.cellSize} mm`;
    $('#rngRowGap').value = state.rowGap;
    $('#valRowGap').textContent = `${state.rowGap} mm`;
    $('#selTraceStyle').value = state.traceStyle;
    $('#rngOpacity').value = state.traceOpacity;
    $('#valOpacity').textContent = `${state.traceOpacity}%`;
    $('#chkAutoFill').checked = state.autoFill;
    $('#chkFadeLongLine').checked = state.fadeLongLine;
    $('#chkAllSets').checked = state.includeAllSets;

    renderScriptButtons();
    renderPresets();
    syncContentInputs();
    updateCellGapVisibility();
    updateMaxColsHint();
  }

  function computeFitZoom() {
    const scroll = $('#canvasScroll');
    const { w, h } = eng.getPageDims(state);
    const padX = 36;
    const padY = 44; // matches .canvas-scroll top(20px) + bottom(24px) padding
    const availW = Math.max(220, (scroll.clientWidth || window.innerWidth) - padX);
    const availH = Math.max(220, (scroll.clientHeight || Math.max(320, window.innerHeight - 108)) - padY);
    const basePx = 3.25;
    const fitW = availW / (w * basePx);
    const fitH = availH / (h * basePx);
    return Math.max(0.28, Math.min(1.4, +Math.min(fitW, fitH).toFixed(2)));
  }

  function updateZoomButtonsUI() {
    $('#btnZoomFit').classList.toggle('active', Boolean(state.fitMode));
    $('#btnZoom100').classList.toggle('active', !state.fitMode && Math.abs(state.zoom - 1) < 0.01);
  }

  function updatePagePillsActive() {
    $$('#pagePills .page-pill').forEach(b => {
      b.classList.toggle('active', Number(b.dataset.pg) === state.activePageIndex);
    });
  }

  function renderWorkspace(recalcFit = false) {
    const scroll = $('#canvasScroll');
    const prevTop = scroll.scrollTop;
    const prevLeft = scroll.scrollLeft;

    renderedPages = eng.buildPageModels(state);
    if (state.activePageIndex >= renderedPages.length) state.activePageIndex = Math.max(0, renderedPages.length - 1);
    if (recalcFit && state.fitMode) state.zoom = computeFitZoom();

    const { w, h } = eng.getPageDims(state);
    const baseScalePx = 3.25 * state.zoom;
    const dispW = Math.round(w * baseScalePx);
    const dispH = Math.round(h * baseScalePx);

    scroll.innerHTML = renderedPages.map((page, idx) => {
      const svgStr = exp.serializePageToSvg(page, false);
      return `<div class="sheet-page" data-page="${idx}" style="width:${dispW}px;height:${dispH}px;">
        ${svgStr.replace('<svg ', `<svg style="width:100%;height:100%;" `)}
      </div>`;
    }).join('');

    scroll.scrollTop = prevTop;
    scroll.scrollLeft = prevLeft;

    const orientLabel = state.orientation === 'portrait' ? 'Portrait' : 'Landscape';
    const pc = renderedPages.length;
    $('#pageInfo').textContent = `${state.paper} ${orientLabel} · ${pc} ${pc > 1 ? 'Pages' : 'Page'}`;
    $('#zoomLabel').textContent = `${Math.round(state.zoom * 100)}%`;
    updateZoomButtonsUI();

    const pills = $('#pagePills');
    if (pc > 1) {
      pills.innerHTML = renderedPages.map((_, idx) =>
        `<button type="button" class="page-pill ${idx === state.activePageIndex ? 'active' : ''}" data-pg="${idx}">P${idx + 1}</button>`
      ).join('');
      pills.querySelectorAll('.page-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          state.activePageIndex = Number(btn.dataset.pg);
          updatePagePillsActive();
          const target = scroll.querySelector(`[data-page="${state.activePageIndex}"]`);
          if (target) scroll.scrollTo({ top: Math.max(0, target.offsetTop - 24), behavior: 'smooth' });
        });
      });
    } else {
      pills.innerHTML = '';
    }

    syncDiagnosticsUI();
  }

  function autoFitOverflowingRows() {
    let changed = false;
    const hasOv = (side) => overflowReport.some(r => r[side].size > 0);
    overflowReport = eng.computeAllSetDiagnostics(state);

    if (state.layout === 'side' && state.leftRole === 'cue' && hasOv('a')) {
      const opts = MH.RATIO_OPTIONS.cue;
      while (hasOv('a') && opts.indexOf(state.splitRatio) < opts.length - 1) {
        state.splitRatio = opts[opts.indexOf(state.splitRatio) + 1];
        overflowReport = eng.computeAllSetDiagnostics(state);
        changed = true;
      }
    }

    const shrinkSide = (sideKey) => {
      const cfg = sideKey === 'b' ? state.sideB : state.sideA;
      let safety = 0;
      while (hasOv(sideKey) && cfg.cellSize > 8 && safety < 32) {
        cfg.cellSize = Math.max(8, +(cfg.cellSize - 0.5).toFixed(1));
        overflowReport = eng.computeAllSetDiagnostics(state);
        changed = true;
        safety++;
      }
    };

    if (hasOv('a') && !(state.layout === 'side' && state.leftRole === 'cue')) shrinkSide('a');
    if (eng.isDualScriptMode(state) && hasOv('b')) shrinkSide('b');

    if (changed) {
      syncSidebarUI();
      renderWorkspace();
      persistState();
      showToast(t('toastAutoFitDone'));
    } else {
      showToast(t('toastAutoFitMin'), true);
    }
  }

  function clampLineChars(lines) {
    let clippedAny = false;
    const out = lines.map(l => {
      const arr = Array.from(l);
      if (arr.length > MAX_CHARS_PER_LINE) {
        clippedAny = true;
        return arr.slice(0, MAX_CHARS_PER_LINE).join('');
      }
      return l;
    });
    return { lines: out, clippedAny };
  }

  function distributeAcrossSets(sideKey, linesArr) {
    const customKey = sideKey === 'a' ? 'customA' : 'customB';
    const cleanOnly = linesArr.map(l => l.trim()).filter(Boolean).slice(0, MAX_LINES_PER_SET * NUM_SETS);
    const { lines: clamped, clippedAny } = clampLineChars(cleanOnly);
    for (let s = 0; s < NUM_SETS; s++) {
      const chunk = clamped.slice(s * MAX_LINES_PER_SET, (s + 1) * MAX_LINES_PER_SET);
      state.sets[s][sideKey] = chunk.join('\n');
      state.sets[s][customKey] = chunk.length > 0;
    }
    return { clippedAny, count: cleanOnly.length };
  }

  function handleTextInput(el, sideKey, skipCharClamp = false) {
    const rawText = el.value.replace(/\r\n/g, '\n');
    const rawLines = rawText.split('\n');
    const dual = eng.isDualScriptMode(state);

    if (!dual) state.activePresetIdx = null;

    if (dual && sideKey === 'a' && rawLines.some(l => l.includes('\t') || l.includes('|'))) {
      const colA = [], colB = [];
      rawLines.forEach(l => {
        if (!l.trim()) return;
        const parts = l.includes('\t') ? l.split('\t') : (l.includes('|') ? l.split('|') : [l, '']);
        colA.push((parts[0] || '').trim());
        colB.push((parts[1] || '').trim());
      });
      const rA = distributeAcrossSets('a', colA);
      const rB = distributeAcrossSets('b', colB);
      showToast(rA.clippedAny || rB.clippedAny ? t('toastMaxChars') : t('toastAutoSplit', { n: rA.count }), rA.clippedAny || rB.clippedAny);
      syncSidebarUI(); renderWorkspace(); persistState();
      return;
    }

    if (rawLines.length > MAX_LINES_PER_SET) {
      const res = distributeAcrossSets(sideKey, rawLines);
      if (rawLines.filter(l => l.trim()).length > 50) showToast(t('toastMaxItems'), true);
      else if (res.clippedAny) showToast(t('toastMaxChars'), true);
      else showToast(t('toastAutoSplit', { n: res.count }));
      syncSidebarUI(); renderWorkspace(); persistState();
      return;
    }

    let finalValue = rawText;
    if (!skipCharClamp) {
      const res = clampLineChars(rawLines);
      if (res.clippedAny) {
        const caret = el.selectionStart || 0;
        finalValue = res.lines.join('\n');
        el.value = finalValue;
        el.setSelectionRange(Math.min(caret, finalValue.length), Math.min(caret, finalValue.length));
        showToast(t('toastMaxChars'), true);
      }
    }

    const setObj = getActiveSet();
    setObj[sideKey] = finalValue;
    setObj[sideKey === 'a' ? 'customA' : 'customB'] = finalValue.trim().length > 0;
    renderSinglePresets();
    syncContentInputs();
    renderWorkspace();
    persistState();
  }

  function attachEditorEvents(el, sideKey, keyName) {
    el.addEventListener('compositionstart', () => { isComposingMap[keyName] = true; });
    el.addEventListener('compositionend', () => {
      isComposingMap[keyName] = false;
      handleTextInput(el, sideKey, false);
    });
    el.addEventListener('input', (e) => {
      handleTextInput(el, sideKey, isComposingMap[keyName] || Boolean(e.isComposing));
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (isComposingMap[keyName] || e.isComposing || e.keyCode === 229) return;
      const lines = el.value.split('\n');
      const lineIndex = el.value.slice(0, el.selectionStart).split('\n').length - 1;
      const currentLine = lines[lineIndex] || '';

      if (!currentLine.trim()) {
        e.preventDefault();
        showToast(t('toastNoBlankEnter'), true);
        return;
      }

      if (lines.length >= MAX_LINES_PER_SET) {
        e.preventDefault();
        if (lineIndex >= MAX_LINES_PER_SET - 1) {
          if (state.activeSetIdx < NUM_SETS - 1) {
            state.activeSetIdx += 1;
            syncContentInputs();
            renderWorkspace();
            persistState();
            const targetEl = eng.isDualScriptMode(state) ? (sideKey === 'b' ? $('#inputB') : $('#inputA')) : $('#inputSingle');
            setTimeout(() => {
              targetEl.focus();
              const pos = targetEl.value.length;
              targetEl.setSelectionRange(pos, pos);
            }, 0);
            showToast(t('toastNextSet', { n: state.activeSetIdx + 1 }));
          } else {
            showToast(t('toastMaxItems'), true);
          }
        } else {
          showToast(t('toastSetFull'), true);
        }
      }
    });
  }

  /* Modals */
  function openModal(id) { $('#' + id).classList.add('open'); }
  function closeModal(id) { $('#' + id).classList.remove('open'); }

  function updateDownloadModalUI() {
    const pc = renderedPages.length;
    const isMulti = pc > 1;
    $('#dlScopeBanner').textContent = isMulti
      ? t('dlScopeMulti', { n: pc, cur: state.activePageIndex + 1 })
      : t('dlScopeSingle');

    const badgeTxt = isMulti ? `ZIP (${pc} files)` : '1 File';
    ['#badgeJpgZip', '#badgeSvgZip', '#badgeSvgOutZip'].forEach(sel => {
      const el = $(sel);
      el.textContent = badgeTxt;
      el.classList.toggle('zip', isMulti);
    });

    $('#lblDlJpgBtn').textContent = isMulti ? t('dlJpgZipBtn') : t('dlJpgBtn');
    $('#lblDlSvgEditBtn').textContent = isMulti ? t('svgEditZipBtn') : t('svgEditBtn');
    $('#lblDlSvgOutBtn').textContent = isMulti ? t('svgOutlineZipBtn') : t('svgOutlineBtn');

    ['#pdfStatus', '#jpgStatus', '#svgEditStatus', '#svgOutlineStatus'].forEach(sel => {
      $(sel).style.display = 'none';
      $(sel).className = 'status-note';
    });
  }

  function populateFontsModal() {
    const used = exp.getUsedFontFamilies(renderedPages);
    const rowHtml = (fam) => {
      const meta = MH.FONT_META[fam] || { page: 'https://fonts.google.com/' };
      return `<div class="font-item"><span>${eng.escapeXml(fam)}</span><a href="${meta.page}" target="_blank" rel="noopener">Google Fonts ↗</a></div>`;
    };
    $('#fontsUsedList').innerHTML = used.length ? used.map(rowHtml).join('') : `<div class="hint">—</div>`;
    $('#fontsAllList').innerHTML = Object.keys(MH.FONT_META).map(rowHtml).join('');
  }

  function bindSeg(selector, onChange) {
    $$(selector + ' button').forEach(btn => {
      btn.addEventListener('click', () => {
        $$(selector + ' button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        onChange(btn.dataset.val);
        persistState();
      });
    });
  }

  function setStatus(sel, msg, isErr = false) {
    const el = $(sel);
    el.style.display = 'block';
    el.className = isErr ? 'status-note error' : 'status-note';
    el.textContent = msg;
  }

  function initEvents() {
    // Dark / Light mode toggle
    $('#btnThemeToggle').addEventListener('click', () => {
      state.uiTheme = state.uiTheme === 'dark' ? 'light' : 'dark';
      applyThemeAndMode();
      persistState();
    });

    // Basic / Detail mode toggle
    bindSeg('#segUiMode', val => {
      state.uiMode = val;
      applyThemeAndMode();
    });

    // Language flags
    $$('#langBar .lang-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.uiLang = btn.dataset.lang;
        syncSidebarUI();
        syncDiagnosticsUI();
        persistState();
      });
    });

    // Mobile Edit / Preview tabs
    $$('.mobile-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const view = tab.dataset.mview;
        $('#appRoot').dataset.mobileView = view;
        $$('.mobile-tab').forEach(b => b.classList.toggle('active', b === tab));
        if (view === 'preview') {
          state.fitMode = true;
          renderWorkspace(true);
        }
      });
    });

    // Scroll-spy for P1 / P2 / P3 pills
    const scrollEl = $('#canvasScroll');
    scrollEl.addEventListener('scroll', () => {
      if (scrollSpyRaf) return;
      scrollSpyRaf = requestAnimationFrame(() => {
        scrollSpyRaf = null;
        const pageEls = $$('#canvasScroll .sheet-page');
        if (pageEls.length <= 1) return;
        const probeY = scrollEl.scrollTop + 90;
        let currentIdx = 0;
        for (let i = 0; i < pageEls.length; i++) {
          if (pageEls[i].offsetTop <= probeY) currentIdx = i;
          else break;
        }
        if (currentIdx !== state.activePageIndex) {
          state.activePageIndex = currentIdx;
          updatePagePillsActive();
        }
      });
    });

    // Header / Footer
    $('#chkHeader').addEventListener('change', (e) => {
      state.showHeader = e.target.checked;
      $('#inputTitle').disabled = !state.showHeader;
      renderWorkspace(); persistState();
    });
    $('#chkFooter').addEventListener('change', (e) => {
      state.showFooter = e.target.checked;
      renderWorkspace(); persistState();
    });
    $('#inputTitle').addEventListener('input', (e) => {
      state.title = e.target.value;
      renderWorkspace(); persistState();
    });
    $('#chkSubtitle').addEventListener('change', (e) => {
      state.showSubtitle = e.target.checked;
      $('#inputSubtitle').disabled = !state.showSubtitle;
      renderWorkspace(); persistState();
    });
    $('#inputSubtitle').addEventListener('input', (e) => {
      state.subtitle = e.target.value;
      renderWorkspace(); persistState();
    });

    // Paper & Layout
    bindSeg('#segPaper', val => { state.paper = val; renderWorkspace(true); });
    bindSeg('#segOrient', val => { state.orientation = val; renderWorkspace(true); });
    bindSeg('#segLayout', val => {
      const wasDual = eng.isDualScriptMode(state);
      state.layout = val;
      const nowDual = eng.isDualScriptMode(state);
      if (!wasDual && nowDual) {
        const activeSet = getActiveSet();
        if (!activeSet.b.trim()) {
          const scB = eng.getScript(state.sideB.scriptId);
          const cnt = Math.min(MAX_LINES_PER_SET, Math.max(8, eng.getLines(activeSet.a).length || 8));
          activeSet.b = (MH.CORE_VOCAB[scB.id] || scB.presets[0].text.split('\n')).slice(0, cnt).join('\n');
          activeSet.customB = false;
        }
        state.splitRatio = state.leftRole === 'cue' ? 20 : 50;
      }
      syncSidebarUI(); renderWorkspace();
    });
    bindSeg('#segLeftRole', val => {
      state.leftRole = val;
      state.splitRatio = val === 'cue' ? 20 : 50;
      syncSidebarUI(); renderWorkspace();
    });
    bindSeg('#segTopBotMode', val => { state.topBotMode = val; syncSidebarUI(); renderWorkspace(); });

    // Side A/B switcher
    $$('.side-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        if (tab.disabled) return;
        state.activeSide = tab.dataset.side;
        syncSidebarUI();
      });
    });
    $('#btnSwapSides').addEventListener('click', swapSidesAB);

    // Line Color Theme
    $$('#segLineTheme .swatch-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.lineTheme = btn.dataset.val;
        $$('#segLineTheme .swatch-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderWorkspace();
        persistState();
      });
    });

    // Editors
    attachEditorEvents($('#inputSingle'), 'a', 'single');
    attachEditorEvents($('#inputA'), 'a', 'a');
    attachEditorEvents($('#inputB'), 'b', 'b');

    $('#btnAutoFit').addEventListener('click', autoFitOverflowingRows);

    // 5 Set Slots
    $$('#setSlots .slot-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeSetIdx = Number(btn.dataset.slot);
        syncContentInputs();
        renderWorkspace();
        persistState();
      });
    });

    // Clear S{n} (current set only)
    $('#btnBlankSet').addEventListener('click', () => {
      const setObj = getActiveSet();
      const idx = state.activeSetIdx;
      setObj.a = ''; setObj.b = ''; setObj.customA = false; setObj.customB = false;
      state.activePresetIdx = null;
      syncSidebarUI(); renderWorkspace(); persistState();
      showToast(t('toastClearedSet', { n: idx + 1 }));
    });

    // Clear All (S1–S5, with custom confirm modal)
    $('#btnClearAll').addEventListener('click', async () => {
      const hasAny = state.sets.some(s => s.a.trim() || s.b.trim());
      if (!hasAny) {
        showToast(t('toastClearedAll'));
        return;
      }
      const noteKey = eng.isDualScriptMode(state) ? 'confirmClearAllNoteDual' : 'confirmClearAllNoteSingle';
      const ok = await askConfirm(t('confirmClearAll'), null, null, t(noteKey));
      if (!ok) return;
      state.sets = createEmptySets();
      state.activeSetIdx = 0;
      state.activePageIndex = 0;
      state.activePresetIdx = null;
      syncSidebarUI(); renderWorkspace(); persistState();
      showToast(t('toastClearedAll'));
    });

    $('#chkAllSets').addEventListener('change', (e) => {
      state.includeAllSets = e.target.checked;
      renderWorkspace(); persistState();
    });

    // Tracing & Grid
    bindSeg('#segModelCount', val => { state.modelCount = Number(val); renderWorkspace(); });
    bindSeg('#segTraceCount', val => { state.traceCount = val; renderWorkspace(); });
    bindSeg('#segMemo', val => { state.memo = val; renderWorkspace(); });

    $('#selTraceStyle').addEventListener('change', (e) => { state.traceStyle = e.target.value; renderWorkspace(); persistState(); });
    $('#rngOpacity').addEventListener('input', (e) => {
      state.traceOpacity = Number(e.target.value);
      $('#valOpacity').textContent = `${state.traceOpacity}%`;
      renderWorkspace(); persistState();
    });
    $('#chkAutoFill').addEventListener('change', (e) => { state.autoFill = e.target.checked; renderWorkspace(); persistState(); });
    $('#chkCellGap').addEventListener('change', (e) => {
      getEditingSideCfg().cellGap = e.target.checked;
      renderWorkspace(); persistState();
    });
    $('#chkFadeLongLine').addEventListener('change', (e) => { state.fadeLongLine = e.target.checked; renderWorkspace(); persistState(); });

    $('#selGridType').addEventListener('change', (e) => {
      getEditingSideCfg().gridType = e.target.value;
      updateCellGapVisibility();
      renderWorkspace(); persistState();
    });
    $('#selFont').addEventListener('change', (e) => {
      getEditingSideCfg().fontId = e.target.value;
      renderWorkspace(); persistState();
    });
    $('#rngCellSize').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      getEditingSideCfg().cellSize = v;
      $('#valCellSize').textContent = `${v} mm`;
      renderWorkspace(); persistState();
    });
    $('#rngRowGap').addEventListener('input', (e) => {
      state.rowGap = Number(e.target.value);
      $('#valRowGap').textContent = `${state.rowGap} mm`;
      renderWorkspace(); persistState();
    });

    // Save / Load / Reset
    $('#btnSaveJson').addEventListener('click', () => {
      const safe = exp.safeFileBase(state.title);
      exp.downloadBlob(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), `${safe}.json`);
      showToast('Project saved (.json)');
    });
    $('#btnLoadJson').addEventListener('click', () => $('#fileLoadJson').click());
    $('#fileLoadJson').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const loaded = JSON.parse(reader.result);
          const def = createDefaultState();
          state = {
            ...def, ...loaded,
            sets: normalizeSets(loaded.sets),
            sideA: normalizeSide(loaded.sideA, def.sideA),
            sideB: normalizeSide(loaded.sideB, def.sideB)
          };
          syncSidebarUI(); renderWorkspace(true); persistState();
          showToast('Project loaded');
        } catch { showToast('Invalid project file', true); }
        e.target.value = '';
      };
      reader.readAsText(file);
    });
    $('#btnReset').addEventListener('click', async () => {
      const ok = await askConfirm(t('confirmReset'));
      if (!ok) return;
      localStorage.removeItem(STORAGE_KEY);
      state = createDefaultState();
      syncSidebarUI(); renderWorkspace(true);
      showToast('Reset to defaults');
    });

    // Zoom (Fit = full page Math.min(fitW, fitH); 100% button jumps directly to 100%)
    $('#btnZoomOut').addEventListener('click', () => {
      state.fitMode = false;
      state.zoom = Math.max(0.28, +(state.zoom - 0.1).toFixed(2));
      renderWorkspace(false);
      persistState();
    });
    $('#btnZoomFit').addEventListener('click', () => {
      state.fitMode = true;
      renderWorkspace(true);
      persistState();
    });
    $('#btnZoom100').addEventListener('click', () => {
      state.fitMode = false;
      state.zoom = 1;
      renderWorkspace(false);
      persistState();
    });
    $('#btnZoomIn').addEventListener('click', () => {
      state.fitMode = false;
      state.zoom = Math.min(1.6, +(state.zoom + 0.1).toFixed(2));
      renderWorkspace(false);
      persistState();
    });
    window.addEventListener('resize', () => {
      if (state.fitMode) renderWorkspace(true);
    });

    // Unified Download Modal
    $('#btnOpenDownload').addEventListener('click', () => {
      updateDownloadModalUI();
      openModal('downloadModal');
    });

    $('#btnDlPdf').addEventListener('click', async () => {
      const btn = $('#btnDlPdf');
      btn.disabled = true;
      try {
        await exp.exportPdf(renderedPages, state, (m) => setStatus('#pdfStatus', m));
        setStatus('#pdfStatus', `✓ ${t('toastPdfNote')}`);
        showToast(t('toastPdfNote'));
      } catch (err) {
        setStatus('#pdfStatus', err.message || 'PDF export failed.', true);
      } finally { btn.disabled = false; }
    });

    $('#btnDlJpg').addEventListener('click', async () => {
      const btn = $('#btnDlJpg');
      btn.disabled = true;
      try {
        const n = await exp.exportJpg(renderedPages, state, (m) => setStatus('#jpgStatus', m));
        setStatus('#jpgStatus', `✓ ${t('toastJpgDone', { n })}`);
        showToast(t('toastJpgDone', { n }));
      } catch (err) {
        setStatus('#jpgStatus', err.message || 'JPG export failed.', true);
      } finally { btn.disabled = false; }
    });

    $('#btnSvgEditable').addEventListener('click', async () => {
      const btn = $('#btnSvgEditable');
      btn.disabled = true;
      try {
        const n = await exp.exportEditableSvg(renderedPages, state);
        setStatus('#svgEditStatus', `✓ ${t('toastSvgDone', { n })}`);
        showToast(t('toastSvgDone', { n }));
      } catch (err) {
        setStatus('#svgEditStatus', err.message || 'SVG export failed.', true);
        showToast(err.message || 'SVG export failed.', true);
      } finally { btn.disabled = false; }
    });

    $('#btnSvgOutline').addEventListener('click', async () => {
      const btn = $('#btnSvgOutline');
      btn.disabled = true;
      try {
        const n = await exp.exportOutlineSvg(renderedPages, state, (m) => setStatus('#svgOutlineStatus', m));
        setStatus('#svgOutlineStatus', `✓ ${t('toastSvgOutDone', { n })}`);
        showToast(t('toastSvgOutDone', { n }));
      } catch (err) {
        setStatus('#svgOutlineStatus', err.message || 'Outline SVG failed.', true);
      } finally { btn.disabled = false; }
    });

    // Fonts Modal
    $('#btnOpenFonts').addEventListener('click', () => { populateFontsModal(); openModal('fontsModal'); });
    $('#btnOpenFontsFromDl').addEventListener('click', () => { populateFontsModal(); openModal('fontsModal'); });

    // Confirm modal actions
    $('#btnConfirmOk').addEventListener('click', () => resolveConfirm(true));
    $('#btnConfirmCancel').addEventListener('click', () => resolveConfirm(false));
    $('#btnConfirmClose').addEventListener('click', () => resolveConfirm(false));
    $('#confirmModal').addEventListener('click', (e) => {
      if (e.target === $('#confirmModal')) resolveConfirm(false);
    });

    // Standard modal closing
    $$('[data-close]').forEach(btn => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
    $$('.modal-backdrop').forEach(bd => {
      if (bd.id === 'confirmModal') return;
      bd.addEventListener('click', (e) => { if (e.target === bd) bd.classList.remove('open'); });
    });

    // Escape key closes topmost open modal
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if ($('#confirmModal').classList.contains('open')) { resolveConfirm(false); return; }
      if ($('#fontsModal').classList.contains('open')) { closeModal('fontsModal'); return; }
      if ($('#downloadModal').classList.contains('open')) { closeModal('downloadModal'); }
    });
  }

  // Boot
  if (window.innerWidth <= 960) state.fitMode = true;
  initEvents();
  syncSidebarUI();
  renderWorkspace(true);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => renderWorkspace(false));
  }
})();
