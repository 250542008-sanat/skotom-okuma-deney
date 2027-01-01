/**
 * gaze.js
 * Real-time webcam gaze estimation via MediaPipe FaceLandmarker (478 landmarks + iris),
 * 9-point Ridge Regression calibration, 4-point validation coupled strictly to scotoma
 * radius (<= 0.65 * scotomaRadiusPx), measured inference latency tracking,
 * One-Euro Filter smoothing (Casiez et al., CHI 2012), and Developer Mouse Mode.
 */

const MEDIAPIPE_VERSION = '0.10.14';
const MEDIAPIPE_ESM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/+esm`;
const MEDIAPIPE_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_ASSET_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// 9-point calibration grid (viewport normalized [0..1])
export const CALIBRATION_POINTS = [
  { x: 0.10, y: 0.12 }, { x: 0.50, y: 0.12 }, { x: 0.90, y: 0.12 },
  { x: 0.10, y: 0.50 }, { x: 0.50, y: 0.50 }, { x: 0.90, y: 0.50 },
  { x: 0.10, y: 0.88 }, { x: 0.50, y: 0.88 }, { x: 0.90, y: 0.88 },
];

// 4-point independent validation grid (interior points)
export const VALIDATION_POINTS = [
  { x: 0.28, y: 0.28 },
  { x: 0.72, y: 0.28 },
  { x: 0.28, y: 0.72 },
  { x: 0.72, y: 0.72 },
];

// Strict acceptance limit: mean validation error MUST be <= 65% of scotoma radius
export const CALIBRATION_RATIO_LIMIT = 0.65;

// ---------------------------------------------------------------------------
// One-Euro Filter (1D + 2D)
// ---------------------------------------------------------------------------
class LowPassFilter {
  constructor() {
    this.initialized = false;
    this.y = 0;
  }

  filter(value, alpha) {
    if (!this.initialized) {
      this.initialized = true;
      this.y = value;
      return value;
    }
    this.y = alpha * value + (1 - alpha) * this.y;
    return this.y;
  }

  reset() {
    this.initialized = false;
    this.y = 0;
  }
}

class OneEuroFilter1D {
  constructor(minCutoff = 1.2, beta = 2.5, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xFilter = new LowPassFilter();
    this.dxFilter = new LowPassFilter();
    this.lastTime = null;
    this.lastRaw = 0;
  }

  alpha(cutoff, dt) {
    const tau = 1.0 / (2.0 * Math.PI * Math.max(cutoff, 1e-4));
    return 1.0 / (1.0 + tau / Math.max(dt, 1e-4));
  }

  filter(value, timestampSec) {
    if (this.lastTime === null) {
      this.lastTime = timestampSec;
      this.lastRaw = value;
      this.dxFilter.filter(0, 1.0);
      return this.xFilter.filter(value, 1.0);
    }

    const dt = Math.max(timestampSec - this.lastTime, 1 / 240);
    this.lastTime = timestampSec;

    const dx = (value - this.lastRaw) / dt;
    this.lastRaw = value;

    const edx = this.dxFilter.filter(dx, this.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(value, this.alpha(cutoff, dt));
  }

  reset() {
    this.lastTime = null;
    this.lastRaw = 0;
    this.xFilter.reset();
    this.dxFilter.reset();
  }
}

export class OneEuroFilter {
  constructor({ minCutoff = 1.2, beta = 2.5, dCutoff = 1.0 } = {}) {
    this.fx = new OneEuroFilter1D(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter1D(minCutoff, beta, dCutoff);
  }

  filter(x, y, timestampSec = performance.now() / 1000) {
    return {
      x: this.fx.filter(x, timestampSec),
      y: this.fy.filter(y, timestampSec),
    };
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
  }
}

// ---------------------------------------------------------------------------
// Ridge Regression with Feature Standardization & Partial Pivoting
// ---------------------------------------------------------------------------
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }

    if (maxAbs < 1e-12) {
      M[col][col] = 1e-12;
    } else if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let c = i + 1; c < n; c++) {
      sum -= M[i][c] * x[c];
    }
    x[i] = sum / M[i][i];
  }
  return x;
}

export function solveRidgeRegression(X, y, lambda = 0.015) {
  const n = X.length;
  const d = X[0].length;
  const means = new Array(d).fill(0);
  const stds = new Array(d).fill(1);

  for (let j = 1; j < d; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += X[i][j];
    const mean = s / n;
    let v = 0;
    for (let i = 0; i < n; i++) {
      const diff = X[i][j] - mean;
      v += diff * diff;
    }
    const std = Math.sqrt(v / n);
    means[j] = mean;
    stds[j] = std > 1e-7 ? std : 1.0;
  }

  const Z = X.map((row) =>
    row.map((val, j) => (j === 0 ? 1.0 : (val - means[j]) / stds[j]))
  );

  const A = Array.from({ length: d }, () => new Array(d).fill(0));
  const b = new Array(d).fill(0);

  for (let i = 0; i < n; i++) {
    const zi = Z[i];
    const yi = y[i];
    for (let r = 0; r < d; r++) {
      b[r] += zi[r] * yi;
      for (let c = 0; c < d; c++) {
        A[r][c] += zi[r] * zi[c];
      }
    }
  }

  for (let j = 1; j < d; j++) {
    A[j][j] += lambda * n;
  }
  A[0][0] += 1e-9;

  const w = solveLinearSystem(A, b);

  return {
    predict(features) {
      let out = w[0];
      for (let j = 1; j < d; j++) {
        out += w[j] * ((features[j] - means[j]) / stds[j]);
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------
// Landmark Feature Extraction & Robust Outlier Rejection
// ---------------------------------------------------------------------------
function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function avgLandmarks(landmarks, indices) {
  let sx = 0, sy = 0, sz = 0;
  for (const idx of indices) {
    const lm = landmarks[idx];
    sx += lm.x;
    sy += lm.y;
    sz += lm.z || 0;
  }
  const k = indices.length;
  return { x: sx / k, y: sy / k, z: sz / k };
}

function eyeLocalFeatures(iris, cornerA, cornerB, topLid, botLid) {
  // Orient eye x-axis from viewer-left to viewer-right in mirrored webcam space
  // In unmirrored camera frame, larger x = viewer's right = user's left.
  // We want gx to increase when looking RIGHT on screen (so mirrored camera x decreases).
  const rightCorner = cornerA.x >= cornerB.x ? cornerA : cornerB; // smaller mirrored x
  const leftCorner = cornerA.x >= cornerB.x ? cornerB : cornerA;  // larger mirrored x

  const ex = leftCorner.x - rightCorner.x; // points toward user's screen-RIGHT
  const ey = leftCorner.y - rightCorner.y;
  const width = Math.hypot(ex, ey);
  if (width < 1e-4) return null;

  const ux = ex / width;
  const uy = ey / width;
  // Perpendicular pointing downward in image coordinates (positive y = down)
  let vx = -uy;
  let vy = ux;
  if (vy < 0) {
    vx = -vx;
    vy = -vy;
  }

  const cx = 0.5 * (leftCorner.x + rightCorner.x);
  const cy = 0.5 * (leftCorner.y + rightCorner.y);

  const dx = iris.x - cx;
  const dy = iris.y - cy;

  const localX = (dx * ux + dy * uy) / width;
  const localY = (dx * vx + dy * vy) / width;

  // Upper eyelid vertical displacement relative to eye center line (strong vertical gaze cue)
  const lidDx = topLid.x - cx;
  const lidDy = topLid.y - cy;
  const topRelY = (lidDx * vx + lidDy * vy) / width;

  const ear = dist2D(topLid, botLid) / width;
  return { x: localX, y: localY, topRelY, ear };
}

function extractFeatures(landmarks) {
  if (!landmarks || landmarks.length < 478) return null;

  // MediaPipe FaceLandmarker indices:
  //   468 (468..472) = subject's RIGHT iris (corners 33, 133; lids 159, 145)
  //   473 (473..477) = subject's LEFT iris  (corners 362, 263; lids 386, 374)
  const irisA = landmarks[468] || avgLandmarks(landmarks, [468, 469, 470, 471, 472]);
  const irisB = landmarks[473] || avgLandmarks(landmarks, [473, 474, 475, 476, 477]);

  const rOuter = landmarks[33];
  const rInner = landmarks[133];
  const rTop = landmarks[159];
  const rBot = landmarks[145];
  const rCenter = { x: 0.5 * (rOuter.x + rInner.x), y: 0.5 * (rOuter.y + rInner.y) };

  const lInner = landmarks[362];
  const lOuter = landmarks[263];
  const lTop = landmarks[386];
  const lBot = landmarks[374];
  const lCenter = { x: 0.5 * (lInner.x + lOuter.x), y: 0.5 * (lInner.y + lOuter.y) };

  // Self-verifying nearest-eye pairing so an iris can NEVER be paired with the opposite eye
  const directDist = dist2D(irisA, rCenter) + dist2D(irisB, lCenter);
  const swappedDist = dist2D(irisA, lCenter) + dist2D(irisB, rCenter);
  const rightIris = directDist <= swappedDist ? irisA : irisB;
  const leftIris = directDist <= swappedDist ? irisB : irisA;

  const rEye = eyeLocalFeatures(rightIris, rOuter, rInner, rTop, rBot);
  const lEye = eyeLocalFeatures(leftIris, lInner, lOuter, lTop, lBot);
  if (!rEye || !lEye) return null;

  const ear = 0.5 * (rEye.ear + lEye.ear);
  const isBlink = ear < 0.14;

  // Compact, well-conditioned 7-dim binocular iris + upper-eyelid feature vector
  // (6 non-bias terms for 9 calibration grid targets — avoids head-drift overfitting)
  const gx = 0.5 * (rEye.x + lEye.x);
  const gy = 0.5 * (rEye.y + lEye.y);
  const eyelidY = 0.5 * (rEye.topRelY + lEye.topRelY);

  const vector = [1.0, gx, gy, gx * gx, gy * gy, gx * gy, eyelidY];
  return { vector, ear, isBlink };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 0
    ? 0.5 * (sorted[mid - 1] + sorted[mid])
    : sorted[mid];
}

function rejectFeatureOutliers(samples) {
  if (samples.length < 6) return samples;
  const dims = [1, 2, 6]; // gx, gy, eyelidY
  const stats = dims.map((idx) => {
    const col = samples.map((s) => s[idx]);
    const med = median(col);
    const mad = median(col.map((v) => Math.abs(v - med))) || 1e-4;
    return { idx, med, mad };
  });

  const kept = samples.filter((s) =>
    stats.every(({ idx, med, mad }) => Math.abs(s[idx] - med) <= 2.8 * 1.4826 * mad)
  );
  return kept.length >= Math.max(4, Math.floor(samples.length * 0.4)) ? kept : samples;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sleepCancellable(ms, isCancelled) {
  const deadline = performance.now() + ms;
  while (performance.now() < deadline) {
    if (isCancelled()) return true;
    await sleep(Math.min(40, Math.max(10, deadline - performance.now())));
  }
  return isCancelled();
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// ---------------------------------------------------------------------------
// GazeTracker Class
// ---------------------------------------------------------------------------
export class GazeTracker {
  constructor() {
    this.mode = 'Mouse'; // 'Mouse' | 'Gaze'
    this.faceLandmarker = null;
    this.videoEl = null;
    this.stream = null;
    this.cameraActive = false;
    this.lastVideoTime = -1;
    this.delegateUsed = null;

    this.modelX = null;
    this.modelY = null;
    this.calibrated = false;
    this.calibrating = false;

    this.filter = new OneEuroFilter({ minCutoff: 1.2, beta: 2.5, dCutoff: 1.0 });

    this.rawGaze = { x: 0.5, y: 0.5 };
    this.filteredGaze = { x: 0.5, y: 0.5 };
    this.mouseGaze = { x: 0.5, y: 0.5 };

    this.faceDetected = false;
    this.isBlinking = false;
    this.lastFeatures = null;

    // Rolling window of measured MediaPipe detectForVideo() inference latency (ms)
    this.latencySamples = [];

    this.validationStats = null;

    // Beam Eye Tracker SDK SSE bridge state
    this.beamSource = null;
    this.beamActive = false;
    this.beamValid = false;
    this.beamConfidence = 0;
    this.beamLastMsgMs = 0;
    this.beamLatencyMs = null;
    this.beamFilter = new OneEuroFilter({ minCutoff: 1.6, beta: 2.8, dCutoff: 1.0 });
    this.beamGaze = { x: 0.5, y: 0.5 };
  }

  connectBeam(url = 'http://127.0.0.1:8765/events', onStateChange = null) {
    this.disconnectBeam();
    return new Promise((resolve, reject) => {
      let settled = false;
      const es = new EventSource(url);
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          es.close();
          reject(new Error('Beam köprüsüne (127.0.0.1:8765) bağlanılamadı.'));
        }
      }, 4000);

      es.onmessage = (evt) => {
        let data;
        try {
          data = JSON.parse(evt.data);
        } catch {
          return;
        }
        const nowMs = performance.now();
        if (this.beamLastMsgMs > 0) {
          const dt = nowMs - this.beamLastMsgMs;
          this.beamLatencyMs = this.beamLatencyMs === null ? dt : 0.9 * this.beamLatencyMs + 0.1 * dt;
        }
        this.beamLastMsgMs = nowMs;
        this.beamValid = !!data.valid;
        this.beamConfidence = Number(data.confidence) || 0;

        if (this.beamValid) {
          // Convert macOS unified logical screen coords to browser viewport [0..1]
          const topChrome = Math.max(0, (window.outerHeight || window.innerHeight) - window.innerHeight);
          const vpX = (Number(data.x) - (window.screenX || 0)) / Math.max(window.innerWidth, 1);
          const vpY = (Number(data.y) - ((window.screenY || 0) + topChrome)) / Math.max(window.innerHeight, 1);
          const cx = clamp(vpX, 0, 1);
          const cy = clamp(vpY, 0, 1);
          const sm = this.beamFilter.filter(cx, cy, nowMs / 1000);
          this.beamGaze.x = clamp(sm.x, 0, 1);
          this.beamGaze.y = clamp(sm.y, 0, 1);
          this.faceDetected = true;
          this.isBlinking = false;
        } else if (this.beamActive) {
          this.faceDetected = false;
        }

        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this.beamSource = es;
          this.beamActive = true;
          this.mode = 'Beam';
          this.beamFilter.reset();
          if (onStateChange) onStateChange(true);
          resolve(data);
        }
      };

      es.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          es.close();
          reject(new Error('Beam köprüsü kapalı veya erişilemiyor.'));
        } else if (this.beamActive) {
          this.beamValid = false;
          this.faceDetected = false;
        }
      };
    });
  }

  disconnectBeam() {
    if (this.beamSource) {
      this.beamSource.close();
      this.beamSource = null;
    }
    this.beamActive = false;
    this.beamValid = false;
    this.beamConfidence = 0;
    this.beamLatencyMs = null;
    if (this.mode === 'Beam') {
      this.mode = this.cameraActive && this.calibrated ? 'Gaze' : 'Mouse';
    }
  }

  getTrackingSource() {
    if (this.mode === 'Beam' && this.beamActive) return 'Beam_Gaze';
    return this.mode === 'Gaze' && this.cameraActive && this.calibrated ? 'Gaze' : 'Mouse';
  }

  getFrameStatus() {
    const src = this.getTrackingSource();
    if (src === 'Beam_Gaze') {
      const fresh = performance.now() - this.beamLastMsgMs < 400;
      return {
        cameraActive: true,
        faceDetected: this.beamValid && fresh,
        isBlinking: false,
        trackingSource: 'Beam_Gaze',
        calibrated: true,
      };
    }
    return {
      cameraActive: this.cameraActive,
      faceDetected: this.faceDetected,
      isBlinking: this.isBlinking,
      trackingSource: src,
      calibrated: this.isCalibrated(),
    };
  }

  getLatencyStats() {
    if (this.mode === 'Beam' && this.beamActive && this.beamLatencyMs !== null) {
      const v = Number(this.beamLatencyMs.toFixed(1));
      return { meanMs: v, p95Ms: v, sampleCount: 1 };
    }
    const n = this.latencySamples.length;
    if (n === 0) return { meanMs: null, p95Ms: null, sampleCount: 0 };
    const sum = this.latencySamples.reduce((a, b) => a + b, 0);
    const sorted = [...this.latencySamples].sort((a, b) => a - b);
    const p95Idx = Math.min(n - 1, Math.floor(0.95 * (n - 1)));
    return {
      meanMs: Number((sum / n).toFixed(1)),
      p95Ms: Number(sorted[p95Idx].toFixed(1)),
      sampleCount: n,
    };
  }

  isCameraReady() {
    return this.cameraActive && !!this.faceLandmarker;
  }

  isCalibrated() {
    return this.calibrated && !!this.modelX && !!this.modelY;
  }

  getValidationStats() {
    return this.validationStats;
  }

  reevaluateValidationForRadius(scotomaRadiusPx) {
    if (!this.validationStats) return null;
    const safeR = Math.max(Number(scotomaRadiusPx) || 90, 1);
    const maxAllowedPx = safeR * CALIBRATION_RATIO_LIMIT;
    const ratio = this.validationStats.errorPx / safeR;
    const isValid = this.validationStats.errorPx <= maxAllowedPx;
    this.validationStats = {
      ...this.validationStats,
      scotomaRadiusPx: Number(safeR.toFixed(1)),
      maxAllowedPx: Number(maxAllowedPx.toFixed(1)),
      errorToRadiusRatio: Number(ratio.toFixed(3)),
      isValid,
      needsRecalibration: !isValid,
    };
    return this.validationStats;
  }

  setMode(mode) {
    if (mode === 'Beam' && this.beamActive) {
      this.mode = 'Beam';
      this.beamFilter.reset();
    } else if (mode === 'Gaze' && this.cameraActive) {
      this.mode = 'Gaze';
      this.filter.reset();
    } else {
      this.mode = 'Mouse';
    }
  }

  updateMouse(clientX, clientY) {
    const w = Math.max(window.innerWidth, 1);
    const h = Math.max(window.innerHeight, 1);
    this.mouseGaze.x = clamp(clientX / w, 0, 1);
    this.mouseGaze.y = clamp(clientY / h, 0, 1);
  }

  async ensureFaceLandmarker(onStatus) {
    if (this.faceLandmarker) return this.faceLandmarker;

    if (onStatus) onStatus('MediaPipe modeli yükleniyor...');
    const vision = await import(MEDIAPIPE_ESM_URL);
    const { FaceLandmarker, FilesetResolver } = vision;
    const filesetResolver = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

    const makeOptions = (delegate) => ({
      baseOptions: {
        modelAssetPath: MODEL_ASSET_URL,
        delegate,
      },
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: true,
      runningMode: 'VIDEO',
      numFaces: 1,
    });

    try {
      this.faceLandmarker = await FaceLandmarker.createFromOptions(
        filesetResolver,
        makeOptions('GPU')
      );
      this.delegateUsed = 'GPU';
    } catch {
      if (onStatus) onStatus('GPU başlatılamadı, CPU moduna geçiliyor...');
      this.faceLandmarker = await FaceLandmarker.createFromOptions(
        filesetResolver,
        makeOptions('CPU')
      );
      this.delegateUsed = 'CPU';
    }

    return this.faceLandmarker;
  }

  async startCamera(videoEl, onStatus) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Bu tarayıcı kamera erişimini (getUserMedia) desteklemiyor.');
    }

    this.videoEl = videoEl;
    if (onStatus) onStatus('Kamera izni isteniyor...');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
      audio: false,
    });

    this.stream = stream;
    videoEl.srcObject = stream;
    await videoEl.play();

    await this.ensureFaceLandmarker(onStatus);
    this.cameraActive = true;
    this.lastVideoTime = -1;
    this.latencySamples = [];
    this.mode = 'Gaze';
    this.filter.reset();

    if (onStatus) onStatus(`Kamera hazır (${this.delegateUsed})`);
  }

  stopCamera() {
    this.cameraActive = false;
    this.faceDetected = false;
    this.isBlinking = false;
    this.lastFeatures = null;
    this.latencySamples = [];
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this.mode = 'Mouse';
  }

  processFrame(nowMs = performance.now()) {
    if (!this.cameraActive || !this.faceLandmarker || !this.videoEl) return;
    if (this.videoEl.readyState < 2) return;
    if (this.videoEl.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.videoEl.currentTime;

    let result;
    const t0 = performance.now();
    try {
      result = this.faceLandmarker.detectForVideo(this.videoEl, nowMs);
    } catch {
      return;
    }
    const inferMs = performance.now() - t0;
    this.latencySamples.push(inferMs);
    if (this.latencySamples.length > 60) {
      this.latencySamples.shift();
    }

    if (!result || !result.faceLandmarks || result.faceLandmarks.length === 0) {
      this.faceDetected = false;
      this.isBlinking = false;
      return;
    }

    const landmarks = result.faceLandmarks[0];
    const extracted = extractFeatures(landmarks);
    if (!extracted) {
      this.faceDetected = false;
      return;
    }

    this.faceDetected = true;
    this.isBlinking = extracted.isBlink;
    this.lastFeatures = extracted.vector;

    if (!extracted.isBlink && this.calibrated && this.modelX && this.modelY) {
      const px = clamp(this.modelX.predict(extracted.vector), -0.05, 1.05);
      const py = clamp(this.modelY.predict(extracted.vector), -0.05, 1.05);
      this.rawGaze.x = clamp(px, 0, 1);
      this.rawGaze.y = clamp(py, 0, 1);
      const smoothed = this.filter.filter(this.rawGaze.x, this.rawGaze.y, nowMs / 1000);
      this.filteredGaze.x = clamp(smoothed.x, 0, 1);
      this.filteredGaze.y = clamp(smoothed.y, 0, 1);
    }
  }

  getViewportGaze() {
    const src = this.getTrackingSource();
    if (src === 'Beam_Gaze') {
      return this.beamGaze;
    }
    if (src === 'Gaze') {
      return this.filteredGaze;
    }
    return this.mouseGaze;
  }

  getGazeForElement(el) {
    const vp = this.getViewportGaze();
    if (!el) return { x: vp.x, y: vp.y };
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 };
    const clientX = vp.x * window.innerWidth;
    const clientY = vp.y * window.innerHeight;
    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
    };
  }

  async runCalibrationAndValidation({
    onPhaseChange,
    onTargetMove,
    onProgress,
    onFaceWarning,
    shouldCancel,
    scotomaRadiusPx = 90,
  }) {
    if (!this.cameraActive || !this.faceLandmarker) {
      throw new Error('Önce web kamerasını başlatın.');
    }
    if (this.calibrating) return null;

    const cancelled = () => (shouldCancel ? shouldCancel() : false);
    this.calibrating = true;

    // Atomic snapshot so cancelling/failing in Phase 1 or Phase 2 never corrupts prior valid calibration
    const prevSnapshot = {
      modelX: this.modelX,
      modelY: this.modelY,
      calibrated: this.calibrated,
      mode: this.mode,
      validationStats: this.validationStats,
    };

    const restoreSnapshot = () => {
      this.modelX = prevSnapshot.modelX;
      this.modelY = prevSnapshot.modelY;
      this.calibrated = prevSnapshot.calibrated;
      this.mode = prevSnapshot.mode;
      this.validationStats = prevSnapshot.validationStats;
      this.filter.reset();
    };

    const X = [];
    const yX = [];
    const yY = [];
    let completed = false;

    try {
      // ---------------- Phase 1: 9-point Calibration ----------------
      if (onPhaseChange) onPhaseChange('calibration', CALIBRATION_POINTS.length);

      for (let i = 0; i < CALIBRATION_POINTS.length; i++) {
        if (cancelled()) return null;
        const pt = CALIBRATION_POINTS[i];
        if (onTargetMove) onTargetMove(pt.x, pt.y, i + 1, CALIBRATION_POINTS.length, 'calibration');
        if (onProgress) onProgress(0, i + 1, CALIBRATION_POINTS.length, 'calibration');

        if (await sleepCancellable(400, cancelled)) return null;

        const targetSamples = 25;
        const collected = [];
        const pointStart = performance.now();

        while (collected.length < targetSamples && performance.now() - pointStart < 3200) {
          if (cancelled()) return null;
          if (this.faceDetected && !this.isBlinking && this.lastFeatures) {
            if (onFaceWarning) onFaceWarning('');
            collected.push([...this.lastFeatures]);
            if (onProgress) {
              onProgress(
                collected.length / targetSamples,
                i + 1,
                CALIBRATION_POINTS.length,
                'calibration'
              );
            }
            if (await sleepCancellable(26, cancelled)) return null;
          } else {
            if (onFaceWarning) {
              onFaceWarning(
                !this.faceDetected
                  ? 'Yüz algılanamadı — kameraya dönün'
                  : 'Göz kırpma algılandı — bekleyin'
              );
            }
            if (await sleepCancellable(30, cancelled)) return null;
          }
        }

        if (collected.length < 4) {
          throw new Error(
            `${i + 1}. kalibrasyon noktasında yeterli yüz verisi alınamadı. Işığı ve kamera açısını kontrol edin.`
          );
        }

        const cleanSamples = rejectFeatureOutliers(collected);
        for (const feat of cleanSamples) {
          X.push(feat);
          yX.push(pt.x);
          yY.push(pt.y);
        }
      }

      if (onFaceWarning) onFaceWarning('');

      this.modelX = solveRidgeRegression(X, yX, 0.003);
      this.modelY = solveRidgeRegression(X, yY, 0.003);
      this.calibrated = true;
      this.mode = 'Gaze';
      this.filter.reset();

      // ---------------- Phase 2: 4-point Validation ----------------
      if (onPhaseChange) onPhaseChange('validation', VALIDATION_POINTS.length);

      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      const diag = Math.hypot(vw, vh);

      const pointErrors = [];

      for (let i = 0; i < VALIDATION_POINTS.length; i++) {
        if (cancelled()) return null;
        const pt = VALIDATION_POINTS[i];
        if (onTargetMove) onTargetMove(pt.x, pt.y, i + 1, VALIDATION_POINTS.length, 'validation');
        if (onProgress) onProgress(0, i + 1, VALIDATION_POINTS.length, 'validation');

        if (await sleepCancellable(450, cancelled)) return null;

        const targetSamples = 18;
        const preds = [];
        const start = performance.now();

        while (preds.length < targetSamples && performance.now() - start < 2800) {
          if (cancelled()) return null;
          if (this.faceDetected && !this.isBlinking && this.lastFeatures) {
            if (onFaceWarning) onFaceWarning('');
            preds.push({
              x: clamp(this.filteredGaze.x, 0, 1),
              y: clamp(this.filteredGaze.y, 0, 1),
            });
            if (onProgress) {
              onProgress(
                preds.length / targetSamples,
                i + 1,
                VALIDATION_POINTS.length,
                'validation'
              );
            }
            if (await sleepCancellable(26, cancelled)) return null;
          } else {
            if (onFaceWarning) {
              onFaceWarning(
                !this.faceDetected
                  ? 'Yüz algılanamadı — kameraya dönün'
                  : 'Göz kırpma algılandı — bekleyin'
              );
            }
            if (await sleepCancellable(30, cancelled)) return null;
          }
        }

        if (preds.length < 3) {
          throw new Error(`${i + 1}. doğrulama noktasında yeterli veri alınamadı.`);
        }

        const predX = median(preds.map((p) => p.x));
        const predY = median(preds.map((p) => p.y));
        const errPx = Math.hypot((predX - pt.x) * vw, (predY - pt.y) * vh);
        const errPct = (errPx / diag) * 100;

        pointErrors.push({
          target: pt,
          predicted: { x: predX, y: predY },
          errorPx: errPx,
          errorPct: errPct,
        });
      }

      if (onFaceWarning) onFaceWarning('');

      const meanErrorPx =
        pointErrors.reduce((acc, p) => acc + p.errorPx, 0) / pointErrors.length;
      const meanErrorPct = (meanErrorPx / diag) * 100;
      const safeRadiusPx = Math.max(Number(scotomaRadiusPx) || 90, 1);
      const maxAllowedPx = safeRadiusPx * CALIBRATION_RATIO_LIMIT;
      const errorToRadiusRatio = meanErrorPx / safeRadiusPx;
      const isValid = meanErrorPx <= maxAllowedPx;

      this.validationStats = {
        errorPx: Number(meanErrorPx.toFixed(1)),
        errorPct: Number(meanErrorPct.toFixed(2)),
        scotomaRadiusPx: Number(safeRadiusPx.toFixed(1)),
        maxAllowedPx: Number(maxAllowedPx.toFixed(1)),
        errorToRadiusRatio: Number(errorToRadiusRatio.toFixed(3)),
        isValid,
        needsRecalibration: !isValid,
        delegate: this.delegateUsed || 'unknown',
        meanLatencyMs: this.getLatencyStats().meanMs,
        viewportDiagPx: Number(diag.toFixed(0)),
        points: pointErrors,
        timestamp: new Date().toISOString(),
      };

      completed = true;
      return this.validationStats;
    } finally {
      if (!completed) {
        restoreSnapshot();
      }
      this.calibrating = false;
    }
  }

  async runValidationOnly({
    onPhaseChange,
    onTargetMove,
    onProgress,
    onFaceWarning,
    shouldCancel,
    scotomaRadiusPx = 90,
  }) {
    if (!this.beamActive) {
      throw new Error('Önce Beam köprüsüne bağlanın.');
    }
    if (this.calibrating) return null;

    const cancelled = () => (shouldCancel ? shouldCancel() : false);
    this.calibrating = true;

    try {
      if (onPhaseChange) onPhaseChange('validation', VALIDATION_POINTS.length);
      const vw = Math.max(window.innerWidth, 1);
      const vh = Math.max(window.innerHeight, 1);
      const diag = Math.hypot(vw, vh);
      const pointErrors = [];

      for (let i = 0; i < VALIDATION_POINTS.length; i++) {
        if (cancelled()) return null;
        const pt = VALIDATION_POINTS[i];
        if (onTargetMove) onTargetMove(pt.x, pt.y, i + 1, VALIDATION_POINTS.length, 'validation');
        if (onProgress) onProgress(0, i + 1, VALIDATION_POINTS.length, 'validation');

        if (await sleepCancellable(500, cancelled)) return null;

        const targetSamples = 20;
        const preds = [];
        const start = performance.now();

        while (preds.length < targetSamples && performance.now() - start < 3200) {
          if (cancelled()) return null;
          if (this.beamValid) {
            if (onFaceWarning) onFaceWarning('');
            preds.push({ x: clamp(this.beamGaze.x, 0, 1), y: clamp(this.beamGaze.y, 0, 1) });
            if (onProgress) {
              onProgress(preds.length / targetSamples, i + 1, VALIDATION_POINTS.length, 'validation');
            }
            if (await sleepCancellable(25, cancelled)) return null;
          } else {
            if (onFaceWarning) onFaceWarning('Beam göz algılamıyor — kameraya bakın');
            if (await sleepCancellable(35, cancelled)) return null;
          }
        }

        if (preds.length < 4) {
          throw new Error(`${i + 1}. doğrulama noktasında Beam verisi alınamadı.`);
        }

        const predX = median(preds.map((p) => p.x));
        const predY = median(preds.map((p) => p.y));
        const errPx = Math.hypot((predX - pt.x) * vw, (predY - pt.y) * vh);
        const errPct = (errPx / diag) * 100;
        pointErrors.push({ target: pt, predicted: { x: predX, y: predY }, errorPx: errPx, errorPct: errPct });
      }

      if (onFaceWarning) onFaceWarning('');

      const meanErrorPx = pointErrors.reduce((acc, p) => acc + p.errorPx, 0) / pointErrors.length;
      const meanErrorPct = (meanErrorPx / diag) * 100;
      const safeRadiusPx = Math.max(Number(scotomaRadiusPx) || 90, 1);
      const maxAllowedPx = safeRadiusPx * CALIBRATION_RATIO_LIMIT;
      const errorToRadiusRatio = meanErrorPx / safeRadiusPx;
      const isValid = meanErrorPx <= maxAllowedPx;

      this.validationStats = {
        errorPx: Number(meanErrorPx.toFixed(1)),
        errorPct: Number(meanErrorPct.toFixed(2)),
        scotomaRadiusPx: Number(safeRadiusPx.toFixed(1)),
        maxAllowedPx: Number(maxAllowedPx.toFixed(1)),
        errorToRadiusRatio: Number(errorToRadiusRatio.toFixed(3)),
        isValid,
        needsRecalibration: !isValid,
        delegate: 'Beam_SDK',
        meanLatencyMs: this.getLatencyStats().meanMs,
        viewportDiagPx: Number(diag.toFixed(0)),
        points: pointErrors,
        timestamp: new Date().toISOString(),
      };

      return this.validationStats;
    } finally {
      this.calibrating = false;
    }
  }
}
