/**
 * Client-side Image Compressor (Canvas API)
 * Zero external dependencies, instant execution, preserves aspect ratio,
 * strips EXIF metadata automatically, supports WebP/JPEG/PNG output.
 */

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/png': 'png'
};

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Unable to decode image "${file.name}".`));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Browser failed to encode ${mime}.`));
          return;
        }
        resolve(blob);
      },
      mime,
      mime === 'image/png' ? undefined : quality
    );
  });
}

function detectOutputMime(inputMime, requestedFormat) {
  if (requestedFormat && requestedFormat !== 'auto') {
    return requestedFormat;
  }
  // Auto strategy: PNG stays PNG only if small/alpha? Actually WebP shrinks both PNG and JPEG dramatically.
  // Keeping JPEG as JPEG and converting heavy PNG/BMP/GIF to WebP (or JPEG if requested) yields top savings.
  if (inputMime === 'image/jpeg') return 'image/jpeg';
  if (inputMime === 'image/webp') return 'image/webp';
  return 'image/webp';
}

function computeTargetDimensions(width, height, maxDimension) {
  if (!maxDimension || maxDimension <= 0) {
    return { width, height, resized: false };
  }
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width, height, resized: false };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true
  };
}

function replaceExtension(filename, newExt) {
  const dot = filename.lastIndexOf('.');
  const base = dot > 0 ? filename.slice(0, dot) : filename;
  return `${base}-compressed.${newExt}`;
}

export async function compressImage(file, options = {}, onProgress = () => {}) {
  const {
    quality = 75,         // 10..100
    maxDimension = 0,     // 0 = original, else max px width/height
    format = 'auto',      // 'auto' | 'image/jpeg' | 'image/webp' | 'image/png'
    keepSmaller = true    // avoid outputting a larger file if already ultra-optimized
  } = options;

  onProgress(15, 'Decoding image...');
  const { img, url: originalUrl } = await loadImageElement(file);

  const origWidth = img.naturalWidth || img.width;
  const origHeight = img.naturalHeight || img.height;
  const { width, height, resized } = computeTargetDimensions(origWidth, origHeight, Number(maxDimension));

  onProgress(40, 'Resizing & rendering...');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: true });

  const targetMime = detectOutputMime(file.type, format);

  // Fill white background when converting transparent image to JPEG
  if (targetMime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  onProgress(70, 'Encoding compressed file...');
  const q = Math.min(1, Math.max(0.1, Number(quality) / 100));
  let blob = await canvasToBlob(canvas, targetMime, q);
  let outputMime = blob.type || targetMime;
  let keptOriginal = false;

  // If browser doesn't support WebP encoding (rare fallback), fall back to JPEG
  if (targetMime === 'image/webp' && outputMime !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', q);
    outputMime = 'image/jpeg';
  }

  // If user chose Auto and got a larger file, try WebP at the SAME requested quality (never secretly downgrade q!)
  if (keepSmaller && format === 'auto' && !resized && blob.size >= file.size) {
    if (outputMime !== 'image/webp') {
      const webpTry = await canvasToBlob(canvas, 'image/webp', q);
      if (webpTry.size < file.size && webpTry.type === 'image/webp') {
        blob = webpTry;
        outputMime = 'image/webp';
      }
    }
  }

  if (keepSmaller && !resized && format === 'auto' && blob.size >= file.size) {
    blob = file;
    outputMime = file.type || outputMime;
    keptOriginal = true;
  }

  const ext = MIME_EXT[outputMime] || (file.name.split('.').pop() || 'img').toLowerCase();
  const outputName = keptOriginal ? file.name : replaceExtension(file.name, ext);

  // Create lightweight thumbnail preview URL
  const outputUrl = URL.createObjectURL(blob);
  const appliedQ = Math.round(q * 100);
  onProgress(100, 'Complete');

  return {
    blob,
    outputName,
    outputMime,
    originalUrl,
    outputUrl,
    meta: {
      originalDimensions: `${origWidth}×${origHeight}`,
      outputDimensions: `${width}×${height}`,
      resized,
      keptOriginal,
      qualityPct: appliedQ,
      formatLabel: ext.toUpperCase(),
      note: keptOriginal
        ? `Quality ${appliedQ}% · Original was already smaller and preserved.`
        : `EXIF stripped · ${ext.toUpperCase()} · ${outputMime === 'image/png' ? 'Lossless' : `Quality ${appliedQ}%`} · ${origWidth}×${origHeight}${resized ? ` → ${width}×${height}` : ''}`
    }
  };
}

/**
 * Generates a crisp, realistic sample photo canvas Blob so visitors
 * can test image compression with one click.
 */
export async function generateSampleImage() {
  const w = 1920;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Rich photographic-style gradient sky
  const sky = ctx.createLinearGradient(0, 0, w, h);
  sky.addColorStop(0, '#1e3a8a');
  sky.addColorStop(0.35, '#3b82f6');
  sky.addColorStop(0.7, '#f59e0b');
  sky.addColorStop(1, '#ef4444');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Sun glow
  const sun = ctx.createRadialGradient(w * 0.72, h * 0.34, 20, w * 0.72, h * 0.34, 420);
  sun.addColorStop(0, 'rgba(255,252,220,0.95)');
  sun.addColorStop(0.25, 'rgba(253,224,71,0.55)');
  sun.addColorStop(1, 'rgba(253,224,71,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Layered mountain ridges with subtle textures
  const layers = [
    { color: '#312e81', baseY: h * 0.62, amp: 140, freq: 0.0045 },
    { color: '#1e293b', baseY: h * 0.72, amp: 110, freq: 0.0065 },
    { color: '#0f172a', baseY: h * 0.84, amp: 70, freq: 0.009 }
  ];
  layers.forEach((layer, idx) => {
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 24) {
      const y = layer.baseY
        - Math.sin(x * layer.freq + idx * 1.4) * layer.amp
        - Math.cos(x * layer.freq * 2.3 + idx) * (layer.amp * 0.38);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  });

  // Subtle detail grains & bokeh circles to make image realistic to compress
  for (let i = 0; i < 650; i += 1) {
    const x = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * w;
    const y = (Math.sin(i * 78.233) * 43758.5453 % 1 + 1) % 1 * h * 0.6;
    const r = 1 + (i % 4);
    ctx.fillStyle = `rgba(255,255,255,${0.04 + (i % 10) * 0.015})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Watermark badge
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '700 44px system-ui, -apple-system, sans-serif';
  ctx.fillText('SqueezeFlow Sample Photo', 84, 114);
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '400 28px system-ui, -apple-system, sans-serif';
  ctx.fillText('1920 × 1280 PNG · Try dragging quality slider & comparing before / after', 84, 162);

  // Use PNG intentionally so users see dramatic real-world 75–92% compression!
  const blob = await canvasToBlob(canvas, 'image/png');
  return new File([blob], 'sample-landscape-1920x1280.png', { type: 'image/png' });
}
