/**
 * Client-side Video Compressor (Canvas + MediaRecorder + Web Audio)
 * Works without COOP/COEP headers so Google AdSense & third-party ad networks
 * stay 100% compatible!
 */

const MIME_CANDIDATES = [
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4 (H.264)' },
  { mime: 'video/mp4;codecs=avc1', ext: 'mp4', label: 'MP4 (H.264)' },
  { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM (VP9)' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM (VP8)' },
  { mime: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM (VP9)' },
  { mime: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM (VP8)' },
  { mime: 'video/webm', ext: 'webm', label: 'WebM' }
];

export function detectBestVideoFormat(preferred = 'auto') {
  if (typeof MediaRecorder === 'undefined') {
    return null;
  }
  const candidates = preferred === 'webm'
    ? MIME_CANDIDATES.filter((c) => c.ext === 'webm')
    : preferred === 'mp4'
      ? [...MIME_CANDIDATES.filter((c) => c.ext === 'mp4'), ...MIME_CANDIDATES.filter((c) => c.ext === 'webm')]
      : MIME_CANDIDATES;

  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mime)) {
        return c;
      }
    } catch {
      // Skip unsupported MIME query
    }
  }
  return { mime: '', ext: 'webm', label: 'WebM' };
}

function computeVideoSize(origW, origH, maxHeight) {
  if (!maxHeight || origH <= maxHeight) {
    // Ensure even dimensions for codec compatibility
    return {
      width: Math.max(2, origW - (origW % 2)),
      height: Math.max(2, origH - (origH % 2))
    };
  }
  const scale = maxHeight / origH;
  const w = Math.max(2, Math.round((origW * scale) / 2) * 2);
  const h = Math.max(2, Math.round((origH * scale) / 2) * 2);
  return { width: w, height: h };
}

