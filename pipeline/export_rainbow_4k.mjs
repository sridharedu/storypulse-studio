/**
 * Deterministic High-Speed JPEG (0.95) 1080p WebGL2 Capture -> 4K (3840x2160) Lanczos MP4 Master Exporter.
 * Serves the production build (`engine/dist/` + `/assets/`, `/scenes/`, `/out/`) from an isolated
 * in-process HTTP server on an ephemeral port so dev-server edits or restarts can never interrupt export.
 * Guarantees ZERO HUD overlays via `?export=1&act=journey`.
 *
 * Usage:
 *   node pipeline/export_rainbow_4k.mjs                  # Full 1200 frames (50.0s @ 24fps)
 *   node pipeline/export_rainbow_4k.mjs --frames 48      # Quick smoke test
 *   node pipeline/export_rainbow_4k.mjs --start 600 --frames 600 --out out/part2.mp4
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(STUDIO_ROOT, 'engine', 'dist');
const OUT_DIR = path.join(STUDIO_ROOT, 'out');
const DEFAULT_OUT_MP4 = path.join(OUT_DIR, 'rainbow_paper_act_4k_50s.mp4');
const AUDIO_WAV = path.join(OUT_DIR, 'rainbow_chime_50s.wav');

const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
};

const args = process.argv.slice(2);
const numArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 ? Math.max(0, Number(args[idx + 1])) : fallback;
};
const strArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};

const totalFrames = Math.max(1, numArg('--frames', 1200));
const startFrame = Math.max(0, numArg('--start', 0));
const outArg = strArg('--out', '');
const OUT_MP4 = outArg ? path.resolve(STUDIO_ROOT, outArg) : DEFAULT_OUT_MP4;

const FPS = 24;
const CAP_W = 1920;
const CAP_H = 1080;

function startIsolatedStaticServer() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error(`Missing production build at ${DIST_DIR}. Run npm run build first.`);
  }

  const mounts = [
    ['/assets/', path.join(STUDIO_ROOT, 'assets')],
    ['/scenes/', path.join(STUDIO_ROOT, 'scenes')],
    ['/out/', OUT_DIR],
  ];

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0];
      let target = null;

      for (const [prefix, dirPath] of mounts) {
        if (rawUrl.startsWith(prefix)) {
          const rel = decodeURIComponent(rawUrl.slice(prefix.length)).replace(/^\/+/, '');
          const candidate = path.resolve(dirPath, rel);
          if (!candidate.startsWith(path.resolve(dirPath))) {
            res.statusCode = 403;
            res.end('Forbidden');
            return;
          }
          target = candidate;
          break;
        }
      }

      if (!target) {
        const clean = decodeURIComponent(rawUrl).replace(/^\/+/, '');
        const candidate = path.resolve(DIST_DIR, clean || 'index.html');
        if (!candidate.startsWith(path.resolve(DIST_DIR))) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        target = fs.existsSync(candidate) && fs.statSync(candidate).isFile()
          ? candidate
          : path.join(DIST_DIR, 'index.html');
      }

      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        const ext = path.extname(target).toLowerCase();
        res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream');
        fs.createReadStream(target).pipe(res);
      } else {
        res.statusCode = 404;
        res.end('Not Found');
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(OUT_MP4), { recursive: true });
  if (!fs.existsSync(AUDIO_WAV)) {
    throw new Error(`Missing audio bed: ${AUDIO_WAV}. Run python3 pipeline/build_rainbow_chime_audio.py first.`);
  }

  const { server, port } = await startIsolatedStaticServer();
  const url = `http://127.0.0.1:${port}/?export=1&act=journey`;
  console.log(`Serving isolated production bundle on ${url}`);

  const durSec = (totalFrames / FPS).toFixed(3);
  const startSec = (startFrame / FPS).toFixed(3);
  const tmpMp4 = `${OUT_MP4}.tmp.mp4`;
  const ffLogPath = path.join(OUT_DIR, 'export_4k_ffmpeg.log');
  const ffLogFd = fs.openSync(ffLogPath, 'w');

  const ffArgs = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'mjpeg',
    '-r', String(FPS),
    '-i', '-',
    '-ss', startSec,
    '-t', durSec,
    '-i', AUDIO_WAV,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-vf', 'scale=3840:2160:flags=lanczos',
    '-c:v', 'libx264',
    '-preset', 'fast',
    '-crf', '16',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '256k',
    '-ar', '48000',
    '-movflags', '+faststart',
    '-shortest',
    tmpMp4,
  ];

  console.log(`Starting high-speed JPEG 0.95 1080p->4K Lanczos export: ${totalFrames} frames @ ${FPS}fps (${durSec}s, start=${startFrame})`);
  const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', ffLogFd] });

  const ffDone = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => {
      fs.closeSync(ffLogFd);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code} (see ${ffLogPath})`));
    });
  });

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const t0 = Date.now();
  try {
    const page = await browser.newPage({ viewport: { width: CAP_W, height: CAP_H }, deviceScaleFactor: 1 });
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('[browser]', msg.text());
    });
    page.on('pageerror', (err) => console.error('[pageerror]', err.message));
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction('window.__STORYPULSE_READY__ === true', { timeout: 60000 });

    for (let i = 0; i < totalFrames; i++) {
      const f = startFrame + i;
      const b64 = await page.evaluate((frameIdx) => {
        window.renderAtFrame(frameIdx);
        const c = document.getElementById('studioCanvas');
        return c.toDataURL('image/jpeg', 0.95).split(',')[1];
      }, f);

      const buf = Buffer.from(b64, 'base64');
      if (!ff.stdin.write(buf)) {
        await new Promise((res) => ff.stdin.once('drain', res));
      }

      if (i === 0 || (i + 1) % 48 === 0 || i === totalFrames - 1) {
        const elapsed = (Date.now() - t0) / 1000;
        const rate = (i + 1) / Math.max(0.01, elapsed);
        const eta = (totalFrames - i - 1) / Math.max(0.01, rate);
        console.log(
          `Frame ${i + 1}/${totalFrames} (${(((i + 1) / totalFrames) * 100).toFixed(1)}%, t=${(f / FPS).toFixed(2)}s) · ${rate.toFixed(2)} fps · ETA ${eta.toFixed(0)}s`
        );
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  ff.stdin.end();
  await ffDone;
  fs.renameSync(tmpMp4, OUT_MP4);
  const sz = fs.statSync(OUT_MP4).size;
  const totalSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`EXPORT_4K_SUCCESS -> ${OUT_MP4} (${(sz / 1024 / 1024).toFixed(2)} MB) in ${totalSec}s`);
}

main().catch((err) => {
  console.error('EXPORT_4K_FAILED:', err);
  process.exit(1);
});
