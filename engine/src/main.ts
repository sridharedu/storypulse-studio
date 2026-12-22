import { RainbowStudioRuntime } from './paper/RainbowStudioRuntime';
import {
  ACTOR_BLUEPRINTS,
  type ActionMode,
  type ActorId,
  type CameraPreset,
  type ExpressionId,
} from './paper/paperKinematics';

declare global {
  interface Window {
    renderAtFrame?: (frameIndex: number) => void;
    __STORYPULSE_READY__?: boolean;
    __STORYPULSE_RUNTIME__?: RainbowStudioRuntime;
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

  const metaActor = document.getElementById('metaActor') as HTMLElement;
  const metaDots = document.getElementById('metaDots') as HTMLElement;
  const metaPhaseSep = document.getElementById('metaPhaseSep') as HTMLElement;
  const metaPhase = document.getElementById('metaPhase') as HTMLElement;

  const playBtn = document.getElementById('playBtn') as HTMLButtonElement;
  const scrubber = document.getElementById('scrubber') as HTMLInputElement;
  const frameLabel = document.getElementById('frameLabel') as HTMLElement;
  const explodeSlider = document.getElementById('explodeSlider') as HTMLInputElement;
  const explodeVal = document.getElementById('explodeVal') as HTMLElement;
  const blinkToggle = document.getElementById('blinkToggle') as HTMLButtonElement;
  const lipSyncToggle = document.getElementById('lipSyncToggle') as HTMLButtonElement;
  const pulseZToggle = document.getElementById('pulseZToggle') as HTMLButtonElement;
  const arcsToggle = document.getElementById('arcsToggle') as HTMLButtonElement;
  const journeyBtn = document.getElementById('journeyBtn') as HTMLButtonElement;
  const audioToggle = document.getElementById('audioToggle') as HTMLButtonElement;
  const download4kBtn = document.getElementById('download4kBtn') as HTMLAnchorElement;

  const tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.tabBtn'));
  const strips = Array.from(document.querySelectorAll<HTMLElement>('.controlStrip'));
  const actorBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-actor]'));
  const actionBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-action]'));
  const exprBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-expr]'));
  const camBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cam]'));

  if (exportMode) {
    dockShell.classList.add('export-hidden');
  }

  // Optional synced storybook chime audio for interactive Journey Act playback
  let chimeAudio: HTMLAudioElement | null = null;
  let audioEnabled = true;
  if (!exportMode) {
    chimeAudio = new Audio('/out/rainbow_chime_50s.wav');
    chimeAudio.preload = 'none';
    chimeAudio.loop = true;
    chimeAudio.volume = 0.65;
  }

  const syncAudioState = (isJourney: boolean, isPlaying: boolean, frame: number) => {
    if (!chimeAudio || exportMode) return;
    if (!isJourney || !isPlaying || !audioEnabled) {
      chimeAudio.pause();
      return;
    }
    const targetSec = frame / 24;
    if (Math.abs(chimeAudio.currentTime - targetSec) > 0.6) {
      chimeAudio.currentTime = targetSec;
    }
    chimeAudio.play().catch(() => {
      // Ignore autoplay blocks until next user interaction
    });
  };

  // Reveal 4K download link only when rendered MP4 exists on server
  if (!exportMode) {
    fetch('/out/rainbow_paper_act_4k_50s.mp4', { method: 'HEAD' })
      .then((res) => {
        if (res.ok) download4kBtn.classList.remove('hidden');
      })
      .catch(() => {});
  }

  const runtime = new RainbowStudioRuntime(canvas, {
    onContextLost: (lost) => {
      contextWarning.classList.toggle('hidden', !lost);
    },
    onStateChange: (st, meta) => {
      const bp = ACTOR_BLUEPRINTS[st.actor];
      const isJourney = st.mode === 'journey';
      metaActor.textContent = isJourney ? 'Journey Act' : bp.label;
      metaDots.textContent = isJourney ? '5 actors' : `${meta.dotCount} dots`;
      const phaseTxt = isJourney ? (meta.beatTitle || meta.jumpPhaseLabel || '') : (meta.jumpPhaseLabel || '');
      if (phaseTxt) {
        metaPhaseSep.style.display = 'inline';
        metaPhase.textContent = phaseTxt;
      } else {
        metaPhaseSep.style.display = 'none';
        metaPhase.textContent = '';
      }

      document.body.dataset.mode = st.mode;
      document.body.dataset.actor = st.actor;
      document.body.dataset.action = st.action;
      document.body.dataset.camera = st.cameraPreset;
      document.body.dataset.expression = st.expression;

      playBtn.textContent = st.playing ? 'Pause' : 'Play';
      scrubber.max = String(Math.max(0, st.totalFrames - 1));
      scrubber.value = String(st.frame);
      frameLabel.textContent = `${st.frame} / ${st.totalFrames} · ${(st.frame / 24).toFixed(2)}s`;

      actorBtns.forEach((b) => b.classList.toggle('active', !isJourney && b.dataset.actor === st.actor));
      actionBtns.forEach((b) => {
        const mode = b.dataset.action as ActionMode;
        b.textContent = bp.actionLabels[mode] ?? mode;
        b.classList.toggle('active', !isJourney && mode === st.action);
      });
      journeyBtn.classList.toggle('active', isJourney);
      audioToggle.classList.toggle('hidden', !isJourney);
      audioToggle.classList.toggle('active', audioEnabled);
      audioToggle.setAttribute('aria-pressed', String(audioEnabled));
      audioToggle.textContent = audioEnabled ? 'Chimes On' : 'Chimes Off';

      exprBtns.forEach((b) => b.classList.toggle('active', b.dataset.expr === st.expression));
      camBtns.forEach((b) => b.classList.toggle('active', b.dataset.cam === st.cameraPreset));

      blinkToggle.classList.toggle('active', st.autoBlink);
      blinkToggle.setAttribute('aria-pressed', String(st.autoBlink));
      lipSyncToggle.classList.toggle('active', st.lipSyncDemo);
      lipSyncToggle.setAttribute('aria-pressed', String(st.lipSyncDemo));
      pulseZToggle.classList.toggle('active', st.pulseZEnabled && st.explodedTarget < 0.002);
      pulseZToggle.setAttribute('aria-pressed', String(st.pulseZEnabled));
      arcsToggle.classList.toggle('active', st.showMotionArcs);
      arcsToggle.setAttribute('aria-pressed', String(st.showMotionArcs));

      const manualPct = Math.round(st.explodedTarget * 100);
      const effPct = Math.round(meta.effectiveExplode * 100);
      if (document.activeElement !== explodeSlider) {
        explodeSlider.value = String(manualPct > 0 ? manualPct : 0);
      }
      explodeVal.textContent = `${effPct}%`;

      syncAudioState(isJourney, st.playing, st.frame);
    },
  });

  // Wire tabs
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

  // Wire actors, actions, Journey Act, audio, expressions, camera presets
  actorBtns.forEach((btn) => {
    btn.addEventListener('click', () => runtime.setActor(btn.dataset.actor as ActorId));
  });
  actionBtns.forEach((btn) => {
    btn.addEventListener('click', () => runtime.setAction(btn.dataset.action as ActionMode));
  });
  journeyBtn.addEventListener('click', () => {
    runtime.setMode('journey');
    runtime.setPlaying(true);
  });
  audioToggle.addEventListener('click', () => {
    audioEnabled = !audioEnabled;
    const st = runtime.getState();
    syncAudioState(st.mode === 'journey', st.playing, st.frame);
    audioToggle.classList.toggle('active', audioEnabled);
    audioToggle.setAttribute('aria-pressed', String(audioEnabled));
    audioToggle.textContent = audioEnabled ? 'Chimes On' : 'Chimes Off';
  });
  exprBtns.forEach((btn) => {
    btn.addEventListener('click', () => runtime.setExpression(btn.dataset.expr as ExpressionId));
  });
  camBtns.forEach((btn) => {
    btn.addEventListener('click', () => runtime.setCameraPreset(btn.dataset.cam as CameraPreset));
  });

  // Wire toggles & sliders
  blinkToggle.addEventListener('click', () => runtime.setAutoBlink(!runtime.getState().autoBlink));
  lipSyncToggle.addEventListener('click', () => runtime.setLipSyncDemo(!runtime.getState().lipSyncDemo));
  pulseZToggle.addEventListener('click', () => {
    const next = !runtime.getState().pulseZEnabled;
    if (next) runtime.setExplodedTarget(0); // Return control to auto 30-50% pulse wave
    runtime.setPulseZEnabled(next);
  });
  arcsToggle.addEventListener('click', () => runtime.setShowMotionArcs(!runtime.getState().showMotionArcs));
  explodeSlider.addEventListener('input', () => {
    runtime.setExplodedTarget(Number(explodeSlider.value) / 100);
  });

  // Wire transport controls
  playBtn.addEventListener('click', () => {
    runtime.setPlaying(!runtime.getState().playing);
  });
  scrubber.addEventListener('input', () => {
    runtime.setPlaying(false);
    runtime.seekFrame(Number(scrubber.value) || 0);
  });

  // Collapsible dock + H shortcut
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
    if (e.key === 'h' || e.key === 'H') {
      setCollapsed(!collapsed);
    } else if (e.key === ' ') {
      e.preventDefault();
      runtime.setPlaying(!runtime.getState().playing);
    }
  });

  await runtime.init();

  window.__STORYPULSE_RUNTIME__ = runtime;
  window.renderAtFrame = (frameIndex: number) => {
    runtime.renderAtFrame(frameIndex);
  };
  window.__STORYPULSE_READY__ = true;

  loadingScreen.classList.add('hidden');
  window.setTimeout(() => {
    loadingScreen.remove();
  }, 320);

  window.addEventListener('beforeunload', () => {
    chimeAudio?.pause();
    runtime.dispose();
  });
}

boot().catch((err) => {
  console.error('Rainbow Paper Layers Studio boot failed:', err);
  const msg = document.querySelector('#loadingScreen p');
  if (msg) msg.textContent = 'Could not load 3D rigs. Please reload the page.';
});
