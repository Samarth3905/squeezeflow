/**
 * SqueezeFlow — Main Application Controller
 * Orchestrates drag-and-drop compression queue, ZIP export, before/after comparison,
 * theme switching, cookie consent, and AdSense monetization setup.
 */
import {
  loadAdConfig,
  saveAdConfig,
  DEFAULT_AD_CONFIG,
  loadConsent,
  saveConsent,
  loadTheme,
  saveTheme,
  formatBytes
} from './config.js?v=3';
import {
  renderAllAdSlots,
  buildIntegrationSnippet,
  buildAdsTxtLine
} from './ads.js?v=3';
import { compressImage, generateSampleImage } from './compressors/image.js?v=3';
import { compressPdf, generateSamplePdf } from './compressors/pdf.js?v=3';
import { compressVideo, generateSampleVideo, detectBestVideoFormat } from './compressors/video.js?v=3';

const TAB_COPY = {
  all: {
    title: 'Drop images, videos, or PDFs here',
    sub: 'Supports JPG, PNG, WebP, MP4, WebM, MOV, and PDF · Batch multiple files at once',
    accept: 'image/*,video/*,.pdf,application/pdf'
  },
  image: {
    title: 'Drop images here to compress',
    sub: 'Supports JPG, PNG, WebP, GIF, and BMP · Auto-strips EXIF metadata & resizes',
    accept: 'image/*'
  },
  video: {
    title: 'Drop videos here to compress',
    sub: 'Supports MP4, WebM, and MOV · Transcodes natively inside your browser',
    accept: 'video/*'
  },
  pdf: {
    title: 'Drop PDF documents here to shrink',
    sub: 'Lossless text-safe optimization or strong scanned-page compression',
    accept: '.pdf,application/pdf'
  }
};

const state = {
  activeTab: 'all',
  items: [],
  adConfig: loadAdConfig(),
  consent: loadConsent(),
  theme: loadTheme(),
  compareItemId: null,
  isProcessingQueue: false,
  idSeq: 1
};

let jszipPromise = null;

const el = (id) => document.getElementById(id);

function showToast(msg) {
  const toast = el('toast');
  toast.textContent = msg;
  toast.classList.add('is-visible');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function detectFileKind(file) {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(name)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv|avi|mkv)$/i.test(name)) return 'video';
  return null;
}

function applyTheme(theme) {
  state.theme = theme;
  if (theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  el('themeIconSun').hidden = theme === 'dark';
  el('themeIconMoon').hidden = theme !== 'dark';
  saveTheme(theme);
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.setAttribute('aria-selected', btn.dataset.tab === tab ? 'true' : 'false');
  });

  const copy = TAB_COPY[tab] || TAB_COPY.all;
  el('dropzoneTitle').textContent = copy.title;
  el('dropzoneSub').textContent = copy.sub;
  el('fileInput').setAttribute('accept', copy.accept);

  // Show relevant settings panel(s)
  el('imageSettings').hidden = !(tab === 'all' || tab === 'image');
  el('videoSettings').hidden = tab !== 'video';
  el('pdfSettings').hidden = tab !== 'pdf';
}

function getImageOptions() {
  return {
    quality: Number(el('imgQuality').value) || 82,
    format: el('imgFormat').value || 'auto',
    maxDimension: Number(el('imgMaxDim').value) || 0,
    keepSmaller: true
  };
}

function getVideoOptions() {
  return {
    maxHeight: Number(el('vidResolution').value) || 0,
    quality: Number(el('vidQuality').value) || 70,
    fps: Number(el('vidFps').value) || 30,
    preferredFormat: 'auto'
  };
}

function getPdfOptions() {
  return {
    mode: el('pdfMode').value || 'balanced',
    quality: Number(el('pdfQuality').value) || 72,
    stripMetadata: el('pdfStripMeta').checked,
    keepSmaller: el('pdfKeepSmaller').checked
  };
}

function scheduleRecompress(kind, delayMs = 200) {
  const matching = state.items.filter((it) => it.kind === kind);
  if (!matching.length) return;
  // Mark every matching item (even one currently processing) so the new slider value is never dropped
  matching.forEach((item) => {
    item.needsRecompress = true;
  });
  clearTimeout(scheduleRecompress[`_t_${kind}`]);
  scheduleRecompress[`_t_${kind}`] = setTimeout(() => {
    state.items.forEach((item) => {
      if (item.kind === kind && item.needsRecompress && item.status !== 'processing') {
        item.needsRecompress = false;
        item.status = 'pending';
        item.progress = 0;
        item.statusText = 'Updating...';
      }
    });
    renderQueue();
    processQueue();
  }, delayMs);
}

