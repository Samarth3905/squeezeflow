/**
 * Client-side PDF Compressor (Lazy-loads local vendor/pdf-lib & vendor/pdf.js)
 *
 * Modes:
 * - 'lossless': Rebuilds object streams via pdf-lib & optionally strips metadata (keeps crisp selectable text!)
 * - 'balanced': Renders pages to ~120 DPI JPEG q=0.68 via pdf.js & repacks via pdf-lib (great for scanned/image PDFs)
 * - 'strong':   Renders pages to ~96 DPI JPEG q=0.46 via pdf.js & repacks via pdf-lib (maximum size reduction)
 */

let pdfLibPromise = null;
let pdfJsPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-vendor-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') {
        resolve();
        return;
      }
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.vendorSrc = src;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

async function ensurePdfLib() {
  if (window.PDFLib) return window.PDFLib;
  if (!pdfLibPromise) {
    pdfLibPromise = loadScript('vendor/pdf-lib.min.js').then(() => {
      if (!window.PDFLib) throw new Error('PDFLib failed to initialize.');
      return window.PDFLib;
    });
  }
  return pdfLibPromise;
}

async function ensurePdfJs() {
  if (window.pdfjsLib) return window.pdfjsLib;
  if (!pdfJsPromise) {
    pdfJsPromise = loadScript('vendor/pdf.min.js').then(() => {
      if (!window.pdfjsLib) throw new Error('pdf.js failed to initialize.');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
      return window.pdfjsLib;
    });
  }
  return pdfJsPromise;
}

function replacePdfExt(name) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base}-compressed.pdf`;
}

function clearMetadata(pdfDoc) {
  try {
    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('SqueezeFlow');
    pdfDoc.setCreator('');
  } catch {
    // Ignore metadata setters if restricted
  }
}

export async function compressPdf(file, options = {}, onProgress = () => {}) {
  const {
    mode = 'balanced',    // 'lossless' | 'balanced' | 'strong'
    quality = 72,         // 10..95 (used directly in balanced/custom mode!)
    stripMetadata = true,
    keepSmaller = true
  } = options;

  onProgress(5, 'Loading PDF engine...');
  const PDFLib = await ensurePdfLib();
  const inputBytes = await file.arrayBuffer();

  if (mode === 'lossless') {
    onProgress(35, 'Optimizing PDF object streams...');
    const srcDoc = await PDFLib.PDFDocument.load(inputBytes, { ignoreEncryption: true });
    const pageCount = srcDoc.getPageCount();
    if (stripMetadata) clearMetadata(srcDoc);

    onProgress(75, 'Saving optimized structure...');
    const outBytes = await srcDoc.save({
      useObjectStreams: true,
      addDefaultPage: false
    });

    let finalBytes = outBytes;
    let keptOriginal = false;
    if (keepSmaller && outBytes.byteLength >= file.size) {
      finalBytes = new Uint8Array(inputBytes);
      keptOriginal = true;
    }

    onProgress(100, 'Complete');
    return {
      blob: new Blob([finalBytes], { type: 'application/pdf' }),
      outputName: keptOriginal ? file.name : replacePdfExt(file.name),
      outputMime: 'application/pdf',
      meta: {
        pageCount,
        keptOriginal,
        modeLabel: 'Lossless',
        note: keptOriginal
          ? `${pageCount} page${pageCount === 1 ? '' : 's'} · Already compact in lossless mode. Try Balanced or Strong for image-heavy PDFs.`
          : `${pageCount} page${pageCount === 1 ? '' : 's'} · Vector text preserved${stripMetadata ? ' · metadata cleaned' : ''}`
      }
    };
  }

  // Balanced / Strong / Custom image-downsampling modes via pdf.js + pdf-lib
  const pdfjsLib = await ensurePdfJs();
  const clampedQ = Math.min(95, Math.max(10, Number(quality) || 72));
  const preset = mode === 'strong'
    ? { scale: 0.9, jpegQuality: Math.min(0.55, clampedQ / 100), label: 'Maximum' }
    : {
        // Scale smoothly with user's quality slider (0.85x at 10% up to 1.8x at 95%)
        scale: Number((0.85 + ((clampedQ - 10) / 85) * 0.95).toFixed(2)),
        jpegQuality: clampedQ / 100,
        label: 'Custom Quality'
      };

  onProgress(12, 'Parsing PDF pages...');
  const loadingTask = pdfjsLib.getDocument({ data: inputBytes.slice(0) });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;

  const outDoc = await PDFLib.PDFDocument.create();
  if (stripMetadata) clearMetadata(outDoc);

  let thumbnailUrl = null;

  for (let i = 1; i <= pageCount; i += 1) {
    const pct = Math.round(15 + ((i - 1) / pageCount) * 75);
    onProgress(pct, `Compressing page ${i} of ${pageCount}...`);

    const page = await pdf.getPage(i);
    const origViewport = page.getViewport({ scale: 1 });
    const renderViewport = page.getViewport({ scale: preset.scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(renderViewport.width));
    canvas.height = Math.max(1, Math.floor(renderViewport.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;

    // Generate preview thumbnail of page 1
    if (i === 1) {
      const thumbBlob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.6));
      if (thumbBlob) thumbnailUrl = URL.createObjectURL(thumbBlob);
    }

    const jpegBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Failed encoding page ${i}.`))),
        'image/jpeg',
        preset.jpegQuality
      );
    });
    const jpegBytes = await jpegBlob.arrayBuffer();
    const embeddedImage = await outDoc.embedJpg(jpegBytes);

    const newPage = outDoc.addPage([origViewport.width, origViewport.height]);
    newPage.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: origViewport.width,
      height: origViewport.height
    });

    // Release memory promptly for large PDFs
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }

  onProgress(94, 'Assembling compact PDF...');
  const outBytes = await outDoc.save({ useObjectStreams: true });
  await pdf.destroy();

  let finalBytes = outBytes;
  let keptOriginal = false;
  if (keepSmaller && outBytes.byteLength >= file.size) {
    finalBytes = new Uint8Array(inputBytes);
    keptOriginal = true;
  }

  onProgress(100, 'Complete');
  return {
    blob: new Blob([finalBytes], { type: 'application/pdf' }),
    outputName: keptOriginal ? file.name : replacePdfExt(file.name),
    outputMime: 'application/pdf',
    outputUrl: thumbnailUrl,
    meta: {
      pageCount,
      keptOriginal,
      modeLabel: preset.label,
      note: keptOriginal
        ? `${pageCount} page${pageCount === 1 ? '' : 's'} · Original PDF was already smaller than rasterized output.`
        : `${pageCount} page${pageCount === 1 ? '' : 's'} · Quality ${Math.round(preset.jpegQuality * 100)}% · ${preset.scale}× render scale`
    }
  };
}

