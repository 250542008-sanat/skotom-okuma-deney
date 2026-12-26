/**
 * app.js (Faz 2 — Sabit Fiksasyonlu Eksantrik PRL Okuma Karşılaştırma Motoru)
 *
 * Kapatılan 3 tekrar-okuma açığı:
 *  1) Süre başlamadan önce ve bittikten sonra metin gizlenir (+ fiksasyon maskesi).
 *  2) Katılımcı başına görülen metin ID'leri kalıcı olarak localStorage'da tutulur
 *     (sayfa yenileme, alıştırmaya geçiş veya oturum sıfırlamayla silinmez).
 *  3) Alıştırma modu yalnızca P1/P2 metinlerini açar ve deney tablosuna asla yazmaz.
 */

import {
  PRACTICE_PASSAGES,
  CONDITIONS,
  countWords,
  getExperimentPlan,
} from './passages.js';
import { EccentricRenderer } from './renderer.js';

const RECORDS_KEY = 'eksantrik_prl_kayitlari_v1';
const SEEN_KEY = 'eksantrik_prl_seen_v1';
const CALIB_KEY = 'eksantrik_prl_ekran_kalib_v1';
const MIN_FIXATION_PCT = 60.0;
const CARD_WIDTH_CM = 8.56;

const el = {
  participantIdInput: document.getElementById('participantIdInput'),
  flowExperimentBtn: document.getElementById('flowExperimentBtn'),
  flowPracticeBtn: document.getElementById('flowPracticeBtn'),
  lockBadge: document.getElementById('lockBadge'),

  screenCalibBtn: document.getElementById('screenCalibBtn'),
  eccBadge: document.getElementById('eccBadge'),
  fpsBadge: document.getElementById('fpsBadge'),

  conditionBtns: document.getElementById('conditionBtns'),
  flowStepBadge: document.getElementById('flowStepBadge'),
  prlBtns: document.getElementById('prlBtns'),
  fixationToggle: document.getElementById('fixationToggle'),
  speedDownBtn: document.getElementById('speedDownBtn'),
  speedUpBtn: document.getElementById('speedUpBtn'),
  speedVal: document.getElementById('speedVal'),
  practiceSelectWrap: document.getElementById('practiceSelectWrap'),
  practiceSelect: document.getElementById('practiceSelect'),

  stagePassageLabel: document.getElementById('stagePassageLabel'),
  stageStatusPill: document.getElementById('stageStatusPill'),
  practiceBanner: document.getElementById('practiceBanner'),
  stageCanvas: document.getElementById('stageCanvas'),

  timerVal: document.getElementById('timerVal'),
  errorVal: document.getElementById('errorVal'),
  errPlusBtn: document.getElementById('errPlusBtn'),
  errMinusBtn: document.getElementById('errMinusBtn'),
  wpmVal: document.getElementById('wpmVal'),
  fixVal: document.getElementById('fixVal'),
  fixHitBtn: document.getElementById('fixHitBtn'),

  startStopBtn: document.getElementById('startStopBtn'),
  resetTrialBtn: document.getElementById('resetTrialBtn'),
  unlockSessionBtn: document.getElementById('unlockSessionBtn'),
  nextStepBtn: document.getElementById('nextStepBtn'),
  toggleLogBtn: document.getElementById('toggleLogBtn'),
  logCount: document.getElementById('logCount'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),

  logDrawer: document.getElementById('logDrawer'),
  logSummary: document.getElementById('logSummary'),
  logTableBody: document.getElementById('logTableBody'),
  clearSeenBtn: document.getElementById('clearSeenBtn'),
  clearLogsBtn: document.getElementById('clearLogsBtn'),
  closeLogBtn: document.getElementById('closeLogBtn'),

  compModal: document.getElementById('compModal'),
  compKicker: document.getElementById('compKicker'),
  compQuestion: document.getElementById('compQuestion'),
  compOptions: document.getElementById('compOptions'),

  screenCalibModal: document.getElementById('screenCalibModal'),
  cardBar: document.getElementById('cardBar'),
  pxPerCmSlider: document.getElementById('pxPerCmSlider'),
  pxPerCmVal: document.getElementById('pxPerCmVal'),
  viewDistInput: document.getElementById('viewDistInput'),
  calibComputedInfo: document.getElementById('calibComputedInfo'),
  screenCalibCancelBtn: document.getElementById('screenCalibCancelBtn'),
  screenCalibSaveBtn: document.getElementById('screenCalibSaveBtn'),

  toast: document.getElementById('toast'),
};

