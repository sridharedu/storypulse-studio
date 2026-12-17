import { DeterministicClock } from './core/DeterministicClock';
import { StudioRuntime } from './core/StudioRuntime';

declare global {
  interface Window {
    renderAtFrame?: (frameIndex: number) => void;
    __STORYPULSE_READY__?: boolean;
    __STORYPULSE_RUNTIME__?: StudioRuntime;
  }
}

async function boot(): Promise<void> {
  const opts = DeterministicClock.parseRuntimeOptions();
  const canvas = document.getElementById('studioCanvas') as HTMLCanvasElement;
  const hud = document.getElementById('previewHud') as HTMLElement;
  const playBtn = document.getElementById('playBtn') as HTMLButtonElement;
  const scrubber = document.getElementById('scrubber') as HTMLInputElement;
  const frameLabel = document.getElementById('frameLabel') as HTMLElement;

  const runtime = new StudioRuntime(canvas, opts);
  await runtime.init();

  window.__STORYPULSE_RUNTIME__ = runtime;
  window.renderAtFrame = (frameIndex: number) => {
    runtime.renderAtFrame(frameIndex);
  };
  window.__STORYPULSE_READY__ = true;

  if (opts.exportMode) {
    // ?export=1 mode: zero requestAnimationFrame, 100% deterministic frame stepping
    hud.classList.add('hidden');
    runtime.renderAtFrame(0);
    return;
  }

  let curFrame = 0;
  let playing = true;
  let lastTs = performance.now();

  scrubber.max = String(Math.max(0, runtime.clock.totalFrames - 1));
  playBtn.textContent = playing ? 'Pause' : 'Play';

  const updateHud = () => {
    scrubber.value = String(curFrame);
    frameLabel.textContent = `${curFrame} / ${runtime.clock.totalFrames} (${(curFrame / 24).toFixed(2)}s)`;
  };

  playBtn.addEventListener('click', () => {
    playing = !playing;
    playBtn.textContent = playing ? 'Pause' : 'Play';
    lastTs = performance.now();
  });

  scrubber.addEventListener('input', () => {
    playing = false;
    playBtn.textContent = 'Play';
    curFrame = Math.max(0, Math.min(runtime.clock.totalFrames - 1, Number(scrubber.value) || 0));
    updateHud();
    runtime.renderAtFrame(curFrame);
  });

  const tick = (now: number) => {
    if (playing) {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      if (dt >= 1 / 24) {
        curFrame = (curFrame + Math.floor(dt * 24)) % runtime.clock.totalFrames;
        lastTs = now;
        updateHud();
        runtime.renderAtFrame(curFrame);
      }
    }
    requestAnimationFrame(tick);
  };

  runtime.renderAtFrame(0);
  updateHud();
  requestAnimationFrame(tick);
}

boot().catch((err) => {
  console.error('StoryPulse boot failed:', err);
});
