// Tumbleworks tools: pointer interaction for building and playing.
//
// Grab drags a part with a springy hand in Play mode (flick to throw) and
// moves it precisely in Build mode. Place spawns the selected part with the
// current angle, size and snap. Pin, Spring and Rope are two-click joint
// tools: click one part, then another. Erase removes parts you placed.
// The camera pans with right-drag or Space+drag and zooms toward the cursor.

import { PinJoint, RopeJoint, SpringJoint, Vec2 } from './physics.js';
import { partById, spawnPart } from './parts.js';

export class Tools {
  constructor(game) {
    this.game = game;
    this.tool = 'grab';
    this.grabbed = null;
    this.grabOffset = new Vec2(0, 0);
    this.grabLocal = new Vec2(0, 0);
    this.mouseWorld = new Vec2(0, 0);
    this.mousePrev = new Vec2(0, 0);
    this.mouseVelocity = new Vec2(0, 0);
    this.jointFirst = null; // { body, anchor }
    this.panning = false;
    this.panLast = new Vec2(0, 0);
    this.hoverBody = null;
    this.spaceDown = false;
  }

  setTool(tool) {
    this.tool = tool;
    this.jointFirst = null;
    this.game.sound.click();
  }

  snapPoint(point) {
    if (!this.game.snap) return point;
    const step = 20;
    return new Vec2(Math.round(point.x / step) * step, Math.round(point.y / step) * step);
  }

  ghost() {
    if (this.tool !== 'spawn') return null;
    const part = partById(this.game.selectedPart);
    const at = this.snapPoint(this.mouseWorld);
    return {
      x: at.x, y: at.y,
      angle: this.game.placeAngle,
      shape: part.make(this.game.placeScale),
      valid: true,
    };
  }

  jointPreview() {
    if (!this.jointFirst) return null;
    return { from: this.jointFirst.anchor, to: this.mouseWorld };
  }

  pointerDown(worldPoint, screenPoint, event) {
    this.mouseWorld = worldPoint;
    this.mousePrev = worldPoint;
    this.game.sound.ensure();

    if (event.button === 2 || this.spaceDown) {
      this.panning = true;
      this.panLast = screenPoint;
      return;
    }
    if (event.button !== 0) return;

    const world = this.game.world;

    if (this.tool === 'grab') {
      const body = world.pick(worldPoint);
      if (body && !body.isStatic) {
        this.grabbed = body;
        body.wake();
        this.grabLocal = body.toLocal(worldPoint);
        this.grabOffset = worldPoint.sub(body.position);
        this.mouseVelocity.set(0, 0);
      } else if (body && body.isStatic && this.game.mode === 'build' && body.userData.frozen) {
        // Frozen parts can be repositioned in Build mode.
        this.grabbed = body;
        this.grabOffset = worldPoint.sub(body.position);
      }
    } else if (this.tool === 'spawn') {
      const at = this.snapPoint(worldPoint);
      const body = spawnPart(world, this.game.selectedPart, at.x, at.y, {
        angle: this.game.placeAngle,
        scale: this.game.placeScale,
        frozen: this.game.placeFrozen,
      });
      this.game.sound.click();
      this.game.onPartPlaced?.(body);
    } else if (this.tool === 'pin' || this.tool === 'spring' || this.tool === 'rope') {
      const body = world.pick(worldPoint);
      if (!body) { this.jointFirst = null; return; }
      if (!this.jointFirst) {
        this.jointFirst = { body, anchor: worldPoint };
        this.game.sound.click();
      } else if (body !== this.jointFirst.body) {
        const first = this.jointFirst;
        if (this.tool === 'pin') {
          world.addJoint(new PinJoint(first.body, body, first.anchor));
        } else if (this.tool === 'spring') {
          world.addJoint(new SpringJoint(first.body, body, first.anchor, worldPoint));
          this.game.sound.boing();
        } else {
          world.addJoint(new RopeJoint(first.body, body, first.anchor, worldPoint));
        }
        first.body.wake();
        body.wake();
        this.game.sound.click();
        this.jointFirst = null;
      }
    } else if (this.tool === 'erase') {
      const body = world.pick(worldPoint);
      if (body && body.userData.placedByPlayer) {
        world.removeBody(body);
        this.game.sound.pop();
      }
    }
  }

  pointerMove(worldPoint, screenPoint) {
    const dt = 1 / 60;
    this.mouseVelocity = worldPoint.sub(this.mouseWorld).scale(1 / dt);
    this.mouseWorld = worldPoint;

    if (this.panning) {
      const dx = (screenPoint.x - this.panLast.x) / this.game.camera.zoom;
      const dy = (screenPoint.y - this.panLast.y) / this.game.camera.zoom;
      this.game.camera.x -= dx;
      this.game.camera.y -= dy;
      this.panLast = screenPoint;
      return;
    }

    this.hoverBody = this.game.world.pick(worldPoint);

    if (this.grabbed && this.game.mode === 'build') {
      // Precise placement: move the body with the cursor, no momentum.
      const target = this.snapPoint(worldPoint.sub(this.grabOffset));
      this.grabbed.position.copy(target);
      this.grabbed.velocity.set(0, 0);
      this.grabbed.angularVelocity = 0;
    }
  }

  pointerUp() {
    if (this.panning) { this.panning = false; return; }
    if (this.grabbed) {
      if (this.game.mode === 'play') {
        // Throw: hand the part the cursor's velocity, capped for fairness.
        const v = this.mouseVelocity;
        const speed = v.length();
        const capped = speed > 1400 ? v.scale(1400 / speed) : v;
        this.grabbed.velocity.copy(capped.scale(0.9));
        this.grabbed.wake();
      }
      this.grabbed = null;
    }
  }

  // Called every physics substep while a part is held in Play mode.
  applyGrabForce() {
    if (!this.grabbed || this.game.mode !== 'play') return;
    const body = this.grabbed;
    const anchor = body.toWorld(this.grabLocal);
    const toMouse = this.mouseWorld.sub(anchor);
    const pointVel = body.pointVelocity(anchor);
    const stiffness = 260 * body.mass;
    const damping = 18 * body.mass;
    const force = toMouse.scale(stiffness).sub(pointVel.scale(damping));
    body.applyForce(force, anchor);
    body.wake();
  }

  rotateHeld(degrees) {
    const radians = degrees * Math.PI / 180;
    if (this.grabbed) {
      this.grabbed.angle += radians;
      this.grabbed.angularVelocity = 0;
    } else {
      this.game.placeAngle += radians;
      this.game.onPlaceAngleChanged?.();
    }
  }

  zoomAt(screenPoint, factor) {
    const camera = this.game.camera;
    const before = this.game.screenToWorld(screenPoint);
    camera.zoom = Math.max(0.35, Math.min(2.4, camera.zoom * factor));
    const after = this.game.screenToWorld(screenPoint);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
  }
}
