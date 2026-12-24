/**
 * SqueezeFlow — Policy-Compliant Ad Slot Manager
 * Supports three modes:
 *  - 'preview':   Realistic, clearly labeled sample sponsor banners (for demo & UX review)
 *  - 'wireframe': IAB dimensions, viewability score, CPM share, and slot ID audit view
 *  - 'adsense':   Real Google AdSense <ins class="adsbygoogle"> tags gated by cookie consent
 */
import { HOUSE_ADS } from './config.js?v=3';

let adsenseScriptInjected = false;

function ensureAdsenseScript(publisherId) {
  if (adsenseScriptInjected) return;
  if (!publisherId || publisherId.includes('XXXX')) return;
  const existing = document.querySelector('script[data-adsense-loader="true"]');
  if (existing) {
    adsenseScriptInjected = true;
    return;
  }
  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.dataset.adsenseLoader = 'true';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(publisherId)}`;
  document.head.appendChild(script);
  adsenseScriptInjected = true;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderPreviewSlot(slotKey, slotMeta) {
  const ad = HOUSE_ADS[slotKey];
  if (!ad) return '';

  if (slotKey === 'topBanner') {
    return `
      <div class="house-ad house-ad-banner accent-${ad.accent}">
        <div class="house-ad-left">
          <span class="house-ad-badge">${escapeHtml(ad.badge)}</span>
          <strong class="house-ad-headline">${escapeHtml(ad.headline)}</strong>
          <span class="house-ad-sub">${escapeHtml(ad.sub)}</span>
        </div>
        <button type="button" class="btn-ad-cta" data-open-ad-setup="true">${escapeHtml(ad.cta)}</button>
      </div>
    `;
  }

  if (slotKey === 'sidebarRect') {
    return `
      <div class="house-ad house-ad-sidebar accent-${ad.accent}">
        <span class="house-ad-badge">${escapeHtml(ad.badge)}</span>
        <div class="house-ad-visual" aria-hidden="true">
          <div class="ad-mock-card">
            <div class="ad-mock-bar w-60"></div>
            <div class="ad-mock-bar w-90"></div>
            <div class="ad-mock-metric">−84%</div>
          </div>
        </div>
        <strong class="house-ad-headline">${escapeHtml(ad.headline)}</strong>
        <p class="house-ad-sub">${escapeHtml(ad.sub)}</p>
        <ul class="house-ad-bullets">
          ${ad.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
        </ul>
        <button type="button" class="btn-ad-cta btn-full" data-open-ad-setup="true">Configure This Ad Slot</button>
        <span class="house-ad-meta">Slot ID: ${escapeHtml(slotMeta.id)} · ${escapeHtml(slotMeta.viewability)}</span>
      </div>
    `;
  }

  if (slotKey === 'inQueueCard') {
    return `
      <div class="house-ad house-ad-native accent-${ad.accent}">
        <div class="house-ad-icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/></svg>
        </div>
        <div class="house-ad-native-body">
          <span class="house-ad-badge">${escapeHtml(ad.badge)}</span>
          <strong class="house-ad-headline">${escapeHtml(ad.headline)}</strong>
          <p class="house-ad-sub">${escapeHtml(ad.sub)}</p>
        </div>
        <button type="button" class="btn-ad-cta" data-open-ad-setup="true">${escapeHtml(ad.cta)}</button>
      </div>
    `;
  }

  if (slotKey === 'footerMultiplex') {
    return `
      <div class="house-ad house-ad-multiplex">
        <div class="house-ad-multiplex-head">
          <span class="house-ad-badge">${escapeHtml(ad.badge)}</span>
          <button type="button" class="link-btn" data-open-ad-setup="true">Monetize settings →</button>
        </div>
        <div class="multiplex-grid">
          ${ad.items.map((item) => `
            <a href="#guide" class="multiplex-card">
              <span class="multiplex-tag">${escapeHtml(item.tag)}</span>
              <span class="multiplex-title">${escapeHtml(item.title)}</span>
            </a>
          `).join('')}
        </div>
      </div>
    `;
  }

  return '';
}

function renderWireframeSlot(slotKey, slotMeta) {
  return `
    <div class="wireframe-slot">
      <div class="wireframe-head">
        <span class="wireframe-pill">IAB SLOT · ${escapeHtml(slotKey)}</span>
        <span class="wireframe-share">~${Math.round(slotMeta.cpmShare * 100)}% Est. Revenue Share</span>
      </div>
      <strong class="wireframe-title">${escapeHtml(slotMeta.label)}</strong>
      <div class="wireframe-specs">
        <span><strong>Sizes:</strong> ${escapeHtml(slotMeta.sizes)}</span>
        <span><strong>Format:</strong> <code>${escapeHtml(slotMeta.format)}</code></span>
        <span><strong>Slot ID:</strong> <code>${escapeHtml(slotMeta.id)}</code></span>
        <span><strong>Viewability:</strong> ${escapeHtml(slotMeta.viewability)}</span>
      </div>
      <p class="wireframe-note">${escapeHtml(slotMeta.placement)}</p>
    </div>
  `;
}

function renderAdsenseSlot(slotKey, slotMeta, config, consent) {
  const hasRealId = config.publisherId && !config.publisherId.includes('XXXX');
  if (!hasRealId) {
    return `
      <div class="adsense-ready-box">
        <span class="wireframe-pill">AdSense Ready · Waiting for Publisher ID</span>
        <p>Add your <code>ca-pub-...</code> ID in <strong>Ad Setup</strong> to activate live ads in slot <code>${escapeHtml(slotMeta.id)}</code> (${escapeHtml(slotMeta.sizes)}).</p>
        <button type="button" class="btn-secondary btn-sm" data-open-ad-setup="true">Open Ad Setup</button>
      </div>
    `;
  }

  if (consent === 'declined') {
    return `
      <div class="adsense-ready-box">
        <span class="wireframe-pill">Personalized Ads Paused</span>
        <p>Visitor declined ad cookies. Update privacy preferences or enable non-personalized ads (NPA) in AdSense.</p>
      </div>
    `;
  }

  const formatAttr = slotMeta.format === 'autorelaxed'
    ? 'data-ad-format="autorelaxed"'
    : slotMeta.format === 'fluid'
      ? 'data-ad-format="auto" data-full-width-responsive="true"'
      : `data-ad-format="${escapeHtml(slotMeta.format)}" data-full-width-responsive="true"`;

  return `
    <ins class="adsbygoogle"
      style="display:block;width:100%"
      data-ad-client="${escapeHtml(config.publisherId)}"
      data-ad-slot="${escapeHtml(slotMeta.id)}"
      ${formatAttr}></ins>
  `;
}

function isPlaceholderSlotId(slotId) {
  return !slotId || /^100000000[1-9]$/.test(String(slotId).trim());
}

export function renderAllAdSlots(config, consent) {
  const containers = document.querySelectorAll('[data-ad-slot-key]');
  const hasRealPublisher = Boolean(config.publisherId && !config.publisherId.includes('XXXX'));
  const shouldActivateAdsense = config.mode === 'adsense' && hasRealPublisher && consent !== 'declined';

  if (shouldActivateAdsense) {
    ensureAdsenseScript(config.publisherId);
  }

  containers.forEach((container) => {
    const slotKey = container.dataset.adSlotKey;
    const slotMeta = config.slots[slotKey];
    if (!slotMeta) return;

    // In live production ('adsense') mode, hide empty placeholder slots until real AdSense slot IDs are entered
    // (Google Auto Ads still work automatically via the <head> script!)
    if (config.mode === 'adsense' && (!hasRealPublisher || isPlaceholderSlotId(slotMeta.id) || consent === 'declined')) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }

    container.hidden = false;
    const labelEl = `<div class="ad-label-row"><span class="ad-label">Advertisement</span>${config.mode === 'preview' ? '<span class="ad-demo-tag">Preview</span>' : ''}</div>`;

    let bodyHtml = '';
    if (config.mode === 'wireframe') {
      bodyHtml = renderWireframeSlot(slotKey, slotMeta);
    } else if (config.mode === 'adsense') {
      bodyHtml = renderAdsenseSlot(slotKey, slotMeta, config, consent);
    } else {
      bodyHtml = renderPreviewSlot(slotKey, slotMeta);
    }

    container.classList.toggle('is-wireframe', config.mode === 'wireframe');
    container.innerHTML = `${labelEl}<div class="ad-slot-body">${bodyHtml}</div>`;

    if (shouldActivateAdsense) {
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        // Ignore duplicate push errors in dev preview
      }
    }
  });
}

export function buildIntegrationSnippet(config) {
  const pubId = config.publisherId || 'ca-pub-XXXXXXXXXXXXXXXX';
  const cleanPubNumeric = pubId.replace(/^ca-/, '');
  const lines = [
    `<!-- 1. Add to <head> in index.html (after Google AdSense approves your domain) -->`,
    `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${pubId}"`,
    `     crossorigin="anonymous"></script>`,
    ``,
    `<!-- 2. Replace ads.txt in your site root with: -->`,
    `google.com, ${cleanPubNumeric}, DIRECT, f08c47fec0942fa0`,
    ``,
    `<!-- 3. Active slot IDs configured in js/config.js -->`,
    `Top Banner:        ${config.slots.topBanner.id}`,
    `Sidebar Sticky:    ${config.slots.sidebarRect.id}`,
    `In-Queue Native:   ${config.slots.inQueueCard.id}`,
    `Footer Multiplex:  ${config.slots.footerMultiplex.id}`
  ];
  return lines.join('\n');
}

export function buildAdsTxtLine(publisherId) {
  const clean = (publisherId || 'ca-pub-XXXXXXXXXXXXXXXX').trim().replace(/^ca-/, '');
  return `google.com, ${clean}, DIRECT, f08c47fec0942fa0`;
}