const state = {
  flowMode: 'experiment', // 'experiment' | 'practice'
  sessionLocked: false,
  participantId: 'K01',
  plan: getExperimentPlan('K01'),
  stepIndex: 0, // 0..6
  backupPool: [...getExperimentPlan('K01').backupPassages],

  conditionId: 'Normal',
  prlDir: 'Ust', // 'Ust' | 'Alt'
  fixationEnabled: true,
  streamWpm: 130,
  startStreamWpm: 130,

  pxPerCm: 42.0,
  viewingDistCm: 55.0,
  eccDeg: 5.0,

  passage: null,
  trialRunning: false,
  awaitingComprehension: false,
  compQueueIdx: 0,
  compCorrectCount: 0,
  trialFinished: false,
  stepCompletedValid: false,
  reusedPassage: false,
  trialStartMs: 0,
  elapsedSec: 0,
  errorCount: 0,
  lastCompScore: null,
  lastValidityText: '',

  records: [],
  seenMap: {}, // { participantId: [passageId, ...] }
};

let renderer = null;
let toastTimer = null;

// ---------------------------------------------------------------------------
// Storage & Helpers
// ---------------------------------------------------------------------------
function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    showToast('Uyarı: localStorage kaydı başarısız.');
  }
}

function showToast(msg, ms = 2800) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), ms);
}

