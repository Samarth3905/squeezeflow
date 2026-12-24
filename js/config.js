/**
 * SqueezeFlow — Central Monetization & App Configuration
 * Replace placeholder Publisher ID & slot IDs with your real Google AdSense values
 * (or configure them visually in the app's "Ad Setup" modal to generate snippets).
 */
export const DEFAULT_AD_CONFIG = {
  // 'adsense' = live production (auto-hides unconfigured placeholder slots), 'preview' = sponsor demo, 'wireframe' = IAB audit
  mode: 'adsense',
  publisherId: 'ca-pub-5985197511364195',
  slots: {
    topBanner: {
      id: '1000000001',
      label: 'Top Leaderboard',
      format: 'horizontal',
      sizes: '728×90 desktop · 320×100 mobile',
      viewability: 'High (Above the Fold)',
      cpmShare: 0.24,
      placement: 'Between header and compressor hero, safely spaced to prevent accidental clicks.'
    },
    sidebarRect: {
      id: '1000000002',
      label: 'Sticky Sidebar Half-Page',
      format: 'rectangle',
      sizes: '300×600 desktop · 300×250 mobile',
      viewability: 'Very High (Sticky Viewable)',
      cpmShare: 0.34,
      placement: 'Right rail alongside the file queue; stays visible while users adjust presets.'
    },
    inQueueCard: {
      id: '1000000003',
      label: 'Processing / Results Native',
      format: 'fluid',
      sizes: 'Responsive · 336×280 min-height',
      viewability: 'Very High (High Attention)',
      cpmShare: 0.26,
      placement: 'Displayed naturally below active queue results — never blocks download buttons.'
    },
    footerMultiplex: {
      id: '1000000004',
      label: 'Bottom Content / Multiplex',
      format: 'autorelaxed',
      sizes: 'Responsive · 970×250 desktop',
      viewability: 'Medium (End-of-Article)',
      cpmShare: 0.16,
      placement: 'After the compression guide & FAQ, capturing engaged readers before exit.'
    }
  }
};

export const HOUSE_ADS = {
  topBanner: {
    badge: 'Sample Sponsor · 728×90 Leaderboard',
    headline: 'Ship 3× faster sites with automated edge image & video delivery',
    sub: 'Replace this slot with Google AdSense, Carbon Ads, Mediavine, or direct sponsors.',
    cta: 'Learn More',
    accent: 'indigo'
  },
  sidebarRect: {
    badge: 'Sample Ad · 300×600 Sticky Rail',
    headline: 'Cloud Backup built for creators & small teams',
    sub: 'Store uncompressed originals safely while keeping compressed web copies ready to share. This sticky placement earns your highest RPM because it stays in view during compression.',
    bullets: [
      'High Active-View percentage (70%+)',
      'Zero Cumulative Layout Shift (reserved box)',
      'Clearly separated from download buttons'
    ],
    cta: 'Try Free',
    accent: 'emerald'
  },
  inQueueCard: {
    badge: 'Sample Native Ad · 336×280 Zone',
    headline: 'Need branded PDF forms & e-signatures?',
    sub: 'Ideal placement while files compress and users review savings stats. Policy-safe spacing protects your AdSense account.',
    cta: 'Explore Offer',
    accent: 'amber'
  },
  footerMultiplex: {
    badge: 'Sample Multiplex Grid · Responsive',
    items: [
      { tag: 'Design', title: 'Top 10 WebP Optimization Tips for Faster Core Web Vitals' },
      { tag: 'Video', title: 'How Bitrate & Resolution Affect MP4 File Size on WhatsApp' },
      { tag: 'Documents', title: 'Reduce Scanned PDF Sizes Without Losing Readability' },
      { tag: 'Monetize', title: 'How to Reserve Ad Slot Heights for Zero CLS Scores' }
    ]
  }
};

const STORAGE_KEY_AD = 'squeezeflow_ad_config_v1';
const STORAGE_KEY_CONSENT = 'squeezeflow_cookie_consent_v1';
const STORAGE_KEY_THEME = 'squeezeflow_theme_v1';

export function loadAdConfig() {
  const isOwnerMode = new URLSearchParams(window.location.search).get('owner') === '1';
  if (!isOwnerMode) {
    return structuredClone(DEFAULT_AD_CONFIG);
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AD);
    if (!raw) return structuredClone(DEFAULT_AD_CONFIG);
    const parsed = JSON.parse(raw);
    const merged = structuredClone(DEFAULT_AD_CONFIG);
    if (['preview', 'wireframe', 'adsense'].includes(parsed.mode)) {
      merged.mode = parsed.mode;
    }
    if (typeof parsed.publisherId === 'string' && parsed.publisherId.trim()) {
      merged.publisherId = parsed.publisherId.trim();
    }
    if (parsed.slots && typeof parsed.slots === 'object') {
      for (const key of Object.keys(merged.slots)) {
        if (parsed.slots[key]?.id) {
          merged.slots[key].id = String(parsed.slots[key].id).trim();
        }
      }
    }
    return merged;
  } catch {
    return structuredClone(DEFAULT_AD_CONFIG);
  }
}

export function saveAdConfig(config) {
  try {
    localStorage.setItem(STORAGE_KEY_AD, JSON.stringify({
      mode: config.mode,
      publisherId: config.publisherId,
      slots: Object.fromEntries(
        Object.entries(config.slots).map(([k, v]) => [k, { id: v.id }])
      )
    }));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function loadConsent() {
  try {
    return localStorage.getItem(STORAGE_KEY_CONSENT);
  } catch {
    return null;
  }
}

export function saveConsent(value) {
  try {
    localStorage.setItem(STORAGE_KEY_CONSENT, value);
  } catch {
    // Ignore
  }
}

export function loadTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_THEME);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(STORAGE_KEY_THEME, theme);
  } catch {
    // Ignore
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val < 10 && idx > 0 ? val.toFixed(2) : val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
