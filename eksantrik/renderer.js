/**
 * renderer.js (Faz 2 — Sabit Fiksasyonlu Eksantrik PRL Okuma Motoru)
 *
 * - Yüksek DPI Canvas2D çizimi (60 FPS akıcı, 0 px takip hatası).
 * - Ekran kalibrasyonu (pxPerCm + izleme mesafesi cm) ile 5° eksantrik yerleşim.
 * - Merkez fiksasyon çaprazı (+) ve kaçamak bakışı ölçen rastgele foveal hedef (●, tuş: F).
 * - 4 Sunum Modu:
 *     Normal: Merkezi referans paragraf
 *     Statik: Merkez dışı (Üst/Alt PRL) büyütülmüş sabit paragraf
 *     RSVP: Sabit PRL noktasında karakter uzunluğuna göre ağırlıklı tek-kelime akışı (ORP vurgulu)
 *     Kayan_Serit: Sabit PRL bandında pürüzsüz piksel bazlı yatay kayan şerit (Times Square)
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function findOrpIndex(word) {
  const clean = word.replace(/[.,;:!?()"'’]/g, '');
  const len = clean.length;
  if (len <= 1) return 0;
  if (len <= 5) return 1;
  if (len <= 9) return 2;
  if (len <= 13) return 3;
  return 4;
}

export class EccentricRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cssW = 1;
    this.cssH = 1;
    this.dpr = 1;

    // Screen calibration defaults (~MacBook 14" Retina CSS px/cm at 55 cm viewing distance)
    this.pxPerCm = 42.0;
    this.viewingDistCm = 55.0;
    this.eccDeg = 5.0;

    // Active passage & tokenized stream state
    this.passage = null;
    this.words = [];
    this.rsvpIndex = 0;
    this.rsvpWordStartMs = 0;
    this.rsvpWordDurMs = 400;
    this.streamFinished = false;

    // Smooth horizontal ticker state
    this.tickerX = 0;
    this.tickerTotalW = 0;
    this.tickerLastMs = 0;
    this.tickerText = '';

    // Foveal fixation dual-task state
    this.fixationEnabled = true;
    this.fixationActive = false;
    this.fixationTargetVisible = false;
    this.fixationTargetStartMs = 0;
    this.fixationTargetDurMs = 600;
    this.fixationNextFlashMs = 0;
    this.fixationTargetResponded = false;
    this.fixationStats = {
      targets: 0,
      hits: 0,
      falseAlarms: 0,
    };

    this.resize();
  }

  setCalibration(pxPerCm, viewingDistCm, eccDeg = 5.0) {
    this.pxPerCm = clamp(Number(pxPerCm) || 42, 20, 90);
    this.viewingDistCm = clamp(Number(viewingDistCm) || 55, 30, 100);
    this.eccDeg = clamp(Number(eccDeg) || 5.0, 3.0, 8.0);
  }

  getPxPerDeg() {
    const cmPerDeg = 2 * this.viewingDistCm * Math.tan((0.5 * Math.PI) / 180);
    return cmPerDeg * this.pxPerCm;
  }

  getEccentricityPx() {
    const raw = this.eccDeg * this.getPxPerDeg();
    const maxSafe = Math.max(100, this.cssH * 0.29);
    return Number(clamp(raw, 92, maxSafe).toFixed(1));
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(rect.width || 1, 1);
    const cssH = Math.max(rect.height || 1, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (cssW === this.cssW && cssH === this.cssH && dpr === this.dpr) return false;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.max(Math.round(cssW * dpr), 1);
    this.canvas.height = Math.max(Math.round(cssH * dpr), 1);
    return true;
  }

  setPassage(passage) {
    this.passage = passage;
    this.words = passage ? String(passage.text).trim().split(/\s+/) : [];
    this.tickerText = this.words.join('   ');
    this.resetStream(performance.now(), 140);
  }

  computeRsvpWordDuration(word, targetWpm) {
    const baseMs = 60000 / Math.max(targetWpm, 40);
    const len = word.length;
    let factor = 0.68 + 0.052 * len;
    if (/[.!?]$/.test(word)) factor += 0.45; // brief sentence-end pause
    else if (/[,;:]$/.test(word)) factor += 0.20;
    return Math.max(140, baseMs * factor);
  }

  resetStream(nowMs, targetWpm) {
    this.rsvpIndex = 0;
    this.rsvpWordStartMs = nowMs;
    this.rsvpWordDurMs =
      this.words.length > 0 ? this.computeRsvpWordDuration(this.words[0], targetWpm) : 400;
    this.streamFinished = false;

    // Normalize word durations so mean pace matches exact targetWpm
    if (this.words.length > 0) {
      this._rsvpScale = 1.0;
      const rawSum = this.words.reduce((acc, w) => acc + this.computeRsvpWordDuration(w, targetWpm), 0);
      const targetSum = this.words.length * (60000 / Math.max(targetWpm, 40));
      this._rsvpScale = targetSum / Math.max(rawSum, 1);
      this.rsvpWordDurMs = this.computeRsvpWordDuration(this.words[0], targetWpm) * this._rsvpScale;
    }

    // Prepare ticker starting position at right edge of aperture
    const apertureW = this.getTickerApertureWidth();
    this.ctx.font = this.getStreamFont();
    this.tickerTotalW = this.ctx.measureText(this.tickerText).width;
    this.tickerX = apertureW * 0.52;
    this.tickerLastMs = nowMs;
  }

  resetFixation(nowMs, enabled) {
    this.fixationEnabled = !!enabled;
    this.fixationActive = !!enabled;
    this.fixationTargetVisible = false;
    this.fixationTargetResponded = false;
    this.fixationStats = { targets: 0, hits: 0, falseAlarms: 0 };
    this.fixationNextFlashMs = nowMs + 2800 + Math.random() * 2000;
  }

  stopFixation() {
    this.fixationActive = false;
    this.fixationTargetVisible = false;
  }

  registerFixationKeyPress() {
    if (!this.fixationActive) return 'ignored';
    if (this.fixationTargetVisible && !this.fixationTargetResponded) {
      this.fixationTargetResponded = true;
      this.fixationStats.hits += 1;
      return 'hit';
    }
    this.fixationStats.falseAlarms += 1;
    return 'false_alarm';
  }

  getFixationStats() {
    const s = this.fixationStats;
    const pct = s.targets > 0 ? (s.hits / s.targets) * 100 : null;
    return {
      targets: s.targets,
      hits: s.hits,
      falseAlarms: s.falseAlarms,
      pct,
    };
  }

  getStreamFont() {
    const size = Math.round(clamp(this.cssW * 0.030, 26, 40));
    return `600 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
  }

  getTickerApertureWidth() {
    return Math.min(this.cssW * 0.84, 980);
  }

  updateTimers(nowMs, conditionId, targetWpm, running, onStreamComplete) {
    if (!running) return;

    // Foveal fixation dual-task flashes (eccentric modes only)
    if (this.fixationActive && conditionId !== 'Normal') {
      if (this.fixationTargetVisible) {
        if (nowMs - this.fixationTargetStartMs >= this.fixationTargetDurMs) {
          this.fixationTargetVisible = false;
          this.fixationNextFlashMs = nowMs + 3600 + Math.random() * 2400;
        }
      } else if (nowMs >= this.fixationNextFlashMs) {
        this.fixationTargetVisible = true;
        this.fixationTargetResponded = false;
        this.fixationTargetStartMs = nowMs;
        this.fixationStats.targets += 1;
      }
    }

    if (this.streamFinished) return;

    if (conditionId === 'RSVP' && this.words.length > 0) {
      if (nowMs - this.rsvpWordStartMs >= this.rsvpWordDurMs) {
        if (this.rsvpIndex + 1 < this.words.length) {
          this.rsvpIndex += 1;
          this.rsvpWordStartMs = nowMs;
          const scale = this._rsvpScale || 1.0;
          this.rsvpWordDurMs =
            this.computeRsvpWordDuration(this.words[this.rsvpIndex], targetWpm) * scale;
        } else {
          this.streamFinished = true;
          if (onStreamComplete) onStreamComplete();
        }
      }
    } else if (conditionId === 'Kayan_Serit' && this.words.length > 0) {
      const dtSec = clamp((nowMs - this.tickerLastMs) / 1000, 0, 0.1);
      this.tickerLastMs = nowMs;

      this.ctx.font = this.getStreamFont();
      this.tickerTotalW = this.ctx.measureText(this.tickerText).width;
      const pxPerWord = this.tickerTotalW / Math.max(this.words.length, 1);
      const speedPxPerSec = pxPerWord * (Math.max(targetWpm, 40) / 60);

      this.tickerX -= speedPxPerSec * dtSec;
      const apertureW = this.getTickerApertureWidth();
      if (this.tickerX + this.tickerTotalW < -apertureW * 0.12) {
        this.streamFinished = true;
        if (onStreamComplete) onStreamComplete();
      }
    }
  }

  drawFixationMarker(ctx, cx, cy, eccPx, showRing) {
    if (showRing) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, eccPx * 0.56, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp central cross (+)
    const arm = 12;
    ctx.save();
    ctx.strokeStyle = this.fixationTargetVisible ? '#dc2626' : '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();

    // Foveal dual-task flash target (small solid circle requiring F press)
    if (this.fixationTargetVisible) {
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fillStyle = this.fixationTargetResponded ? '#16a34a' : '#dc2626';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
    ctx.restore();
  }

  drawWrappedParagraph(ctx, text, cx, regionTop, regionBot, maxWidth, fontSize) {
    const words = String(text || '').trim().split(/\s+/);
    let currentSize = fontSize;
    let lines = [];
    let lineH = 0;

    // Fit cleanly inside the eccentric PRL band without ever shrinking below 14px
    for (let attempt = 0; attempt < 12; attempt++) {
      ctx.font = `500 ${currentSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
      lineH = Math.round(currentSize * 1.44);
      lines = [];
      let cur = '';
      for (const word of words) {
        const cand = cur ? `${cur} ${word}` : word;
        if (ctx.measureText(cand).width <= maxWidth || !cur) {
          cur = cand;
        } else {
          lines.push(cur);
          cur = word;
        }
      }
      if (cur) lines.push(cur);

      const totalH = lines.length * lineH - (lineH - currentSize);
      if (totalH <= regionBot - regionTop || currentSize <= 14) break;
      currentSize -= 1;
    }

    const totalH = lines.length * lineH - (lineH - currentSize);
    const startY = regionTop + Math.max(0, (regionBot - regionTop - totalH) / 2);
    const startX = cx - maxWidth / 2;

    ctx.fillStyle = '#111418';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], startX, startY + i * lineH);
    }
  }

  drawRsvpWord(ctx, word, cx, targetY, progressRatio) {
    const boxW = Math.min(this.cssW * 0.62, 540);
    const boxH = Math.round(clamp(this.cssH * 0.17, 74, 112));
    const bx = cx - boxW / 2;
    const by = targetY - boxH / 2;

    // Clean subtle frame
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 10);
    ctx.fill();
    ctx.stroke();

    // Vertical ORP anchor notches
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, by);
    ctx.lineTo(cx, by + 10);
    ctx.moveTo(cx, by + boxH - 10);
    ctx.lineTo(cx, by + boxH);
    ctx.stroke();

    // Progress hairline
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(bx + 12, by + boxH - 4, (boxW - 24) * clamp(progressRatio, 0, 1), 3);

    // Draw word aligned on Optimal Recognition Point (red highlight)
    ctx.font = this.getStreamFont();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const safeWord = word || '';
    const orpIdx = findOrpIndex(safeWord);
    const pre = safeWord.slice(0, orpIdx);
    const mid = safeWord.slice(orpIdx, orpIdx + 1);
    const post = safeWord.slice(orpIdx + 1);

    const preW = ctx.measureText(pre).width;
    const midW = ctx.measureText(mid).width;
    const wordStartX = cx - preW - midW / 2;

    ctx.fillStyle = '#111418';
    ctx.fillText(pre, wordStartX, targetY);
    ctx.fillStyle = '#dc2626';
    ctx.fillText(mid, wordStartX + preW, targetY);
    ctx.fillStyle = '#111418';
    ctx.fillText(post, wordStartX + preW + midW, targetY);
    ctx.restore();
  }

  drawTicker(ctx, cx, targetY, progressRatio) {
    const apertureW = this.getTickerApertureWidth();
    const apertureH = Math.round(clamp(this.cssH * 0.16, 70, 108));
    const bx = cx - apertureW / 2;
    const by = targetY - apertureH / 2;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, apertureW, apertureH, 10);
    ctx.fill();
    ctx.stroke();

    // Clip scrolling text cleanly inside aperture
    ctx.beginPath();
    ctx.rect(bx + 10, by + 4, apertureW - 20, apertureH - 12);
    ctx.clip();

    ctx.font = this.getStreamFont();
    ctx.fillStyle = '#111418';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(this.tickerText, bx + this.tickerX, targetY);
    ctx.restore();

    // Subtle center reading guide & progress bar
    ctx.save();
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, by);
    ctx.lineTo(cx, by + 8);
    ctx.stroke();
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(bx + 12, by + apertureH - 4, (apertureW - 24) * clamp(progressRatio, 0, 1), 3);
    ctx.restore();
  }

  render({
    nowMs = performance.now(),
    conditionId = 'Normal',
    prlDir = 'Ust', // 'Ust' | 'Alt'
    targetWpm = 140,
    running = false,
    masked = false,
    onStreamComplete = null,
  }) {
    this.resize();
    this.updateTimers(nowMs, conditionId, targetWpm, running, onStreamComplete);

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Paper background (#f8f9fa)
    ctx.fillStyle = '#f8f9fa';
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    const cx = this.cssW / 2;
    const cy = this.cssH / 2;
    const eccPx = this.getEccentricityPx();

    if (masked) {
      this.drawFixationMarker(ctx, cx, cy, eccPx, conditionId !== 'Normal');
      ctx.restore();
      return;
    }

    if (conditionId === 'Normal') {
      const maxW = Math.min(this.cssW * 0.78, 860);
      const baseFont = Math.round(clamp(this.cssW * 0.021, 18, 26));
      this.drawWrappedParagraph(ctx, this.passage?.text || '', cx, 26, this.cssH - 26, maxW, baseFont);
      ctx.restore();
      return;
    }

    // Eccentric modes: keep central foveal zone clear and draw fixation cross + dual-task flash
    const exclRadius = Math.max(48, eccPx * 0.44);
    const isUpper = prlDir === 'Ust';

    if (conditionId === 'Statik') {
      const maxW = Math.min(this.cssW * 0.84, 980);
      const baseFont = Math.round(clamp(this.cssW * 0.019, 16, 22));
      const regionTop = isUpper ? 12 : cy + exclRadius + 10;
      const regionBot = isUpper ? cy - exclRadius - 10 : this.cssH - 12;
      this.drawWrappedParagraph(ctx, this.passage?.text || '', cx, regionTop, regionBot, maxW, baseFont);
    } else if (conditionId === 'RSVP') {
      const targetY = isUpper
        ? Math.max(62, cy - eccPx)
        : Math.min(this.cssH - 62, cy + eccPx);
      const word = this.words[this.rsvpIndex] || '';
      const progress = this.words.length > 0 ? (this.rsvpIndex + 1) / this.words.length : 0;
      this.drawRsvpWord(ctx, word, cx, targetY, progress);
    } else if (conditionId === 'Kayan_Serit') {
      const targetY = isUpper
        ? Math.max(60, cy - eccPx)
        : Math.min(this.cssH - 60, cy + eccPx);
      const apertureW = this.getTickerApertureWidth();
      const totalTravel = apertureW * 0.64 + Math.max(this.tickerTotalW, 1);
      const traveled = apertureW * 0.52 - this.tickerX;
      this.drawTicker(ctx, cx, targetY, traveled / totalTravel);
    }

    // Draw central fixation marker LAST so it is always crisp & visible
    this.drawFixationMarker(ctx, cx, cy, eccPx, true);
    ctx.restore();
  }
}