function blurBtn(btn) {
  if (btn && typeof btn.blur === 'function') btn.blur();
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function hasParticipantSeen(pid, passageId) {
  const list = state.seenMap[pid];
  return Array.isArray(list) && list.includes(passageId);
}

function markParticipantSeen(pid, passageId) {
  if (!Array.isArray(state.seenMap[pid])) state.seenMap[pid] = [];
  if (!state.seenMap[pid].includes(passageId)) {
    state.seenMap[pid].push(passageId);
    saveJson(SEEN_KEY, state.seenMap);
  }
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
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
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

// ---------------------------------------------------------------------------
// Screen Calibration Modal
// ---------------------------------------------------------------------------
function updateScreenCalibPreview() {
  const pxPerCm = parseFloat(el.pxPerCmSlider.value) || 42;
  const distCm = parseFloat(el.viewDistInput.value) || 55;
  el.pxPerCmVal.textContent = pxPerCm.toFixed(1);
  el.cardBar.style.width = `${Math.round(pxPerCm * CARD_WIDTH_CM)}px`;

  const cmPerDeg = 2 * distCm * Math.tan((0.5 * Math.PI) / 180);
  const pxPerDeg = cmPerDeg * pxPerCm;
  const eccPx = Math.round(state.eccDeg * pxPerDeg);
  el.calibComputedInfo.textContent = `5° eksantrik kayma ≈ ${eccPx} px (${pxPerDeg.toFixed(1)} px/derece)`;
}

function openScreenCalibModal() {
  if (state.flowMode === 'experiment' && state.sessionLocked) return;
  el.pxPerCmSlider.value = String(state.pxPerCm);
  el.viewDistInput.value = String(state.viewingDistCm);
  updateScreenCalibPreview();
  el.screenCalibModal.classList.remove('hidden');
}

function saveScreenCalib() {
  state.pxPerCm = clamp(parseFloat(el.pxPerCmSlider.value) || 42, 20, 90);
  state.viewingDistCm = clamp(parseFloat(el.viewDistInput.value) || 55, 30, 100);
  saveJson(CALIB_KEY, {
    pxPerCm: state.pxPerCm,
    viewingDistCm: state.viewingDistCm,
    eccDeg: state.eccDeg,
  });
  if (renderer) {
    renderer.setCalibration(state.pxPerCm, state.viewingDistCm, state.eccDeg);
  }
  el.screenCalibModal.classList.add('hidden');
  updateControlStates();
  showToast(`Ekran kalibrasyonu kaydedildi (5° = ${renderer.getEccentricityPx()} px)`);
}

// ---------------------------------------------------------------------------
// Passage & Step Setup
// ---------------------------------------------------------------------------
function populatePracticeSelect() {
  el.practiceSelect.innerHTML = '';
  for (const p of PRACTICE_PASSAGES) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.id} (${countWords(p.text)} k.) — ${p.title}`;
    el.practiceSelect.appendChild(opt);
  }
}

function trySwapToBackupPassage() {
  if (state.flowMode !== 'experiment') return false;
  while (state.backupPool.length > 0) {
    const candidate = state.backupPool.shift();
    if (!hasParticipantSeen(state.participantId, candidate.id)) {
      state.passage = candidate;
      state.reusedPassage = false;
      if (renderer) renderer.setPassage(candidate);
      showToast(`Yedek metin yüklendi: ${candidate.id} (${candidate.title})`, 3200);
      return true;
    }
  }
  state.reusedPassage = true;
  showToast('Yedek metin kalmadı — aynı metin tekrarı (Geçersiz sayılır)', 3600);
  return false;
}

function applyCurrentStep() {
  state.reusedPassage = false;
  state.stepCompletedValid = false;

  if (state.flowMode === 'experiment') {
    const step = state.plan.steps[state.stepIndex];
    state.conditionId = step.condition.id;
    state.passage = step.passage;
    if (hasParticipantSeen(state.participantId, state.passage.id)) {
      // Auto-warn if user previously saw this passage (persists across reload!)
      state.reusedPassage = true;
    }
    el.flowStepBadge.textContent = `Adım ${step.step}/7 (P${state.plan.permRow})`;
    el.flowStepBadge.classList.remove('hidden');
    el.practiceSelectWrap.classList.add('hidden');
    el.practiceBanner.classList.add('hidden');
  } else {
    el.flowStepBadge.classList.add('hidden');
    el.practiceSelectWrap.classList.remove('hidden');
    el.practiceBanner.classList.remove('hidden');
    if (!state.passage || !PRACTICE_PASSAGES.some((p) => p.id === state.passage.id)) {
      state.passage = PRACTICE_PASSAGES[0];
    }
    el.practiceSelect.value = state.passage.id;
  }

  if (renderer && state.passage) {
    renderer.setPassage(state.passage);
  }
  resetTrialState(false);
  updateControlStates();
}

function updateControlStates() {
  const isExp = state.flowMode === 'experiment';
  const locked = isExp && state.sessionLocked;

  el.flowExperimentBtn.classList.toggle('active', isExp);
  el.flowPracticeBtn.classList.toggle('active', !isExp);
  el.flowPracticeBtn.disabled = locked;
  el.lockBadge.classList.toggle('hidden', !locked);
  el.unlockSessionBtn.classList.toggle('hidden', !locked);
  el.screenCalibBtn.disabled = locked;
  el.participantIdInput.disabled = locked;
  el.fixationToggle.disabled = locked;

  for (const btn of el.conditionBtns.querySelectorAll('.pill-btn')) {
    btn.classList.toggle('active', btn.dataset.cond === state.conditionId);
    btn.disabled = isExp;
  }
  for (const btn of el.prlBtns.querySelectorAll('.pill-btn')) {
    btn.classList.toggle('active', btn.dataset.dir === state.prlDir);
    btn.disabled = locked;
  }

  el.speedVal.textContent = `${state.streamWpm} WPM`;
  if (renderer) {
    el.eccBadge.textContent = `5° = ${renderer.getEccentricityPx()} px`;
  }

  if (isExp) {
    const isLast = state.stepIndex >= state.plan.steps.length - 1;
    el.nextStepBtn.classList.remove('hidden');
    el.nextStepBtn.disabled = !state.trialFinished;
    el.nextStepBtn.textContent = isLast ? 'Yeni Katılımcı →' : 'Sonraki Adım →';
  } else {
    el.nextStepBtn.classList.add('hidden');
  }
  updateMetricsUI();
}

function updateMetricsUI() {
  const words = state.passage ? countWords(state.passage.text) : 0;
  const { netWpm } = computeMetrics(words, state.elapsedSec, state.errorCount);

  el.timerVal.textContent = `${state.elapsedSec.toFixed(2)} sn`;
  el.errorVal.textContent = String(state.errorCount);
  el.wpmVal.textContent = state.elapsedSec > 0 ? netWpm.toFixed(1) : '0.0';

  if (renderer && state.conditionId !== 'Normal' && state.fixationEnabled) {
    const f = renderer.getFixationStats();
    el.fixVal.textContent = f.targets > 0 ? `${f.hits}/${f.targets} (%${Math.round(f.pct)})` : '0/0';
    el.fixVal.style.color =
      f.targets >= 3 && f.pct < MIN_FIXATION_PCT ? '#fca5a5' : f.targets > 0 ? '#6ee7b7' : '';
  } else {
    el.fixVal.textContent = '--';
    el.fixVal.style.color = '';
  }

  if (state.awaitingComprehension) {
    el.startStopBtn.disabled = true;
    el.stageStatusPill.textContent = 'Anlama sorularını yanıtlayın...';
    el.stageStatusPill.classList.remove('running');
    el.stagePassageLabel.textContent = 'Metin gizli';
  } else if (state.trialRunning) {
    el.startStopBtn.disabled = false;
    el.startStopBtn.textContent = 'Bitir & Soruları Aç (Boşluk)';
    el.startStopBtn.classList.add('btn-recording');
    el.stageStatusPill.textContent =
      state.conditionId === 'Normal'
        ? 'Ölçüm sürüyor — Bitince Boşluk'
        : 'Merkezdeki + işaretine bakın! Nokta çıkınca F | Bitince Boşluk';
    el.stageStatusPill.classList.add('running');
    el.stagePassageLabel.textContent = `${state.passage.id} — ${state.passage.title}`;
  } else if (state.trialFinished) {
    const lockStep = state.flowMode === 'experiment' && state.stepCompletedValid;
    el.startStopBtn.disabled = lockStep;
    el.startStopBtn.textContent = lockStep
      ? "Adım Tamamlandı — Sonraki Adım'a geçin"
      : 'Yedek Metinle Tekrar Ölç (Boşluk)';
    el.startStopBtn.classList.remove('btn-recording');
    const qTotal = state.passage?.questions?.length || 0;
    const prefix = state.flowMode === 'experiment' ? state.lastValidityText : 'Alıştırma (Kaydedilmedi)';
    el.stageStatusPill.textContent = `${prefix} — Net ${netWpm.toFixed(1)} WPM | Anlama: ${state.lastCompScore}/${qTotal}`;
    el.stageStatusPill.classList.remove('running');
    el.stagePassageLabel.textContent =
      state.flowMode === 'experiment'
        ? 'Metin gizli'
        : `${state.passage.id} — ${state.passage.title}`;
  } else {
    el.startStopBtn.disabled = false;
    el.startStopBtn.textContent =
      state.flowMode === 'experiment' && !state.sessionLocked
        ? 'Oturumu Kilitle & Başlat (Boşluk)'
        : 'Başlat (Boşluk)';
    el.startStopBtn.classList.remove('btn-recording');
    el.stageStatusPill.innerHTML =
      state.flowMode === 'experiment'
        ? state.reusedPassage
          ? '⚠ Bu metin daha önce görüldü — Başlatmadan önce <strong>Tekrarla (R)</strong> ile yedek metne geçin'
          : 'Metin gizli (Ön-okuma engelli) — Başlatmak için <strong>Boşluk</strong>'
        : 'Alıştırma modu (kaydedilmez) — Başlatmak için <strong>Boşluk</strong>';
    el.stageStatusPill.classList.remove('running');
    el.stagePassageLabel.textContent =
      state.flowMode === 'experiment'
        ? 'Metin gizli'
        : `${state.passage.id} — ${state.passage.title}`;
  }
}

function resetTrialState(isManualRetry = false) {
  if (isManualRetry && state.flowMode === 'experiment') {
    if (state.stepCompletedValid) {
      showToast("Bu adım geçerli tamamlandı — tekrar okunamaz. Sonraki Adım'a geçin.");
      return;
    }
    if (state.trialRunning || state.trialFinished || state.reusedPassage) {
      trySwapToBackupPassage();
    }
  }

  state.trialRunning = false;
  state.awaitingComprehension = false;
  state.trialFinished = false;
  state.elapsedSec = 0;
  state.errorCount = 0;
  state.compQueueIdx = 0;
  state.compCorrectCount = 0;
  state.lastCompScore = null;
  state.lastValidityText = '';
  el.compModal.classList.add('hidden');
  if (renderer) {
    renderer.stopFixation();
    renderer.resetStream(performance.now(), state.streamWpm);
  }
  updateMetricsUI();
  if (state.flowMode === 'experiment' && !state.stepCompletedValid) {
    el.nextStepBtn.disabled = true;
  }
}

function renderLogTable() {
  el.logCount.textContent = String(state.records.length);
  const validN = state.records.filter((r) => r.Gecerli === true).length;
  el.logSummary.textContent = `${state.records.length} kayıt (Geçerli: ${validN}, Geçersiz: ${state.records.length - validN})`;

  el.logTableBody.innerHTML = '';
  for (const r of [...state.records].reverse()) {
    const tr = document.createElement('tr');
    const fixTxt =
      r.FiksasyonAktif && r.FiksasyonHedef > 0
        ? `${r.FiksasyonYakalanan}/${r.FiksasyonHedef} (%${Math.round(r.FiksasyonOrani_pct)})`
        : '--';
    const validBadge = r.Gecerli
      ? '<span class="badge badge-ok">Geçerli</span>'
      : `<span class="badge badge-warn">Geçersiz: ${r.GecersizlikNedeni}</span>`;

    tr.innerHTML = `
      <td>${r.KayitID}</td>
      <td>${r.KatilimciID}</td>
      <td>${r.DeneySirasi}</td>
      <td>${r.BlokNo}</td>
      <td>${r.KosulKodu}</td>
      <td>${r.PRL_Yonu}</td>
      <td>${r.MetinID}</td>
      <td>${Number(r.Sure_sn).toFixed(2)}</td>
      <td>${r.Hata}</td>
      <td><strong>${Number(r.Net_WPM).toFixed(1)}</strong></td>
      <td>${r.AnlamaDogru}/${r.AnlamaSoruSayisi}</td>
      <td>${r.Baslangic_WPM !== '' ? `${r.Baslangic_WPM}→${r.Bitis_WPM}` : '--'}</td>
      <td>${fixTxt}</td>
      <td>${validBadge}</td>
      <td><button class="del-row-btn" data-id="${r.KayitID}" type="button">Sil</button></td>
    `;
    el.logTableBody.appendChild(tr);
  }
}

// ---------------------------------------------------------------------------
// Trial Execution & Sequential Comprehension Questions
// ---------------------------------------------------------------------------
function startTrial() {
  if (!el.screenCalibModal.classList.contains('hidden')) return;
  if (state.flowMode === 'experiment' && state.stepCompletedValid) {
    showToast("Bu adım geçerli tamamlandı. Sonraki Adım'a geçin.");
    return;
  }
  if (state.flowMode === 'experiment' && state.trialFinished && !state.stepCompletedValid) {
    trySwapToBackupPassage();
    state.trialFinished = false;
  }
  if (state.flowMode === 'experiment' && !state.sessionLocked) {
    state.sessionLocked = true;
    updateControlStates();
    showToast('Protokol ayarları 7 adım boyunca kilitlendi.');
  }

  // Persistent anti-reread tracking across reload/reset/practice
  if (state.flowMode === 'experiment' && state.passage) {
    if (hasParticipantSeen(state.participantId, state.passage.id)) {
      state.reusedPassage = true;
    } else {
      markParticipantSeen(state.participantId, state.passage.id);
    }
  }

  const nowMs = performance.now();
  state.trialRunning = true;
  state.trialFinished = false;
  state.elapsedSec = 0;
  state.errorCount = 0;
  state.trialStartMs = nowMs;
  state.startStreamWpm = state.streamWpm;

  if (renderer) {
    renderer.resetStream(nowMs, state.streamWpm);
    renderer.resetFixation(nowMs, state.conditionId !== 'Normal' && state.fixationEnabled);
  }
  if (state.flowMode === 'experiment') {
    el.nextStepBtn.disabled = true;
  }
  updateMetricsUI();
}

function finishTrial() {
  if (!state.trialRunning) return;
  state.trialRunning = false;
  state.elapsedSec = (performance.now() - state.trialStartMs) / 1000;
  if (renderer) renderer.stopFixation();

  state.awaitingComprehension = true;
  state.compQueueIdx = 0;
  state.compCorrectCount = 0;
  updateMetricsUI();
  renderCurrentQuestion();
}

function renderCurrentQuestion() {
  const qs = state.passage?.questions || [];
  if (state.compQueueIdx >= qs.length) {
    finalizeAfterComprehension();
    return;
  }
  const q = qs[state.compQueueIdx];
  el.compKicker.textContent =
    state.flowMode === 'experiment'
      ? `Adım ${state.stepIndex + 1}/7 (${state.passage.id}) — Soru ${state.compQueueIdx + 1} / ${qs.length}`
      : `Alıştırma (${state.passage.id}) — Soru ${state.compQueueIdx + 1} / ${qs.length}`;
  el.compQuestion.textContent = q.question;
  el.compOptions.innerHTML = '';

  q.options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'comp-opt-btn';
    btn.innerHTML = `<span class="comp-key">${idx + 1}</span><span>${optText}</span>`;
    btn.addEventListener('click', () => answerQuestion(idx));
    el.compOptions.appendChild(btn);
  });
  el.compModal.classList.remove('hidden');
}

function answerQuestion(choiceIdx) {
  const qs = state.passage?.questions || [];
  const q = qs[state.compQueueIdx];
  if (!q || choiceIdx < 0 || choiceIdx >= q.options.length) return;
  if (choiceIdx === q.correctIndex) state.compCorrectCount += 1;
  state.compQueueIdx += 1;
  renderCurrentQuestion();
}

function finalizeAfterComprehension() {
  el.compModal.classList.add('hidden');
  state.awaitingComprehension = false;
  state.trialFinished = true;
  const qTotal = state.passage?.questions?.length || 0;
  state.lastCompScore = state.compCorrectCount;

  if (state.flowMode === 'experiment') {
    const entry = recordCompletedTrial(state.compCorrectCount, qTotal);
    // Auto-set fair starting speed for RSVP & Kayan Şerit from Step 1 Normal baseline
    if (state.stepIndex === 0 && entry.KosulKodu === 'Normal' && entry.Net_WPM > 30) {
      state.streamWpm = clamp(Math.round((entry.Net_WPM * 0.65) / 5) * 5, 90, 160);
      showToast(`Başlangıç akış hızı ${state.streamWpm} WPM olarak ayarlandı (Normal×0.65)`, 3400);
    }
    el.nextStepBtn.disabled = false;
  } else {
    showToast(`Alıştırma tamamlandı — Anlama: ${state.compCorrectCount}/${qTotal} (Kaydedilmedi)`, 3000);
  }
  updateControlStates();
}

function recordCompletedTrial(compCorrect, qTotal) {
  const words = countWords(state.passage.text);
  const { rawWpm, netWpm, accuracy } = computeMetrics(words, state.elapsedSec, state.errorCount);
  const fix = renderer
    ? renderer.getFixationStats()
    : { targets: 0, hits: 0, falseAlarms: 0, pct: null };
  const isEcc = state.conditionId !== 'Normal';
  const fixActive = isEcc && state.fixationEnabled;

  let gecerli = true;
  let reason = '';
  if (state.reusedPassage) {
    gecerli = false;
    reason = 'Ayni_Metin_Tekrari';
  } else if (fixActive && fix.targets >= 3 && fix.pct !== null && fix.pct < MIN_FIXATION_PCT) {
    gecerli = false;
    reason = 'Fiksasyon_Yetersiz';
  }

  state.stepCompletedValid = gecerli;
  state.lastValidityText = gecerli ? 'Kaydedildi (Geçerli)' : `Kaydedildi (Geçersiz: ${reason})`;

  const nextId =
    state.records.length > 0
      ? Math.max(...state.records.map((r) => Number(r.KayitID) || 0)) + 1
      : 1;
  const stepObj = state.plan.steps[state.stepIndex];

  const entry = {
    KayitID: nextId,
    ZamanDamgasi: new Date().toISOString(),
    KatilimciID: state.participantId,
    DeneySirasi: stepObj.step,
    BlokNo: stepObj.block,
    ProtokolKilitli: state.sessionLocked,
    KosulKodu: state.conditionId,
    PRL_Yonu: isEcc ? state.prlDir : 'Merkez',
    Eksantriklik_deg: isEcc ? state.eccDeg : 0,
    Eksantriklik_px: isEcc && renderer ? renderer.getEccentricityPx() : 0,
    MetinID: state.passage.id,
    KelimeSayisi: words,
    Sure_sn: Number(state.elapsedSec.toFixed(3)),
    Hata: state.errorCount,
    Ham_WPM: Number(rawWpm.toFixed(2)),
    Net_WPM: Number(netWpm.toFixed(2)),
    Dogruluk_pct: Number(accuracy.toFixed(2)),
    AnlamaDogru: compCorrect,
    AnlamaSoruSayisi: qTotal,
    Anlama_pct: qTotal > 0 ? Number(((compCorrect / qTotal) * 100).toFixed(1)) : 0,
    Baslangic_WPM:
      state.conditionId === 'RSVP' || state.conditionId === 'Kayan_Serit'
        ? state.startStreamWpm
        : '',
    Bitis_WPM:
      state.conditionId === 'RSVP' || state.conditionId === 'Kayan_Serit'
        ? state.streamWpm
        : '',
    FiksasyonAktif: fixActive,
    FiksasyonHedef: fixActive ? fix.targets : 0,
    FiksasyonYakalanan: fixActive ? fix.hits : 0,
    FiksasyonYanlis: fixActive ? fix.falseAlarms : 0,
    FiksasyonOrani_pct: fixActive && fix.pct !== null ? Number(fix.pct.toFixed(1)) : '',
    Gecerli: gecerli,
    GecersizlikNedeni: reason,
  };

  state.records.push(entry);
  saveJson(RECORDS_KEY, state.records);
  renderLogTable();
  return entry;
}

function advanceStep() {
  if (state.flowMode !== 'experiment') return;
  if (state.stepIndex < state.plan.steps.length - 1) {
    state.stepIndex += 1;
    applyCurrentStep();
  } else {
    const nextNum = state.plan.participantNumber + 1;
    const nextCode = `K${String(nextNum).padStart(2, '0')}`;
    state.participantId = nextCode;
    el.participantIdInput.value = nextCode;
    state.plan = getExperimentPlan(nextCode);
    state.backupPool = [...state.plan.backupPassages];
    state.stepIndex = 0;
    state.sessionLocked = false;
    applyCurrentStep();
    showToast(`7 adım tamamlandı! Sıradaki katılımcı: ${nextCode}`, 3400);
  }
}

function adjustSpeed(delta) {
  state.streamWpm = clamp(state.streamWpm + delta, 50, 320);
  el.speedVal.textContent = `${state.streamWpm} WPM`;
}

// ---------------------------------------------------------------------------
// Export CSV / JSON
// ---------------------------------------------------------------------------
const CSV_HEADERS = [
  'KayitID',
  'ZamanDamgasi',
  'KatilimciID',
  'DeneySirasi',
  'BlokNo',
  'ProtokolKilitli',
  'KosulKodu',
  'PRL_Yonu',
  'Eksantriklik_deg',
  'Eksantriklik_px',
  'MetinID',
  'KelimeSayisi',
  'Sure_sn',
  'Hata',
  'Ham_WPM',
  'Net_WPM',
  'Dogruluk_pct',
  'AnlamaDogru',
  'AnlamaSoruSayisi',
  'Anlama_pct',
  'Baslangic_WPM',
  'Bitis_WPM',
  'FiksasyonAktif',
  'FiksasyonHedef',
  'FiksasyonYakalanan',
  'FiksasyonYanlis',
  'FiksasyonOrani_pct',
  'Gecerli',
  'GecersizlikNedeni',
];

function exportCSV() {
  if (!state.records.length) {
    showToast('Dışa aktarılacak kayıt yok.');
    return;
  }
  const lines = [CSV_HEADERS.join(',')];
  for (const r of state.records) {
    lines.push(CSV_HEADERS.map((h) => csvEscape(r[h])).join(','));
  }
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadFile(
    `eksantrik_prl_deney_${stamp}.csv`,
    '\uFEFF' + lines.join('\r\n'),
    'text/csv;charset=utf-8;'
  );
}

function exportJSON() {
  if (!state.records.length) {
    showToast('Dışa aktarılacak kayıt yok.');
    return;
  }
  const payload = {
    meta: {
      uygulama: 'Eksantrik PRL Okuma Karşılaştırma Platformu (Faz 2)',
      disaAktarmaZamani: new Date().toISOString(),
      ekranKalibrasyonu: {
        pxPerCm: state.pxPerCm,
        viewingDistCm: state.viewingDistCm,
        eccDeg: state.eccDeg,
        eccPx: renderer ? renderer.getEccentricityPx() : null,
      },
      kayitSayisi: state.records.length,
      gecerliSayisi: state.records.filter((r) => r.Gecerli === true).length,
    },
    kayitlar: state.records,
  };
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  downloadFile(
    `eksantrik_prl_deney_${stamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
function bindEvents() {
  el.participantIdInput.addEventListener('change', () => {
    if (state.sessionLocked) return;
    const val = el.participantIdInput.value.trim().toUpperCase() || 'K01';
    state.participantId = val;
    el.participantIdInput.value = val;
    state.plan = getExperimentPlan(val);
    state.backupPool = [...state.plan.backupPassages];
    state.stepIndex = 0;
    if (state.flowMode === 'experiment') applyCurrentStep();
    showToast(`Katılımcı ${val} — Permütasyon P${state.plan.permRow}`);
  });

  el.flowExperimentBtn.addEventListener('click', () => {
    blurBtn(el.flowExperimentBtn);
    state.flowMode = 'experiment';
    applyCurrentStep();
  });

  el.flowPracticeBtn.addEventListener('click', () => {
    blurBtn(el.flowPracticeBtn);
    if (state.sessionLocked) return;
    state.flowMode = 'practice';
    applyCurrentStep();
  });

  el.conditionBtns.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cond]');
    if (!btn || btn.disabled) return;
    blurBtn(btn);
    state.conditionId = btn.dataset.cond;
    updateControlStates();
    resetTrialState(false);
  });

  el.prlBtns.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-dir]');
    if (!btn || btn.disabled) return;
    blurBtn(btn);
    state.prlDir = btn.dataset.dir;
    updateControlStates();
  });

  el.fixationToggle.addEventListener('change', () => {
    if (state.sessionLocked) return;
    state.fixationEnabled = el.fixationToggle.checked;
    updateMetricsUI();
  });

  el.speedDownBtn.addEventListener('click', () => {
    blurBtn(el.speedDownBtn);
    adjustSpeed(-15);
  });

  el.speedUpBtn.addEventListener('click', () => {
    blurBtn(el.speedUpBtn);
    adjustSpeed(15);
  });

  el.practiceSelect.addEventListener('change', () => {
    const found = PRACTICE_PASSAGES.find((p) => p.id === el.practiceSelect.value);
    if (found) {
      state.passage = found;
      if (renderer) renderer.setPassage(found);
      resetTrialState(false);
    }
  });

  el.screenCalibBtn.addEventListener('click', () => {
    blurBtn(el.screenCalibBtn);
    openScreenCalibModal();
  });
  el.pxPerCmSlider.addEventListener('input', updateScreenCalibPreview);
  el.viewDistInput.addEventListener('input', updateScreenCalibPreview);
  el.screenCalibCancelBtn.addEventListener('click', () => el.screenCalibModal.classList.add('hidden'));
  el.screenCalibSaveBtn.addEventListener('click', saveScreenCalib);

  el.startStopBtn.addEventListener('click', () => {
    blurBtn(el.startStopBtn);
    if (state.trialRunning) finishTrial();
    else startTrial();
  });

  el.resetTrialBtn.addEventListener('click', () => {
    blurBtn(el.resetTrialBtn);
    resetTrialState(true);
  });

  el.unlockSessionBtn.addEventListener('click', () => {
    blurBtn(el.unlockSessionBtn);
    if (!confirm('Oturum kilidini açıp 1. adıma dönmek istiyor musunuz? (Görülen metin hafızası korunur!)')) return;
    state.sessionLocked = false;
    state.stepIndex = 0;
    state.plan = getExperimentPlan(state.participantId);
    state.backupPool = [...state.plan.backupPassages];
    applyCurrentStep();
  });

  el.nextStepBtn.addEventListener('click', () => {
    blurBtn(el.nextStepBtn);
    advanceStep();
  });

  el.errPlusBtn.addEventListener('click', () => {
    blurBtn(el.errPlusBtn);
    state.errorCount += 1;
    updateMetricsUI();
  });

  el.errMinusBtn.addEventListener('click', () => {
    blurBtn(el.errMinusBtn);
    state.errorCount = Math.max(0, state.errorCount - 1);
    updateMetricsUI();
  });

  el.fixHitBtn.addEventListener('click', () => {
    blurBtn(el.fixHitBtn);
    if (renderer) renderer.registerFixationKeyPress();
    updateMetricsUI();
  });

  el.toggleLogBtn.addEventListener('click', () => {
    blurBtn(el.toggleLogBtn);
    el.logDrawer.classList.toggle('hidden');
  });
  el.closeLogBtn.addEventListener('click', () => el.logDrawer.classList.add('hidden'));

  el.logTableBody.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.del-row-btn');
    if (!delBtn) return;
    const id = Number(delBtn.dataset.id);
    state.records = state.records.filter((r) => Number(r.KayitID) !== id);
    saveJson(RECORDS_KEY, state.records);
    renderLogTable();
  });

  el.clearSeenBtn.addEventListener('click', () => {
    if (!confirm('Tüm katılımcıların görülen-metin hafızası temizlensin mi?')) return;
    state.seenMap = {};
    saveJson(SEEN_KEY, state.seenMap);
    state.backupPool = [...state.plan.backupPassages];
    state.reusedPassage = false;
    updateMetricsUI();
    showToast('Görülen metin hafızası sıfırlandı.');
  });

  el.clearLogsBtn.addEventListener('click', () => {
    if (!state.records.length) return;
    if (!confirm('Tüm deney kayıtlarını silmek istediğinize emin misiniz?')) return;
    state.records = [];
    saveJson(RECORDS_KEY, state.records);
    renderLogTable();
  });

  el.exportCsvBtn.addEventListener('click', () => {
    blurBtn(el.exportCsvBtn);
    exportCSV();
  });
  el.exportJsonBtn.addEventListener('click', () => {
    blurBtn(el.exportJsonBtn);
    exportJSON();
  });

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (state.awaitingComprehension) {
      if (['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        answerQuestion(parseInt(e.key, 10) - 1);
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') {
        document.activeElement.blur();
      }
      if (state.trialRunning) finishTrial();
      else startTrial();
      return;
    }

    if (e.key === 'f' || e.key === 'F') {
      if (state.trialRunning && renderer) {
        e.preventDefault();
        renderer.registerFixationKeyPress();
        updateMetricsUI();
      }
      return;
    }

    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      state.errorCount = Math.max(0, state.errorCount + (e.shiftKey ? -1 : 1));
      updateMetricsUI();
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      adjustSpeed(15);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      adjustSpeed(-15);
      return;
    }

    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      resetTrialState(true);
    }
  });

  window.addEventListener('resize', () => {
    if (renderer) {
      renderer.resize();
      updateControlStates();
    }
  });
}