function syncPanelVisibilityForQueue() {
  if (state.activeTab !== 'all') return;
  const hasImg = state.items.some((it) => it.kind === 'image');
  const hasVid = state.items.some((it) => it.kind === 'video');
  const hasPdf = state.items.some((it) => it.kind === 'pdf');
  if (!hasImg && !hasVid && !hasPdf) {
    el('imageSettings').hidden = false;
    el('videoSettings').hidden = true;
    el('pdfSettings').hidden = true;
    return;
  }
  el('imageSettings').hidden = !hasImg;
  el('videoSettings').hidden = !hasVid;
  el('pdfSettings').hidden = !hasPdf;
}

function revokeItemUrls(item) {
  if (item.originalUrl) {
    try { URL.revokeObjectURL(item.originalUrl); } catch {}
  }
  if (item.outputUrl) {
    try { URL.revokeObjectURL(item.outputUrl); } catch {}
  }
}

function addFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  let added = 0;
  let skipped = 0;

  for (const file of files) {
    const kind = detectFileKind(file);
    if (!kind) {
      skipped += 1;
      continue;
    }
    state.items.push({
      id: `item-${state.idSeq++}`,
      file,
      kind,
      status: 'pending',
      progress: 0,
      statusText: 'Waiting...',
      originalSize: file.size,
      outputBlob: null,
      outputName: file.name,
      outputSize: 0,
      originalUrl: null,
      outputUrl: null,
      meta: null,
      error: null,
      abortController: null
    });
    added += 1;
  }

  if (skipped > 0) {
    showToast(`Added ${added} file${added === 1 ? '' : 's'} · skipped ${skipped} unsupported.`);
  }
  renderQueue();
  syncPanelVisibilityForQueue();
  processQueue();
}

async function processItem(item) {
  item.needsRecompress = false;
  item.status = 'processing';
  item.progress = 2;
  item.error = null;
  item.statusText = 'Starting...';
  item.abortController = new AbortController();
  renderQueue();

  const onProgress = (pct, text) => {
    item.progress = Math.max(0, Math.min(100, pct));
    if (text) item.statusText = text;
    updateItemProgressDom(item);
  };

  try {
    let result;
    if (item.kind === 'image') {
      result = await compressImage(item.file, getImageOptions(), onProgress);
    } else if (item.kind === 'pdf') {
      result = await compressPdf(item.file, getPdfOptions(), onProgress);
    } else if (item.kind === 'video') {
      result = await compressVideo(item.file, getVideoOptions(), onProgress, item.abortController.signal);
    } else {
      throw new Error('Unsupported file type.');
    }

    revokeItemUrls(item);
    item.outputBlob = result.blob;
    item.outputName = result.outputName;
    item.outputSize = result.blob.size;
    item.originalUrl = result.originalUrl || null;
    item.outputUrl = result.outputUrl || null;
    item.meta = result.meta || null;
    item.status = 'done';
    item.progress = 100;
    item.statusText = 'Complete';
  } catch (err) {
    if (err && err.name === 'AbortError') {
      item.status = 'cancelled';
      item.statusText = 'Cancelled';
    } else {
      item.status = 'error';
      item.error = err?.message || 'Compression failed.';
      item.statusText = 'Error';
    }
  } finally {
    item.abortController = null;
    if (item.needsRecompress) {
      item.needsRecompress = false;
      item.status = 'pending';
      item.progress = 0;
      item.statusText = 'Updating...';
    }
    renderQueue();
  }
}

async function processQueue() {
  if (state.isProcessingQueue) return;
  state.isProcessingQueue = true;
  try {
    while (true) {
      const next = state.items.find((it) => it.status === 'pending');
      if (!next) break;
      await processItem(next);
    }
  } finally {
    state.isProcessingQueue = false;
    updateSummary();
  }
}

