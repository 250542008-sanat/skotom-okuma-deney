/**
 * shader.js
 * Non-destructive WebGL reading renderer with 2x supersampled text atlas
 * and exact 1:1 rigid line/word parting for PRL reading (ZERO warping,
 * ZERO stretching, ZERO deleted or overwritten glyphs).
 *
 * Modes:
 *   Mode 0: Normal (Kontrol — skotom yok)
 *   Mode 1: Skotom — Düzeltme Yok
 *   Mode 2: Skotom — Büyüteç (2.0x varsayılan, 1.6x–2.5x ayarlanabilir, sabit açısal skotom)
 *   Mode 3: Skotom — PRL Satır/Kelime Açma (Üst / Alt / Sol / Sağ rigid 1:1 parting)
 */

const VERTEX_SHADER_SRC = `
attribute vec2 aPos; // DOM-normalized [0..1] with (0,0) top-left
attribute vec2 aUv;  // Texture UV [0..1] with (0,0) top-left
varying vec2 vPos;
varying vec2 vUv;

void main() {
  vPos = aPos;
  vUv = aUv;
  vec2 clip = vec2(aPos.x * 2.0 - 1.0, 1.0 - aPos.y * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision highp float;

varying vec2 vPos;
varying vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uResolution;
uniform vec2 uGaze;
uniform int uPass;       // 0 = text pass, 1 = scotoma overlay pass, 2 = pre-trial fixation mask
uniform int uMode;       // 0=Normal, 1=Skotom_Yok, 2=Skotom_Buyutec, 3=Skotom_PRL
uniform float uRadius;   // normalized to canvas height
uniform int uPrlDir;     // 0=Ust, 1=Alt, 2=Sol, 3=Sag
uniform float uContrast; // 1.0 = normal, >1.0 = boost
uniform float uZoom;     // 2.0 default for Mode 2
uniform float uShowGuide;

vec3 applyContrast(vec3 col, float contrast) {
  return clamp((col - 0.5) * contrast + 0.5, 0.0, 1.0);
}

vec3 samplePaper(vec2 uv) {
  vec3 paper = vec3(0.973, 0.976, 0.980); // #f8f9fa
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    return paper;
  }
  return texture2D(uTex, uv).rgb;
}

void main() {
  vec3 paper = vec3(0.973, 0.976, 0.980);
  vec3 scotomaColor = vec3(0.494, 0.518, 0.549); // #7e848c perceptual mid-gray
  float aspect = uResolution.x / max(uResolution.y, 1.0);

  // Pass 2: Pre-trial / post-trial fixation mask (zero text pixels visible)
  if (uPass == 2) {
    vec2 dc = vec2((vPos.x - 0.5) * aspect, vPos.y - 0.5);
    float arm = 0.028;
    float thick = 0.0042;
    bool onH = abs(dc.y) < thick && abs(dc.x) < arm;
    bool onV = abs(dc.x) < thick && abs(dc.y) < arm;
    vec3 outCol = (onH || onV) ? vec3(0.11, 0.14, 0.19) : paper;
    gl_FragColor = vec4(outCol, 1.0);
    return;
  }

  // Pass 0: Text sampling pass (direct 1:1 or Mode 2 magnified)
  if (uPass == 0) {
    vec2 suv = vUv;
    if (uMode == 2) {
      suv = uGaze + (vUv - uGaze) / max(uZoom, 1.0);
    }
    vec3 col = applyContrast(samplePaper(suv), uContrast);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // Pass 1: Gaze-contingent scotoma mask overlay + subtle PRL directional arc
  if (uMode == 0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }

  vec2 d = vec2((vPos.x - uGaze.x) * aspect, vPos.y - uGaze.y);
  float r = length(d);
  float mask = 1.0 - smoothstep(uRadius * 0.90, uRadius * 1.05, r);
  vec4 outRgba = vec4(scotomaColor, mask);

  if (uMode == 3 && uShowGuide > 0.5 && r > uRadius * 0.91 && r < uRadius * 1.12) {
    vec2 p = vec2(0.0, -1.0); // 0: Ust
    if (uPrlDir == 1) p = vec2(0.0, 1.0);       // Alt
    else if (uPrlDir == 2) p = vec2(-1.0, 0.0); // Sol
    else if (uPrlDir == 3) p = vec2(1.0, 0.0);  // Sag

    float dirAlign = dot(normalize(d + vec2(1e-6)), p);
    float arc = smoothstep(0.62, 0.86, dirAlign);
    float rim = 1.0 - smoothstep(0.0, uRadius * 0.085, abs(r - uRadius * 1.035));
    float arcAlpha = arc * rim * 0.78;
    if (arcAlpha > 0.01) {
      vec3 blueCue = vec3(0.08, 0.44, 0.84);
      vec3 blended = mix(outRgba.rgb, blueCue, arcAlpha);
      float finalA = max(outRgba.a, arcAlpha);
      outRgba = vec4(blended, finalA);
    }
  }

  gl_FragColor = outRgba;
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader derleme hatası: ${info}`);
  }
  return shader;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pushQuad(arr, px0, py0, px1, py1, ux0, uy0, ux1, uy1) {
  // Two triangles: (0,0)-(1,0)-(0,1) and (0,1)-(1,0)-(1,1)
  arr.push(
    px0, py0, ux0, uy0,
    px1, py0, ux1, uy0,
    px0, py1, ux0, uy1,
    px0, py1, ux0, uy1,
    px1, py0, ux1, uy0,
    px1, py1, ux1, uy1
  );
}