// ---------------------------------------------------------------------------
// 60 FPS Render Loop
// ---------------------------------------------------------------------------
let frameCount = 0;
let fpsStart = performance.now();

function tick(nowMs) {
  if (state.trialRunning) {
    state.elapsedSec = (nowMs - state.trialStartMs) / 1000;
    const words = state.passage ? countWords(state.passage.text) : 0;
    const { netWpm } = computeMetrics(words, state.elapsedSec, state.errorCount);
    el.timerVal.textContent = `${state.elapsedSec.toFixed(2)} sn`;
    el.wpmVal.textContent = netWpm.toFixed(1);
    if (renderer && state.conditionId !== 'Normal' && state.fixationEnabled) {
      const f = renderer.getFixationStats();
      el.fixVal.textContent = f.targets > 0 ? `${f.hits}/${f.targets} (%${Math.round(f.pct)})` : '0/0';
    }
  }

  if (renderer) {
    const shouldMask = state.flowMode === 'experiment' && !state.trialRunning;
    renderer.render({
      nowMs,
      conditionId: state.conditionId,
      prlDir: state.prlDir,
      targetWpm: state.streamWpm,
      running: state.trialRunning,
      masked: shouldMask,
      onStreamComplete: () => {
        if (state.trialRunning) finishTrial();
      },
    });
  }

  frameCount += 1;
  if (nowMs - fpsStart >= 500) {
    el.fpsBadge.textContent = `${Math.round((frameCount * 1000) / (nowMs - fpsStart))} FPS`;
    frameCount = 0;
    fpsStart = nowMs;
  }
  requestAnimationFrame(tick);
}

function init() {
  state.records = loadJson(RECORDS_KEY, []);
  state.seenMap = loadJson(SEEN_KEY, {});
  const savedCalib = loadJson(CALIB_KEY, null);
  if (savedCalib && savedCalib.pxPerCm && savedCalib.viewingDistCm) {
    state.pxPerCm = savedCalib.pxPerCm;
    state.viewingDistCm = savedCalib.viewingDistCm;
    state.eccDeg = savedCalib.eccDeg || 5.0;
  }

  populatePracticeSelect();
  renderer = new EccentricRenderer(el.stageCanvas);
  renderer.setCalibration(state.pxPerCm, state.viewingDistCm, state.eccDeg);
  applyCurrentStep();
  renderLogTable();
  bindEvents();
  requestAnimationFrame(tick);
}

init();