function updateItemProgressDom(item) {
  const row = document.querySelector(`[data-item-id="${item.id}"]`);
  if (!row) return;
  const bar = row.querySelector('.item-progress-bar');
  const note = row.querySelector('.item-status-text');
  if (bar) bar.style.width = `${item.progress}%`;
  if (note) note.textContent = `${item.progress}% · ${item.statusText}`;
}

function updateSummary() {
  const section = el('queueSection');
  section.hidden = state.items.length === 0;
  el('queueCountHeading').textContent = `${state.items.length} File${state.items.length === 1 ? '' : 's'}`;

  const doneItems = state.items.filter((it) => it.status === 'done' && it.outputBlob);
  el('downloadAllBtn').disabled = doneItems.length === 0;

  const pill = el('totalSavingsPill');
  if (doneItems.length === 0) {
    pill.hidden = true;
    return;
  }

  const origTotal = doneItems.reduce((sum, it) => sum + it.originalSize, 0);
  const outTotal = doneItems.reduce((sum, it) => sum + it.outputSize, 0);
  const diff = origTotal - outTotal;
  const pct = origTotal > 0 ? Math.round((diff / origTotal) * 100) : 0;

  pill.hidden = false;
  if (diff > 0) {
    pill.textContent = `Saved ${formatBytes(diff)} (−${pct}%)`;
  } else {
    pill.textContent = `Already optimal (0%)`;
  }
}

function renderThumb(item) {
  if (item.outputUrl && (item.kind === 'image' || item.kind === 'pdf' || item.kind === 'video')) {
    return `<img src="${item.outputUrl}" alt="${escapeHtml(item.file.name)} preview">`;
  }
  return item.kind.toUpperCase();
}

function renderQueue() {
  updateSummary();
  const list = el('queueList');

  list.innerHTML = state.items.map((item) => {
    const cls = item.status === 'done' ? 'is-done' : item.status === 'error' ? 'is-error' : '';
    let metricsHtml = '';
    let actionsHtml = '';

    if (item.status === 'done') {
      const diff = item.originalSize - item.outputSize;
      const pct = item.originalSize > 0 ? Math.round((diff / item.originalSize) * 100) : 0;
      const savedLabel = diff > 0
        ? `<span class="item-saved">−${pct}% (${formatBytes(diff)} saved)</span>`
        : `<span class="item-saved neutral">Already optimal</span>`;

      metricsHtml = `
        <div class="item-metrics">
          <span>${formatBytes(item.originalSize)} → <strong>${formatBytes(item.outputSize)}</strong></span>
          ${savedLabel}
        </div>
        ${item.meta?.note ? `<div class="item-meta-note">${escapeHtml(item.meta.note)}</div>` : ''}
      `;

      actionsHtml = `
        ${item.kind === 'image' && item.originalUrl && item.outputUrl
          ? `<button type="button" class="btn-secondary btn-sm" data-action="compare" data-id="${item.id}">Compare</button>`
          : ''}
        <button type="button" class="btn-primary btn-sm" data-action="download" data-id="${item.id}">Download</button>
        <button type="button" class="btn-icon" data-action="remove" data-id="${item.id}" aria-label="Remove ${escapeHtml(item.file.name)}">✕</button>
      `;
    } else if (item.status === 'processing' || item.status === 'pending') {
      metricsHtml = `
        <div class="item-metrics">
          <span>${formatBytes(item.originalSize)}</span>
          <span class="item-status-text">${item.progress}% · ${escapeHtml(item.statusText)}</span>
        </div>
        <div class="item-progress-wrap" role="progressbar" aria-valuenow="${item.progress}" aria-valuemin="0" aria-valuemax="100">
          <div class="item-progress-bar" style="width:${item.progress}%"></div>
        </div>
      `;
      actionsHtml = item.status === 'processing' && item.kind === 'video'
        ? `<button type="button" class="btn-secondary btn-sm" data-action="cancel" data-id="${item.id}">Cancel</button>`
        : `<button type="button" class="btn-icon" data-action="remove" data-id="${item.id}" aria-label="Remove ${escapeHtml(item.file.name)}">✕</button>`;
    } else if (item.status === 'error') {
      metricsHtml = `<div class="item-meta-note" style="color:var(--danger);font-weight:600;">${escapeHtml(item.error || 'Error compressing file.')}</div>`;
      actionsHtml = `
        <button type="button" class="btn-secondary btn-sm" data-action="retry" data-id="${item.id}">Retry</button>
        <button type="button" class="btn-icon" data-action="remove" data-id="${item.id}" aria-label="Remove ${escapeHtml(item.file.name)}">✕</button>
      `;
    } else {
      metricsHtml = `<div class="item-meta-note">${formatBytes(item.originalSize)} · ${escapeHtml(item.statusText)}</div>`;
      actionsHtml = `
        <button type="button" class="btn-secondary btn-sm" data-action="retry" data-id="${item.id}">Compress</button>
        <button type="button" class="btn-icon" data-action="remove" data-id="${item.id}" aria-label="Remove ${escapeHtml(item.file.name)}">✕</button>
      `;
    }

    return `
      <div class="queue-item ${cls}" data-item-id="${item.id}">
        <div class="item-thumb kind-${item.kind}">${renderThumb(item)}</div>
        <div class="item-body">
          <div class="item-name-row">
            <span class="item-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.outputName || item.file.name)}</span>
            <span class="kind-badge">${item.kind}</span>
          </div>
          ${metricsHtml}
        </div>
        <div class="item-actions">${actionsHtml}</div>
      </div>
    `;
  }).join('');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function ensureJsZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jszipPromise) {
    jszipPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/jszip.min.js';
      s.async = true;
      s.onload = () => (window.JSZip ? resolve(window.JSZip) : reject(new Error('JSZip failed to load')));
      s.onerror = () => reject(new Error('Failed to load ZIP library'));
      document.head.appendChild(s);
    });
  }
  return jszipPromise;
}

