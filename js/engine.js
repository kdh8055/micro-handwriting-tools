window.MH = window.MH || {};

MH.engine = (function () {
  const { MAX_LINES_PER_SET, NUM_SETS, MEMO_HEIGHT_MM } = MH.CONSTANTS;
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  function getScript(id) { return MH.SCRIPTS.find(s => s.id === id) || MH.SCRIPTS[0]; }
  function getFont(scriptId, fontId) {
    const sc = getScript(scriptId);
    return sc.fonts.find(f => f.id === fontId) || sc.fonts[0];
  }
  function getLineTheme(themeId) { return MH.LINE_THEMES[themeId] || MH.LINE_THEMES.gray; }
  function isDualScriptMode(state) {
    return state.layout === 'side' || state.layout === 'interleaved' || (state.layout === 'topbot' && state.topBotMode === 'bilingual');
  }
  function isSquareGrid(gt) { return gt.startsWith('sq-'); }

  function escapeXml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  // Opaque light-gray color blending over #ffffff (masks dashed guide lines cleanly for Faded Fill)
  function blendOnWhite(hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    const a = Math.max(0, Math.min(1, alpha));
    const rr = Math.round(r * a + 255 * (1 - a));
    const gg = Math.round(g * a + 255 * (1 - a));
    const bb = Math.round(b * a + 255 * (1 - a));
    return '#' + [rr, gg, bb].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  function measureTextMm(text, fontCss, fontSizeMm, weight = '400') {
    const refPx = 100;
    measureCtx.font = `${weight} ${refPx}px ${fontCss}`;
    return (measureCtx.measureText(text).width / refPx) * fontSizeMm;
  }

  function trimTextToWidth(text, maxW, fontCss, fontSizeMm, weight = '400') {
    if (measureTextMm(text, fontCss, fontSizeMm, weight) <= maxW) {
      return { text, truncated: false };
    }
    const chars = Array.from(text);
    let lo = 0, hi = chars.length, best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const cand = chars.slice(0, mid).join('');
      if (measureTextMm(cand, fontCss, fontSizeMm, weight) <= maxW) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return { text: chars.slice(0, best).join(''), truncated: true };
  }

  function hasUnsupportedGlyphs(text, fontFamily) {
    if (!text) return false;
    const meta = MH.FONT_META[fontFamily];
    if (!meta) return false;
    const hasHangul = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/.test(text);
    const hasKana = /[\u3040-\u30FF]/.test(text);
    const hasHan = /[\u4E00-\u9FFF]/.test(text);
    const hasCyr = /[\u0400-\u04FF]/.test(text);
    const hasGrk = /[\u0370-\u03FF]/.test(text);
    switch (meta.allow) {
      case 'latin': return hasHangul || hasKana || hasHan || hasCyr || hasGrk;
      case 'euro':  return hasHangul || hasKana || hasHan;
      case 'kr':    return hasKana || hasCyr;
      case 'jp':    return hasHangul || hasCyr;
      case 'cn':    return hasHangul || hasKana || hasCyr;
      default:      return false;
    }
  }

  function getLines(str) {
    if (!str || !str.trim()) return [];
    return str.replace(/\r\n/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
  }

  function getSetLineCount(state, setObj) {
    const aL = getLines(setObj.a).length;
    return isDualScriptMode(state) ? Math.max(aL, getLines(setObj.b).length) : aL;
  }

  function getPageDims(state) {
    const base = MH.PAPER_SIZES[state.paper] || MH.PAPER_SIZES.A4;
    return state.orientation === 'portrait' ? { w: base.w, h: base.h } : { w: base.h, h: base.w };
  }

  // Compute centered horizontal span for a practice row (fixes right-side empty gap on square grids!)
  function getRowSpan(x, width, sideCfg) {
    if (isSquareGrid(sideCfg.gridType)) {
      const cell = sideCfg.cellSize;
      const cols = Math.max(1, Math.floor(width / cell));
      const actualW = cols * cell;
      const startX = x + (width - actualW) / 2;
      return { startX, actualW, cols };
    }
    return { startX: x, actualW: width, cols: 0 };
  }

  function getLayoutMetrics(state) {
    const { w: pageW, h: pageH } = getPageDims(state);
    const isLand = state.orientation === 'landscape';
    const marginX = 13;
    const marginTop = isLand ? 10 : 11.5;
    const hasBottomStrip = Boolean(state.showFooter || state.showCalib);
    const marginBot = hasBottomStrip ? (isLand ? 12.5 : 13.5) : 10;
    const contentW = pageW - marginX * 2;
    const colGap = 7;
    const leftW = state.layout === 'side' ? (contentW - colGap) * (state.splitRatio / 100) : contentW;
    const rightW = state.layout === 'side' ? contentW - colGap - leftW : contentW;
    const hasHdr = Boolean(state.showHeader || state.showSubtitle);
    const headerH = hasHdr ? (isLand ? 12.5 : 14.8) : 0;
    return { pageW, pageH, isLand, marginX, marginTop, marginBot, contentW, colGap, leftW, rightW, headerH };
  }

  function checkCueWrap(textStr, width, rowHeight, sideCfg) {
    const font = getFont(sideCfg.scriptId, sideCfg.fontId);
    const maxFontSize = Math.min(4.9, Math.max(3.4, rowHeight * 0.33));
    const availW = Math.max(8, width - 2.0);
    const words = textStr.split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    let overflow = false;

    const pushToken = (tok) => {
      if (measureTextMm(tok, font.css, maxFontSize, '500') <= availW) {
        lines.push(tok);
        return;
      }
      let chunk = '';
      for (const ch of Array.from(tok)) {
        const cand = chunk + ch;
        if (measureTextMm(cand, font.css, maxFontSize, '500') <= availW || !chunk) {
          chunk = cand;
        } else {
          lines.push(chunk);
          chunk = ch;
          overflow = true;
        }
      }
      if (chunk) lines.push(chunk);
    };

    for (const w of words) {
      const cand = current ? `${current} ${w}` : w;
      if (measureTextMm(cand, font.css, maxFontSize, '500') <= availW) {
        current = cand;
      } else {
        if (current) lines.push(current);
        if (measureTextMm(w, font.css, maxFontSize, '500') <= availW) {
          current = w;
        } else {
          current = '';
          pushToken(w);
        }
      }
    }
    if (current) lines.push(current);
    if (lines.length > 2) overflow = true;

    const displayLines = lines.slice(0, 2).map(ln => trimTextToWidth(ln, availW, font.css, maxFontSize, '500').text);
    return { lines: displayLines, font, fontSize: maxFontSize, overflow };
  }

  function computeAllSetDiagnostics(state) {
    const m = getLayoutMetrics(state);
    const dual = isDualScriptMode(state);
    const wA = state.layout === 'side' ? m.leftW : m.contentW;
    const wB = state.layout === 'side' ? m.rightW : m.contentW;
    const rowHForCue = state.sideB.cellSize;
    const fontA = getFont(state.sideA.scriptId, state.sideA.fontId);
    const fontB = getFont(state.sideB.scriptId, state.sideB.fontId);

    const report = Array.from({ length: NUM_SETS }, () => ({
      a: new Set(), b: new Set(), misA: new Set(), misB: new Set()
    }));

    const checkPracticeFit = (txt, width, sideCfg) => {
      if (isSquareGrid(sideCfg.gridType)) {
        const cols = Math.max(1, Math.floor(width / sideCfg.cellSize));
        return Array.from(txt).length > cols;
      }
      const f = getFont(sideCfg.scriptId, sideCfg.fontId);
      const fs = sideCfg.cellSize * f.scale;
      const usableW = Math.max(4, width - 3);
      return measureTextMm(txt, f.css, fs) > usableW + 0.3;
    };

    state.sets.forEach((sObj, sIdx) => {
      const linesA = sObj.a.replace(/\r\n/g, '\n').split('\n');
      const linesB = sObj.b.replace(/\r\n/g, '\n').split('\n');

      for (let i = 0; i < Math.min(MAX_LINES_PER_SET, linesA.length); i++) {
        const val = (linesA[i] || '').trim();
        if (!val) continue;
        if (state.layout === 'side' && state.leftRole === 'cue') {
          if (checkCueWrap(val, wA, rowHForCue, state.sideA).overflow) report[sIdx].a.add(i);
        } else {
          if (checkPracticeFit(val, wA, state.sideA)) report[sIdx].a.add(i);
        }
        if (hasUnsupportedGlyphs(val, fontA.family)) report[sIdx].misA.add(i);
      }

      if (dual) {
        for (let i = 0; i < Math.min(MAX_LINES_PER_SET, linesB.length); i++) {
          const val = (linesB[i] || '').trim();
          if (!val) continue;
          if (checkPracticeFit(val, wB, state.sideB)) report[sIdx].b.add(i);
          if (hasUnsupportedGlyphs(val, fontB.family)) report[sIdx].misB.add(i);
        }
      }
    });

    return report;
  }

  // Strictly ordered layers: GridBack -> GridFront -> MemoLines -> Header -> Text -> Footer
  function createPageModel(w, h) {
    return {
      w, h,
      groups: {
        GridBack:  { lines: [], rects: [], curves: [], texts: [] },
        GridFront: { lines: [], rects: [], curves: [], texts: [] },
        MemoLines: { lines: [], rects: [], curves: [], texts: [] },
        Header:    { lines: [], rects: [], curves: [], texts: [] },
        Text:      { lines: [], rects: [], curves: [], texts: [] },
        Footer:    { lines: [], rects: [], curves: [], texts: [] }
      }
    };
  }

  function addLine(page, group, x1, y1, x2, y2, stroke, width, dash = null) {
    page.groups[group].lines.push({ x1, y1, x2, y2, stroke, width, dash });
  }
  function addRect(page, group, x, y, w, h, stroke, width) {
    page.groups[group].rects.push({ x, y, w, h, stroke, width });
  }
  function addQuadCurve(page, group, x0, y0, cx, cy, x1, y1, stroke, width) {
    page.groups[group].curves.push({ x0, y0, cx, cy, x1, y1, stroke, width });
  }
  function addText(page, group, opts) {
    page.groups[group].texts.push(opts);
  }

  function drawMemoLine(state, page, x, y, width, theme) {
    if (state.memo === 'off') return;
    if (state.memo === 'underline') {
      addLine(page, 'MemoLines', x, y + 7.4, x + width, y + 7.4, theme.memoLine, 0.24, [1.2, 1.2]);
      return;
    }
    const topY = y + 3.0;
    const midY = y + 5.7;
    const botY = y + 8.4;
    const lineY = y + 8.75;
    const padX = 3.2;

    addQuadCurve(page, 'MemoLines', x + 1.5, topY, x - 0.1, midY, x + 1.5, botY, theme.memoBracket, 0.28);
    addLine(page, 'MemoLines', x + padX, lineY, x + width - padX, lineY, theme.memoLine, 0.24);
    addQuadCurve(page, 'MemoLines', x + width - 1.5, topY, x + width + 0.1, midY, x + width - 1.5, botY, theme.memoBracket, 0.28);
  }

  function resolveTextPaint(state, repIdx, maxReps) {
    const modelN = Number(state.modelCount);
    const isTrace = (maxReps === 1 && state.fadeLongLine && state.traceCount !== '0') || repIdx >= modelN;
    if (!isTrace) {
      return { mode: 'solid', color: '#111827', opacity: 1 };
    }
    const alpha = state.traceOpacity / 100;
    if (state.traceStyle === 'outline' || state.traceStyle === 'dashed') {
      return { mode: state.traceStyle, color: blendOnWhite('#1e293b', Math.min(0.85, alpha + 0.24)), opacity: 1 };
    }
    return { mode: 'faded', color: blendOnWhite('#0f172a', alpha), opacity: 1 };
  }

  function drawSquareRow(state, page, x, y, width, sideCfg, textStr, theme) {
    const cell = sideCfg.cellSize;
    const { startX, actualW, cols } = getRowSpan(x, width, sideCfg);
    const font = getFont(sideCfg.scriptId, sideCfg.fontId);
    const fontSize = cell * font.scale;

    for (let c = 0; c < cols; c++) {
      const cx = startX + c * cell;
      if (sideCfg.gridType === 'sq-star') {
        addLine(page, 'GridBack', cx, y, cx + cell, y + cell, theme.sqDiag, 0.16, [0.8, 1.0]);
        addLine(page, 'GridBack', cx + cell, y, cx, y + cell, theme.sqDiag, 0.16, [0.8, 1.0]);
      }
      if (sideCfg.gridType === 'sq-cross' || sideCfg.gridType === 'sq-star') {
        const mx = cx + cell / 2;
        const my = y + cell / 2;
        addLine(page, 'GridBack', mx, y, mx, y + cell, theme.sqCross, 0.18, [0.9, 0.9]);
        addLine(page, 'GridBack', cx, my, cx + cell, my, theme.sqCross, 0.18, [0.9, 0.9]);
      }
    }

    for (let c = 1; c < cols; c++) {
      const cx = startX + c * cell;
      addLine(page, 'GridFront', cx, y, cx, y + cell, theme.sqDiv, 0.24);
    }
    addRect(page, 'GridFront', startX, y, actualW, cell, theme.sqOuter, 0.30);

    if (textStr && textStr.length > 0) {
      const chars = Array.from(textStr);
      const wordLen = chars.length;
      const useGap = sideCfg.cellGap !== undefined ? Boolean(sideCfg.cellGap) : (sideCfg.scriptId !== 'numbers');
      const stride = (wordLen > 1 || useGap) ? wordLen + 1 : 1;
      const gapBonus = (wordLen > 1 || useGap) ? 1 : 0;
      const maxReps = state.autoFill ? Math.max(1, Math.floor((cols + gapBonus) / stride)) : 1;
      const modelN = Number(state.modelCount);
      const traceN = state.traceCount === 'auto' ? Math.max(0, maxReps - modelN) : Number(state.traceCount);
      const totalReps = maxReps === 1 ? 1 : Math.min(maxReps, modelN + traceN);
      const baselineY = y + cell / 2 + fontSize * (0.35 + font.yShift);

      for (let r = 0; r < totalReps; r++) {
        const paint = resolveTextPaint(state, r, maxReps);
        for (let i = 0; i < wordLen; i++) {
          const colIdx = r * stride + i;
          if (colIdx >= cols) break;
          const ch = chars[i];
          if (ch === ' ') continue;
          addText(page, 'Text', {
            x: startX + colIdx * cell + cell / 2,
            y: baselineY,
            text: ch,
            fontFamily: font.family,
            fontCss: font.css,
            size: fontSize,
            weight: '400',
            align: 'middle',
            mode: paint.mode,
            color: paint.color,
            opacity: paint.opacity
          });
        }
      }
    }
  }

  function drawFourLineRow(state, page, x, y, width, sideCfg, textStr, theme) {
    const h = sideCfg.cellSize;
    const band = h / 3;
    const yTop = y, yMid = y + band, yBase = y + 2 * band, yBot = y + h;
    const font = getFont(sideCfg.scriptId, sideCfg.fontId);
    const fontSize = h * font.scale;

    if (sideCfg.gridType === 'fourline-slant') {
      const slantDx = h * 0.38;
      const step = Math.max(5.5, h * 0.55);
      for (let sx = x + step; sx < x + width - 1; sx += step) {
        addLine(page, 'GridBack', Math.min(x + width, sx + slantDx / 2), yTop, Math.max(x, sx - slantDx / 2), yBot, theme.fourSlant, 0.16);
      }
    }
    addLine(page, 'GridBack', x, yMid, x + width, yMid, theme.fourMid, 0.22, [1.1, 1.1]);

    addLine(page, 'GridFront', x, yTop, x + width, yTop, theme.fourTop, 0.22);
    addLine(page, 'GridFront', x, yBot, x + width, yBot, theme.fourBot, 0.22);
    addLine(page, 'GridFront', x, yBase, x + width, yBase, theme.fourBase, 0.32);

    if (textStr && textStr.length > 0) {
      const padLeft = 1.5;
      const usableW = Math.max(4, width - padLeft * 2);
      const trimmed = trimTextToWidth(textStr, usableW, font.css, fontSize);
      const drawStr = trimmed.text;
      if (!drawStr) return;

      const wordW = Math.max(2, measureTextMm(drawStr, font.css, fontSize));
      const gap = Math.max(5, h * 0.55);
      const maxReps = (!trimmed.truncated && state.autoFill)
        ? Math.max(1, Math.floor((usableW + gap) / (wordW + gap)))
        : 1;
      const modelN = Number(state.modelCount);
      const traceN = state.traceCount === 'auto' ? Math.max(0, maxReps - modelN) : Number(state.traceCount);
      const totalReps = maxReps === 1 ? 1 : Math.min(maxReps, modelN + traceN);
      const baselineY = yBase + h * font.yShift;

      for (let r = 0; r < totalReps; r++) {
        const tx = x + padLeft + r * (wordW + gap);
        if (r > 0 && tx + wordW > x + width - padLeft + 0.3) break;
        const paint = resolveTextPaint(state, r, maxReps);
        addText(page, 'Text', {
          x: tx,
          y: baselineY,
          text: drawStr,
          fontFamily: font.family,
          fontCss: font.css,
          size: fontSize,
          weight: '400',
          align: 'start',
          mode: paint.mode,
          color: paint.color,
          opacity: paint.opacity
        });
      }
    }
  }

  function drawPracticeRow(state, page, x, y, width, sideCfg, textStr, theme) {
    if (isSquareGrid(sideCfg.gridType)) drawSquareRow(state, page, x, y, width, sideCfg, textStr, theme);
    else drawFourLineRow(state, page, x, y, width, sideCfg, textStr, theme);
  }

  function drawCueText(page, x, y, width, rowHeight, sideCfg, textStr) {
    if (!textStr) return;
    const wrapped = checkCueWrap(textStr, width, rowHeight, sideCfg);
    const lineH = wrapped.fontSize * 1.28;
    const startCenterY = y + rowHeight / 2 - ((wrapped.lines.length - 1) * lineH) / 2;
    wrapped.lines.forEach((ln, idx) => {
      if (!ln) return;
      addText(page, 'Text', {
        x,
        y: startCenterY + idx * lineH + wrapped.fontSize * 0.35,
        text: ln,
        fontFamily: wrapped.font.family,
        fontCss: wrapped.font.css,
        size: wrapped.fontSize,
        weight: '500',
        align: 'start',
        mode: 'solid',
        color: '#1e293b',
        opacity: 1
      });
    });
  }

  function drawHeader(state, page, marginX, y, contentW, compact, isLand, theme) {
    const showT = Boolean(state.showHeader);
    const showS = Boolean(state.showSubtitle);
    if (!showT && !showS) return 0;

    const titleSize = compact ? 4.8 : (isLand ? 5.2 : 5.8);
    const metaSize = compact ? 3.0 : 3.3;
    const lineOffset = compact ? 7.4 : (isLand ? 7.8 : 9.2);
    const totalH = compact ? 11.4 : (isLand ? 12.5 : 14.8);
    const hdrFontCss = "'Inter', 'Noto Sans KR', 'Noto Sans JP', 'Noto Sans SC', sans-serif";

    if (showT) {
      addText(page, 'Header', {
        x: marginX,
        y: y + titleSize,
        text: state.title || 'Handwriting Practice Sheet',
        fontFamily: 'Inter',
        fontCss: hdrFontCss,
        size: titleSize,
        weight: '700',
        align: 'start',
        mode: 'solid',
        color: '#0f172a',
        opacity: 1
      });
    }

    if (showS) {
      const subText = (state.subtitle !== undefined && state.subtitle !== null)
        ? state.subtitle
        : 'Name: ___________________   Date: __________';
      if (subText.trim()) {
        addText(page, 'Header', {
          x: marginX + contentW,
          y: y + titleSize,
          text: subText,
          fontFamily: 'Inter',
          fontCss: hdrFontCss,
          size: metaSize,
          weight: '400',
          align: 'end',
          mode: 'solid',
          color: '#64748b',
          opacity: 1
        });
      }
    }

    addLine(page, 'Header', marginX, y + lineOffset, marginX + contentW, y + lineOffset, theme.divider, 0.28);
    return totalH;
  }

  // Safe print margin footer (>= 8mm from paper bottom) + optional 30mm / 1 inch calibration ruler
  function drawFooter(state, page, pageW, pageH, marginX, pageNum, totalPages) {
    const showF = Boolean(state.showFooter);
    const showC = Boolean(state.showCalib);
    if (!showF && !showC) return;

    const textY = pageH - 7.6;

    if (showF) {
      addText(page, 'Footer', {
        x: marginX, y: textY, text: 'Micro Studio',
        fontFamily: 'Inter', fontCss: "'Inter', sans-serif",
        size: 2.6, weight: '600', align: 'start', mode: 'solid', color: '#94a3b8', opacity: 1
      });
      addText(page, 'Footer', {
        x: pageW - marginX, y: textY, text: `Page ${pageNum} / ${totalPages}`,
        fontFamily: 'Inter', fontCss: "'Inter', sans-serif",
        size: 2.6, weight: '500', align: 'end', mode: 'solid', color: '#94a3b8', opacity: 1
      });
    }

    if (showC) {
      // Exact 30.00mm calibration bar centered in footer with 10mm, 20mm, 25.4mm (1"), and 30mm precision ticks
      const barW = 30.0;
      const barX = pageW / 2 - 28.5;
      const barY = pageH - 8.4;
      const strokeCol = '#64748b';
      const inchCol = '#94a3b8';

      addLine(page, 'Footer', barX, barY, barX + barW, barY, strokeCol, 0.26);
      // 0mm & 30mm end ticks
      addLine(page, 'Footer', barX, barY - 1.4, barX, barY + 1.0, strokeCol, 0.26);
      addLine(page, 'Footer', barX + 30.0, barY - 1.4, barX + 30.0, barY + 1.0, strokeCol, 0.26);
      // 10mm & 20mm ticks
      addLine(page, 'Footer', barX + 10.0, barY - 1.0, barX + 10.0, barY + 0.5, inchCol, 0.20);
      addLine(page, 'Footer', barX + 20.0, barY - 1.0, barX + 20.0, barY + 0.5, inchCol, 0.20);
      // Exact 1 inch (25.4mm) tick extending slightly below
      addLine(page, 'Footer', barX + 25.4, barY - 0.5, barX + 25.4, barY + 1.3, strokeCol, 0.22);

      addText(page, 'Footer', {
        x: barX + barW + 2.2, y: textY,
        text: '30mm / 1" Scale Check · Print at 100%',
        fontFamily: 'Inter', fontCss: "'Inter', sans-serif",
        size: 2.35, weight: '500', align: 'start', mode: 'solid', color: '#94a3b8', opacity: 1
      });
    }
  }

  function collectActiveItems(state) {
    const dual = isDualScriptMode(state);
    const targetSets = state.includeAllSets ? state.sets : [state.sets[state.activeSetIdx]];
    const items = [];
    targetSets.forEach(s => {
      const linesA = s.a.replace(/\r\n/g, '\n').split('\n');
      const linesB = s.b.replace(/\r\n/g, '\n').split('\n');
      const maxLen = Math.min(MAX_LINES_PER_SET, dual ? Math.max(linesA.length, linesB.length) : linesA.length);
      for (let i = 0; i < maxLen; i++) {
        const aVal = (linesA[i] || '').trim();
        const bVal = dual ? (linesB[i] || '').trim() : '';
        if (aVal || bVal) items.push({ a: aVal, b: bVal });
      }
    });
    return items;
  }

  function buildPageModels(state) {
    const m = getLayoutMetrics(state);
    const theme = getLineTheme(state.lineTheme);
    const { pageW, pageH, isLand, marginX, marginTop, marginBot, contentW, colGap, leftW, rightW, headerH } = m;
    const memoH = state.memo === 'off' ? 0 : MEMO_HEIGHT_MM;
    const gap = state.rowGap;
    const items = collectActiveItems(state);

    if (state.layout === 'topbot') {
      const halfH = pageH / 2;
      const hHalf = (state.showHeader || state.showSubtitle) ? 11.4 : 0;
      const botReserve = (state.showFooter || state.showCalib) ? 14.5 : 11.5;
      const usableHalf = halfH - botReserve - hHalf;
      const maxCell = state.topBotMode === 'bilingual'
        ? Math.max(state.sideA.cellSize, state.sideB.cellSize)
        : state.sideA.cellSize;
      const rowH = maxCell + memoH + gap;
      const rowsPerHalf = Math.max(1, Math.floor((usableHalf + gap + 0.5) / rowH));

      const slices = [];
      if (!items.length) slices.push(Array.from({ length: rowsPerHalf }, () => ({ a: '', b: '' })));
      else {
        for (let i = 0; i < items.length; i += rowsPerHalf) {
          const sl = items.slice(i, i + rowsPerHalf);
          while (sl.length < rowsPerHalf) sl.push({ a: '', b: '' });
          slices.push(sl);
        }
      }

      return slices.map((slice, pIdx) => {
        const page = createPageModel(pageW, pageH);
        const midY = pageH / 2;
        addLine(page, 'GridBack', 8, midY, pageW - 8, midY, theme.divider, 0.25, [2, 2]);
        const renderHalf = (startY, sideCfg, key) => {
          const hh = drawHeader(state, page, marginX, startY, contentW, true, isLand, theme);
          let y = startY + hh;
          const span = getRowSpan(marginX, contentW, sideCfg);
          slice.forEach(item => {
            drawPracticeRow(state, page, marginX, y, contentW, sideCfg, item[key], theme);
            y += sideCfg.cellSize;
            if (state.memo !== 'off') { drawMemoLine(state, page, span.startX, y, span.actualW, theme); y += memoH; }
            y += gap;
          });
        };
        renderHalf(8.0, state.sideA, 'a');
        renderHalf(midY + 4.5, state.topBotMode === 'bilingual' ? state.sideB : state.sideA, state.topBotMode === 'bilingual' ? 'b' : 'a');
        drawFooter(state, page, pageW, pageH, marginX, pIdx + 1, slices.length);
        return page;
      });
    }

    let blockHeight = 0;
    if (state.layout === 'single') blockHeight = state.sideA.cellSize + memoH + gap;
    else if (state.layout === 'side') blockHeight = Math.max(state.leftRole === 'practice' ? state.sideA.cellSize : state.sideB.cellSize, state.sideB.cellSize) + memoH + gap;
    else if (state.layout === 'interleaved') blockHeight = state.sideA.cellSize + 2.2 + state.sideB.cellSize + memoH + gap + 1.5;

    const usableH = pageH - marginTop - marginBot - headerH;
    const rowsPerPage = Math.max(1, Math.floor((usableH + gap + 0.6) / blockHeight));

    const slices = [];
    if (!items.length) slices.push(Array.from({ length: rowsPerPage }, () => ({ a: '', b: '' })));
    else {
      for (let i = 0; i < items.length; i += rowsPerPage) {
        const sl = items.slice(i, i + rowsPerPage);
        while (sl.length < rowsPerPage) sl.push({ a: '', b: '' });
        slices.push(sl);
      }
    }

    return slices.map((pageItems, pIdx) => {
      const page = createPageModel(pageW, pageH);
      const hh = drawHeader(state, page, marginX, marginTop, contentW, false, isLand, theme);
      let curY = marginTop + hh;

      if (state.layout === 'side') {
        const rightX = marginX + leftW + colGap;
        const dividerX = marginX + leftW + colGap / 2;
        const totalRowsH = pageItems.length * blockHeight - gap;
        addLine(page, 'GridBack', dividerX, curY - 1, dividerX, curY + totalRowsH + 1, theme.divider, 0.24, [1.5, 1.5]);

        const spanA = getRowSpan(marginX, leftW, state.sideA);
        const spanB = getRowSpan(rightX, rightW, state.sideB);

        pageItems.forEach(item => {
          const rowH = Math.max(state.leftRole === 'practice' ? state.sideA.cellSize : state.sideB.cellSize, state.sideB.cellSize);
          const yA = curY + (rowH - state.sideA.cellSize) / 2;
          const yB = curY + (rowH - state.sideB.cellSize) / 2;

          if (state.leftRole === 'cue') {
            drawCueText(page, marginX, curY, leftW, rowH, state.sideA, item.a);
            addLine(page, 'GridFront', marginX, curY + rowH, marginX + leftW, curY + rowH, theme.cueLine, 0.24);
          } else {
            drawPracticeRow(state, page, marginX, yA, leftW, state.sideA, item.a, theme);
          }
          drawPracticeRow(state, page, rightX, yB, rightW, state.sideB, item.b, theme);

          if (state.memo !== 'off') {
            if (state.leftRole === 'practice') drawMemoLine(state, page, spanA.startX, curY + rowH, spanA.actualW, theme);
            drawMemoLine(state, page, spanB.startX, curY + rowH, spanB.actualW, theme);
          }
          curY += rowH + memoH + gap;
        });
      } else if (state.layout === 'interleaved') {
        const spanB = getRowSpan(marginX, contentW, state.sideB);
        pageItems.forEach(item => {
          drawPracticeRow(state, page, marginX, curY, contentW, state.sideA, item.a, theme);
          curY += state.sideA.cellSize + 2.2;
          drawPracticeRow(state, page, marginX, curY, contentW, state.sideB, item.b, theme);
          curY += state.sideB.cellSize;
          if (state.memo !== 'off') { drawMemoLine(state, page, spanB.startX, curY, spanB.actualW, theme); curY += memoH; }
          curY += gap + 1.5;
        });
      } else {
        const spanA = getRowSpan(marginX, contentW, state.sideA);
        pageItems.forEach(item => {
          drawPracticeRow(state, page, marginX, curY, contentW, state.sideA, item.a, theme);
          curY += state.sideA.cellSize;
          if (state.memo !== 'off') { drawMemoLine(state, page, spanA.startX, curY, spanA.actualW, theme); curY += memoH; }
          curY += gap;
        });
      }

      drawFooter(state, page, pageW, pageH, marginX, pIdx + 1, slices.length);
      return page;
    });
  }

  return {
    getScript,
    getFont,
    getLineTheme,
    isDualScriptMode,
    isSquareGrid,
    getRowSpan,
    escapeXml,
    hexToRgb,
    getLines,
    getSetLineCount,
    getPageDims,
    getLayoutMetrics,
    computeAllSetDiagnostics,
    buildPageModels
  };
})();
