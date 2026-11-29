// Tumbleworks main: wires the physics world, renderer, tools and UI into
// one game. Build mode freezes time so parts can be placed precisely; Play
// mode runs the simulation at a fixed step with substeps. Challenges are
// checked every frame and celebrated with confetti and a banner.
//
// A small window.__tumbleworks API (loadDemo, stepFrames, setMode) lets the
// maker stage exact scenes for screenshots; it drives the same code paths
// as the buttons.

import { Vec2, World } from './physics.js';
import { PARTS } from './parts.js';
import { Renderer } from './render.js';
import { Tools } from './tools.js';
import { SoundBox } from './audio.js';
import { CHALLENGES, DEMOS } from './challenges.js';

const canvas = document.getElementById('game-canvas');
const FIXED_DT = 1 / 60;

class Game {
  constructor() {
    this.world = new World();
    this.renderer = new Renderer(canvas);
    this.sound = new SoundBox();
    this.tools = new Tools(this);
    this.camera = { x: 0, y: 90, zoom: 1 };
    this.mode = 'build';
    this.selectedPart = 'plank';
    this.snap = true;
    this.placeFrozen = false;
    this.placeAngle = 0;
    this.placeScale = 1;
    this.slowmo = false;
    this.windOn = false;
    this.challenge = CHALLENGES.sandbox;
    this.won = false;
    this.frozen = false; // deep-link staging: render without stepping
    this.fps = 60;
    this.onPartPlaced = () => {};
    this.onPlaceAngleChanged = () => this.refreshAngleReadout();

    this.world.onImpact = (a, b, point, impulse) => {
      this.renderer.particles.dust(point, impulse);
      this.sound.thud(impulse);
      if (impulse > 500) this.renderer.addShake(Math.min(impulse / 220, 7));
    };

    this.loadChallenge('sandbox');
    this.wireUi();
    this.wireInput();
    this.refreshPartList();
    this.refreshAngleReadout();
    this.refreshSizeReadout();
  }

  // ---------- coordinates ----------

  screenToWorld(screenPoint) {
    return new Vec2(
      (screenPoint.x - canvas.width / 2) / this.camera.zoom + this.camera.x,
      (screenPoint.y - canvas.height / 2) / this.camera.zoom + this.camera.y,
    );
  }

  eventToCanvas(event) {
    const rect = canvas.getBoundingClientRect();
    return new Vec2(
      (event.clientX - rect.left) * (canvas.width / rect.width),
      (event.clientY - rect.top) * (canvas.height / rect.height),
    );
  }

  // ---------- challenges ----------

  loadChallenge(id) {
    this.challenge = CHALLENGES[id] ?? CHALLENGES.sandbox;
    for (const zone of this.challenge.zones) zone.done = false;
    this.world.clear();
    this.challenge.build(this.world);
    this.won = false;
    this.camera = { x: 0, y: 90, zoom: 1 };
    document.getElementById('win-banner').classList.add('hidden');
    const banner = document.getElementById('challenge-banner');
    if (id === 'sandbox') {
      banner.classList.add('hidden');
    } else {
      banner.classList.remove('hidden');
      document.getElementById('challenge-title').textContent = this.challenge.title;
      document.getElementById('challenge-text').textContent = this.challenge.text;
      document.getElementById('challenge-progress').textContent = '';
    }
    this.setMode(id === 'sandbox' ? 'play' : 'build');
  }

  loadDemo(name) {
    const demo = DEMOS[name];
    if (!demo) return;
    this.world.clear();
    this.challenge = { zones: [], check: () => ({ done: false, progress: '' }) };
    if (name === 'build') this.challenge = CHALLENGES.bridge;
    if (name === 'catapult') this.challenge = CHALLENGES.catapult;
    const view = demo(this.world);
    this.camera = view.camera;
    this.setMode(view.mode);
    if (view.ghostAt) {
      this.tools.setTool('spawn');
      this.selectedPart = 'plank';
      this.tools.mouseWorld.set(view.ghostAt.x, view.ghostAt.y);
    }
    this.won = false;
    document.getElementById('win-banner').classList.add('hidden');
  }

  setMode(mode) {
    this.mode = mode;
    document.getElementById('btn-build').classList.toggle('active', mode === 'build');
    document.getElementById('btn-play').classList.toggle('active', mode === 'play');
    document.getElementById('stat-mode').textContent = mode.toUpperCase();
    if (mode === 'play') {
      for (const body of this.world.bodies) body.wake();
    }
  }

  // ---------- simulation ----------