async function downloadAllAsZip() {
  const doneItems = state.items.filter((it) => it.status === 'done' && it.outputBlob);
  if (!doneItems.length) return;
  if (doneItems.length === 1) {
    downloadBlob(doneItems[0].outputBlob, doneItems[0].outputName);
    return;
  }

  const btn = el('downloadAllBtn');
  btn.disabled = true;
  const origText = btn.textContent;
  btn.textContent = 'Building ZIP...';

  try {
    const JSZip = await ensureJsZip();
    const zip = new JSZip();
    const usedNames = new Map();

    for (const item of doneItems) {
      let name = item.outputName;
      if (usedNames.has(name)) {
        const count = usedNames.get(name) + 1;
        usedNames.set(name, count);
        const dot = name.lastIndexOf('.');
        name = dot > 0 ? `${name.slice(0, dot)}-${count}${name.slice(dot)}` : `${name}-${count}`;
      } else {
        usedNames.set(name, 1);
      }
      zip.file(name, item.outputBlob);
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, 'squeezeflow-compressed.zip');
    showToast(`Downloaded ${doneItems.length} files in ZIP.`);
  } catch (err) {
    showToast(err?.message || 'Unable to create ZIP archive.');
  } finally {
    btn.textContent = origText;
    btn.disabled = false;
  }
}

/* ---------- Before / After Compare Modal ---------- */
function openCompareModal(item) {
  state.compareItemId = item.id;
  el('compareTitle').textContent = `Compare: ${item.file.name}`;
  el('compareBeforeImg').src = item.originalUrl;
  el('compareAfterImg').src = item.outputUrl;
  el('compareBeforeLabel').textContent = `Original · ${formatBytes(item.originalSize)}`;
  el('compareAfterLabel').textContent = `Compressed · ${formatBytes(item.outputSize)}`;

  const diff = item.originalSize - item.outputSize;
  const pct = item.originalSize > 0 ? Math.round((diff / item.originalSize) * 100) : 0;
  el('compareStats').textContent = diff > 0
    ? `${item.meta?.note || ''} — Saved ${formatBytes(diff)} (−${pct}%).`
    : `${item.meta?.note || 'File is already optimal.'}`;

  el('compareRange').value = '50';
  updateCompareSplit(50);
  el('compareModal').hidden = false;
}

function updateCompareSplit(pct) {
  const clamped = Math.max(0, Math.min(100, Number(pct)));
  el('compareAfterWrap').style.clipPath = `inset(0 0 0 ${clamped}%)`;
  el('compareDivider').style.left = `${clamped}%`;
}

function closeCompareModal() {
  el('compareModal').hidden = true;
  state.compareItemId = null;
}

