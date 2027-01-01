/**
 * app.js
 * Controlled gaze-contingent reading experiment engine with:
 * - Pre-trial / post-trial fixation masking (prevents pre-reading)
 * - Mandatory post-trial factual comprehension check (3 choices)
 * - Strict protocol parameter lock across all 4 conditions
 * - Complete isolation of Practice/Free mode from experiment records
 * - Per-frame tracking uptime & continuous dropout validity flagging
 * - Measured MediaPipe inference latency logging
 */

import {
  PRACTICE_PASSAGE,
  PASSAGES,
  CONDITIONS,
  PRL_DIRECTIONS,
  countWords,
  getExperimentSequence,
} from './passages.js';
import { GazeTracker } from './gaze.js';
import { ScotomaRenderer } from './shader.js';

const STORAGE_KEY = 'skotom_deney_kayitlari_v2';
const CALIB_STORAGE_KEY = 'skotom_kalibrasyon_gunlugu_v1';
const MIN_TRACKING_UPTIME_PCT = 85.0;
const MAX_CONTINUOUS_LOSS_MS = 1500;

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const el = {
  participantIdInput: document.getElementById('participantIdInput'),
  flowExperimentBtn: document.getElementById('flowExperimentBtn'),
  flowFreeBtn: document.getElementById('flowFreeBtn'),
  lockBadge: document.getElementById('lockBadge'),

  beamToggleBtn: document.getElementById('beamToggleBtn'),
  cameraToggleBtn: document.getElementById('cameraToggleBtn'),
  calibrateBtn: document.getElementById('calibrateBtn'),
  mouseModeBtn: document.getElementById('mouseModeBtn'),
  validationBadge: document.getElementById('validationBadge'),
  trackingBadge: document.getElementById('trackingBadge'),
  latencyBadge: document.getElementById('latencyBadge'),
  fpsBadge: document.getElementById('fpsBadge'),

  conditionBtns: document.getElementById('conditionBtns'),
  flowStepBadge: document.getElementById('flowStepBadge'),
  prlBtns: document.getElementById('prlBtns'),
  zoomSelect: document.getElementById('zoomSelect'),
  radiusSlider: document.getElementById('radiusSlider'),
  radiusValue: document.getElementById('radiusValue'),
  contrastToggle: document.getElementById('contrastToggle'),
  passageSelectWrap: document.getElementById('passageSelectWrap'),
  passageSelect: document.getElementById('passageSelect'),

  glCanvas: document.getElementById('glCanvas'),
  stagePassageLabel: document.getElementById('stagePassageLabel'),
  stageStatusPill: document.getElementById('stageStatusPill'),
  practiceBanner: document.getElementById('practiceBanner'),
  webcamPip: document.getElementById('webcamPip'),
  webcamVideo: document.getElementById('webcamVideo'),
  faceStatusDot: document.getElementById('faceStatusDot'),

  timerVal: document.getElementById('timerVal'),
  errorVal: document.getElementById('errorVal'),
  errPlusBtn: document.getElementById('errPlusBtn'),
  errMinusBtn: document.getElementById('errMinusBtn'),
  wpmVal: document.getElementById('wpmVal'),
  accVal: document.getElementById('accVal'),
  uptimeVal: document.getElementById('uptimeVal'),

  startStopBtn: document.getElementById('startStopBtn'),
  resetTrialBtn: document.getElementById('resetTrialBtn'),
  unlockSessionBtn: document.getElementById('unlockSessionBtn'),
  nextStepBtn: document.getElementById('nextStepBtn'),
  toggleLogBtn: document.getElementById('toggleLogBtn'),
  logCount: document.getElementById('logCount'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),

  logDrawer: document.getElementById('logDrawer'),
  tabTrialsBtn: document.getElementById('tabTrialsBtn'),
  tabCalibBtn: document.getElementById('tabCalibBtn'),
  tabTrialsCount: document.getElementById('tabTrialsCount'),
  tabCalibCount: document.getElementById('tabCalibCount'),
  trialsTableWrap: document.getElementById('trialsTableWrap'),
  calibTableWrap: document.getElementById('calibTableWrap'),
  exportCalibCsvBtn: document.getElementById('exportCalibCsvBtn'),
  logSummary: document.getElementById('logSummary'),
  logTableBody: document.getElementById('logTableBody'),
  calibTableBody: document.getElementById('calibTableBody'),
  clearLogsBtn: document.getElementById('clearLogsBtn'),
  closeLogBtn: document.getElementById('closeLogBtn'),

  compModal: document.getElementById('compModal'),
  compKicker: document.getElementById('compKicker'),
  compQuestion: document.getElementById('compQuestion'),
  compOptions: document.getElementById('compOptions'),

  calibOverlay: document.getElementById('calibOverlay'),
  calibPhaseTitle: document.getElementById('calibPhaseTitle'),
  calibInstruction: document.getElementById('calibInstruction'),
  calibFaceWarning: document.getElementById('calibFaceWarning'),
  calibCancelBtn: document.getElementById('calibCancelBtn'),
  calibTarget: document.getElementById('calibTarget'),
  calibRing: document.getElementById('calibRing'),
  calibResultCard: document.getElementById('calibResultCard'),
  calibResultTitle: document.getElementById('calibResultTitle'),
  calibErrPx: document.getElementById('calibErrPx'),
  calibErrRatio: document.getElementById('calibErrRatio'),
  calibSubMeta: document.getElementById('calibSubMeta'),
  calibProgressNote: document.getElementById('calibProgressNote'),
  calibResultNote: document.getElementById('calibResultNote'),
  calibRetryBtn: document.getElementById('calibRetryBtn'),
  calibContinueBtn: document.getElementById('calibContinueBtn'),

  toast: document.getElementById('toast'),
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
  flowMode: 'experiment', // 'experiment' | 'free'
  sessionLocked: false,
  participantId: 'K01',
  expPlan: getExperimentSequence('K01'),
  stepIndex: 0, // 0..3
  usedPassageIds: new Set(),
  backupPassages: [...getExperimentSequence('K01').remainingPassages],
  stepPassageSeen: false,
  stepCompletedValid: false,
  reusedPassage: false,

  mode: 0,
  prlDir: 0,
  zoom: 2.0,
  radius: 0.13,
  contrastBoost: false,
  passage: null,

  trialRunning: false,
  awaitingComprehension: false,
  trialFinished: false,
  trialStartMs: 0,
  elapsedSec: 0,
  errorCount: 0,
  lastCompCorrect: null,
  lastValidityText: '',

  // Per-trial tracking telemetry
  telemetry: {
    totalFrames: 0,
    validFrames: 0,
    lastFrameMs: 0,
    currentLossMs: 0,
    maxContinuousLossMs: 0,
    totalLossMs: 0,
    startTrackingSource: 'Mouse',
  },

  calibCancelled: false,
  activeLogTab: 'trials', // 'trials' | 'calib'
  records: [],
  calibLogs: [],
};

const tracker = new GazeTracker();
let renderer = null;
let toastTimer = null;

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------
function showToast(msg, durationMs = 2800) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), durationMs);
}

