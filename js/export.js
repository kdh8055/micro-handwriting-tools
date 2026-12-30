window.MH = window.MH || {};

MH.exporter = (function () {
  const { escapeXml, hexToRgb } = MH.engine;
  const otFontCache = new Map();

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function safeFileBase(title) {
    const slug = (title || 'Sheet')
      .replace(/[^a-zA-Z0-9가-힣ぁ-んァ-ヶ一-龥]+/g, '_')
      .replace(/^_|_$/g, '') || 'Sheet';
    return `MicroStudio_Handwriting_${slug}`;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function renderTextSvg(tx, forIllustratorEditable) {
    const fontAttr = forIllustratorEditable ? escapeXml(tx.fontFamily) : escapeXml(tx.fontCss);
    const anchorAttr = tx.align && tx.align !== 'start' ? ` text-anchor="${tx.align}"` : '';
    const weightAttr = tx.weight && tx.weight !== '400' ? ` font-weight="${tx.weight}"` : '';
    const txt = escapeXml(tx.text);

    if (tx.mode === 'outline' || tx.mode === 'dashed') {
      const isDash = tx.mode === 'dashed';
      if (forIllustratorEditable) {
        const dashAttr = isDash ? ` stroke-dasharray="0.95 0.72"` : '';
        return `    <text x="${tx.x.toFixed(2)}" y="${tx.y.toFixed(2)}" font-family="${fontAttr}" font-size="${tx.size.toFixed(2)}"${weightAttr}${anchorAttr} fill="none" stroke="${tx.color}" stroke-width="0.26" stroke-linejoin="round" stroke-linecap="round"${dashAttr}>${txt}</text>\n`;
      }
      const dashAttr = isDash ? ` stroke-dasharray="1.05 0.72"` : '';
      const sw = isDash ? '0.48' : '0.46';
      return (
        `    <text x="${tx.x.toFixed(2)}" y="${tx.y.toFixed(2)}" font-family="${fontAttr}" font-size="${tx.size.toFixed(2)}"${weightAttr}${anchorAttr} fill="none" stroke="${tx.color}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"${dashAttr}>${txt}</text>\n` +
        `    <text x="${tx.x.toFixed(2)}" y="${tx.y.toFixed(2)}" font-family="${fontAttr}" font-size="${tx.size.toFixed(2)}"${weightAttr}${anchorAttr} fill="#ffffff" stroke="none">${txt}</text>\n`
      );
    }

    return `    <text x="${tx.x.toFixed(2)}" y="${tx.y.toFixed(2)}" font-family="${fontAttr}" font-size="${tx.size.toFixed(2)}"${weightAttr}${anchorAttr} fill="${tx.color || '#111827'}">${txt}</text>\n`;
  }

  // Mask-free, Background-free SVG (pure transparent artboard matching exact paper mm)
  function serializePageToSvg(page, forIllustratorEditable = false) {
    const groupOrder = ['GridBack', 'GridFront', 'MemoLines', 'Header', 'Text', 'Footer'];
    let body = '';

    groupOrder.forEach(gName => {
      const grp = page.groups[gName];
      if (!grp || (!grp.lines.length && !grp.rects.length && !grp.curves.length && !grp.texts.length)) return;
      body += `  <g id="${gName}">\n`;
      grp.lines.forEach(l => {
        const dashAttr = l.dash ? ` stroke-dasharray="${l.dash.join(' ')}"` : '';
        body += `    <line x1="${l.x1.toFixed(2)}" y1="${l.y1.toFixed(2)}" x2="${l.x2.toFixed(2)}" y2="${l.y2.toFixed(2)}" stroke="${l.stroke}" stroke-width="${l.width}"${dashAttr}/>\n`;
      });
      grp.rects.forEach(r => {
        body += `    <rect x="${r.x.toFixed(2)}" y="${r.y.toFixed(2)}" width="${r.w.toFixed(2)}" height="${r.h.toFixed(2)}" fill="none" stroke="${r.stroke}" stroke-width="${r.width}"/>\n`;
      });
      grp.curves.forEach(c => {
        body += `    <path d="M ${c.x0.toFixed(2)} ${c.y0.toFixed(2)} Q ${c.cx.toFixed(2)} ${c.cy.toFixed(2)} ${c.x1.toFixed(2)} ${c.y1.toFixed(2)}" fill="none" stroke="${c.stroke}" stroke-width="${c.width}" stroke-linecap="round"/>\n`;
      });
      grp.texts.forEach(tx => { body += renderTextSvg(tx, forIllustratorEditable); });
      body += `  </g>\n`;
    });

    const xmlDecl = forIllustratorEditable ? `<?xml version="1.0" encoding="UTF-8"?>\n` : '';
    return `${xmlDecl}<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${page.w}mm" height="${page.h}mm" viewBox="0 0 ${page.w} ${page.h}">\n${body}</svg>`;
  }

  function resolveFontRequest(tx) {
    const text = tx.text || '';
    if (tx.fontFamily === 'Inter') {
      if (/[\uAC00-\uD7AF\u3130-\u318F]/.test(text)) return { family: 'Noto Sans KR', subset: 'latin' };
      if (/[\u3040-\u30FF]/.test(text)) return { family: 'Noto Sans JP', subset: 'latin' };
      if (/[\u4E00-\u9FFF]/.test(text)) return { family: 'Noto Sans SC', subset: 'latin' };
      if (/[\u0100-\u024F\u0152\u0153\u0370-\u03FF\u0400-\u04FF]/.test(text)) return { family: 'Noto Sans', subset: 'euro' };
      return { family: 'Inter', subset: tx.weight === '700' ? 'latin700' : 'latin400' };
    }
    if (tx.fontFamily === 'Noto Sans' || tx.fontFamily === 'Noto Serif') {
      if (/[\u0100-\u024F\u0152\u0153\u0370-\u03FF\u0400-\u04FF]/.test(text)) {
        return { family: tx.fontFamily, subset: 'euro' };
      }
      return { family: tx.fontFamily, subset: 'latin' };
    }
    return { family: tx.fontFamily, subset: 'latin' };
  }

  async function loadOpentypeFont(family, subset) {
    const cacheKey = `${family}__${subset}`;
    if (otFontCache.has(cacheKey)) return otFontCache.get(cacheKey);
    const meta = MH.FONT_META[family] || MH.FONT_META['Noto Sans'];
    const candidates = (meta.urls && (meta.urls[subset] || meta.urls.latin)) || [];
    let lastErr = null;
    for (const url of candidates) {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const parsed = window.opentype.parse(buf);
        otFontCache.set(cacheKey, parsed);
        return parsed;
      } catch (err) {
        lastErr = err;
        console.warn(`[OutlineSVG] Font source failed (${family}/${subset}):`, url, err);
      }
    }
    throw lastErr || new Error(`Failed to fetch ${family}`);
  }

  function getUsedFontFamilies(pages) {
    const fams = new Set();
    (Array.isArray(pages) ? pages : [pages]).forEach(page => {
      if (!page) return;
      Object.values(page.groups).forEach(g => g.texts.forEach(tx => fams.add(tx.fontFamily)));
    });
    return Array.from(fams);
  }

  // True 300 DPI on desktop (1-4 pages); 220 DPI memory-safe cap on mobile or 5+ pages
  function getSmartDpi(pageCount) {
    const isMobile = window.innerWidth <= 960;
    if (isMobile || pageCount > 4) return 220;
    return 300;
  }

  function sampleQuadPoints(c, steps = 10) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      pts.push([
        mt * mt * c.x0 + 2 * mt * t * c.cx + t * t * c.x1,
        mt * mt * c.y0 + 2 * mt * t * c.cy + t * t * c.y1
      ]);
    }
    return pts;
  }

  function renderPageToCanvas(page, dpi, withWhiteBg) {
    const pxPerMm = dpi / 25.4;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(page.w * pxPerMm);
    canvas.height = Math.round(page.h * pxPerMm);
    const ctx = canvas.getContext('2d');
    ctx.scale(pxPerMm, pxPerMm);

    if (withWhiteBg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, page.w, page.h);
    }

    const groupOrder = withWhiteBg
      ? ['GridBack', 'GridFront', 'MemoLines', 'Header', 'Text', 'Footer']
      : ['Header', 'Text', 'Footer'];

    ctx.textBaseline = 'alphabetic';

    groupOrder.forEach(gName => {
      const grp = page.groups[gName];
      if (!grp) return;

      if (withWhiteBg) {
        grp.lines.forEach(l => {
          ctx.save();
          ctx.strokeStyle = l.stroke;
          ctx.lineWidth = l.width;
          ctx.setLineDash(l.dash ? l.dash : []);
          ctx.beginPath();
          ctx.moveTo(l.x1, l.y1);
          ctx.lineTo(l.x2, l.y2);
          ctx.stroke();
          ctx.restore();
        });
        grp.rects.forEach(r => {
          ctx.save();
          ctx.strokeStyle = r.stroke;
          ctx.lineWidth = r.width;
          ctx.setLineDash([]);
          ctx.strokeRect(r.x, r.y, r.w, r.h);
          ctx.restore();
        });
        grp.curves.forEach(c => {
          ctx.save();
          ctx.strokeStyle = c.stroke;
          ctx.lineWidth = c.width;
          ctx.lineCap = 'round';
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(c.x0, c.y0);
          ctx.quadraticCurveTo(c.cx, c.cy, c.x1, c.y1);
          ctx.stroke();
          ctx.restore();
        });
      }

      grp.texts.forEach(tx => {
        ctx.save();
        ctx.font = `${tx.weight || '400'} ${tx.size}px ${tx.fontCss}`;
        ctx.textAlign = tx.align === 'middle' ? 'center' : (tx.align === 'end' ? 'right' : 'left');
        if (tx.mode === 'outline' || tx.mode === 'dashed') {
          const isDash = tx.mode === 'dashed';
          ctx.strokeStyle = tx.color;
          ctx.lineWidth = isDash ? 0.48 : 0.46;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.setLineDash(isDash ? [1.05, 0.72] : []);
          ctx.strokeText(tx.text, tx.x, tx.y);
          ctx.setLineDash([]);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(tx.text, tx.x, tx.y);
        } else {
          ctx.fillStyle = tx.color || '#111827';
          ctx.fillText(tx.text, tx.x, tx.y);
        }
        ctx.restore();
      });
    });

    return canvas;
  }

  function releaseCanvas(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  async function exportEditableSvg(pages, state) {
    const base = safeFileBase(state.title);
    if (pages.length === 1) {
      const svgStr = serializePageToSvg(pages[0], true);
      downloadBlob(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }), `${base}_p01.svg`);
      return 1;
    }
    if (!window.JSZip) throw new Error('JSZip failed to load.');
    const zip = new window.JSZip();
    pages.forEach((p, idx) => {
      zip.file(`${base}_p${pad2(idx + 1)}.svg`, serializePageToSvg(p, true));
    });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${base}_EditableSVG.zip`);
    return pages.length;
  }

  async function exportOutlineSvg(pages, state, onStatus) {
    if (!window.opentype) throw new Error('opentype.js failed to load.');
    const base = safeFileBase(state.title);

    const reqMap = new Map();
    pages.forEach(page => {
      Object.values(page.groups).forEach(g => g.texts.forEach(tx => {
        const r = resolveFontRequest(tx);
        reqMap.set(`${r.family}__${r.subset}`, r);
      }));
    });

    const famsLabel = Array.from(new Set(Array.from(reqMap.values()).map(v => v.family))).join(', ');
    if (onStatus) onStatus(`Loading static font(s): ${famsLabel}...`);

    const loadedMap = new Map();
    for (const [key, req] of reqMap.entries()) {
      try {
        loadedMap.set(key, await loadOpentypeFont(req.family, req.subset));
      } catch {
        throw new Error(`Could not auto-load static font "${req.family}" (${req.subset}). Please try Editable Text SVG or retry on a stable connection.`);
      }
    }

    const buildOneOutline = (page) => {
      const groupOrder = ['GridBack', 'GridFront', 'MemoLines', 'Header', 'Text', 'Footer'];
      let body = '';
      groupOrder.forEach(gName => {
        const grp = page.groups[gName];
        if (!grp || (!grp.lines.length && !grp.rects.length && !grp.curves.length && !grp.texts.length)) return;
        body += `  <g id="${gName}">\n`;
        grp.lines.forEach(l => {
          const dashAttr = l.dash ? ` stroke-dasharray="${l.dash.join(' ')}"` : '';
          body += `    <line x1="${l.x1.toFixed(2)}" y1="${l.y1.toFixed(2)}" x2="${l.x2.toFixed(2)}" y2="${l.y2.toFixed(2)}" stroke="${l.stroke}" stroke-width="${l.width}"${dashAttr}/>\n`;
        });
        grp.rects.forEach(r => {
          body += `    <rect x="${r.x.toFixed(2)}" y="${r.y.toFixed(2)}" width="${r.w.toFixed(2)}" height="${r.h.toFixed(2)}" fill="none" stroke="${r.stroke}" stroke-width="${r.width}"/>\n`;
        });
        grp.curves.forEach(c => {
          body += `    <path d="M ${c.x0.toFixed(2)} ${c.y0.toFixed(2)} Q ${c.cx.toFixed(2)} ${c.cy.toFixed(2)} ${c.x1.toFixed(2)} ${c.y1.toFixed(2)}" fill="none" stroke="${c.stroke}" stroke-width="${c.width}" stroke-linecap="round"/>\n`;
        });
        grp.texts.forEach(tx => {
          const req = resolveFontRequest(tx);
          const font = loadedMap.get(`${req.family}__${req.subset}`);
          if (!font) return;
          const adv = font.getAdvanceWidth(tx.text, tx.size);
          let drawX = tx.x;
          if (tx.align === 'middle') drawX = tx.x - adv / 2;
          else if (tx.align === 'end') drawX = tx.x - adv;
          const pathData = font.getPath(tx.text, drawX, tx.y, tx.size).toPathData(2);
          if (!pathData) return;

          if (tx.mode === 'outline' || tx.mode === 'dashed') {
            const isDash = tx.mode === 'dashed';
            const dashAttr = isDash ? ` stroke-dasharray="1.05 0.72"` : '';
            const sw = isDash ? '0.48' : '0.46';
            body += `    <path d="${pathData}" fill="none" stroke="${tx.color}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"${dashAttr}/>\n`;
            body += `    <path d="${pathData}" fill="#ffffff" stroke="none"/>\n`;
          } else {
            body += `    <path d="${pathData}" fill="${tx.color || '#111827'}"/>\n`;
          }
        });
        body += `  </g>\n`;
      });
      return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${page.w}mm" height="${page.h}mm" viewBox="0 0 ${page.w} ${page.h}">\n${body}</svg>`;
    };

    if (pages.length === 1) {
      if (onStatus) onStatus('Converting glyphs to vector paths...');
      downloadBlob(new Blob([buildOneOutline(pages[0])], { type: 'image/svg+xml;charset=utf-8' }), `${base}_Outline_p01.svg`);
      return 1;
    }

    if (!window.JSZip) throw new Error('JSZip failed to load.');
    const zip = new window.JSZip();
    for (let i = 0; i < pages.length; i++) {
      if (onStatus) onStatus(`Outlining page ${i + 1} / ${pages.length}...`);
      zip.file(`${base}_Outline_p${pad2(i + 1)}.svg`, buildOneOutline(pages[i]));
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${base}_OutlineSVG.zip`);
    return pages.length;
  }

  async function exportJpg(pages, state, onStatus) {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const base = safeFileBase(state.title);
    const dpi = getSmartDpi(pages.length);

    const canvasToJpgBlob = (canvas) => new Promise((resolve, reject) => {
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('JPG encode failed'))), 'image/jpeg', 0.93);
    });

    if (pages.length === 1) {
      if (onStatus) onStatus(`Rendering JPG (${dpi} DPI)...`);
      const canvas = renderPageToCanvas(pages[0], dpi, true);
      const blob = await canvasToJpgBlob(canvas);
      releaseCanvas(canvas);
      downloadBlob(blob, `${base}_${dpi}dpi_p01.jpg`);
      return 1;
    }

    if (!window.JSZip) throw new Error('JSZip failed to load.');
    const zip = new window.JSZip();
    for (let i = 0; i < pages.length; i++) {
      if (onStatus) onStatus(`Rendering JPG ${i + 1} / ${pages.length} (${dpi} DPI)...`);
      const canvas = renderPageToCanvas(pages[i], dpi, true);
      const blob = await canvasToJpgBlob(canvas);
      releaseCanvas(canvas);
      zip.file(`${base}_${dpi}dpi_p${pad2(i + 1)}.jpg`, blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${base}_JPG_${dpi}dpi.zip`);
    return pages.length;
  }

  async function exportPdf(pages, state, onStatus) {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error('jsPDF failed to load.');
    if (document.fonts && document.fonts.ready) await document.fonts.ready;

    const { jsPDF } = window.jspdf;
    const first = pages[0];
    const doc = new jsPDF({
      orientation: first.w > first.h ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [first.w, first.h],
      compress: true
    });
    const dpi = getSmartDpi(pages.length);

    const drawVectorGroup = (grp) => {
      if (!grp) return;
      grp.lines.forEach(l => {
        const [r, g, b] = hexToRgb(l.stroke);
        doc.setDrawColor(r, g, b);
        doc.setLineWidth(l.width);
        doc.setLineDashPattern(l.dash ? l.dash : [], 0);
        doc.line(l.x1, l.y1, l.x2, l.y2);
      });
      grp.rects.forEach(rc => {
        const [r, g, b] = hexToRgb(rc.stroke);
        doc.setDrawColor(r, g, b);
        doc.setLineWidth(rc.width);
        doc.setLineDashPattern([], 0);
        doc.rect(rc.x, rc.y, rc.w, rc.h, 'S');
      });
      grp.curves.forEach(cv => {
        const [r, g, b] = hexToRgb(cv.stroke);
        doc.setDrawColor(r, g, b);
        doc.setLineWidth(cv.width);
        doc.setLineDashPattern([], 0);
        const pts = sampleQuadPoints(cv, 10);
        for (let k = 0; k < pts.length - 1; k++) {
          doc.line(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
        }
      });
      doc.setLineDashPattern([], 0);
    };

    for (let i = 0; i < pages.length; i++) {
      if (onStatus) onStatus(`Building PDF ${i + 1} / ${pages.length} (${dpi} DPI)...`);
      const page = pages[i];
      if (i > 0) doc.addPage([page.w, page.h], page.w > page.h ? 'landscape' : 'portrait');

      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, page.w, page.h, 'F');

      drawVectorGroup(page.groups.GridBack);
      drawVectorGroup(page.groups.GridFront);
      drawVectorGroup(page.groups.MemoLines);
      drawVectorGroup(page.groups.Header);
      drawVectorGroup(page.groups.Footer);

      const canvas = renderPageToCanvas(page, dpi, false);
      doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, page.w, page.h, undefined, 'FAST');
      releaseCanvas(canvas);
    }

    const base = safeFileBase(state.title);
    doc.save(`${base}_${state.paper}_${state.orientation}.pdf`);
    return pages.length;
  }

  return {
    downloadBlob,
    safeFileBase,
    serializePageToSvg,
    getUsedFontFamilies,
    exportEditableSvg,
    exportOutlineSvg,
    exportJpg,
    exportPdf
  };
})();