/* ---------- Ad Setup & Revenue Estimator Modal ---------- */
function syncAdModalInputs() {
  const cfg = state.adConfig;
  document.querySelectorAll('[data-ad-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.adMode === cfg.mode);
  });
  el('adPubIdInput').value = cfg.publisherId;
  el('slotTopInput').value = cfg.slots.topBanner.id;
  el('slotSidebarInput').value = cfg.slots.sidebarRect.id;
  el('slotQueueInput').value = cfg.slots.inQueueCard.id;
  el('slotFooterInput').value = cfg.slots.footerMultiplex.id;
  updateAdSnippets();
  updateRevenueCalc();
}

function draftConfigFromModal() {
  const activeModeBtn = document.querySelector('[data-ad-mode].is-active');
  const mode = activeModeBtn ? activeModeBtn.dataset.adMode : state.adConfig.mode;
  const next = structuredClone(state.adConfig);
  next.mode = mode;
  next.publisherId = el('adPubIdInput').value.trim() || 'ca-pub-XXXXXXXXXXXXXXXX';
  next.slots.topBanner.id = el('slotTopInput').value.trim() || '1000000001';
  next.slots.sidebarRect.id = el('slotSidebarInput').value.trim() || '1000000002';
  next.slots.inQueueCard.id = el('slotQueueInput').value.trim() || '1000000003';
  next.slots.footerMultiplex.id = el('slotFooterInput').value.trim() || '1000000004';
  return next;
}

function updateAdSnippets() {
  const draft = draftConfigFromModal();
  el('integrationSnippet').textContent = buildIntegrationSnippet(draft);
  el('adsTxtLine').textContent = buildAdsTxtLine(draft.publisherId);
}

function updateRevenueCalc() {
  const dailyVisitors = Number(el('estVisitors').value) || 0;
  const geoRpm = Number(el('estGeo').value) || 2.5;
  const customRpm = Number(el('estRpmCustom').value);
  const rpm = customRpm > 0 ? customRpm : geoRpm;
  const pagesPerVisit = Math.max(1, Number(el('estPagesPerVisit').value) || 1.5);

  const monthlyPageviews = Math.round(dailyVisitors * 30 * pagesPerVisit);
  const monthlyUsd = (monthlyPageviews / 1000) * rpm;
  const yearlyUsd = monthlyUsd * 12;

  el('estVisitorsVal').textContent = dailyVisitors.toLocaleString();
  el('kpiPageviews').textContent = monthlyPageviews.toLocaleString();
  el('kpiMonthly').textContent = `$${Math.round(monthlyUsd).toLocaleString()}`;
  el('kpiYearly').textContent = `$${Math.round(yearlyUsd).toLocaleString()}`;
}

function openAdSetupModal() {
  syncAdModalInputs();
  el('adSetupModal').hidden = false;
}

