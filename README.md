# SqueezeFlow — Ad-Monetized Image, Video & PDF Compressor

A fast, zero-build, 100% client-side web app for compressing **images**, **videos**, and **PDFs** directly in the user's browser — engineered specifically for **Google AdSense** (and other display ad networks) with zero server transcoding bills and zero Cumulative Layout Shift (CLS).

## Features
- **Images (JPG, PNG, WebP, GIF, BMP):** Canvas API compression, resize presets (4K, 1080p, 1280p, 800p), format conversion (`Auto`, `WebP`, `JPEG`, `PNG`), automatic EXIF stripping, and interactive **Before / After comparison slider**.
- **Videos (MP4, WebM, MOV):** Native browser `MediaRecorder` + `<canvas>` + Web Audio pipeline (resolution, bitrate presets, FPS, cancel support). Runs **without COOP/COEP headers** so third-party ad networks like Google AdSense work out of the box.
- **PDFs:** Lazy-loaded `pdf-lib` + `pdf.js` stored locally in `vendor/` (fast initial load & works offline!). Supports **Lossless** (preserves selectable text), **Balanced** (scanned/photo PDFs), and **Maximum Shrink** modes plus metadata stripping.
- **Batch ZIP Download:** Lazy-loaded `JSZip` packages all compressed files in one click.
- **Monetization Ready:**
  - 4 reserved-height IAB ad slots (`728×90` top banner, `300×600` sticky sidebar, `336×280` in-queue native card, responsive multiplex footer) to guarantee **0 CLS**.
  - Interactive **Ad Setup & Revenue Estimator** modal (top bar button) to preview **Sponsor Preview**, **IAB Audit Wireframe**, or **Live AdSense** mode, edit your Publisher ID & slot IDs, and copy ready-to-paste snippets.
  - GDPR/CCPA Cookie Consent banner + standalone `privacy.html`, `terms.html`, `about.html`, `contact.html`, `ads.txt`, `robots.txt`, and `sitemap.xml`.

## Run Locally
Because ES modules require HTTP (not `file://`), run any static server from this folder:

```powershell
python3 -m http.server 8080
```
Then open `http://localhost:8080` in Chrome.

## Deploy Free & Start Earning With Ads
1. **Update legal & SEO placeholders:**
   - Replace `yourdomain.com` in `robots.txt` and `sitemap.xml`.
   - Replace `support@yourdomain.com` and `ads@yourdomain.com` in `contact.html`.
2. **Deploy to a free static host:** Upload this entire folder to **Cloudflare Pages**, **Netlify**, **Vercel**, or **GitHub Pages** with a custom domain (required for Google AdSense).
3. **Apply for Google AdSense:** Submit your live domain in [Google AdSense](https://www.google.com/adsense/). Your site already includes:
   - Original informational content (How It Works, Format Table, FAQ)
   - Required `privacy.html`, `terms.html`, `about.html`, `contact.html` pages
   - Cookie consent banner
4. **Activate live ads:**
   - Put your Publisher ID into `ads.txt` (`google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0`).
   - Uncomment the AdSense `<script>` tag in `index.html`.
   - Set `mode: 'adsense'`, `publisherId`, and your 4 ad unit slot IDs in `js/config.js` (or copy them from the **Ad Setup** modal).
5. **Tip for higher earnings:** Target long-tail SEO keywords by adding dedicated landing pages or query links (e.g., "compress PDF to 200KB", "compress video for WhatsApp", "convert PNG to WebP") once your domain is indexed in Google Search Console.