function replaceVideoExt(name, ext) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base}-compressed.${ext}`;
}

export async function compressVideo(file, options = {}, onProgress = () => {}, signal = null) {
  const {
    maxHeight = 0,            // 0 = original, 1080, 720, 480, 360
    fps = 30,                 // 30, 24, 15
    quality = 70,             // 10..95 smooth bitrate curve
    preferredFormat = 'auto'
  } = options;

  const formatInfo = detectBestVideoFormat(preferredFormat);
  if (!formatInfo) {
    throw new Error('Your browser does not support MediaRecorder video compression.');
  }

  onProgress(4, 'Reading video metadata...');
  const srcUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = srcUrl;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.muted = true; // Allow reliable programmatic play()

  await new Promise((resolve, reject) => {
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error(`Unable to decode video "${file.name}". Try MP4 or WebM.`));
    };
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('error', onError);
  });

  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  const origW = video.videoWidth || 1280;
  const origH = video.videoHeight || 720;
  const { width, height } = computeVideoSize(origW, origH, Number(maxHeight));

  // Smooth bitrate curve (bits per second) mapped directly to the user's 10–95% quality slider
  const clampedQ = Math.min(95, Math.max(10, Number(quality) || 70));
  const pixelFactor = (width * height) / (1280 * 720);
  // 10% -> ~350 kbps @ 720p, 50% -> ~1,400 kbps @ 720p, 70% -> ~2,400 kbps @ 720p, 95% -> ~4,500 kbps @ 720p
  const norm = (clampedQ - 10) / 85;
  const baseBps = 350_000 + Math.pow(norm, 1.45) * 4_150_000;
  const videoBitsPerSecond = Math.round(Math.max(200_000, Math.min(8_000_000, baseBps * Math.max(0.45, Math.min(2.4, pixelFactor)))));
  const audioBitsPerSecond = clampedQ < 35 ? 64_000 : clampedQ > 75 ? 128_000 : 96_000;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });

  // Capture poster frame thumbnail before transcoding
  let posterUrl = null;
  try {
    video.currentTime = Math.min(0.2, duration * 0.1 || 0);
    await new Promise((res) => {
      const done = () => { video.removeEventListener('seeked', done); res(); };
      video.addEventListener('seeked', done);
      setTimeout(done, 400);
    });
    ctx.drawImage(video, 0, 0, width, height);
    const thumbBlob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.7));
    if (thumbBlob) posterUrl = URL.createObjectURL(thumbBlob);
    video.currentTime = 0;
    await new Promise((res) => {
      const done = () => { video.removeEventListener('seeked', done); res(); };
      video.addEventListener('seeked', done);
      setTimeout(done, 400);
    });
  } catch {
    // Non-fatal thumbnail failure
  }

  const stream = canvas.captureStream(Number(fps) || 30);

  // Attempt to preserve original audio track cleanly without speakers blasting
  let audioCtx = null;
  let hasAudio = false;
  try {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioContextCtor && (video.mozHasAudio || Boolean(video.webkitAudioDecodedByteCount) || (video.audioTracks && video.audioTracks.length > 0))) {
      audioCtx = new AudioContextCtor();
      const source = audioCtx.createMediaElementSource(video);
      const dest = audioCtx.createMediaStreamDestination();
      source.connect(dest);
      // Do NOT connect to audioCtx.destination so compression runs silently
      const audioTrack = dest.stream.getAudioTracks()[0];
      if (audioTrack) {
        stream.addTrack(audioTrack);
        hasAudio = true;
        video.muted = false;
      }
    }
  } catch {
    // Keep silent video track if browser restricts Web Audio element routing
    video.muted = true;
  }

  const recorderOpts = {
    videoBitsPerSecond,
    ...(hasAudio ? { audioBitsPerSecond } : {}),
    ...(formatInfo.mime ? { mimeType: formatInfo.mime } : {})
  };

  let recorder;
  try {
    recorder = new MediaRecorder(stream, recorderOpts);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const chunks = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  let rafId = null;
  let aborted = false;

  const stopEverything = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    try { video.pause(); } catch {}
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {}
    stream.getTracks().forEach((t) => {
      try { t.stop(); } catch {}
    });
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  };

  const onAbort = () => {
    aborted = true;
    stopEverything();
  };
  if (signal) {
    if (signal.aborted) {
      URL.revokeObjectURL(srcUrl);
      throw new DOMException('Cancelled', 'AbortError');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  onProgress(8, `Encoding ${width}×${height} ${formatInfo.label}...`);

  const blobPromise = new Promise((resolve, reject) => {
    recorder.onerror = (e) => reject(new Error(e.error?.message || 'Video encoding failed.'));
    recorder.onstop = () => {
      if (aborted) {
        reject(new DOMException('Cancelled', 'AbortError'));
        return;
      }
      const outMime = recorder.mimeType || formatInfo.mime || 'video/webm';
      resolve(new Blob(chunks, { type: outMime }));
    };
  });

  const drawFrame = () => {
    if (aborted || video.paused || video.ended) return;
    ctx.drawImage(video, 0, 0, width, height);
    if (duration > 0) {
      const pct = Math.min(96, Math.max(8, Math.round(8 + (video.currentTime / duration) * 88)));
      onProgress(pct, `Transcoding ${video.currentTime.toFixed(1)}s / ${duration.toFixed(1)}s`);
    }
    rafId = requestAnimationFrame(drawFrame);
  };

  recorder.start(250);
  video.addEventListener('ended', () => {
    ctx.drawImage(video, 0, 0, width, height);
    onProgress(98, 'Finalizing video container...');
    setTimeout(stopEverything, 120);
  }, { once: true });

  try {
    await video.play();
    drawFrame();
  } catch (err) {
    stopEverything();
    URL.revokeObjectURL(srcUrl);
    if (signal) signal.removeEventListener('abort', onAbort);
    throw new Error('Playback blocked by browser while encoding. Try clicking Compress again.');
  }

  let outputBlob;
  try {
    outputBlob = await blobPromise;
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
    URL.revokeObjectURL(srcUrl);
  }

  const outExt = (outputBlob.type || '').includes('mp4') ? 'mp4' : 'webm';
  onProgress(100, 'Complete');

  return {
    blob: outputBlob,
    outputName: replaceVideoExt(file.name, outExt),
    outputMime: outputBlob.type || `video/${outExt}`,
    outputUrl: posterUrl,
    meta: {
      originalDimensions: `${origW}×${origH}`,
      outputDimensions: `${width}×${height}`,
      duration: duration ? `${duration.toFixed(1)}s` : '—',
      formatLabel: outExt.toUpperCase(),
      note: `Quality ${clampedQ}% · ${origW}×${origH} → ${width}×${height} · ${Math.round(videoBitsPerSecond / 1000)} kbps · ${fps} fps · ${outExt.toUpperCase()}${hasAudio ? ' + audio' : ''}`
    }
  };
}

/**
 * Generates a real 3-second high-bitrate animated WebM video sample in the browser
 * so visitors can test real video compression with one click.
 */
export async function generateSampleVideo() {
  const formatInfo = detectBestVideoFormat('webm');
  if (!formatInfo) {
    throw new Error('Video sample generation requires MediaRecorder support.');
  }

  const w = 1280;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });

  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, {
    ...(formatInfo.mime ? { mimeType: formatInfo.mime } : {}),
    videoBitsPerSecond: 6_500_000 // Intentionally high bitrate so compression shows huge savings!
  });

  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };

  const done = new Promise((resolve) => {
    recorder.onstop = () => {
      const mime = recorder.mimeType || formatInfo.mime || 'video/webm';
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      resolve(new File([new Blob(chunks, { type: mime })], `sample-hd-clip.${ext}`, { type: mime }));
    };
  });

  recorder.start();
  const totalMs = 2400;
  const start = performance.now();

  await new Promise((resolve) => {
    const tick = () => {
      const elapsed = performance.now() - start;
      const t = elapsed / 1000;

      // Dynamic colorful moving background
      const hue = (t * 90) % 360;
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, `hsl(${hue}, 78%, 45%)`);
      grad.addColorStop(1, `hsl(${(hue + 85) % 360}, 78%, 22%)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Animated circles
      for (let i = 0; i < 12; i += 1) {
        const x = w / 2 + Math.cos(t * 1.8 + i * 0.55) * (160 + i * 28);
        const y = h / 2 + Math.sin(t * 2.2 + i * 0.8) * (120 + i * 18);
        ctx.fillStyle = `rgba(255,255,255,${0.18 + (i % 3) * 0.1})`;
        ctx.beginPath();
        ctx.arc(x, y, 24 + (i % 4) * 14, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 54px system-ui, sans-serif';
      ctx.fillText('SqueezeFlow HD Video Sample', 84, 130);
      ctx.font = '32px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(`1280 × 720 · ${t.toFixed(1)}s / 2.4s · High-bitrate source`, 84, 184);

      if (elapsed < totalMs) {
        requestAnimationFrame(tick);
      } else {
        resolve();
      }
    };
    tick();
  });

  recorder.stop();
  stream.getTracks().forEach((t) => t.stop());
  return done;
}
