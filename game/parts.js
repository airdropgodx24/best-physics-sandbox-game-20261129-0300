// Tumbleworks part catalog: every buildable part, its material, and how it
// behaves in the world. Parts combine predictably: heavy steel sinks a
// spring, rubber bounces, balloons float, wheels roll.

import { Body } from './physics.js';

// Materials carry the physics feel and the render palette in one place.
export const MATERIALS = {
  wood:   { density: 0.8, friction: 0.6, restitution: 0.15, label: 'Wood' },
  steel:  { density: 3.2, friction: 0.35, restitution: 0.05, label: 'Steel' },
  rubber: { density: 0.6, friction: 0.9, restitution: 0.85, label: 'Rubber' },
  stone:  { density: 2.4, friction: 0.7, restitution: 0.02, label: 'Stone' },
  gold:   { density: 4.0, friction: 0.45, restitution: 0.1, label: 'Gold' },
  balloon:{ density: 0.08, friction: 0.2, restitution: 0.4, label: 'Balloon' },
};

// Each part: a shape factory (scaled by the size control), a material, and
// the name the toolbar shows.
export const PARTS = [
  {
    id: 'plank', name: 'Plank', material: 'wood', shape: 'box',
    make: (s) => ({ type: 'box', halfWidth: 70 * s, halfHeight: 7 * s }),
    swatch: '#b07a3f', meta: 'long · light',
  },
  {
    id: 'crate', name: 'Crate', material: 'wood', shape: 'box',
    make: (s) => ({ type: 'box', halfWidth: 26 * s, halfHeight: 26 * s }),
    swatch: '#c98d4b', meta: 'stacks well',
  },
  {
    id: 'beam', name: 'Steel Beam', material: 'steel', shape: 'box',
    make: (s) => ({ type: 'box', halfWidth: 55 * s, halfHeight: 9 * s }),
    swatch: '#8fa3b8', meta: 'heavy · stiff',
  },
  {
    id: 'block', name: 'Stone Block', material: 'stone', shape: 'box',
    make: (s) => ({ type: 'box', halfWidth: 30 * s, halfHeight: 18 * s }),
    swatch: '#9a958c', meta: 'very heavy',
  },
  {
    id: 'ball', name: 'Rubber Ball', material: 'rubber', shape: 'circle',
    make: (s) => ({ type: 'circle', radius: 20 * s }),
    swatch: '#e05252', meta: 'bouncy',
  },
  {
    id: 'boulder', name: 'Boulder', material: 'stone', shape: 'circle',
    make: (s) => ({ type: 'circle', radius: 26 * s }),
    swatch: '#8d8880', meta: 'rolls · crushes',
  },
  {
    id: 'wheel', name: 'Wheel', material: 'rubber', shape: 'circle',
    make: (s) => ({ type: 'circle', radius: 22 * s }),
    swatch: '#3c3f45', meta: 'pin to a cart',
  },
  {
    id: 'balloon', name: 'Balloon', material: 'balloon', shape: 'circle',
    make: (s) => ({ type: 'circle', radius: 24 * s }),
    swatch: '#ff7ab8', meta: 'floats up',
  },
  {
    id: 'goldcrate', name: 'Gold Crate', material: 'gold', shape: 'box',
    make: (s) => ({ type: 'box', halfWidth: 24 * s, halfHeight: 24 * s }),
    swatch: '#ffd34d', meta: 'prize cargo',
  },
];

export function partById(id) {
  return PARTS.find((p) => p.id === id) ?? PARTS[0];
}

// Spawn one part as a physics body at a world position.
export function spawnPart(world, partId, x, y, options = {}) {
  const part = partById(partId);
  const material = MATERIALS[part.material];
  const scale = options.scale ?? 1;
  const body = new Body(part.make(scale), {
    x, y,
    angle: options.angle ?? 0,
    density: material.density,
    friction: material.friction,
    restitution: material.restitution,
    gravityScale: part.material === 'balloon' ? -0.55 : 1,
    linearDamping: part.material === 'balloon' ? 0.4 : 0.01,
    isStatic: options.frozen ?? false,
    userData: {
      partId: part.id,
      material: part.material,
      placedByPlayer: true,
      frozen: options.frozen ?? false,
    },
  });
  world.addBody(body);
  return body;
}

// Static scenery helpers: ground, walls, platforms and ramps are plain
// static bodies tagged as scenery so the eraser leaves them alone.
export function addSceneryBox(world, x, y, halfWidth, halfHeight, angle = 0, material = 'stone') {
  const body = new Body({ type: 'box', halfWidth, halfHeight }, {
    x, y, angle,
    isStatic: true,
    friction: 0.8,
    restitution: 0.05,
    userData: { scenery: true, material, partId: 'scenery' },
  });
  world.addBody(body);
  return body;
}