export class ScotomaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl =
      canvas.getContext('webgl', { antialias: true, alpha: false, preserveDrawingBuffer: false }) ||
      canvas.getContext('experimental-webgl', { antialias: true, alpha: false });

    if (!this.gl) {
      throw new Error('WebGL bu tarayıcıda desteklenmiyor veya devre dışı.');
    }

    const gl = this.gl;
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);

    this.program = gl.createProgram();
    gl.attachShader(this.program, vs);
    gl.attachShader(this.program, fs);
    gl.linkProgram(this.program);

    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error(`WebGL program bağlama hatası: ${gl.getProgramInfoLog(this.program)}`);
    }

    gl.useProgram(this.program);

    // Dynamic vertex buffer: interleaved [aPos.x, aPos.y, aUv.x, aUv.y]
    this.vbo = gl.createBuffer();
    this.aPosLoc = gl.getAttribLocation(this.program, 'aPos');
    this.aUvLoc = gl.getAttribLocation(this.program, 'aUv');

    this.fullQuadData = new Float32Array([
      0, 0, 0, 0,
      1, 0, 1, 0,
      0, 1, 0, 1,
      0, 1, 0, 1,
      1, 0, 1, 0,
      1, 1, 1, 1,
    ]);

    this.uniforms = {
      uTex: gl.getUniformLocation(this.program, 'uTex'),
      uResolution: gl.getUniformLocation(this.program, 'uResolution'),
      uGaze: gl.getUniformLocation(this.program, 'uGaze'),
      uPass: gl.getUniformLocation(this.program, 'uPass'),
      uMode: gl.getUniformLocation(this.program, 'uMode'),
      uRadius: gl.getUniformLocation(this.program, 'uRadius'),
      uPrlDir: gl.getUniformLocation(this.program, 'uPrlDir'),
      uContrast: gl.getUniformLocation(this.program, 'uContrast'),
      uZoom: gl.getUniformLocation(this.program, 'uZoom'),
      uShowGuide: gl.getUniformLocation(this.program, 'uShowGuide'),
    };

    // Offscreen 2x supersampled canvas for crisp typography (normal + 2.0x-2.5x zoom)
    this.textCanvas = document.createElement('canvas');
    this.textCtx = this.textCanvas.getContext('2d');

    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.lastPassage = null;
    this.lastWidth = 0;
    this.lastHeight = 0;
    this.cssWidth = 1;
    this.cssHeight = 1;

    // Exact normalized UV layout metadata for non-destructive Mode 3 parting
    this.layoutLines = [];
    this.lineHeightNorm = 0.08;
    this.avgWordWidthNorm = 0.06;
    this.headerQuad = null;

    // Smooth animation + hysteresis state for rigid parting
    this.activeLineIdx = 0;
    this.activeWordIdx = new Map();
    this.lineOffsetsY = [];
    this.wordOffsetsX = [];
    this.lineOffsetsX = [];

    this.resize();
  }

  getScotomaRadiusPx(radiusNorm) {
    const rect = this.canvas.getBoundingClientRect();
    const h = rect.height > 0 ? rect.height : this.cssHeight;
    return Number((radiusNorm * h).toFixed(1));
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(rect.width || 1, 1);
    const cssH = Math.max(rect.height || 1, 1);
    const width = Math.max(Math.round(cssW * dpr), 1);
    const height = Math.max(Math.round(cssH * dpr), 1);

    if (width === this.lastWidth && height === this.lastHeight) return false;

    this.cssWidth = cssW;
    this.cssHeight = cssH;
    this.canvas.width = width;
    this.canvas.height = height;
    this.lastWidth = width;
    this.lastHeight = height;

    // 2x supersampled text atlas (capped at 4096px max texture dimension)
    const maxTex = Math.min(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) || 4096, 4096);
    const superFactor = Math.min(2, maxTex / Math.max(width, height));
    this.textCanvas.width = Math.max(Math.round(width * superFactor), 1);
    this.textCanvas.height = Math.max(Math.round(height * superFactor), 1);

    this.gl.viewport(0, 0, width, height);

    if (this.lastPassage) {
      this.uploadPassageTexture(this.lastPassage);
    }
    return true;
  }

  setPassage(passage) {
    if (!passage) return;
    const key = `${passage.id}|${passage.text}`;
    if (this.lastPassage && `${this.lastPassage.id}|${this.lastPassage.text}` === key) {
      return;
    }
    this.lastPassage = passage;
    this.uploadPassageTexture(passage);
  }

  resetPartingOffsets() {
    this.lineOffsetsY = this.layoutLines.map(() => 0);
    this.lineOffsetsX = this.layoutLines.map(() => 0);
    this.wordOffsetsX = this.layoutLines.map((ln) => ln.words.map(() => 0));
    this.activeLineIdx = Math.floor(this.layoutLines.length / 2);
    this.activeWordIdx.clear();
  }

  uploadPassageTexture(passage) {
    const ctx = this.textCtx;
    const w = this.textCanvas.width;
    const h = this.textCanvas.height;
    if (w <= 0 || h <= 0) return;

    const scale = w / Math.max(this.cssWidth, 1);

    // Clear atlas to crisp paper color
    ctx.fillStyle = '#f8f9fa';
    ctx.fillRect(0, 0, w, h);

    // Responsive typography leaving generous top/bottom/side margins for rigid PRL parting
    const fontSizeCss = Math.max(17, Math.min(26, Math.min(this.cssWidth * 0.024, this.cssHeight * 0.045)));
    const fontSize = Math.round(fontSizeCss * scale);
    const lineHeight = Math.round(fontSize * 1.50);
    const maxTextWidth = Math.min(w * 0.66, Math.round(860 * scale));

    const bodyFont = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
    ctx.font = bodyFont;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    const words = String(passage.text).trim().split(/\s+/);
    const rawLines = [];
    let current = [];
    let currentText = '';

    for (const word of words) {
      const candidate = currentText ? `${currentText} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxTextWidth || current.length === 0) {
        current.push(word);
        currentText = candidate;
      } else {
        rawLines.push(current);
        current = [word];
        currentText = word;
      }
    }
    if (current.length) rawLines.push(current);

    const totalTextHeight = rawLines.length * lineHeight - (lineHeight - fontSize);
    const startX = Math.round((w - maxTextWidth) / 2);
    const startY = Math.round((h - totalTextHeight) / 2);

    // Passage label lives cleanly in the top status strip so canvas has full vertical clearance
    this.headerQuad = null;

    // Draw body lines and record exact UV boxes for every line & word
    // Pad vertically to safely include Turkish ascenders/descenders (İ, ğ, ş, ç, ö, ü, y, g, p)
    ctx.fillStyle = '#111418';
    ctx.font = bodyFont;
    const spaceW = ctx.measureText(' ').width;
    const padTop = Math.round(fontSize * 0.16);
    const padBot = Math.round(fontSize * 0.22);
    const padWordX = Math.round(spaceW * 0.30);

    this.layoutLines = [];
    let wordWidthSum = 0;
    let wordCountTotal = 0;

    for (let li = 0; li < rawLines.length; li++) {
      const lineWords = rawLines[li];
      const lineTopPx = startY + li * lineHeight;
      let cursorX = startX;
      const wordBoxes = [];

      for (let wi = 0; wi < lineWords.length; wi++) {
        const wStr = lineWords[wi];
        const ww = ctx.measureText(wStr).width;
        ctx.fillText(wStr, cursorX, lineTopPx);

        const x0 = clamp((cursorX - padWordX) / w, 0, 1);
        const x1 = clamp((cursorX + ww + padWordX) / w, 0, 1);
        const y0 = clamp((lineTopPx - padTop) / h, 0, 1);
        const y1 = clamp((lineTopPx + fontSize + padBot) / h, 0, 1);
        wordBoxes.push({
          x0,
          y0,
          x1,
          y1,
          centerX: 0.5 * (x0 + x1),
        });

        wordWidthSum += x1 - x0;
        wordCountTotal += 1;
        cursorX += ww + spaceW;
      }

      const lx0 = wordBoxes[0].x0;
      const lx1 = wordBoxes[wordBoxes.length - 1].x1;
      const ly0 = wordBoxes[0].y0;
      const ly1 = wordBoxes[0].y1;
      this.layoutLines.push({
        index: li,
        x0: lx0,
        y0: ly0,
        x1: lx1,
        y1: ly1,
        centerY: 0.5 * (ly0 + ly1),
        words: wordBoxes,
      });
    }

    this.lineHeightNorm = lineHeight / h;
    this.avgWordWidthNorm = wordCountTotal > 0 ? wordWidthSum / wordCountTotal : 0.06;
    this.resetPartingOffsets();

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.textCanvas);
  }

  buildMode3Quads(gazeX, gazeY, radius, prlDir) {
    const lines = this.layoutLines;
    if (!lines.length) return [];

    const aspect = this.lastWidth / Math.max(this.lastHeight, 1);
    const padY = 0.016;
    const padX = 0.016 / aspect;
    const rX = radius / aspect;
    const alpha = 0.24; // Smooth damping without sluggishness

    // Choose active line with hysteresis to prevent vertical chatter
    let nearestLine = 0;
    let bestDist = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const dist = Math.abs(gazeY - lines[i].centerY);
      if (dist < bestDist) {
        bestDist = dist;
        nearestLine = i;
      }
    }
    const prevActive = clamp(this.activeLineIdx, 0, lines.length - 1);
    const prevDist = Math.abs(gazeY - lines[prevActive].centerY);
    if (nearestLine !== prevActive && bestDist < prevDist - this.lineHeightNorm * 0.14) {
      this.activeLineIdx = nearestLine;
    } else if (prevDist > this.lineHeightNorm * 0.9) {
      this.activeLineIdx = nearestLine;
    }
    const k = this.activeLineIdx;

    const targetLineY = lines.map(() => 0);
    const targetWordX = lines.map((ln) => ln.words.map(() => 0));
    const quads = [];

    // Keep passage header quad clear above the topmost shifted line
    const isVerticalPrl = prlDir === 0 || prlDir === 1;

    if (isVerticalPrl) {
      // Rigid vertical parting: ZERO line splitting, ZERO warping, ZERO overlap.
      // If viewport height is tight, tighten ONLY inter-line gaps (glyphs remain 1:1)
      // so the active line ALWAYS clears the scotoma edge.
      const topLimit = 0.015;
      const botLimit = 0.985;
      const minGap = 0.002;

      // Active block boundary index: split between [0..splitAfter] (UP) and [splitAfter+1..end] (DOWN)
      // prlDir 0 (Üst): active line k moves UP into the upper PRL
      // prlDir 1 (Alt): active line k moves DOWN into the lower PRL
      const splitAfter = prlDir === 0 ? k : k - 1;

      if (splitAfter >= 0) {
        const desiredBottom = gazeY - (radius + padY);
        const upEdgeY = lines[splitAfter].y1;
        const neededUp = Math.max(0, upEdgeY - desiredBottom);

        if (lines[0].y0 - neededUp >= topLimit) {
          for (let i = 0; i <= splitAfter; i++) {
            targetLineY[i] = -neededUp;
          }
        } else {
          // Place active line cleanly above the scotoma, distribute available gap space upward
          const heights = [];
          let totalH = 0;
          for (let i = 0; i <= splitAfter; i++) {
            const lh = lines[i].y1 - lines[i].y0;
            heights.push(lh);
            totalH += lh;
          }
          const availableSpan = Math.max(totalH + splitAfter * minGap, desiredBottom - topLimit);
          const gap = splitAfter > 0
            ? Math.max(minGap, (availableSpan - totalH) / splitAfter)
            : 0;

          let cursorBot = Math.max(desiredBottom, topLimit + totalH + splitAfter * minGap);
          for (let i = splitAfter; i >= 0; i--) {
            const newY1 = cursorBot;
            targetLineY[i] = newY1 - lines[i].y1;
            cursorBot = newY1 - heights[i] - gap;
          }
        }
      }

      if (splitAfter + 1 < lines.length) {
        const desiredTop = gazeY + (radius + padY);
        const startIdx = splitAfter + 1;
        const downEdgeY = lines[startIdx].y0;
        const neededDown = Math.max(0, desiredTop - downEdgeY);

        if (lines[lines.length - 1].y1 + neededDown <= botLimit) {
          for (let i = startIdx; i < lines.length; i++) {
            targetLineY[i] = neededDown;
          }
        } else {
          // Place first lower line cleanly below the scotoma, distribute available gap space downward
          const count = lines.length - startIdx;
          const heights = [];
          let totalH = 0;
          for (let i = startIdx; i < lines.length; i++) {
            const lh = lines[i].y1 - lines[i].y0;
            heights.push(lh);
            totalH += lh;
          }
          const availableSpan = Math.max(totalH + (count - 1) * minGap, botLimit - desiredTop);
          const gap = count > 1
            ? Math.max(minGap, (availableSpan - totalH) / (count - 1))
            : 0;

          let cursorTop = Math.min(desiredTop, botLimit - totalH - (count - 1) * minGap);
          for (let i = 0; i < count; i++) {
            const li = startIdx + i;
            targetLineY[li] = cursorTop - lines[li].y0;
            cursorTop += heights[i] + gap;
          }
        }
      }

      // Smoothly damp line offsets and emit 1 intact 1:1 quad per line
      for (let i = 0; i < lines.length; i++) {
        this.lineOffsetsY[i] += (targetLineY[i] - this.lineOffsetsY[i]) * alpha;
        const dy = this.lineOffsetsY[i];
        const ln = lines[i];
        pushQuad(
          quads,
          ln.x0, ln.y0 + dy, ln.x1, ln.y1 + dy,
          ln.x0, ln.y0, ln.x1, ln.y1
        );
        for (let wi = 0; wi < ln.words.length; wi++) {
          this.wordOffsetsX[i][wi] += (0 - this.wordOffsetsX[i][wi]) * alpha;
        }
      }
    } else {
      // Rigid horizontal word parting (prlDir 2=Sol, 3=Sag)
      const leftLimit = 0.015;
      const rightLimit = 0.985;
      const gazeTop = gazeY - (radius + padY);
      const gazeBot = gazeY + (radius + padY);

      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        // Smoothly damp vertical offset back to 0 when switching from Ust/Alt
        this.lineOffsetsY[i] += (0 - this.lineOffsetsY[i]) * alpha;
        const dy = this.lineOffsetsY[i];

        const overlapsVertically = ln.y1 > gazeTop && ln.y0 < gazeBot;

        if (!overlapsVertically) {
          // Non-overlapping line stays 100% intact
          for (let wi = 0; wi < ln.words.length; wi++) {
            this.wordOffsetsX[i][wi] += (0 - this.wordOffsetsX[i][wi]) * alpha;
          }
          pushQuad(
            quads,
            ln.x0, ln.y0 + dy, ln.x1, ln.y1 + dy,
            ln.x0, ln.y0, ln.x1, ln.y1
          );
          continue;
        }

        // Find active word with hysteresis
        const ws = ln.words;
        let nearestW = 0;
        let bestWD = Infinity;
        for (let wi = 0; wi < ws.length; wi++) {
          const d = Math.abs(gazeX - ws[wi].centerX);
          if (d < bestWD) {
            bestWD = d;
            nearestW = wi;
          }
        }
        const prevW = this.activeWordIdx.has(i)
          ? clamp(this.activeWordIdx.get(i), 0, ws.length - 1)
          : nearestW;
        const prevWD = Math.abs(gazeX - ws[prevW].centerX);
        let activeW = prevW;
        if (nearestW !== prevW && bestWD < prevWD - this.avgWordWidthNorm * 0.16) {
          activeW = nearestW;
        } else if (prevWD > this.avgWordWidthNorm * 0.85) {
          activeW = nearestW;
        }
        this.activeWordIdx.set(i, activeW);

        // Split cleanly at word boundary:
        // prlDir 2 (Sol): words [0..activeW] shift LEFT into left PRL
        // prlDir 3 (Sag): words [activeW..end] shift RIGHT into right PRL
        const splitAfterW = prlDir === 2 ? activeW : activeW - 1;

        if (splitAfterW >= 0) {
          const leftEdgeX = ws[splitAfterW].x1;
          const neededLeft = Math.max(0, leftEdgeX - (gazeX - (rX + padX)));
          const maxLeft = Math.max(0, ws[0].x0 - leftLimit);
          const leftShift = Math.min(neededLeft, maxLeft);
          for (let wi = 0; wi <= splitAfterW; wi++) {
            targetWordX[i][wi] = -leftShift;
          }
        }

        if (splitAfterW + 1 < ws.length) {
          const rightEdgeX = ws[splitAfterW + 1].x0;
          const neededRight = Math.max(0, gazeX + (rX + padX) - rightEdgeX);
          const maxRight = Math.max(0, rightLimit - ws[ws.length - 1].x1);
          const rightShift = Math.min(neededRight, maxRight);
          for (let wi = splitAfterW + 1; wi < ws.length; wi++) {
            targetWordX[i][wi] = rightShift;
          }
        }

        // Smooth damping and emit 1 intact 1:1 quad per word
        for (let wi = 0; wi < ws.length; wi++) {
          this.wordOffsetsX[i][wi] += (targetWordX[i][wi] - this.wordOffsetsX[i][wi]) * alpha;
          const dx = this.wordOffsetsX[i][wi];
          const wb = ws[wi];
          pushQuad(
            quads,
            wb.x0 + dx, wb.y0 + dy, wb.x1 + dx, wb.y1 + dy,
            wb.x0, wb.y0, wb.x1, wb.y1
          );
        }
      }
    }

    // Header quad moves up with line 0 so it never collides with top line
    if (this.headerQuad) {
      const hdy = this.lineOffsetsY[0] || 0;
      const hq = this.headerQuad;
      const hy0 = Math.max(0.006, hq.y0 + hdy);
      const hy1 = hy0 + (hq.y1 - hq.y0);
      pushQuad(quads, hq.x0, hy0, hq.x1, hy1, hq.x0, hq.y0, hq.x1, hq.y1);
    }

    return quads;
  }

  bindQuadBuffer(floatArray) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, floatArray, gl.DYNAMIC_DRAW);
    const stride = 4 * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(this.aPosLoc);
    gl.vertexAttribPointer(this.aPosLoc, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.aUvLoc);
    gl.vertexAttribPointer(
      this.aUvLoc,
      2,
      gl.FLOAT,
      false,
      stride,
      2 * Float32Array.BYTES_PER_ELEMENT
    );
  }

  render({
    gazeX = 0.5,
    gazeY = 0.5,
    mode = 0,
    radius = 0.13,
    prlDir = 0,
    contrast = 1.0,
    zoom = 2.0,
    showGuide = true,
    masked = false,
  }) {
    const gl = this.gl;
    gl.useProgram(this.program);

    // Clear framebuffer to exact paper background (#f8f9fa)
    gl.clearColor(0.973, 0.976, 0.980, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.uniform2f(this.uniforms.uResolution, this.lastWidth, this.lastHeight);
    gl.uniform2f(this.uniforms.uGaze, gazeX, gazeY);
    gl.uniform1i(this.uniforms.uMode, mode);
    gl.uniform1f(this.uniforms.uRadius, radius);
    gl.uniform1i(this.uniforms.uPrlDir, prlDir);
    gl.uniform1f(this.uniforms.uContrast, contrast);
    gl.uniform1f(this.uniforms.uZoom, zoom);
    gl.uniform1f(this.uniforms.uShowGuide, showGuide ? 1.0 : 0.0);

    // Masked fixation screen before/after timed trials (prevents pre-reading!)
    if (masked) {
      gl.disable(gl.BLEND);
      gl.uniform1i(this.uniforms.uPass, 2);
      this.bindQuadBuffer(this.fullQuadData);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      return;
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(this.uniforms.uTex, 0);

    // Pass 0: Text layer (rigid 1:1 line/word quads for Mode 3, full quad otherwise)
    gl.disable(gl.BLEND);
    gl.uniform1i(this.uniforms.uPass, 0);

    if (mode === 3) {
      const verts = this.buildMode3Quads(gazeX, gazeY, radius, prlDir);
      if (verts.length > 0) {
        this.bindQuadBuffer(new Float32Array(verts));
        gl.drawArrays(gl.TRIANGLES, 0, verts.length / 4);
      }
    } else {
      this.bindQuadBuffer(this.fullQuadData);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    // Pass 1: Gaze-contingent circular scotoma mask + subtle PRL arc indicator
    if (mode !== 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(this.uniforms.uPass, 1);
      this.bindQuadBuffer(this.fullQuadData);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disable(gl.BLEND);
    }
  }
}