/**
 * Creates a realistic multi-page sample PDF with embedded bitmap graphics
 * so users can test real PDF compression immediately.
 */
export async function generateSamplePdf() {
  const PDFLib = await ensurePdfLib();
  const doc = await PDFLib.PDFDocument.create();
  doc.setTitle('SqueezeFlow Sample Report');
  doc.setAuthor('SqueezeFlow Demo');

  const colors = [
    ['#1d4ed8', '#38bdf8', 'Page 1 · Quarterly Performance Snapshot'],
    ['#047857', '#34d399', 'Page 2 · Media Delivery & Core Web Vitals'],
    ['#6d28d9', '#c084fc', 'Page 3 · Scanned Graphics Compression Test']
  ];

  for (const [c1, c2, heading] of colors) {
    // Paint a dense PNG bitmap graphic onto each page so raster/image compression shines
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1600;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 1200, 1600);

    const grad = ctx.createLinearGradient(0, 0, 1200, 420);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(60, 60, 1080, 340);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px system-ui, sans-serif';
    ctx.fillText(heading, 110, 220);
    ctx.font = '28px system-ui, sans-serif';
    ctx.fillText('High-resolution embedded bitmap document', 110, 285);

    // Chart bars
    for (let b = 0; b < 8; b += 1) {
      const barH = 140 + ((b * 97) % 360);
      ctx.fillStyle = b % 2 === 0 ? c1 : c2;
      ctx.fillRect(100 + b * 125, 1060 - barH, 86, barH);
    }

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('Sample embedded raster graphic', 100, 1190);
    ctx.font = '26px system-ui, sans-serif';
    ctx.fillStyle = '#64748b';
    for (let line = 0; line < 5; line += 1) {
      ctx.fillText(
        `This line demonstrates how Balanced & Strong PDF modes shrink heavy scans by 60–90% (${line + 1}/5).`,
        100,
        1260 + line * 52
      );
    }

    const pngBlob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    const pngBytes = await pngBlob.arrayBuffer();
    const img = await doc.embedPng(pngBytes);
    const page = doc.addPage([612, 792]);
    page.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  }

  const bytes = await doc.save();
  return new File([bytes], 'sample-report-3pages.pdf', { type: 'application/pdf' });
}