  stepPhysics(dt) {
    const substeps = 2;
    for (let i = 0; i < substeps; i++) {
      this.tools.applyGrabForce();
      this.world.step(dt / substeps, 10);
    }
  }

  stepFrames(count) {
    for (let i = 0; i < count; i++) this.stepPhysics(FIXED_DT);
  }

  checkChallenge() {
    if (this.won || this.mode !== 'play') return;
    const result = this.challenge.check(this.world);
    const progressEl = document.getElementById('challenge-progress');
    if (progressEl) progressEl.textContent = result.progress ?? '';
    if (result.done) {
      this.won = true;
      const at = result.winPoint ?? new Vec2(0, 0);
      this.renderer.particles.confetti(at);
      this.sound.win();
      document.getElementById('win-text').textContent =
        `${this.challenge.title} complete with ${this.placedCount()} parts placed.`;
      document.getElementById('win-banner').classList.remove('hidden');
    }
  }

  placedCount() {
    return this.world.bodies.filter((b) => b.userData.placedByPlayer).length;
  }

  // ---------- UI ----------

  refreshPartList() {
    const list = document.getElementById('part-list');
    list.innerHTML = '';
    for (const part of PARTS) {
      const button = document.createElement('button');
      button.className = 'part-btn' + (part.id === this.selectedPart ? ' active' : '');
      button.dataset.part = part.id;
      button.innerHTML = `<span class="part-swatch" style="background:${part.swatch}"></span>${part.name}<span class="part-meta">${part.meta}</span>`;
      button.addEventListener('click', () => {
        this.selectedPart = part.id;
        this.tools.setTool('spawn');
        this.refreshPartList();
        this.refreshToolButtons();
      });
      list.appendChild(button);
    }
  }

  refreshToolButtons() {
    document.querySelectorAll('.tool-btn').forEach((button) => {
      button.classList.toggle('active', button.dataset.tool === this.tools.tool);
    });
  }

  refreshAngleReadout() {
    const degrees = Math.round(this.placeAngle * 180 / Math.PI) % 360;
    document.getElementById('angle-readout').textContent = `${degrees}°`;
  }

  refreshSizeReadout() {
    document.getElementById('size-readout').textContent = `${this.placeScale.toFixed(1)}×`;
  }

  wireUi() {
    document.getElementById('btn-build').addEventListener('click', () => { this.setMode('build'); this.sound.click(); });
    document.getElementById('btn-play').addEventListener('click', () => { this.setMode('play'); this.sound.click(); });
    document.getElementById('challenge-select').addEventListener('change', (e) => this.loadChallenge(e.target.value));

    document.querySelectorAll('.tool-btn').forEach((button) => {
      button.addEventListener('click', () => {
        this.tools.setTool(button.dataset.tool);
        this.refreshToolButtons();
      });
    });

    const gravity = document.getElementById('gravity-slider');
    gravity.addEventListener('input', () => {
      this.world.gravity.y = 900 * Number(gravity.value);
    });

    const slowmoBtn = document.getElementById('btn-slowmo');
    slowmoBtn.addEventListener('click', () => {
      this.slowmo = !this.slowmo;
      slowmoBtn.classList.toggle('on', this.slowmo);
    });

    const windBtn = document.getElementById('btn-wind');
    windBtn.addEventListener('click', () => {
      this.windOn = !this.windOn;
      this.world.wind.x = this.windOn ? 140 : 0;
      windBtn.classList.toggle('on', this.windOn);
    });

    const soundBtn = document.getElementById('btn-sound');
    soundBtn.addEventListener('click', () => {
      this.sound.setMuted(!this.sound.muted);
      soundBtn.classList.toggle('on', !this.sound.muted);
    });

    document.getElementById('btn-clear').addEventListener('click', () => {
      for (const body of [...this.world.bodies]) {
        if (body.userData.placedByPlayer) this.world.removeBody(body);
      }
      this.sound.pop();
    });

    document.getElementById('snap-toggle').addEventListener('change', (e) => { this.snap = e.target.checked; });
    document.getElementById('freeze-toggle').addEventListener('change', (e) => { this.placeFrozen = e.target.checked; });
    document.getElementById('angle-left').addEventListener('click', () => { this.placeAngle -= Math.PI / 12; this.refreshAngleReadout(); });
    document.getElementById('angle-right').addEventListener('click', () => { this.placeAngle += Math.PI / 12; this.refreshAngleReadout(); });
    document.getElementById('size-down').addEventListener('click', () => {
      this.placeScale = Math.max(0.6, this.placeScale - 0.2);
      this.refreshSizeReadout();
    });
    document.getElementById('size-up').addEventListener('click', () => {
      this.placeScale = Math.min(2, this.placeScale + 0.2);
      this.refreshSizeReadout();
    });
    document.getElementById('win-keep').addEventListener('click', () => {
      document.getElementById('win-banner').classList.add('hidden');
    });
  }

