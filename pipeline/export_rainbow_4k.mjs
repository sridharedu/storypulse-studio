/**
 * Deterministic Lossless PNG 1080p WebGL2 Capture -> 4K (3840x2160) Lanczos MP4 Master Exporter.
 * Connects to the running dev server (`http://127.0.0.1:3000/?export=1&act=journey`),
 * renders all 1,200 exact 24fps frames via window.renderAtFrame(f), pipes lossless PNGs directly
 * into FFmpeg (`scale=3840:2160:flags=lanczos`), and muxes the 48kHz stereo storybook chime WAV.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(STUDIO_ROOT, 'out');
const OUT_MP4 = path.join(OUT_DIR, 'rainbow_paper_act_4k_50s.mp4');
const AUDIO_WAV = path.join(OUT_DIR, 'rainbow_chime_50s.wav');

const require = createRequire(import.meta.url);
const { chromium } = require('/usr/local/share/bun-global/node_modules/playwright');

const args = process.argv.slice(2);
const numArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 ? Math.max(1, Number(args[idx + 1]) || fallback) : fallback;
};
const totalFrames = numArg('--frames', 1200);
const startFrame = args.includes('--start') ? Math.max(0, Number(args[args.indexOf('--start') + 1]) || 0) : 0;
const url = 'http://127.0.0.1:3000/?export=1&act=journey';

const FPS = 24;
const CAP_W = 1920;
const CAP_H = 1080;

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(path.join(OUT_DIR, '_export_chunks'), { recursive: true, force: true });
  if (!fs.existsSync(AUDIO_WAV)) {
    throw new Error(`Missing audio bed: ${AUDIO_WAV}. Run python3 pipeline/build_rainbow_chime_audio.py first.`);
  }

  const durSec = (totalFrames / FPS).toFixed(3);
  const startSec = (startFrame / FPS).toFixed(3);
  const tmpMp4 = path.join(OUT_DIR, 'rainbow_paper_act_4k_50s.tmp.mp4');
  const ffLogPath = path.join(OUT_DIR, 'export_4k_ffmpeg.log');
  const ffLogFd = fs.openSync(ffLogPath, 'w');

  const ffArgs = [
    '-y',
    '-f', 'image2pipe',
    '-vcodec', 'png',
    '-r', String(FPS),
    '-i', '-',
    '-ss', startSec,
    '-t', durSec,
    '-i', AUDIO_WAV,
    '-map', '0:v:0',
    '-map', '1:a:0',
    '-vf', 'scale=3840:2160:flags=lanczos',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '256k',
    '-ar', '48000',
    '-movflags', '+faststart',
    '-shortest',
    tmpMp4,
  ];

  console.log(`Starting lossless PNG 1080p->4K Lanczos export: ${totalFrames} frames @ ${FPS}fps (${durSec}s)`);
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
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction('window.__STORYPULSE_READY__ === true', { timeout: 60000 });

    for (let i = 0; i < totalFrames; i++) {
      const f = startFrame + i;
      const b64 = await page.evaluate((frameIdx) => {
        window.renderAtFrame(frameIdx);
        const c = document.getElementById('studioCanvas');
        return c.toDataURL('image/png').split(',')[1];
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
