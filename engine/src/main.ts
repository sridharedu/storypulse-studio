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
  const arcsToggle = document.getElementById('arcsToggle') as HTMLButtonElement;

  const tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.tabBtn'));
  const strips = Array.from(document.querySelectorAll<HTMLElement>('.controlStrip'));
  const actorBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-actor]'));
  const actionBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-action]'));
  const exprBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-expr]'));
  const camBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cam]'));

  if (exportMode) {
    dockShell.classList.add('export-hidden');
  }

  const runtime = new RainbowStudioRuntime(canvas, {
    onContextLost: (lost) => {
      contextWarning.classList.toggle('hidden', !lost);
    },
    onStateChange: (st, meta) => {
      const bp = ACTOR_BLUEPRINTS[st.actor];
      metaActor.textContent = bp.label;
      metaDots.textContent = `${meta.dotCount} dots`;
      if (meta.jumpPhaseLabel) {
        metaPhaseSep.style.display = 'inline';
        metaPhase.textContent = meta.jumpPhaseLabel;
      } else {
        metaPhaseSep.style.display = 'none';
        metaPhase.textContent = '';
      }

      document.body.dataset.actor = st.actor;
      document.body.dataset.action = st.action;
      document.body.dataset.camera = st.cameraPreset;
      document.body.dataset.expression = st.expression;

      playBtn.textContent = st.playing ? 'Pause' : 'Play';
      scrubber.max = String(Math.max(0, st.totalFrames - 1));
      scrubber.value = String(st.frame);
      frameLabel.textContent = `${st.frame} / ${st.totalFrames} · ${(st.frame / 24).toFixed(2)}s`;

      actorBtns.forEach((b) => b.classList.toggle('active', b.dataset.actor === st.actor));
      actionBtns.forEach((b) => {
        const mode = b.dataset.action as ActionMode;
        b.textContent = bp.actionLabels[mode] ?? mode;
        b.classList.toggle('active', mode === st.action);
      });
      exprBtns.forEach((b) => b.classList.toggle('active', b.dataset.expr === st.expression));
      camBtns.forEach((b) => b.classList.toggle('active', b.dataset.cam === st.cameraPreset));

      blinkToggle.classList.toggle('active', st.autoBlink);
      blinkToggle.setAttribute('aria-pressed', String(st.autoBlink));
      lipSyncToggle.classList.toggle('active', st.lipSyncDemo);
      lipSyncToggle.setAttribute('aria-pressed', String(st.lipSyncDemo));
      arcsToggle.classList.toggle('active', st.showMotionArcs);
      arcsToggle.setAttribute('aria-pressed', String(st.showMotionArcs));

      const pct = Math.round(st.explodedTarget * 100);
      if (document.activeElement !== explodeSlider) {
        explodeSlider.value = String(pct);
      }
      explodeVal.textContent = `${pct}%`;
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

  // Wire actors, actions, expressions, camera presets
  actorBtns.forEach((btn) => {
    btn.addEventListener('click', () => runtime.setActor(btn.dataset.actor as ActorId));
  });
  actionBtns.forEach((btn) => {
    btn.addEventListener('click', () => runtime.setAction(btn.dataset.action as ActionMode));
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

  window.addEventListener('beforeunload', () => runtime.dispose());
}

boot().catch((err) => {
  console.error('Rainbow Paper Layers Studio boot failed:', err);
  const msg = document.querySelector('#loadingScreen p');
  if (msg) msg.textContent = 'Could not load 3D rigs. Please reload the page.';
});