function closeAdSetupModal() {
  el('adSetupModal').hidden = true;
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} copied to clipboard.`);
  } catch {
    showToast(`Select and copy the ${label} manually.`);
  }
}

/* ---------- Sample Generators ---------- */
async function triggerSample(kind, buttonEl) {
  const prevText = buttonEl.textContent;
  buttonEl.disabled = true;
  buttonEl.textContent = kind === 'video' ? 'Recording 2.4s sample...' : 'Generating...';
  try {
    let sampleFile;
    if (kind === 'image') sampleFile = await generateSampleImage();
    else if (kind === 'pdf') sampleFile = await generateSamplePdf();
    else sampleFile = await generateSampleVideo();
    switchTab(kind);
    addFiles([sampleFile]);
    showToast(`Loaded ${sampleFile.name}`);
  } catch (err) {
    showToast(err?.message || `Unable to generate ${kind} sample.`);
  } finally {
    buttonEl.textContent = prevText;
    buttonEl.disabled = false;
  }
}

/* ---------- Cookie Banner ---------- */
function syncCookieBanner() {
  el('cookieBanner').hidden = state.consent === 'accepted' || state.consent === 'declined';
}

/* ---------- Initialization ---------- */
function init() {
  applyTheme(state.theme);
  el('yearSpan').textContent = String(new Date().getFullYear());

  // Only reveal the owner Ad Setup button when visiting with ?owner=1
  const isOwnerMode = new URLSearchParams(window.location.search).get('owner') === '1';
  el('openAdSetupBtn').hidden = !isOwnerMode;

  // Render ad slots immediately (reserved heights prevent CLS)
  renderAllAdSlots(state.adConfig, state.consent);
  syncCookieBanner();

  // Detect supported native video output format for clarity note
  const bestVid = detectBestVideoFormat('auto');
  if (bestVid) {
    el('videoFormatNote').textContent =
      `This browser encodes natively to ${bestVid.label} via MediaRecorder — zero server uploads and 100% Google AdSense compatible (no COOP/COEP headers required).`;
  }

  // Theme toggle
  el('themeToggleBtn').addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  // Mode tabs
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-switch-tab]').forEach((link) => {
    link.addEventListener('click', () => switchTab(link.dataset.switchTab));
  });

  // Quality sliders & live re-compression (listen to both input & change so no update is ever missed)
  const onImgQualityUpdate = (e) => {
    el('imgQualityVal').textContent = `${e.target.value}%`;
    scheduleRecompress('image', 180);
  };
  el('imgQuality').addEventListener('input', onImgQualityUpdate);
  el('imgQuality').addEventListener('change', onImgQualityUpdate);
  ['imgFormat', 'imgMaxDim'].forEach((id) => {
    el(id).addEventListener('change', () => scheduleRecompress('image', 100));
  });

  const onPdfQualityUpdate = (e) => {
    el('pdfQualityVal').textContent = `${e.target.value}%`;
    if (el('pdfMode').value === 'balanced' || el('pdfMode').value === 'strong') {
      scheduleRecompress('pdf', 350);
    }
  };
  el('pdfQuality').addEventListener('input', onPdfQualityUpdate);
  el('pdfQuality').addEventListener('change', onPdfQualityUpdate);
  ['pdfMode', 'pdfStripMeta', 'pdfKeepSmaller'].forEach((id) => {
    el(id).addEventListener('change', () => {
      el('pdfQuality').disabled = el('pdfMode').value === 'lossless';
      scheduleRecompress('pdf', 120);
    });
  });

  let videoDirtyToastShown = false;
  const markVideoDirty = (showMsg = true) => {
    if (state.items.some((it) => it.kind === 'video')) {
      const btn = el('recompressAllBtn');
      btn.classList.add('btn-primary');
      btn.classList.remove('btn-secondary');
      btn.textContent = 'Apply & Re-compress';
      if (showMsg && !videoDirtyToastShown) {
        videoDirtyToastShown = true;
        showToast('Video setting updated — click "Apply & Re-compress".');
      }
    }
  };
  el('vidQuality').addEventListener('input', (e) => {
    el('vidQualityVal').textContent = `${e.target.value}%`;
    markVideoDirty(false);
  });
  el('vidQuality').addEventListener('change', () => {
    videoDirtyToastShown = false;
    markVideoDirty(true);
  });
  ['vidResolution', 'vidFps'].forEach((id) => {
    el(id).addEventListener('change', () => {
      videoDirtyToastShown = false;
      markVideoDirty(true);
    });
  });

  // File input & Dropzone
  const dropzone = el('dropzone');
  const fileInput = el('fileInput');

  el('browseBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });

  fileInput.addEventListener('change', (e) => {
    addFiles(e.target.files);
    fileInput.value = '';
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
    });
  });

  dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  });

  // One-click sample files
  el('sampleImageBtn').addEventListener('click', (e) => triggerSample('image', e.currentTarget));
  el('samplePdfBtn').addEventListener('click', (e) => triggerSample('pdf', e.currentTarget));
  el('sampleVideoBtn').addEventListener('click', (e) => triggerSample('video', e.currentTarget));

  // Queue controls
  el('queueList').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const item = state.items.find((it) => it.id === btn.dataset.id);
    if (!item) return;

    const action = btn.dataset.action;
    if (action === 'download' && item.outputBlob) {
      downloadBlob(item.outputBlob, item.outputName);
    } else if (action === 'compare' && item.kind === 'image') {
      openCompareModal(item);
    } else if (action === 'cancel' && item.abortController) {
      item.abortController.abort();
    } else if (action === 'retry') {
      item.status = 'pending';
      item.progress = 0;
      item.statusText = 'Queued...';
      renderQueue();
      processQueue();
    } else if (action === 'remove') {
      if (item.abortController) item.abortController.abort();
      revokeItemUrls(item);
      state.items = state.items.filter((it) => it.id !== item.id);
      renderQueue();
      syncPanelVisibilityForQueue();
    }
  });

  el('recompressAllBtn').addEventListener('click', () => {
    const btn = el('recompressAllBtn');
    btn.classList.remove('btn-primary');
    btn.classList.add('btn-secondary');
    btn.textContent = 'Re-compress All';
    state.items.forEach((item) => {
      if (item.status !== 'processing') {
        item.status = 'pending';
        item.progress = 0;
        item.statusText = 'Queued...';
      }
    });
    renderQueue();
    processQueue();
    showToast('Re-compressing all files with current settings.');
  });

  el('downloadAllBtn').addEventListener('click', downloadAllAsZip);

  el('clearAllBtn').addEventListener('click', () => {
    state.items.forEach((it) => {
      if (it.abortController) it.abortController.abort();
      revokeItemUrls(it);
    });
    state.items = [];
    renderQueue();
    syncPanelVisibilityForQueue();
  });

  // Compare modal
  el('compareRange').addEventListener('input', (e) => updateCompareSplit(e.target.value));
  el('closeCompareBtn').addEventListener('click', closeCompareModal);
  el('compareCloseFooterBtn').addEventListener('click', closeCompareModal);
  el('compareDownloadBtn').addEventListener('click', () => {
    const item = state.items.find((it) => it.id === state.compareItemId);
    if (item?.outputBlob) downloadBlob(item.outputBlob, item.outputName);
  });
  el('compareModal').addEventListener('click', (e) => {
    if (e.target === el('compareModal')) closeCompareModal();
  });

  // Ad Setup modal openers (delegated so dynamically rendered ad buttons work too!)
  el('openAdSetupBtn').addEventListener('click', openAdSetupModal);
  document.body.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-ad-setup]')) {
      openAdSetupModal();
    }
  });
  el('closeAdSetupBtn').addEventListener('click', closeAdSetupModal);
  el('adSetupModal').addEventListener('click', (e) => {
    if (e.target === el('adSetupModal')) closeAdSetupModal();
  });

  document.querySelectorAll('[data-ad-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-ad-mode]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      updateAdSnippets();
    });
  });

  ['adPubIdInput', 'slotTopInput', 'slotSidebarInput', 'slotQueueInput', 'slotFooterInput'].forEach((id) => {
    el(id).addEventListener('input', updateAdSnippets);
  });

  ['estVisitors', 'estGeo', 'estPagesPerVisit', 'estRpmCustom'].forEach((id) => {
    el(id).addEventListener('input', updateRevenueCalc);
    el(id).addEventListener('change', updateRevenueCalc);
  });

  el('copySnippetBtn').addEventListener('click', () => copyText(el('integrationSnippet').textContent, 'AdSense snippet'));
  el('copyAdsTxtBtn').addEventListener('click', () => copyText(el('adsTxtLine').textContent, 'ads.txt line'));

  el('saveAdConfigBtn').addEventListener('click', () => {
    state.adConfig = draftConfigFromModal();
    saveAdConfig(state.adConfig);
    renderAllAdSlots(state.adConfig, state.consent);
    closeAdSetupModal();
    showToast(`Ad display updated: ${state.adConfig.mode} mode.`);
  });

  el('resetAdConfigBtn').addEventListener('click', () => {
    state.adConfig = structuredClone(DEFAULT_AD_CONFIG);
    saveAdConfig(state.adConfig);
    syncAdModalInputs();
    renderAllAdSlots(state.adConfig, state.consent);
    showToast('Reset ad settings to defaults.');
  });

  // Cookie consent
  el('acceptCookiesBtn').addEventListener('click', () => {
    state.consent = 'accepted';
    saveConsent('accepted');
    syncCookieBanner();
    renderAllAdSlots(state.adConfig, state.consent);
    showToast('Cookie preferences saved.');
  });
  el('declineCookiesBtn').addEventListener('click', () => {
    state.consent = 'declined';
    saveConsent('declined');
    syncCookieBanner();
    renderAllAdSlots(state.adConfig, state.consent);
    showToast('Advertising cookies declined.');
  });
  el('openCookiePrefsBtn').addEventListener('click', () => {
    el('cookieBanner').hidden = false;
  });

  // Escape closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el('compareModal').hidden) closeCompareModal();
      if (!el('adSetupModal').hidden) closeAdSetupModal();
    }
  });
}

init();
