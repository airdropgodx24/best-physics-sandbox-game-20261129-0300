// Tumbleworks challenges: three goals beyond free play, plus the open
// sandbox. Each challenge builds its own scenery, states its goal in one
// line, and checks the world every frame for a win with a progress readout.
// Demo scenes at the bottom build the exact moments the screenshots show:
// a cart mid-flight, a tower mid-collapse, a bridge half-built, a catapult
// launch. They are real scenes of the game's own parts and physics.

import { PinJoint, SpringJoint, Vec2 } from './physics.js';
import { addSceneryBox, spawnPart } from './parts.js';

export const GROUND_Y = 300;

function addGround(world) {
  addSceneryBox(world, 0, GROUND_Y + 40, 2400, 40, 0, 'stone');
}

function tag(body, tagName) {
  body.userData.tag = tagName;
  return body;
}

function bodiesWithTag(world, tagName) {
  return world.bodies.filter((b) => b.userData.tag === tagName);
}

// ---------- Free sandbox ----------

export const SANDBOX = {
  id: 'sandbox',
  title: 'Free Sandbox',
  text: 'Build anything. Break it. Build it better.',
  zones: [],
  build(world) {
    addGround(world);
    // A starter pyramid and a ramp so the yard is alive from the first frame.
    addSceneryBox(world, -520, GROUND_Y - 60, 130, 12, -0.42, 'wood');
    const pyramidBase = [[330, 274], [384, 274], [438, 274], [357, 220], [411, 220], [384, 166]];
    for (const [x, y] of pyramidBase) spawnPart(world, 'crate', x, y);
    spawnPart(world, 'ball', -430, 190);
    spawnPart(world, 'plank', 40, 120, { angle: 0.12 });
    spawnPart(world, 'wheel', -60, 278);
    spawnPart(world, 'boulder', 560, 262);
    spawnPart(world, 'balloon', -240, 60);
  },
  check() { return { done: false, progress: '' }; },
};

// ---------- Challenge 1: Bridge the Gap ----------

export const BRIDGE = {
  id: 'bridge',
  title: 'Bridge the Gap',
  text: 'Build a bridge so the red ball can reach the flag.',
  zones: [{ kind: 'flag', x: 440, y: 140, hw: 62, hh: 48, done: false }],
  build(world) {
    // Two cliffs with a chasm between them; a deep floor catches falls.
    addSceneryBox(world, -430, 230, 270, 90, 0, 'stone');
    addSceneryBox(world, 450, 230, 250, 90, 0, 'stone');
    addSceneryBox(world, 20, 470, 2400, 30, 0, 'stone');
    const ball = tag(spawnPart(world, 'ball', -520, 110), 'hero');
    ball.userData.hero = true;
  },
  check(world) {
    const ball = bodiesWithTag(world, 'hero')[0];
    if (!ball) return { done: false, progress: 'The ball is gone — Clear and retry' };
    const zone = this.zones[0];
    const inside = Math.abs(ball.position.x - zone.x) < zone.hw
      && ball.position.y > zone.y - zone.hh * 2 && ball.position.y < zone.y + 30;
    zone.done = inside;
    const metres = Math.max(0, (zone.x - ball.position.x) / 40).toFixed(1);
    return {
      done: inside,
      progress: inside ? 'Ball delivered!' : `Ball is ${metres} m from the flag`,
      winPoint: ball.position,
    };
  },
};

// ---------- Challenge 2: Tower Tumble ----------

export const TOWER = {
  id: 'tower',
  title: 'Tower Tumble',
  text: 'Knock every crate off the platform, below the red line.',
  zones: [{ kind: 'line', x: 0, y: 205, hw: 330, hh: 0, done: false }],
  build(world) {
    addGround(world);
    addSceneryBox(world, 0, 150, 210, 18, 0, 'wood');
    const stack = [
      [-52, 106], [0, 106], [52, 106],
      [-26, 54], [26, 54],
      [0, 2],
    ];
    for (const [x, y] of stack) tag(spawnPart(world, 'crate', x, y), 'tower-crate');
    spawnPart(world, 'boulder', -430, 262);
    spawnPart(world, 'ball', 430, 274);
  },
  check(world) {
    const crates = bodiesWithTag(world, 'tower-crate');
    const down = crates.filter((c) => c.position.y > 205).length;
    const done = crates.length > 0 && down === crates.length;
    this.zones[0].done = done;
    return {
      done,
      progress: `${down} of ${crates.length} crates down`,
      winPoint: new Vec2(0, 60),
    };
  },
};

// ---------- Challenge 3: Catapult Cargo ----------

