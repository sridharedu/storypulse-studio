import { V31StudioRuntime } from './v31/V31StudioRuntime';
import { type MaterialPresetId } from './v31/schema';

declare global {
  interface Window {
    renderAtFrame?: (frameIndex: number) => void;
    __STORYPULSE_READY__?: boolean;
    __STORYPULSE_RUNTIME__?: V31StudioRuntime;
  }
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const exportMode = params.get('export') === '1';

  const canvas = document.getElementById('studioCanvas') as HTMLCanvasElement;
  const loadingScreen = document.getElementById('loadingScreen') as HTMLElement;
  const contextWarning = document.getElementById('contextWarning') as HTMLElement;
  const dockShell = document.getElementById('dockShell') as HTMLElement;
  const dockToggle = document.getElementById('dockToggle') as HTMLButtonElement;

  const metaTitle = document.getElementById('metaTitle') as HTMLElement;
  const metaShot = document.getElementById('metaShot') as HTMLElement;
  const metaLens = document.getElementById('metaLens') as HTMLElement;
  const metaDots = document.getElementById('metaDots') as HTMLElement;

  const playBtn = document.getElementById('playBtn') as HTMLButtonElement;
  const scrubber = document.getElementById('scrubber') as HTMLInputElement;
  const frameLabel = document.getElementById('frameLabel') as HTMLElement;
  const filmBtn = document.getElementById('filmBtn') as HTMLButtonElement;
  const audioToggle = document.getElementById('audioToggle') as HTMLButtonElement;
  const aspectBtn = document.getElementById('aspectBtn') as HTMLButtonElement;
  const blinkBtn = document.getElementById('blinkBtn') as HTMLButtonElement;
  const lipSyncBtn = document.getElementById('lipSyncBtn') as HTMLButtonElement;
  const explodeSlider = document.getElementById('explodeSlider') as HTMLInputElement;
  const explodeVal = document.getElementById('explodeVal') as HTMLElement;
  const dofSlider = document.getElementById('dofSlider') as HTMLInputElement;
  const compileForm = document.getElementById('compileForm') as HTMLFormElement;
  const promptInput = document.getElementById('promptInput') as HTMLInputElement;
  const compileStatus = document.getElementById('compileStatus') as HTMLElement;

  const tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.tabBtn'));
  const strips = Array.from(document.querySelectorAll<HTMLElement>('.controlStrip'));
  const bpBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-bp]'));
  const stateBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-state]'));
  const moodBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mood]'));
  const matBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mat]'));
  const camBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cam]'));

  if (exportMode) {
    document.body.classList.add('export-mode');
    dockShell.style.display = 'none';
  }

  // Optional synced mastered 48kHz stereo soundtrack (-14.05 LUFS)
  let audioEl: HTMLAudioElement | null = null;
  let soundOn = true;
  if (!exportMode) {
    audioEl = new Audio('/out/rainbow_clearing_v31_42s.wav');
    audioEl.preload = 'none';
    audioEl.loop = true;
    audioEl.volume = 0.72;
  }

  const syncAudio = (isScene: boolean, playing: boolean, frame: number) => {
    if (!audioEl || exportMode) return;
    if (!isScene || !playing || !soundOn) {
      audioEl.pause();
      return;
    }
    const targetSec = frame / 24;
    if (Math.abs(audioEl.currentTime - targetSec) > 0.6) {
      audioEl.currentTime = targetSec;
    }
    audioEl.play().catch(() => {});
  };

  const runtime = new V31StudioRuntime(canvas, {
    exportMode,
    onContextLost: (lost) => contextWarning.classList.toggle('hidden', !lost),
    onStateChange: (st, meta) => {
      metaTitle.textContent = meta.title;
      metaShot.textContent = meta.shotTitle;
      metaLens.textContent = `${meta.lensMm}mm f/${meta.fStop.toFixed(1)}`;
      metaDots.textContent = `${meta.dotCount} dots`;

      document.body.dataset.mode = st.mode;
      document.body.dataset.framing = st.framingMode;
      document.body.dataset.material = st.materialOverride ?? 'auto';
      document.body.dataset.shot = String(meta.shotIndex);

      playBtn.textContent = st.playing ? 'Pause' : 'Play';
      scrubber.max = String(Math.max(0, st.totalFrames - 1));
      scrubber.value = String(st.frame);
      frameLabel.textContent = `${st.frame} / ${st.totalFrames} · ${(st.frame / 24).toFixed(2)}s`;

      filmBtn.classList.toggle('active', st.mode === 'scene');
      bpBtns.forEach((b) =>
        b.classList.toggle('active', st.mode === 'solo' && b.dataset.bp === st.activeBlueprintId)
      );
      stateBtns.forEach((b) => b.classList.toggle('active', st.mode === 'solo' && b.dataset.state === st.activeStateName));
      moodBtns.forEach((b) => b.classList.toggle('active', b.dataset.mood === st.moodOverride));
      matBtns.forEach((b) => {
        const val = b.dataset.mat === 'auto' ? null : b.dataset.mat;
        b.classList.toggle('active', st.materialOverride === val);
      });
      camBtns.forEach((b) => b.classList.toggle('active', b.dataset.cam === st.cameraView));

      aspectBtn.classList.toggle('active', st.framingMode === 'letterbox');
      aspectBtn.setAttribute('aria-pressed', String(st.framingMode === 'letterbox'));
      aspectBtn.textContent = st.framingMode === 'letterbox' ? '2.39:1 On' : '2.39:1';

      blinkBtn.classList.toggle('active', st.openOverride === null);
      blinkBtn.setAttribute('aria-pressed', String(st.openOverride === null));

      lipSyncBtn.classList.toggle('active', st.lipSyncEnabled);
      lipSyncBtn.setAttribute('aria-pressed', String(st.lipSyncEnabled));

      audioToggle.classList.toggle('active', soundOn);
      audioToggle.textContent = soundOn ? 'Sound On' : 'Muted';

      if (document.activeElement !== explodeSlider) {
        explodeSlider.value = String(Math.round(st.explodedTarget * 100));
      }
      explodeVal.textContent = `${Math.round(meta.effectiveExplode * 100)}%`;

      const errs = st.lastIssues.filter((i) => i.severity === 'error').length;
      const warns = st.lastIssues.filter((i) => i.severity === 'warning').length;
      compileStatus.textContent = `${errs} err · ${warns} warn`;

      syncAudio(st.mode === 'scene', st.playing, st.frame);
    },
  });

  // Tabs
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      tabBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      strips.forEach((s) => s.classList.toggle('hidden', s.dataset.strip !== target));
    });
  });

  // Cast & Film controls
  filmBtn.addEventListener('click', () => runtime.resetToFlagshipFilm());
  bpBtns.forEach((b) => {
    b.addEventListener('click', () => runtime.setMode('solo', b.dataset.bp));
  });
  audioToggle.addEventListener('click', () => {
    soundOn = !soundOn;
    const st = runtime.getState();
    syncAudio(st.mode === 'scene', st.playing, st.frame);
    audioToggle.classList.toggle('active', soundOn);
    audioToggle.textContent = soundOn ? 'Sound On' : 'Muted';
  });

  // Acting & Channels
  stateBtns.forEach((b) => b.addEventListener('click', () => runtime.setStateName(b.dataset.state || 'idle')));
  moodBtns.forEach((b) =>
    b.addEventListener('click', () => runtime.setMoodOverride((b.dataset.mood as 'neutral') || 'neutral'))
  );
  blinkBtn.addEventListener('click', () => {
    const next = runtime.getState().openOverride === null ? 0.1 : null;
    runtime.setOpenOverride(next);
  });
  lipSyncBtn.addEventListener('click', () => runtime.setLipSyncEnabled(!runtime.getState().lipSyncEnabled));

  // Craft & Lens
  matBtns.forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.mat === 'auto' ? null : (b.dataset.mat as MaterialPresetId);
      runtime.setMaterialOverride(v);
    })
  );
  aspectBtn.addEventListener('click', () => {
    const next = runtime.getState().framingMode === 'letterbox' ? 'full_16_9' : 'letterbox';
    runtime.setFramingMode(next);
  });
  explodeSlider.addEventListener('input', () => runtime.setExplodedTarget(Number(explodeSlider.value) / 100));
  dofSlider.addEventListener('input', () => runtime.setDofStrength(Number(dofSlider.value) / 100));

  // Prompt Compiler
  compileForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runtime.compileAndLoadPrompt(promptInput.value);
  });

  // Transport & Camera
  playBtn.addEventListener('click', () => runtime.setPlaying(!runtime.getState().playing));
  scrubber.addEventListener('input', () => {
    runtime.setPlaying(false);
    runtime.seekFrame(Number(scrubber.value) || 0);
  });
  camBtns.forEach((b) =>
    b.addEventListener('click', () => runtime.setCameraView((b.dataset.cam as 'auto') || 'auto'))
  );

  // Collapsible dock + H / Space shortcuts
  let collapsed = false;
  const setCollapsed = (next: boolean) => {
    collapsed = next;
    dockShell.classList.toggle('collapsed', collapsed);
    dockToggle.setAttribute('aria-expanded', String(!collapsed));
    dockToggle.textContent = collapsed ? '▴ Show Controls' : '▾ Hide Controls';
  };
  dockToggle.addEventListener('click', () => setCollapsed(!collapsed));

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === 'h' || e.key === 'H') setCollapsed(!collapsed);
    else if (e.key === ' ') {
      e.preventDefault();
      runtime.setPlaying(!runtime.getState().playing);
    }
  });

  await runtime.init();
  window.__STORYPULSE_RUNTIME__ = runtime;
  window.renderAtFrame = (frameIndex: number) => runtime.renderAtFrame(frameIndex);
  window.__STORYPULSE_READY__ = true;

  loadingScreen.classList.add('hidden');
  window.setTimeout(() => loadingScreen.remove(), 320);

  window.addEventListener('beforeunload', () => {
    audioEl?.pause();
    runtime.dispose();
  });
}

boot().catch((err) => {
  console.error('Rainbow Paper Layers v3.1 boot failed:', err);
  const msg = document.querySelector('#loadingScreen p');
  if (msg) msg.textContent = 'Could not load shadowbox engine. Please reload.';
});