function blurButton(btn) {
  if (btn && typeof btn.blur === 'function') btn.blur();
}

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecords() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.records));
  } catch {
    showToast('Uyarı: localStorage kaydı başarısız oldu.');
  }
}

function loadCalibLogs() {
  try {
    const raw = localStorage.getItem(CALIB_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCalibLogs() {
  try {
    localStorage.setItem(CALIB_STORAGE_KEY, JSON.stringify(state.calibLogs));
  } catch {
    showToast('Uyarı: Kalibrasyon günlüğü kaydedilemedi.');
  }
}

function resetParticipantPassagePool() {
  state.usedPassageIds = new Set();
  state.backupPassages = [...state.expPlan.remainingPassages];
  state.stepPassageSeen = false;
  state.stepCompletedValid = false;
  state.reusedPassage = false;
}

function trySwapToBackupPassage() {
  if (state.flowMode !== 'experiment') return false;
  while (state.backupPassages.length > 0) {
    const candidate = state.backupPassages.shift();
    if (!state.usedPassageIds.has(candidate.id)) {
      state.passage = candidate;
      state.stepPassageSeen = false;
      state.reusedPassage = false;
      if (renderer) renderer.setPassage(candidate);
      showToast(`Yeni yedek metin yüklendi: ${candidate.id} (${candidate.title})`, 3200);
      return true;
    }
  }
  state.reusedPassage = true;
  showToast('Yedek metin kalmadı — tekrar aynı metinle (Geçersiz: Ayni_Metin_Tekrari)', 3800);
  return false;
}

function computeMetrics(wordCount, elapsedSec, errors) {
  const safeWords = Math.max(wordCount, 1);
  const safeErr = Math.max(0, Math.min(errors, safeWords));
  const minutes = elapsedSec > 0 ? elapsedSec / 60 : 0;
  const rawWpm = minutes > 0 ? safeWords / minutes : 0;
  const netWords = Math.max(0, safeWords - safeErr);
  const netWpm = minutes > 0 ? netWords / minutes : 0;
  const accuracy = (netWords / safeWords) * 100;
  return { rawWpm, netWpm, accuracy };
}

function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getCurrentScotomaRadiusPx() {
  if (renderer) return renderer.getScotomaRadiusPx(state.radius);
  return Number((state.radius * Math.max(window.innerHeight * 0.72, 300)).toFixed(1));
}

function getTrackingUptimePct() {
  const t = state.telemetry;
  if (t.totalFrames <= 0) return 0;
  return (t.validFrames / t.totalFrames) * 100;
}

// ---------------------------------------------------------------------------
// UI Synchronization
// ---------------------------------------------------------------------------
function populatePassageSelect() {
  const list = [PRACTICE_PASSAGE, ...PASSAGES];
  el.passageSelect.innerHTML = '';
  for (const p of list) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.id} (${countWords(p.text)} k.) — ${p.title}`;
    el.passageSelect.appendChild(opt);
  }
}

function getPassageById(id) {
  if (id === PRACTICE_PASSAGE.id) return PRACTICE_PASSAGE;
  return PASSAGES.find((p) => p.id === id) || PASSAGES[0];
}

function applyCurrentStep() {
  if (state.flowMode === 'experiment') {
    const step = state.expPlan.sequence[state.stepIndex];
    state.mode = step.condition.mode;
    state.passage = step.passage;
    el.flowStepBadge.textContent = `Adım ${step.step}/4 (Sıra R${state.expPlan.squareRow})`;
    el.flowStepBadge.classList.remove('hidden');
    el.passageSelectWrap.classList.add('hidden');
    el.practiceBanner.classList.add('hidden');
  } else {
    el.flowStepBadge.classList.add('hidden');
    el.passageSelectWrap.classList.remove('hidden');
    el.practiceBanner.classList.remove('hidden');
    if (!state.passage) {
      state.passage = PRACTICE_PASSAGE;
    }
    el.passageSelect.value = state.passage.id;
  }

  if (renderer && state.passage) {
    renderer.setPassage(state.passage);
  }

  updateControlStates();
  resetTrialState();
}

function updateControlStates() {
  const isExp = state.flowMode === 'experiment';
  const locked = isExp && state.sessionLocked;

  // Flow mode toggle
  el.flowExperimentBtn.classList.toggle('active', isExp);
  el.flowFreeBtn.classList.toggle('active', !isExp);
  el.flowFreeBtn.disabled = locked;
  el.flowExperimentBtn.disabled = false;

  // Protocol lock badge & unlock button
  el.lockBadge.classList.toggle('hidden', !locked);
  el.lockBadge.className = locked ? 'badge badge-lock' : 'badge badge-neutral hidden';
  el.unlockSessionBtn.classList.toggle('hidden', !locked);

  // Condition buttons (locked in Experiment Flow)
  for (const btn of el.conditionBtns.querySelectorAll('.pill-btn')) {
    const m = parseInt(btn.dataset.mode, 10);
    btn.classList.toggle('active', m === state.mode);
    btn.disabled = isExp;
  }

  // Protocol parameters locked during an active experiment session
  el.participantIdInput.disabled = locked;
  el.radiusSlider.disabled = locked;
  el.zoomSelect.disabled = locked;
  el.contrastToggle.disabled = locked;
  for (const btn of el.prlBtns.querySelectorAll('.pill-btn')) {
    const d = parseInt(btn.dataset.dir, 10);
    btn.classList.toggle('active', d === state.prlDir);
    btn.disabled = locked;
  }

  // Dynamic zoom label on Mode 2 button
  const magBtn = el.conditionBtns.querySelector('button[data-mode="2"]');
  if (magBtn) {
    magBtn.textContent = `2 Büyüteç ${state.zoom.toFixed(1)}x`;
  }

  el.radiusValue.textContent = `%${Math.round(state.radius * 100)}`;

  // Next step button in Experiment Flow
  if (isExp) {
    const isLast = state.stepIndex >= state.expPlan.sequence.length - 1;
    el.nextStepBtn.classList.remove('hidden');
    el.nextStepBtn.disabled = !state.trialFinished;
    el.nextStepBtn.textContent = isLast ? 'Yeni Katılımcı →' : 'Sonraki Adım →';
  } else {
    el.nextStepBtn.classList.add('hidden');
  }

  updateTrackingBadges();
}

function updateTrackingBadges() {
  const source = tracker.getTrackingSource();
  const isRealGaze = source === 'Gaze' || source === 'Beam_Gaze';
  el.trackingBadge.textContent = `Takip: ${source}`;
  el.trackingBadge.classList.toggle('badge-gaze', isRealGaze);
  el.trackingBadge.classList.toggle('badge-mouse', !isRealGaze);

  const mouseActive = tracker.mode === 'Mouse' || !isRealGaze;
  el.mouseModeBtn.classList.toggle('active', mouseActive);

  el.beamToggleBtn.textContent = tracker.beamActive ? 'Beam Bağlantısını Kes' : 'Beam Bağlan';
  el.cameraToggleBtn.textContent = tracker.cameraActive ? 'Kamerayı Kapat' : 'Kamerayı Başlat';
  el.calibrateBtn.disabled = !(tracker.cameraActive || tracker.beamActive);
  el.calibrateBtn.textContent = tracker.beamActive ? '4 Nokta Doğrula (Beam)' : '9+4 Kalibrasyon';
  el.webcamPip.classList.toggle('hidden', !tracker.cameraActive);

  const stats = tracker.getValidationStats();
  if (!stats) {
    el.validationBadge.textContent = 'Hata: --';
    el.validationBadge.className = 'badge badge-neutral';
  } else {
    const ratioPct = Math.round(stats.errorToRadiusRatio * 100);
    el.validationBadge.textContent = stats.isValid
      ? `Hata: ${stats.errorPx}px (R×%${ratioPct}) ✓`
      : `Hata: ${stats.errorPx}px (R×%${ratioPct}) ⚠`;
    el.validationBadge.className = `badge ${stats.isValid ? 'badge-ok' : 'badge-warn'}`;
  }
}

function updateMetricsUI() {
  const words = state.passage ? countWords(state.passage.text) : 0;
  const { netWpm, accuracy } = computeMetrics(words, state.elapsedSec, state.errorCount);

  el.timerVal.textContent = `${state.elapsedSec.toFixed(2)} sn`;
  el.errorVal.textContent = String(state.errorCount);
  el.wpmVal.textContent = state.elapsedSec > 0 ? netWpm.toFixed(1) : '0.0';
  el.accVal.textContent = `${accuracy.toFixed(1)}%`;

  if (state.telemetry.totalFrames > 0) {
    const up = getTrackingUptimePct();
    el.uptimeVal.textContent = `${up.toFixed(0)}%`;
    el.uptimeVal.style.color = up >= MIN_TRACKING_UPTIME_PCT ? '#6ee7b7' : '#fca5a5';
  } else {
    el.uptimeVal.textContent = '--';
    el.uptimeVal.style.color = '';
  }

  if (state.awaitingComprehension) {
    el.startStopBtn.disabled = true;
    el.stageStatusPill.textContent = 'Anlama sorusunu yanıtlayın...';
    el.stageStatusPill.classList.remove('running');
    if (el.stagePassageLabel) el.stagePassageLabel.textContent = 'Metin gizli';
  } else if (state.trialRunning) {
    el.startStopBtn.disabled = false;
    el.startStopBtn.textContent = 'Bitir & Soruyu Aç (Boşluk)';
    el.startStopBtn.classList.add('btn-recording');
    el.stageStatusPill.textContent = 'Ölçüm Devam Ediyor — Bitirmek için Boşluk';
    el.stageStatusPill.classList.add('running');
    if (el.stagePassageLabel && state.passage) {
      el.stagePassageLabel.textContent = `${state.passage.id} — ${state.passage.title}`;
    }
  } else if (state.trialFinished) {
    const lockCompleted = state.flowMode === 'experiment' && state.stepCompletedValid;
    el.startStopBtn.disabled = lockCompleted;
    el.startStopBtn.textContent = lockCompleted
      ? 'Adım Tamamlandı — Sonraki Adım\'a geçin'
      : 'Yedek Metinle Tekrar Ölç (Boşluk)';
    el.startStopBtn.classList.remove('btn-recording');
    const compTag = state.lastCompCorrect === 1 ? 'Doğru' : 'Yanlış';
    const prefix = state.flowMode === 'experiment' ? state.lastValidityText : 'Alıştırma (Kaydedilmedi)';
    el.stageStatusPill.textContent = `${prefix} — Net ${netWpm.toFixed(1)} WPM | Anlama: ${compTag}`;
    el.stageStatusPill.classList.remove('running');
    if (el.stagePassageLabel && state.passage) {
      el.stagePassageLabel.textContent =
        state.flowMode === 'experiment'
          ? 'Metin gizli'
          : `${state.passage.id} — ${state.passage.title}`;
    }
  } else {
    el.startStopBtn.disabled = false;
    if (state.flowMode === 'experiment' && !state.sessionLocked) {
      el.startStopBtn.textContent = 'Oturumu Kilitle & Başlat (Boşluk)';
    } else {
      el.startStopBtn.textContent = 'Başlat (Boşluk)';
    }
    el.startStopBtn.classList.remove('btn-recording');
    el.stageStatusPill.innerHTML =
      state.flowMode === 'experiment'
        ? state.reusedPassage
          ? 'Metin gizli (⚠ Aynı metin tekrarı) — Başlatmak için <strong>Boşluk</strong>'
          : 'Metin gizli (Ön-okuma engelli) — Başlatmak için <strong>Boşluk</strong>'
        : 'Alıştırma modu (kaydedilmez) — Başlatmak için <strong>Boşluk</strong>';
    el.stageStatusPill.classList.remove('running');
    if (el.stagePassageLabel && state.passage) {
      el.stagePassageLabel.textContent =
        state.flowMode === 'experiment'
          ? 'Metin gizli'
          : `${state.passage.id} — ${state.passage.title}`;
    }
  }
}

function resetTrialState(isManualRetry = false) {
  if (isManualRetry && state.flowMode === 'experiment') {
    if (state.stepCompletedValid) {
      showToast('Bu adım geçerli tamamlandı — tekrar okunamaz. Sonraki Adım\'a geçin.', 3200);
      return;
    }
    if (state.stepPassageSeen || state.trialFinished) {
      trySwapToBackupPassage();
    }
  } else if (!isManualRetry) {
    state.stepPassageSeen = false;
    state.stepCompletedValid = false;
    state.reusedPassage = false;
  }

  state.trialRunning = false;
  state.awaitingComprehension = false;
  state.trialFinished = false;
  state.trialStartMs = 0;
  state.elapsedSec = 0;
  state.errorCount = 0;
  state.lastCompCorrect = null;
  state.lastValidityText = '';
  state.telemetry = {
    totalFrames: 0,
    validFrames: 0,
    lastFrameMs: 0,
    currentLossMs: 0,
    maxContinuousLossMs: 0,
    totalLossMs: 0,
    startTrackingSource: tracker.getTrackingSource(),
  };
  el.compModal.classList.add('hidden');
  if (renderer) renderer.resetPartingOffsets();
  updateMetricsUI();
  if (state.flowMode === 'experiment' && !state.stepCompletedValid) {
    el.nextStepBtn.disabled = true;
  }
}

function updateDrawerSummaryAndTabs() {
  const isTrials = state.activeLogTab === 'trials';
  el.tabTrialsBtn.classList.toggle('active', isTrials);
  el.tabTrialsBtn.setAttribute('aria-selected', String(isTrials));
  el.tabCalibBtn.classList.toggle('active', !isTrials);
  el.tabCalibBtn.setAttribute('aria-selected', String(!isTrials));

  el.trialsTableWrap.classList.toggle('hidden', !isTrials);
  el.calibTableWrap.classList.toggle('hidden', isTrials);
  el.exportCalibCsvBtn.classList.toggle('hidden', isTrials);

  el.tabTrialsCount.textContent = String(state.records.length);
  el.tabCalibCount.textContent = String(state.calibLogs.length);
  el.logCount.textContent = String(state.records.length);

  if (isTrials) {
    const validGaze = state.records.filter((r) => r.Gecerli === true).length;
    const invalidN = state.records.length - validGaze;
    el.logSummary.textContent = `${state.records.length} kayıt (Geçerli Gaze: ${validGaze}, Geçersiz: ${invalidN})`;
  } else {
    const passed = state.calibLogs.filter((c) => c.Gecti === true).length;
    el.logSummary.textContent = `${state.calibLogs.length} test (${passed} / ${state.calibLogs.length} eşiği geçti)`;
  }
}

function renderLogTable() {
  el.logTableBody.innerHTML = '';
  const reversed = [...state.records].reverse();

  for (const r of reversed) {
    const tr = document.createElement('tr');
    const ratioTxt =
      r.HataSkotomOrani !== '' && r.HataSkotomOrani !== null
        ? `%${Math.round(Number(r.HataSkotomOrani) * 100)}`
        : '--';
    const validBadge = r.Gecerli
      ? '<span class="badge badge-ok">Geçerli</span>'
      : `<span class="badge badge-warn">Geçersiz: ${r.GecersizlikNedeni}</span>`;

    tr.innerHTML = `
      <td>${r.KayitID}</td>
      <td>${r.KatilimciID}</td>
      <td>${r.DeneySirasi}</td>
      <td>${r.KosulKodu}</td>
      <td>${r.PRL_Yonu}</td>
      <td>${r.KosulKodu === 'Skotom_Buyutec' ? `${Number(r.BuyutecZoom).toFixed(1)}x` : '--'}</td>
      <td>${r.MetinID}</td>
      <td>${Number(r.Sure_sn).toFixed(2)}</td>
      <td>${r.Hata}</td>
      <td><strong>${Number(r.Net_WPM).toFixed(1)}</strong></td>
      <td>${r.AnlamaDogru === 1 ? '✓' : '✗'}</td>
      <td><span class="badge ${r.Takip === 'Gaze' ? 'badge-gaze' : 'badge-mouse'}">${r.Takip}</span></td>
      <td>${Number(r.TakipOrani_pct).toFixed(0)}%</td>
      <td>${ratioTxt}</td>
      <td>${validBadge}</td>
      <td><button class="del-row-btn" data-id="${r.KayitID}" type="button" title="Kaydı sil">Sil</button></td>
    `;
    el.logTableBody.appendChild(tr);
  }
  renderCalibTable();
  updateDrawerSummaryAndTabs();
}

function renderCalibTable() {
  el.calibTableBody.innerHTML = '';
  const reversed = [...state.calibLogs].reverse();

  for (const c of reversed) {
    const tr = document.createElement('tr');
    const timeTxt = String(c.ZamanDamgasi || '').slice(11, 19) || '--';
    const statusBadge = c.Gecti
      ? '<span class="badge badge-ok">Geçti</span>'
      : '<span class="badge badge-warn">Kaldı</span>';

    tr.innerHTML = `
      <td>#${c.TestNo}</td>
      <td>${timeTxt}</td>
      <td><strong>${c.Hata_px}</strong></td>
      <td>%${c.Hata_pct}</td>
      <td>${c.SkotomYaricap_px}</td>
      <td>${c.KabulSiniri_px}</td>
      <td>%${Math.round(Number(c.HataSkotomOrani) * 100)}</td>
      <td>${statusBadge}</td>
      <td>${c.OrtalamaGecikme_ms !== '' ? c.OrtalamaGecikme_ms : '--'}</td>
      <td>${c.Delegate || '--'}</td>
      <td>${c.EkranGenislik}×${c.EkranYukseklik}</td>
      <td><button class="del-row-btn" data-calib-id="${c.TestNo}" type="button" title="Kalibrasyon testini sil">Sil</button></td>
    `;
    el.calibTableBody.appendChild(tr);
  }
}

// ---------------------------------------------------------------------------
// Trial Execution + Comprehension Check + Validity Gate
// ---------------------------------------------------------------------------
function toggleTrial() {
  if (!el.calibOverlay.classList.contains('hidden')) return;
  if (state.awaitingComprehension) return;

  if (!state.trialRunning) {
    if (state.flowMode === 'experiment' && state.stepCompletedValid) {
      showToast('Bu adım geçerli tamamlandı — tekrar okunamaz. Sonraki Adım\'a geçin.', 3000);
      return;
    }

    // If retrying after an invalid finished trial, swap to an unseen backup passage automatically
    if (state.flowMode === 'experiment' && state.trialFinished && !state.stepCompletedValid) {
      trySwapToBackupPassage();
      state.trialFinished = false;
    }

    // Lock protocol parameters automatically on starting Experiment Flow
    if (state.flowMode === 'experiment' && !state.sessionLocked) {
      state.sessionLocked = true;
      updateControlStates();
      showToast('Protokol parametreleri 4 koşul boyunca kilitlendi.', 2600);
    }

    // Re-evaluate calibration validity against current scotoma radius
    if (tracker.getValidationStats()) {
      tracker.reevaluateValidationForRadius(getCurrentScotomaRadiusPx());
      updateTrackingBadges();
    }

    if (state.flowMode === 'experiment' && state.passage) {
      if (state.usedPassageIds.has(state.passage.id)) {
        state.reusedPassage = true;
      } else {
        state.usedPassageIds.add(state.passage.id);
      }
      state.stepPassageSeen = true;
    }

    const nowMs = performance.now();
    state.trialRunning = true;
    state.trialFinished = false;
    state.elapsedSec = 0;
    state.errorCount = 0;
    state.trialStartMs = nowMs;
    state.lastCompCorrect = null;
    state.telemetry = {
      totalFrames: 0,
      validFrames: 0,
      lastFrameMs: nowMs,
      currentLossMs: 0,
      maxContinuousLossMs: 0,
      totalLossMs: 0,
      startTrackingSource: tracker.getTrackingSource(),
    };
    if (state.flowMode === 'experiment') {
      el.nextStepBtn.disabled = true;
    }
    updateMetricsUI();
  } else {
    state.trialRunning = false;
    state.elapsedSec = (performance.now() - state.trialStartMs) / 1000;
    state.awaitingComprehension = true;
    updateMetricsUI();
    openComprehensionModal();
  }
}

function openComprehensionModal() {
  const comp = state.passage && state.passage.comprehension;
  if (!comp) {
    finalizeTrialAfterComprehension(1);
    return;
  }

  el.compKicker.textContent =
    state.flowMode === 'experiment'
      ? `Adım ${state.stepIndex + 1}/4 — Anlama Kontrolü (${state.passage.id})`
      : `Alıştırma — Anlama Kontrolü (${state.passage.id})`;
  el.compQuestion.textContent = comp.question;
  el.compOptions.innerHTML = '';

  comp.options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'comp-opt-btn';
    btn.innerHTML = `<span class="comp-key">${idx + 1}</span><span>${optText}</span>`;
    btn.addEventListener('click', () => {
      const correct = idx === comp.correctIndex ? 1 : 0;
      finalizeTrialAfterComprehension(correct);
    });
    el.compOptions.appendChild(btn);
  });

  el.compModal.classList.remove('hidden');
}

function finalizeTrialAfterComprehension(compCorrect) {
  el.compModal.classList.add('hidden');
  state.awaitingComprehension = false;
  state.trialFinished = true;
  state.lastCompCorrect = compCorrect;

  if (state.flowMode === 'experiment') {
    recordCompletedTrial(compCorrect);
    el.nextStepBtn.disabled = false;
  } else {
    showToast(
      `Alıştırma bitti — Anlama: ${compCorrect === 1 ? 'Doğru' : 'Yanlış'} (Deney verisine kaydedilmedi)`,
      3000
    );
  }
  updateMetricsUI();
}

function recordCompletedTrial(compCorrect) {
  const words = countWords(state.passage.text);
  const { rawWpm, netWpm, accuracy } = computeMetrics(words, state.elapsedSec, state.errorCount);
  const cond = CONDITIONS[state.mode];
  const prlCode = state.mode === 3 ? PRL_DIRECTIONS[state.prlDir].code : 'Yok';
  const startSrc = state.telemetry.startTrackingSource;
  const endSrc = tracker.getTrackingSource();
  const isGazeSrc = (s) => s === 'Gaze' || s === 'Beam_Gaze';
  const tracking = isGazeSrc(startSrc) && startSrc === endSrc ? endSrc : 'Mouse';
  const isRealGaze = isGazeSrc(tracking);

  const scotomaRadiusPx = getCurrentScotomaRadiusPx();
  const valStats = tracker.getValidationStats()
    ? tracker.reevaluateValidationForRadius(scotomaRadiusPx)
    : null;
  const latencyStats = tracker.getLatencyStats();
  const uptimePct = getTrackingUptimePct();
  const maxLossMs = Math.round(state.telemetry.maxContinuousLossMs);

  // Strict automated validity flag
  let gecerli = true;
  let reason = '';
  if (state.reusedPassage) {
    gecerli = false;
    reason = 'Ayni_Metin_Tekrari';
  } else if (!isRealGaze) {
    gecerli = false;
    reason = 'Fare_Modu';
  } else if (!valStats || !valStats.isValid) {
    gecerli = false;
    reason = 'Kalibrasyon_Yetersiz';
  } else if (uptimePct < MIN_TRACKING_UPTIME_PCT || maxLossMs > MAX_CONTINUOUS_LOSS_MS) {
    gecerli = false;
    reason = 'Takip_Koptu';
  }

  state.stepCompletedValid = gecerli;
  state.lastValidityText = gecerli ? 'Kaydedildi (Geçerli)' : `Kaydedildi (Geçersiz: ${reason})`;

  const nextId =
    state.records.length > 0
      ? Math.max(...state.records.map((r) => Number(r.KayitID) || 0)) + 1
      : 1;

  const entry = {
    KayitID: nextId,
    ZamanDamgasi: new Date().toISOString(),
    KatilimciID: state.participantId,
    DeneySirasi: state.stepIndex + 1,
    ProtokolKilitli: state.sessionLocked,
    KosulKodu: cond.code,
    Kosul: cond.label,
    PRL_Yonu: prlCode,
    BuyutecZoom: Number(state.zoom.toFixed(1)),
    SkotomYaricap: Number(state.radius.toFixed(3)),
    SkotomYaricap_px: scotomaRadiusPx,
    Kontrast: state.contrastBoost ? 1.3 : 1.0,
    MetinID: state.passage.id,
    KelimeSayisi: words,
    Sure_sn: Number(state.elapsedSec.toFixed(3)),
    Hata: state.errorCount,
    Ham_WPM: Number(rawWpm.toFixed(2)),
    Net_WPM: Number(netWpm.toFixed(2)),
    Dogruluk_pct: Number(accuracy.toFixed(2)),
    AnlamaDogru: compCorrect,
    Takip: tracking,
    TakipOrani_pct: Number(uptimePct.toFixed(1)),
    MaksKopma_ms: maxLossMs,
    OrtalamaGecikme_ms: isRealGaze && latencyStats.meanMs !== null ? latencyStats.meanMs : '',
    KalibrasyonHata_px: isRealGaze && valStats ? valStats.errorPx : '',
    KalibrasyonHata_pct: isRealGaze && valStats ? valStats.errorPct : '',
    HataSkotomOrani: isRealGaze && valStats ? valStats.errorToRadiusRatio : '',
    KalibrasyonGecerli: isRealGaze && valStats ? valStats.isValid : false,
    Gecerli: gecerli,
    GecersizlikNedeni: reason,
  };

  state.records.push(entry);
  saveRecords();
  renderLogTable();
  showToast(
    gecerli
      ? `Kayıt #${entry.KayitID} Geçerli (${entry.KosulKodu}, ${entry.Net_WPM} WPM)`
      : `Kayıt #${entry.KayitID} Geçersiz (${reason}) — Tekrarlayabilirsiniz`,
    3500
  );
}

function adjustError(delta) {
  if (state.awaitingComprehension) return;
  state.errorCount = Math.max(0, state.errorCount + delta);
  updateMetricsUI();
}

function unlockAndResetParticipantSession() {
  if (
    state.sessionLocked &&
    !confirm('Mevcut katılımcı oturumunun kilidini açıp 1. adıma dönmek istiyor musunuz?')
  ) {
    return;
  }
  state.sessionLocked = false;
  state.stepIndex = 0;
  state.expPlan = getExperimentSequence(state.participantId);
  resetParticipantPassagePool();
  applyCurrentStep();
  showToast('Oturum kilidi açıldı. Yeni katılımcı ayarları yapılabilir.');
}

function advanceExperimentStep() {
  if (state.flowMode !== 'experiment') return;
  if (state.stepIndex < state.expPlan.sequence.length - 1) {
    state.stepIndex += 1;
    applyCurrentStep();
  } else {
    const nextNum = state.expPlan.participantNumber + 1;
    const nextCode = `K${String(nextNum).padStart(2, '0')}`;
    state.participantId = nextCode;
    el.participantIdInput.value = nextCode;
    state.expPlan = getExperimentSequence(nextCode);
    state.stepIndex = 0;
    state.sessionLocked = false;
    resetParticipantPassagePool();
    applyCurrentStep();
    showToast(`4 koşul tamamlandı! Kilit açıldı. Sıradaki katılımcı: ${nextCode}`, 3500);
  }
}

// ---------------------------------------------------------------------------
// Export CSV / JSON
// ---------------------------------------------------------------------------
const CSV_HEADERS = [
  'KayitID',
  'ZamanDamgasi',
  'KatilimciID',
  'DeneySirasi',
  'ProtokolKilitli',
  'KosulKodu',
  'Kosul',
  'PRL_Yonu',
  'BuyutecZoom',
  'SkotomYaricap',
  'SkotomYaricap_px',
  'Kontrast',
  'MetinID',
  'KelimeSayisi',
  'Sure_sn',
  'Hata',
  'Ham_WPM',
  'Net_WPM',
  'Dogruluk_pct',
  'AnlamaDogru',
  'Takip',
  'TakipOrani_pct',
  'MaksKopma_ms',
  'OrtalamaGecikme_ms',
  'KalibrasyonHata_px',
  'KalibrasyonHata_pct',
  'HataSkotomOrani',
  'KalibrasyonGecerli',
  'Gecerli',
  'GecersizlikNedeni',
];

function exportCSV() {
  if (!state.records.length) {
    showToast('Dışa aktarılacak deney kaydı yok.');
    return;
  }
  const lines = [CSV_HEADERS.join(',')];
  for (const r of state.records) {
    lines.push(CSV_HEADERS.map((h) => csvEscape(r[h])).join(','));
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadFile(`skotom_deney_v2_${stamp}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8;');
}

function exportJSON() {
  if (!state.records.length) {
    showToast('Dışa aktarılacak deney kaydı yok.');
    return;
  }
  const payload = {
    meta: {
      uygulama: 'Göz Takipli Okuma Yardımı Araştırma Prototipi (v2)',
      disaAktarmaZamani: new Date().toISOString(),
      kayitSayisi: state.records.length,
      gecerliGazeKayitSayisi: state.records.filter((r) => r.Gecerli === true).length,
      mouseKayitSayisi: state.records.filter((r) => r.Takip === 'Mouse').length,
      gecikenInferenceMs: tracker.getLatencyStats(),
      sonKalibrasyon: tracker.getValidationStats(),
      gecerlilikEsikleri: {
        kalibrasyonOranLimiti: 0.65,
        minTakipOraniPct: MIN_TRACKING_UPTIME_PCT,
        maksKopmaMs: MAX_CONTINUOUS_LOSS_MS,
      },
    },
    kayitlar: state.records,
  };
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadFile(
    `skotom_deney_v2_${stamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}

function exportCalibCSV() {
  if (!state.calibLogs.length) {
    showToast('Dışa aktarılacak kalibrasyon testi yok.');
    return;
  }
  const headers = [
    'TestNo',
    'ZamanDamgasi',
    'Hata_px',
    'Hata_pct',
    'SkotomYaricap_px',
    'KabulSiniri_px',
    'HataSkotomOrani',
    'Gecti',
    'OrtalamaGecikme_ms',
    'Delegate',
    'EkranGenislik',
    'EkranYukseklik',
  ];
  const lines = [headers.join(',')];
  for (const c of state.calibLogs) {
    lines.push(headers.map((h) => csvEscape(c[h])).join(','));
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadFile(
    `kalibrasyon_testi_${stamp}.csv`,
    '\uFEFF' + lines.join('\r\n'),
    'text/csv;charset=utf-8;'
  );
}

function logCalibrationAttempt(stats) {
  const nextNo =
    state.calibLogs.length > 0
      ? Math.max(...state.calibLogs.map((c) => Number(c.TestNo) || 0)) + 1
      : 1;
  state.calibLogs.push({
    TestNo: nextNo,
    ZamanDamgasi: stats.timestamp || new Date().toISOString(),
    Hata_px: stats.errorPx,
    Hata_pct: stats.errorPct,
    SkotomYaricap_px: stats.scotomaRadiusPx,
    KabulSiniri_px: stats.maxAllowedPx,
    HataSkotomOrani: stats.errorToRadiusRatio,
    Gecti: stats.isValid,
    OrtalamaGecikme_ms:
      stats.meanLatencyMs !== null && stats.meanLatencyMs !== undefined
        ? stats.meanLatencyMs
        : '',
    Delegate: stats.delegate || '',
    EkranGenislik: window.innerWidth,
    EkranYukseklik: window.innerHeight,
  });
  saveCalibLogs();
  renderLogTable();
}

// ---------------------------------------------------------------------------
// Calibration & Validation Flow (coupled to scotoma radius)
// ---------------------------------------------------------------------------
async function startCalibrationFlow() {
  const useBeam = tracker.beamActive && tracker.mode === 'Beam';
  if (!useBeam && !tracker.isCameraReady()) {
    showToast('Önce Beam\'e bağlanın veya kamerayı başlatın.');
    return;
  }

  state.calibCancelled = false;
  el.calibOverlay.classList.remove('hidden');
  el.calibResultCard.classList.add('hidden');
  el.calibTarget.classList.remove('hidden', 'validation');
  el.calibFaceWarning.classList.add('hidden');
  el.calibCancelBtn.classList.remove('hidden');
  el.calibRing.style.transform = 'scale(1)';

  const scotomaRadiusPx = getCurrentScotomaRadiusPx();

  try {
    const callbacks = {
      scotomaRadiusPx,
      shouldCancel: () => state.calibCancelled,
      onPhaseChange: (phase, total) => {
        if (phase === 'calibration') {
          el.calibTarget.classList.remove('validation');
          el.calibPhaseTitle.textContent = `Kalibrasyon (0 / ${total})`;
          el.calibInstruction.textContent = 'Kırmızı noktaya başınızı sabit tutarak odaklanın';
        } else {
          el.calibTarget.classList.add('validation');
          el.calibPhaseTitle.textContent = `Doğrulama (0 / ${total})`;
          el.calibInstruction.textContent = 'Hata ölçülüyor — mavi noktaya odaklanın';
        }
      },
      onTargetMove: (x, y, idx, total, phase) => {
        el.calibTarget.style.left = `${x * 100}%`;
        el.calibTarget.style.top = `${y * 100}%`;
        el.calibRing.style.transform = 'scale(1)';
        el.calibPhaseTitle.textContent =
          phase === 'calibration'
            ? `Kalibrasyon ${idx} / ${total}`
            : `Doğrulama ${idx} / ${total}`;
      },
      onProgress: (ratio) => {
        const scale = 1 - Math.min(1, ratio) * 0.55;
        el.calibRing.style.transform = `scale(${scale.toFixed(3)})`;
      },
      onFaceWarning: (msg) => {
        if (msg) {
          el.calibFaceWarning.textContent = msg;
          el.calibFaceWarning.classList.remove('hidden');
        } else {
          el.calibFaceWarning.classList.add('hidden');
        }
      },
    };
    const stats = useBeam
      ? await tracker.runValidationOnly(callbacks)
      : await tracker.runCalibrationAndValidation(callbacks);

    updateTrackingBadges();

    if (!stats || state.calibCancelled) {
      el.calibOverlay.classList.add('hidden');
      return;
    }

    logCalibrationAttempt(stats);
    const passedTotal = state.calibLogs.filter((c) => c.Gecti === true).length;
    el.calibTarget.classList.add('hidden');
    el.calibCancelBtn.classList.add('hidden');
    el.calibErrPx.textContent = `${stats.errorPx} px`;
    el.calibErrRatio.textContent = `R × %${Math.round(stats.errorToRadiusRatio * 100)}`;
    el.calibSubMeta.textContent =
      `Skotom yarıçapı: ${stats.scotomaRadiusPx} px | Kabul sınırı (≤%65 R): ${stats.maxAllowedPx} px | Ekran köşegeni: %${stats.errorPct}`;
    el.calibProgressNote.textContent =
      `10× Test İlerlemesi: ${passedTotal} / ${state.calibLogs.length} geçti`;
    el.calibResultCard.classList.remove('hidden');

    if (!stats.isValid) {
      el.calibResultTitle.textContent = 'Uyarı: Hata Skotom Yarıçapına Göre Yüksek';
      el.calibResultNote.textContent =
        `Ölçülen hata (${stats.errorPx} px) izin verilen üst sınırı (${stats.maxAllowedPx} px) aşıyor. ` +
        'Bu kalibrasyonla alınan kayıtlar "Kalibrasyon_Yetersiz" olarak işaretlenir.';
      el.calibResultNote.className = 'calib-note warn';
      el.calibRetryBtn.classList.add('btn-primary');
      el.calibContinueBtn.classList.remove('btn-primary');
    } else {
      el.calibResultTitle.textContent = 'Doğrulama Başarılı';
      el.calibResultNote.textContent =
        'Göz takibi hatası skotom yarıçapının %65\'inin altında. Deney başlatılabilir.';
      el.calibResultNote.className = 'calib-note ok';
      el.calibRetryBtn.classList.remove('btn-primary');
      el.calibContinueBtn.classList.add('btn-primary');
    }
  } catch (err) {
    el.calibOverlay.classList.add('hidden');
    showToast(`Kalibrasyon hatası: ${err.message}`, 4200);
  }
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
function bindEvents() {
  el.participantIdInput.addEventListener('change', () => {
    if (state.sessionLocked) return;
    const val = el.participantIdInput.value.trim().toUpperCase() || 'K01';
    state.participantId = val;
    el.participantIdInput.value = val;
    state.expPlan = getExperimentSequence(val);
    state.stepIndex = 0;
    resetParticipantPassagePool();
    if (state.flowMode === 'experiment') {
      applyCurrentStep();
    }
    showToast(`Katılımcı ${val} — Sıra Satırı R${state.expPlan.squareRow}`);
  });

  el.flowExperimentBtn.addEventListener('click', () => {
    blurButton(el.flowExperimentBtn);
    state.flowMode = 'experiment';
    if (!state.sessionLocked) {
      state.stepIndex = 0;
      state.expPlan = getExperimentSequence(state.participantId);
    }
    applyCurrentStep();
  });

  el.flowFreeBtn.addEventListener('click', () => {
    blurButton(el.flowFreeBtn);
    if (state.sessionLocked) return;
    state.flowMode = 'free';
    if (!state.passage) state.passage = PRACTICE_PASSAGE;
    applyCurrentStep();
  });

  el.conditionBtns.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn || btn.disabled) return;
    blurButton(btn);
    state.mode = parseInt(btn.dataset.mode, 10);
    updateControlStates();
  });

  el.prlBtns.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-dir]');
    if (!btn || btn.disabled) return;
    blurButton(btn);
    state.prlDir = parseInt(btn.dataset.dir, 10);
    updateControlStates();
  });

  el.zoomSelect.addEventListener('change', () => {
    if (state.sessionLocked) return;
    state.zoom = parseFloat(el.zoomSelect.value);
    updateControlStates();
  });

  el.radiusSlider.addEventListener('input', () => {
    if (state.sessionLocked) return;
    state.radius = parseFloat(el.radiusSlider.value);
    el.radiusValue.textContent = `%${Math.round(state.radius * 100)}`;
    if (tracker.getValidationStats()) {
      tracker.reevaluateValidationForRadius(getCurrentScotomaRadiusPx());
      updateTrackingBadges();
    }
  });

  el.contrastToggle.addEventListener('change', () => {
    if (state.sessionLocked) return;
    state.contrastBoost = el.contrastToggle.checked;
  });

  el.passageSelect.addEventListener('change', () => {
    state.passage = getPassageById(el.passageSelect.value);
    if (renderer) renderer.setPassage(state.passage);
    resetTrialState();
  });

  el.beamToggleBtn.addEventListener('click', async () => {
    blurButton(el.beamToggleBtn);
    if (tracker.beamActive) {
      tracker.disconnectBeam();
      updateTrackingBadges();
      showToast('Beam bağlantısı kesildi.');
      return;
    }

    el.beamToggleBtn.disabled = true;
    el.beamToggleBtn.textContent = 'Bağlanıyor...';
    try {
      await tracker.connectBeam('http://127.0.0.1:8765/events');
      showToast('Beam bağlandı! Şimdi "4 Nokta Doğrula (Beam)" düğmesine basın.', 3500);
    } catch (err) {
      showToast(`Beam bağlanamadı: ${err.message}`, 4200);
    } finally {
      el.beamToggleBtn.disabled = false;
      updateTrackingBadges();
    }
  });

  el.cameraToggleBtn.addEventListener('click', async () => {
    blurButton(el.cameraToggleBtn);
    if (tracker.cameraActive) {
      tracker.stopCamera();
      updateTrackingBadges();
      showToast('Kamera kapatıldı. Geliştirici Fare Modu aktif.');
      return;
    }

    el.cameraToggleBtn.disabled = true;
    el.cameraToggleBtn.textContent = 'Başlatılıyor...';
    try {
      await tracker.startCamera(el.webcamVideo, (msg) => showToast(msg, 2000));
      showToast('Kamera hazır. Şimdi "9+4 Kalibrasyon" düğmesine basın.', 3500);
    } catch (err) {
      showToast(`Kamera açılamadı: ${err.message}`, 4200);
    } finally {
      el.cameraToggleBtn.disabled = false;
      updateTrackingBadges();
    }
  });

  el.mouseModeBtn.addEventListener('click', () => {
    blurButton(el.mouseModeBtn);
    if (tracker.mode === 'Mouse' && tracker.beamActive) {
      tracker.setMode('Beam');
      showToast('Beam Göz Takibi (Beam_Gaze) moduna geçildi.');
    } else if (tracker.mode === 'Mouse' && tracker.cameraActive && tracker.isCalibrated()) {
      tracker.setMode('Gaze');
      showToast('Göz Takibi (Gaze) moduna geçildi.');
    } else {
      tracker.setMode('Mouse');
      showToast('Geliştirici Fare Modu aktif (Kayıtlar geçersiz olarak işaretlenir).');
    }
    updateTrackingBadges();
  });

  el.calibrateBtn.addEventListener('click', () => {
    blurButton(el.calibrateBtn);
    startCalibrationFlow();
  });

  el.calibCancelBtn.addEventListener('click', () => {
    state.calibCancelled = true;
    el.calibOverlay.classList.add('hidden');
  });

  el.calibRetryBtn.addEventListener('click', () => {
    startCalibrationFlow();
  });

  el.calibContinueBtn.addEventListener('click', () => {
    el.calibOverlay.classList.add('hidden');
    updateTrackingBadges();
  });

  window.addEventListener('pointermove', (e) => {
    tracker.updateMouse(e.clientX, e.clientY);
  });

  el.startStopBtn.addEventListener('click', () => {
    blurButton(el.startStopBtn);
    toggleTrial();
  });

  el.resetTrialBtn.addEventListener('click', () => {
    blurButton(el.resetTrialBtn);
    resetTrialState(true);
  });

  el.unlockSessionBtn.addEventListener('click', () => {
    blurButton(el.unlockSessionBtn);
    unlockAndResetParticipantSession();
  });

  el.nextStepBtn.addEventListener('click', () => {
    blurButton(el.nextStepBtn);
    advanceExperimentStep();
  });

  el.errPlusBtn.addEventListener('click', () => {
    blurButton(el.errPlusBtn);
    adjustError(1);
  });

  el.errMinusBtn.addEventListener('click', () => {
    blurButton(el.errMinusBtn);
    adjustError(-1);
  });

  el.toggleLogBtn.addEventListener('click', () => {
    blurButton(el.toggleLogBtn);
    el.logDrawer.classList.toggle('hidden');
  });

  el.closeLogBtn.addEventListener('click', () => {
    el.logDrawer.classList.add('hidden');
  });

  el.logTableBody.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.del-row-btn');
    if (!delBtn) return;
    const id = Number(delBtn.dataset.id);
    state.records = state.records.filter((r) => Number(r.KayitID) !== id);
    saveRecords();
    renderLogTable();
  });

  el.tabTrialsBtn.addEventListener('click', () => {
    state.activeLogTab = 'trials';
    updateDrawerSummaryAndTabs();
  });

  el.tabCalibBtn.addEventListener('click', () => {
    state.activeLogTab = 'calib';
    updateDrawerSummaryAndTabs();
  });

  el.exportCalibCsvBtn.addEventListener('click', () => {
    blurButton(el.exportCalibCsvBtn);
    exportCalibCSV();
  });

  el.calibTableBody.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.del-row-btn');
    if (!delBtn) return;
    const no = Number(delBtn.dataset.calibId);
    state.calibLogs = state.calibLogs.filter((c) => Number(c.TestNo) !== no);
    saveCalibLogs();
    renderLogTable();
  });

  el.clearLogsBtn.addEventListener('click', () => {
    if (state.activeLogTab === 'trials') {
      if (!state.records.length) return;
      if (!confirm('Tüm kaydedilen deney sonuçlarını silmek istediğinize emin misiniz?')) return;
      state.records = [];
      saveRecords();
      renderLogTable();
      showToast('Tüm deney kayıtları silindi.');
    } else {
      if (!state.calibLogs.length) return;
      if (!confirm('Tüm kalibrasyon test kayıtlarını silmek istediğinize emin misiniz?')) return;
      state.calibLogs = [];
      saveCalibLogs();
      renderLogTable();
      showToast('Tüm kalibrasyon testleri silindi.');
    }
  });

  el.exportCsvBtn.addEventListener('click', () => {
    blurButton(el.exportCsvBtn);
    exportCSV();
  });

  el.exportJsonBtn.addEventListener('click', () => {
    blurButton(el.exportJsonBtn);
    exportJSON();
  });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    // Comprehension answer hotkeys (1, 2, 3)
    if (state.awaitingComprehension) {
      if (['1', '2', '3'].includes(e.key)) {
        e.preventDefault();
        const idx = parseInt(e.key, 10) - 1;
        const comp = state.passage && state.passage.comprehension;
        if (comp) {
          finalizeTrialAfterComprehension(idx === comp.correctIndex ? 1 : 0);
        }
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') {
        document.activeElement.blur();
      }
      toggleTrial();
      return;
    }

    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      adjustError(e.shiftKey ? -1 : 1);
      return;
    }

    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      resetTrialState(true);
      return;
    }

    if (state.flowMode === 'free' && ['0', '1', '2', '3'].includes(e.key)) {
      state.mode = parseInt(e.key, 10);
      updateControlStates();
    }
  });

  window.addEventListener('resize', () => {
    if (renderer) {
      renderer.resize();
      if (tracker.getValidationStats()) {
        tracker.reevaluateValidationForRadius(getCurrentScotomaRadiusPx());
        updateTrackingBadges();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// 60 FPS Render Loop
// ---------------------------------------------------------------------------
let frameCount = 0;
let fpsWindowStart = performance.now();

function tick(nowMs) {
  tracker.processFrame(nowMs);
  const frameStatus = tracker.getFrameStatus();

  if (tracker.cameraActive) {
    el.faceStatusDot.className = 'face-dot';
    if (frameStatus.faceDetected) {
      el.faceStatusDot.classList.add(frameStatus.isBlinking ? 'blink' : 'ok');
    }
  }

  // Live timer + real-time tracking continuity telemetry
  if (state.trialRunning) {
    state.elapsedSec = (nowMs - state.trialStartMs) / 1000;
    const t = state.telemetry;
    const dt = Math.max(0, nowMs - t.lastFrameMs);
    t.lastFrameMs = nowMs;
    t.totalFrames += 1;

    const frameValid =
      (frameStatus.trackingSource === 'Gaze' || frameStatus.trackingSource === 'Beam_Gaze') &&
      frameStatus.faceDetected &&
      !frameStatus.isBlinking;

    if (frameValid) {
      t.validFrames += 1;
      t.currentLossMs = 0;
    } else {
      t.currentLossMs += dt;
      t.totalLossMs += dt;
      if (t.currentLossMs > t.maxContinuousLossMs) {
        t.maxContinuousLossMs = t.currentLossMs;
      }
    }

    const words = state.passage ? countWords(state.passage.text) : 0;
    const { netWpm, accuracy } = computeMetrics(words, state.elapsedSec, state.errorCount);
    const up = getTrackingUptimePct();
    el.timerVal.textContent = `${state.elapsedSec.toFixed(2)} sn`;
    el.wpmVal.textContent = netWpm.toFixed(1);
    el.accVal.textContent = `${accuracy.toFixed(1)}%`;
    el.uptimeVal.textContent = `${up.toFixed(0)}%`;
    el.uptimeVal.style.color = up >= MIN_TRACKING_UPTIME_PCT ? '#6ee7b7' : '#fca5a5';
  }

  // WebGL render (mask text in Experiment Flow when trial is not actively running!)
  if (renderer) {
    renderer.resize();
    const gaze = tracker.getGazeForElement(el.glCanvas);
    const shouldMask = state.flowMode === 'experiment' && !state.trialRunning;
    renderer.render({
      gazeX: gaze.x,
      gazeY: gaze.y,
      mode: state.mode,
      radius: state.radius,
      prlDir: state.prlDir,
      contrast: state.contrastBoost ? 1.3 : 1.0,
      zoom: state.zoom,
      showGuide: true,
      masked: shouldMask,
    });
  }

  // FPS & measured inference latency counter
  frameCount += 1;
  if (nowMs - fpsWindowStart >= 500) {
    const fps = Math.round((frameCount * 1000) / (nowMs - fpsWindowStart));
    el.fpsBadge.textContent = `${fps} FPS`;
    const lat = tracker.getLatencyStats();
    el.latencyBadge.textContent =
      lat.meanMs !== null ? `Gecikme: ${lat.meanMs} ms` : 'Gecikme: --';
    frameCount = 0;
    fpsWindowStart = nowMs;
  }

  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------
function init() {
  state.records = loadRecords();
  state.calibLogs = loadCalibLogs();
  populatePassageSelect();

  try {
    renderer = new ScotomaRenderer(el.glCanvas);
  } catch (err) {
    showToast(`WebGL başlatılamadı: ${err.message}`, 6000);
    el.stageStatusPill.textContent = `WebGL Hatası: ${err.message}`;
  }

  applyCurrentStep();
  renderLogTable();
  bindEvents();
  requestAnimationFrame(tick);
}

init();