export const CATAPULT = {
  id: 'catapult',
  title: 'Catapult Cargo',
  text: 'Get the gold crate into the target bin. Springs help.',
  zones: [{ kind: 'bin', x: 450, y: GROUND_Y, hw: 70, hh: 42, done: false }],
  build(world) {
    addGround(world);
    // A low wall in the middle forces an arc, not a slide.
    addSceneryBox(world, 40, GROUND_Y - 45, 14, 45, 0, 'stone');
    tag(spawnPart(world, 'goldcrate', -440, GROUND_Y - 24), 'cargo');
    spawnPart(world, 'plank', -300, GROUND_Y - 8);
    spawnPart(world, 'crate', -520, GROUND_Y - 26);
  },
  check(world) {
    const cargo = bodiesWithTag(world, 'cargo')[0];
    if (!cargo) return { done: false, progress: 'The cargo is gone — Clear and retry' };
    const zone = this.zones[0];
    const inside = Math.abs(cargo.position.x - zone.x) < zone.hw
      && cargo.position.y > zone.y - zone.hh * 2 && cargo.position.y <= zone.y;
    zone.done = inside;
    const metres = Math.max(0, (zone.x - cargo.position.x) / 40).toFixed(1);
    return {
      done: inside,
      progress: inside ? 'Cargo delivered!' : `Cargo is ${metres} m from the bin`,
      winPoint: cargo.position,
    };
  },
};

export const CHALLENGES = {
  sandbox: SANDBOX,
  bridge: BRIDGE,
  tower: TOWER,
  catapult: CATAPULT,
};

// ---------- Demo scenes (real builds, used for screenshots) ----------

function buildCart(world, x, y) {
  const deck = spawnPart(world, 'plank', x, y, { scale: 1.35 });
  const wheelA = spawnPart(world, 'wheel', x - 72, y + 30);
  const wheelB = spawnPart(world, 'wheel', x + 72, y + 30);
  world.addJoint(new PinJoint(deck, wheelA, wheelA.position));
  world.addJoint(new PinJoint(deck, wheelB, wheelB.position));
  const crate = spawnPart(world, 'crate', x - 20, y - 34);
  const gold = spawnPart(world, 'goldcrate', x + 34, y - 32);
  return { deck, wheelA, wheelB, crate, gold };
}

export const DEMOS = {
  // Cover: a loaded cart launched off a ramp, mid-flight over the yard.
  vehicle(world) {
    addGround(world);
    addSceneryBox(world, -380, GROUND_Y - 55, 150, 12, -0.38, 'wood');
    addSceneryBox(world, 520, GROUND_Y - 90, 90, 90, 0, 'stone');
    const cart = buildCart(world, -60, 120);
    for (const body of [cart.deck, cart.wheelA, cart.wheelB, cart.crate, cart.gold]) {
      body.velocity.set(430, -230);
      body.angularVelocity = -0.35;
    }
    spawnPart(world, 'ball', 300, 60).velocity.set(-60, 120);
    spawnPart(world, 'balloon', -420, 40);
    spawnPart(world, 'crate', 520, GROUND_Y - 206);
    return { camera: { x: 40, y: 90, zoom: 1 }, mode: 'play' };
  },

  // A boulder has just smashed a tall crate column; it is mid-topple.
  collapse(world) {
    addGround(world);
    const tower = [
      [172, 274], [172, 222], [172, 170], [172, 118], [172, 66],
    ];
    for (const [x, y] of tower) spawnPart(world, 'crate', x, y);
    const boulder = spawnPart(world, 'boulder', -40, 66);
    boulder.velocity.set(500, -60);
    const ball = spawnPart(world, 'ball', 330, 60);
    ball.velocity.set(-120, 80);
    spawnPart(world, 'wheel', -300, 278);
    return { camera: { x: 60, y: 110, zoom: 1 }, mode: 'play' };
  },

  // Build mode: a bridge half-built across the chasm, ghost plank ready.
  build(world) {
    BRIDGE.build(world);
    spawnPart(world, 'plank', -130, 128, { angle: -0.04 });
    spawnPart(world, 'plank', 8, 132, { angle: 0.03 });
    spawnPart(world, 'beam', -90, 160, { angle: 0.5 });
    spawnPart(world, 'crate', -330, 114);
    return { camera: { x: 0, y: 90, zoom: 1 }, mode: 'build', ghostAt: { x: 150, y: 120 } };
  },

  // A spring catapult has just fired the gold crate toward the bin.
  catapult(world) {
    CATAPULT.build(world);
    // Catapult: pinned arm on a crate base, spring pulling it back.
    const base = spawnPart(world, 'crate', -330, GROUND_Y - 26);
    const arm = spawnPart(world, 'plank', -300, GROUND_Y - 70, { angle: -0.9, scale: 1.2 });
    world.addJoint(new PinJoint(base, arm, new Vec2(-330, GROUND_Y - 52)));
    const anchorPost = spawnPart(world, 'beam', -430, GROUND_Y - 60, { angle: 1.2 });
    world.addJoint(new SpringJoint(anchorPost, arm, anchorPost.position, new Vec2(-330, GROUND_Y - 120), 90, 3));
    const cargo = bodiesWithTag(world, 'cargo')[0];
    cargo.position.set(-60, 40);
    cargo.velocity.set(380, -300);
    cargo.angularVelocity = 1.4;
    return { camera: { x: 30, y: 80, zoom: 1 }, mode: 'play' };
  },
};