  wireInput() {
    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      const at = this.eventToCanvas(event);
      this.tools.pointerDown(this.screenToWorld(at), at, event);
    });
    canvas.addEventListener('pointermove', (event) => {
      const at = this.eventToCanvas(event);
      this.tools.pointerMove(this.screenToWorld(at), at);
    });
    canvas.addEventListener('pointerup', () => this.tools.pointerUp());
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      const at = this.eventToCanvas(event);
      this.tools.zoomAt(at, event.deltaY < 0 ? 1.12 : 0.89);
    }, { passive: false });

    window.addEventListener('keydown', (event) => {
      const key = event.key.toLowerCase();
      if (key === ' ') {
        event.preventDefault();
        this.tools.spaceDown = true;
      } else if (key === 'b') this.setMode('build');
      else if (key === 'g') { this.tools.setTool('grab'); this.refreshToolButtons(); }
      else if (key === 'p') { this.tools.setTool('spawn'); this.refreshToolButtons(); }
      else if (key === 'n') { this.tools.setTool('pin'); this.refreshToolButtons(); }
      else if (key === 'k') { this.tools.setTool('spring'); this.refreshToolButtons(); }
      else if (key === 't') { this.tools.setTool('rope'); this.refreshToolButtons(); }
      else if (key === 'e') { this.tools.setTool('erase'); this.refreshToolButtons(); }
      else if (key === 'r') this.tools.rotateHeld(15);
      else if (key === 's') document.getElementById('btn-slowmo').click();
      else if (key === 'w') document.getElementById('btn-wind').click();
      else if (key === 'm') document.getElementById('btn-sound').click();
      else if (key === 'c') document.getElementById('btn-clear').click();
    });
    window.addEventListener('keyup', (event) => {
      if (event.key === ' ') this.tools.spaceDown = false;
    });
  }

  // ---------- main loop ----------

  run() {
    let last = performance.now();
    let accumulator = 0;
    let fpsFrames = 0;
    let fpsTime = 0;
    const frame = (now) => {
      requestAnimationFrame(frame);
      let dt = (now - last) / 1000;
      last = now;
      dt = Math.min(dt, 0.1);
      fpsFrames++;
      fpsTime += dt;
      if (fpsTime >= 0.5) {
        this.fps = Math.round(fpsFrames / fpsTime);
        fpsFrames = 0;
        fpsTime = 0;
      }

      if (this.mode === 'play' && !this.frozen) {
        accumulator += dt * (this.slowmo ? 0.25 : 1);
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < 5) {
          this.stepPhysics(FIXED_DT);
          accumulator -= FIXED_DT;
          steps++;
        }
        if (steps === 5) accumulator = 0;
        this.checkChallenge();
      }

      this.renderer.draw({
        world: this.world,
        camera: this.camera,
        mode: this.mode,
        ghost: this.tools.ghost(),
        jointPreview: this.tools.jointPreview(),
        challenge: this.challenge,
        grabbed: this.tools.grabbed,
        hoverBody: this.tools.hoverBody,
      }, dt);

      document.getElementById('stat-parts').textContent = `${this.world.bodies.length} parts`;
      document.getElementById('stat-fps').textContent = `${this.fps} fps`;
    };
    requestAnimationFrame(frame);
  }
}

const game = new Game();
game.run();

// Deep links: ?challenge=bridge opens a challenge, ?demo=vehicle&frames=26
// stages a demo scene and steps it, &freeze=1 holds that exact moment.
const params = new URLSearchParams(location.search);
if (params.has('challenge')) game.loadChallenge(params.get('challenge'));
if (params.has('demo')) {
  game.loadDemo(params.get('demo'));
  const frames = Number(params.get('frames') ?? 0);
  if (frames > 0) game.stepFrames(frames);
  if (params.get('freeze') === '1') game.frozen = true;
}

// Maker API: stage exact scenes for screenshots through the same code paths
// the buttons use.
window.__tumbleworks = {
  game,
  loadDemo: (name) => game.loadDemo(name),
  loadChallenge: (id) => game.loadChallenge(id),
  stepFrames: (count) => game.stepFrames(count),
  setMode: (mode) => game.setMode(mode),
};
