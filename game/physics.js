// Tumbleworks physics engine: a small impulse-based 2D rigid-body solver.
//
// Bodies are circles or oriented boxes. Contacts are found with SAT (with
// reference-face clipping for box/box pairs) and solved with sequential
// impulses: accumulated normal impulses with Baumgarte position bias,
// Coulomb friction, and restitution from the pre-solve normal velocity.
// Joints: pins (point-to-point, solved with a 2x2 mass matrix), springs
// (force-based, damped) and ropes (max-distance constraints). Bodies sleep
// when they settle and wake on impacts, impulses or grabs.
//
// Units are pixels and seconds. The world steps at a fixed rate with
// substeps so stacks stay fair when the scene gets chaotic.

export class Vec2 {
  constructor(x = 0, y = 0) { this.x = x; this.y = y; }
  set(x, y) { this.x = x; this.y = y; return this; }
  copy(v) { this.x = v.x; this.y = v.y; return this; }
  add(v) { return new Vec2(this.x + v.x, this.y + v.y); }
  sub(v) { return new Vec2(this.x - v.x, this.y - v.y); }
  scale(s) { return new Vec2(this.x * s, this.y * s); }
  dot(v) { return this.x * v.x + this.y * v.y; }
  cross(v) { return this.x * v.y - this.y * v.x; }
  length() { return Math.hypot(this.x, this.y); }
  lengthSq() { return this.x * this.x + this.y * this.y; }
  normalized() {
    const len = this.length();
    return len > 0 ? new Vec2(this.x / len, this.y / len) : new Vec2(0, 0);
  }
  perp() { return new Vec2(-this.y, this.x); }
}

export function crossSV(s, v) { return new Vec2(-s * v.y, s * v.x); }
export function crossVS(v, s) { return new Vec2(s * v.y, -s * v.x); }
export function clamp(value, lo, hi) { return Math.max(lo, Math.min(hi, value)); }

let nextBodyId = 1;

export class Body {
  // shape: { type: 'circle', radius } or { type: 'box', halfWidth, halfHeight }
  constructor(shape, options = {}) {
    this.id = nextBodyId++;
    this.shape = shape;
    this.position = new Vec2(options.x ?? 0, options.y ?? 0);
    this.velocity = new Vec2(0, 0);
    this.angle = options.angle ?? 0;
    this.angularVelocity = 0;
    this.force = new Vec2(0, 0);
    this.torque = 0;
    this.friction = options.friction ?? 0.5;
    this.restitution = options.restitution ?? 0.2;
    this.density = options.density ?? 1;
    this.gravityScale = options.gravityScale ?? 1;
    this.linearDamping = options.linearDamping ?? 0.01;
    this.angularDamping = options.angularDamping ?? 0.05;
    this.isStatic = options.isStatic ?? false;
    this.asleep = false;
    this.sleepTimer = 0;
    this.userData = options.userData ?? {};
    this.computeMass();
  }

  computeMass() {
    if (this.isStatic) {
      this.mass = 0; this.invMass = 0; this.inertia = 0; this.invInertia = 0;
      return;
    }
    if (this.shape.type === 'circle') {
      const r = this.shape.radius;
      this.mass = this.density * Math.PI * r * r / 100;
      this.inertia = 0.5 * this.mass * r * r;
    } else {
      const w = this.shape.halfWidth * 2;
      const h = this.shape.halfHeight * 2;
      this.mass = this.density * w * h / 100;
      this.inertia = this.mass * (w * w + h * h) / 12;
    }
    this.invMass = this.mass > 0 ? 1 / this.mass : 0;
    this.invInertia = this.inertia > 0 ? 1 / this.inertia : 0;
  }

  setStatic(value) {
    this.isStatic = value;
    if (value) { this.velocity.set(0, 0); this.angularVelocity = 0; }
    this.computeMass();
  }

  get cos() { return Math.cos(this.angle); }
  get sin() { return Math.sin(this.angle); }

  // Rotate a local vector into world space.
  toWorld(local) {
    return new Vec2(
      this.position.x + local.x * this.cos - local.y * this.sin,
      this.position.y + local.x * this.sin + local.y * this.cos,
    );
  }

  // Rotate a world point into this body's local space.
  toLocal(world) {
    const dx = world.x - this.position.x;
    const dy = world.y - this.position.y;
    return new Vec2(dx * this.cos + dy * this.sin, -dx * this.sin + dy * this.cos);
  }

  // The four corners of a box body, in world space, counter-clockwise.
  corners() {
    const hw = this.shape.halfWidth;
    const hh = this.shape.halfHeight;
    return [
      this.toWorld(new Vec2(-hw, -hh)),
      this.toWorld(new Vec2(hw, -hh)),
      this.toWorld(new Vec2(hw, hh)),
      this.toWorld(new Vec2(-hw, hh)),
    ];
  }

  aabb() {
    if (this.shape.type === 'circle') {
      const r = this.shape.radius;
      return { minX: this.position.x - r, minY: this.position.y - r, maxX: this.position.x + r, maxY: this.position.y + r };
    }
    const cs = this.corners();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of cs) {
      minX = Math.min(minX, c.x); minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x); maxY = Math.max(maxY, c.y);
    }
    return { minX, minY, maxX, maxY };
  }

  containsPoint(point) {
    if (this.shape.type === 'circle') {
      return this.position.sub(point).lengthSq() <= this.shape.radius * this.shape.radius;
    }
    const local = this.toLocal(point);
    return Math.abs(local.x) <= this.shape.halfWidth && Math.abs(local.y) <= this.shape.halfHeight;
  }

  pointVelocity(worldPoint) {
    const r = worldPoint.sub(this.position);
    return this.velocity.add(crossSV(this.angularVelocity, r));
  }

  applyImpulse(impulse, worldPoint) {
    if (this.isStatic) return;
    this.velocity.x += impulse.x * this.invMass;
    this.velocity.y += impulse.y * this.invMass;
    const r = worldPoint.sub(this.position);
    this.angularVelocity += this.invInertia * r.cross(impulse);
  }

  applyForce(force, worldPoint) {
    if (this.isStatic) return;
    this.force.x += force.x;
    this.force.y += force.y;
    const r = worldPoint.sub(this.position);
    this.torque += r.cross(force);
  }

  wake() {
    this.asleep = false;
    this.sleepTimer = 0;
  }

  integrateForces(dt, gravity, wind) {
    if (this.isStatic || this.asleep) return;
    this.velocity.x += (gravity.x * this.gravityScale + wind.x + this.force.x * this.invMass) * dt;
    this.velocity.y += (gravity.y * this.gravityScale + wind.y + this.force.y * this.invMass) * dt;
    this.angularVelocity += this.torque * this.invInertia * dt;
    const ld = Math.max(0, 1 - this.linearDamping * dt * 10);
    const ad = Math.max(0, 1 - this.angularDamping * dt * 10);
    this.velocity.x *= ld; this.velocity.y *= ld;
    this.angularVelocity *= ad;
  }

  integratePositions(dt) {
    if (this.isStatic || this.asleep) return;
    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.angle += this.angularVelocity * dt;
  }

  clearForces() {
    this.force.set(0, 0);
    this.torque = 0;
  }

  updateSleep(dt) {
    if (this.isStatic || this.asleep) return;
    const slow = this.velocity.lengthSq() < 25 && Math.abs(this.angularVelocity) < 0.08;
    if (slow) {
      this.sleepTimer += dt;
      if (this.sleepTimer > 0.5) {
        this.asleep = true;
        this.velocity.set(0, 0);
        this.angularVelocity = 0;
      }
    } else {
      this.sleepTimer = 0;
    }
  }
}

// ---------- collision detection ----------

function circleCircle(a, b) {
  const delta = b.position.sub(a.position);
  const distSq = delta.lengthSq();
  const radiusSum = a.shape.radius + b.shape.radius;
  if (distSq >= radiusSum * radiusSum) return [];
  const dist = Math.sqrt(distSq) || 0.0001;
  const normal = delta.scale(1 / dist);
  const point = a.position.add(normal.scale(a.shape.radius));
  return [{ point, normal, penetration: radiusSum - dist }];
}

function circleBox(circle, box, flip) {
  const local = box.toLocal(circle.position);
  const hw = box.shape.halfWidth;
  const hh = box.shape.halfHeight;
  const closest = new Vec2(clamp(local.x, -hw, hw), clamp(local.y, -hh, hh));
  const inside = closest.x === local.x && closest.y === local.y;
  let normalLocal;
  let penetration;
  let pointLocal;
  if (inside) {
    const dx = hw - Math.abs(local.x);
    const dy = hh - Math.abs(local.y);
    if (dx < dy) {
      normalLocal = new Vec2(Math.sign(local.x) || 1, 0);
      penetration = circle.shape.radius + dx;
      pointLocal = new Vec2(Math.sign(local.x) * hw, local.y);
    } else {
      normalLocal = new Vec2(0, Math.sign(local.y) || 1);
      penetration = circle.shape.radius + dy;
      pointLocal = new Vec2(local.x, Math.sign(local.y) * hh);
    }
  } else {
    const diff = local.sub(closest);
    const dist = diff.length();
    if (dist >= circle.shape.radius) return [];
    normalLocal = diff.scale(1 / (dist || 0.0001));
    penetration = circle.shape.radius - dist;
    pointLocal = closest;
  }
  // normalLocal points from the box toward the circle; contacts want a -> b.
  const normalWorld = new Vec2(
    normalLocal.x * box.cos - normalLocal.y * box.sin,
    normalLocal.x * box.sin + normalLocal.y * box.cos,
  );
  const point = box.toWorld(pointLocal);
  return [{ point, normal: flip ? normalWorld.scale(-1) : normalWorld, penetration }];
}

function projectBox(body, axis) {
  const cs = body.corners();
  let min = Infinity, max = -Infinity;
  for (const c of cs) {
    const d = c.dot(axis);
    min = Math.min(min, d); max = Math.max(max, d);
  }
  return { min, max };
}

function clipSegment(points, normal, offset) {
  const out = [];
  if (points.length < 2) return out;
  const d0 = normal.dot(points[0]) - offset;
  const d1 = normal.dot(points[1]) - offset;
  if (d0 <= 0) out.push(points[0]);
  if (d1 <= 0) out.push(points[1]);
  if (d0 * d1 < 0) {
    const t = d0 / (d0 - d1);
    out.push(points[0].add(points[1].sub(points[0]).scale(t)));
  }
  return out;
}

function boxBox(a, b) {
  const axes = [];
  for (const body of [a, b]) {
    axes.push(new Vec2(body.cos, body.sin));
    axes.push(new Vec2(-body.sin, body.cos));
  }
  let bestAxis = null;
  let bestOverlap = Infinity;
  let bestFromA = true;
  for (let i = 0; i < axes.length; i++) {
    const axis = axes[i];
    const pa = projectBox(a, axis);
    const pb = projectBox(b, axis);
    const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    if (overlap <= 0) return [];
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      bestAxis = axis;
      bestFromA = i < 2;
    }
  }
  // Orient the axis from a to b.
  const centerDelta = b.position.sub(a.position);
  if (bestAxis.dot(centerDelta) < 0) bestAxis = bestAxis.scale(-1);

  // Reference face on the body that owns the axis; incident face on the other.
  const ref = bestFromA ? a : b;
  const inc = bestFromA ? b : a;
  const refNormal = bestFromA ? bestAxis : bestAxis.scale(-1);
  const refLocalNormal = new Vec2(
    refNormal.x * ref.cos + refNormal.y * ref.sin,
    -refNormal.x * ref.sin + refNormal.y * ref.cos,
  );
  const refFaceCenterLocal = new Vec2(
    refLocalNormal.x * ref.shape.halfWidth,
    refLocalNormal.y * ref.shape.halfHeight,
  );
  const refFaceCenter = ref.toWorld(refFaceCenterLocal);
  const refTangent = refNormal.perp();
  const refHalf = Math.abs(refLocalNormal.x) > 0.5 ? ref.shape.halfHeight : ref.shape.halfWidth;

  // Incident face: the face of inc most anti-parallel to refNormal.
  const incCorners = inc.corners();
  let incFace = null;
  let mostAnti = Infinity;
  for (let i = 0; i < 4; i++) {
    const p0 = incCorners[i];
    const p1 = incCorners[(i + 1) % 4];
    const edge = p1.sub(p0);
    const faceNormal = new Vec2(edge.y, -edge.x).normalized();
    const dot = faceNormal.dot(refNormal);
    if (dot < mostAnti) { mostAnti = dot; incFace = [p0, p1]; }
  }

  let clipped = clipSegment(incFace, refTangent.scale(-1), -refTangent.dot(refFaceCenter) + refHalf);
  if (clipped.length < 2) return [];
  clipped = clipSegment(clipped, refTangent, refTangent.dot(refFaceCenter) + refHalf);
  if (clipped.length < 2) return [];

  const contacts = [];
  const separation = refNormal.dot(refFaceCenter);
  for (const point of clipped) {
    const depth = separation - refNormal.dot(point);
    if (depth >= -0.5) {
      contacts.push({ point, normal: bestAxis, penetration: Math.max(depth, 0) });
    }
  }
  if (contacts.length === 0) {
    contacts.push({ point: refFaceCenter, normal: bestAxis, penetration: bestOverlap });
  }
  return contacts;
}

export function collide(a, b) {
  if (a.shape.type === 'circle' && b.shape.type === 'circle') return circleCircle(a, b);
  if (a.shape.type === 'circle' && b.shape.type === 'box') return circleBox(a, b, true);
  if (a.shape.type === 'box' && b.shape.type === 'circle') return circleBox(b, a, false);
  return boxBox(a, b);
}

// ---------- joints ----------

export class PinJoint {
  // Holds anchorA on bodyA and anchorB on bodyB at the same world point.
  constructor(bodyA, bodyB, worldAnchor) {
    this.bodyA = bodyA;
    this.bodyB = bodyB;
    this.localA = bodyA.toLocal(worldAnchor);
    this.localB = bodyB.toLocal(worldAnchor);
    this.impulse = new Vec2(0, 0);
    this.maxForce = Infinity;
  }

  anchors() {
    return { a: this.bodyA.toWorld(this.localA), b: this.bodyB.toWorld(this.localB) };
  }

  preStep(dt) {
    const { a, b } = this.anchors();
    this.rA = a.sub(this.bodyA.position);
    this.rB = b.sub(this.bodyB.position);
    // 2x2 mass matrix K = (mA^-1 + mB^-1) I + rotational terms.
    const mA = this.bodyA.invMass, mB = this.bodyB.invMass;
    const iA = this.bodyA.invInertia, iB = this.bodyB.invInertia;
    const k00 = mA + mB + iA * this.rA.y * this.rA.y + iB * this.rB.y * this.rB.y;
    const k01 = -iA * this.rA.x * this.rA.y - iB * this.rB.x * this.rB.y;
    const k11 = mA + mB + iA * this.rA.x * this.rA.x + iB * this.rB.x * this.rB.x;
    const det = k00 * k11 - k01 * k01;
    this.massMatrix = det !== 0
      ? { m00: k11 / det, m01: -k01 / det, m10: -k01 / det, m11: k00 / det }
      : { m00: 0, m01: 0, m10: 0, m11: 0 };
    const error = b.sub(a);
    // Close the gap: the relative anchor velocity should run against the
    // separation, scaled by beta/dt and capped so a stretched pin recovers
    // firmly without launching its bodies.
    this.bias = error.scale(-0.2 / dt);
    const biasSpeed = this.bias.length();
    if (biasSpeed > 700) this.bias = this.bias.scale(700 / biasSpeed);
    this.impulse.set(0, 0);
  }

  applyImpulseStep() {
    const dv = this.bodyB.pointVelocity(this.bodyB.position.add(this.rB))
      .sub(this.bodyA.pointVelocity(this.bodyA.position.add(this.rA)));
    const rhs = this.bias.sub(dv);
    const dImpulse = new Vec2(
      this.massMatrix.m00 * rhs.x + this.massMatrix.m01 * rhs.y,
      this.massMatrix.m10 * rhs.x + this.massMatrix.m11 * rhs.y,
    );
    this.impulse.x += dImpulse.x;
    this.impulse.y += dImpulse.y;
    this.bodyA.applyImpulse(dImpulse.scale(-1), this.bodyA.position.add(this.rA));
    this.bodyB.applyImpulse(dImpulse, this.bodyB.position.add(this.rB));
  }
}

export class SpringJoint {
  constructor(bodyA, bodyB, worldAnchorA, worldAnchorB, stiffness = 60, damping = 4) {
    this.bodyA = bodyA;
    this.bodyB = bodyB;
    this.localA = bodyA.toLocal(worldAnchorA);
    this.localB = bodyB.toLocal(worldAnchorB);
    const a = bodyA.toWorld(this.localA);
    const b = bodyB.toWorld(this.localB);
    this.restLength = Math.max(a.sub(b).length(), 4);
    this.stiffness = stiffness;
    this.damping = damping;
  }

  anchors() {
    return { a: this.bodyA.toWorld(this.localA), b: this.bodyB.toWorld(this.localB) };
  }

  applyForces() {
    const { a, b } = this.anchors();
    const delta = b.sub(a);
    const dist = delta.length() || 0.0001;
    const dir = delta.scale(1 / dist);
    const relVel = this.bodyB.pointVelocity(b).sub(this.bodyA.pointVelocity(a));
    const stretchVel = relVel.dot(dir);
    const forceMag = this.stiffness * (dist - this.restLength) + this.damping * stretchVel;
    const force = dir.scale(forceMag);
    this.bodyA.applyForce(force, a);
    this.bodyB.applyForce(force.scale(-1), b);
  }
}

export class RopeJoint {
  constructor(bodyA, bodyB, worldAnchorA, worldAnchorB) {
    this.bodyA = bodyA;
    this.bodyB = bodyB;
    this.localA = bodyA.toLocal(worldAnchorA);
    this.localB = bodyB.toLocal(worldAnchorB);
    const a = bodyA.toWorld(this.localA);
    const b = bodyB.toWorld(this.localB);
    this.length = Math.max(a.sub(b).length(), 4);
    this.impulse = 0;
  }

  anchors() {
    return { a: this.bodyA.toWorld(this.localA), b: this.bodyB.toWorld(this.localB) };
  }

  preStep(dt) {
    const { a, b } = this.anchors();
    this.rA = a.sub(this.bodyA.position);
    this.rB = b.sub(this.bodyB.position);
    const delta = b.sub(a);
    this.dist = delta.length();
    this.dir = this.dist > 0 ? delta.scale(1 / this.dist) : new Vec2(1, 0);
    const rnA = this.rA.cross(this.dir);
    const rnB = this.rB.cross(this.dir);
    const k = this.bodyA.invMass + this.bodyB.invMass
      + this.bodyA.invInertia * rnA * rnA + this.bodyB.invInertia * rnB * rnB;
    this.mass = k > 0 ? 1 / k : 0;
    this.bias = this.dist > this.length ? 0.2 * (this.dist - this.length) / dt : 0;
    this.impulse = 0;
    this.taut = this.dist > this.length;
  }

  applyImpulseStep() {
    if (!this.taut) return;
    const dv = this.bodyB.pointVelocity(this.bodyB.position.add(this.rB))
      .sub(this.bodyA.pointVelocity(this.bodyA.position.add(this.rA)));
    const vn = dv.dot(this.dir);
    // The impulse pulls B back toward A along dir, so it must cancel the
    // separating velocity and add the closing bias.
    let dImpulse = this.mass * (vn + this.bias);
    const old = this.impulse;
    this.impulse = Math.max(old + dImpulse, 0);
    dImpulse = this.impulse - old;
    const impulse = this.dir.scale(dImpulse);
    this.bodyA.applyImpulse(impulse, this.bodyA.position.add(this.rA));
    this.bodyB.applyImpulse(impulse.scale(-1), this.bodyB.position.add(this.rB));
  }
}

// ---------- world ----------

export class World {
  constructor() {
    this.bodies = [];
    this.joints = [];
    this.gravity = new Vec2(0, 900);
    this.wind = new Vec2(0, 0);
    this.onImpact = null; // (bodyA, bodyB, point, impulseMagnitude) => {}
  }

  addBody(body) { this.bodies.push(body); return body; }

  removeBody(body) {
    this.bodies = this.bodies.filter((b) => b !== body);
    this.joints = this.joints.filter((j) => j.bodyA !== body && j.bodyB !== body);
  }

  addJoint(joint) { this.joints.push(joint); return joint; }

  removeJoint(joint) { this.joints = this.joints.filter((j) => j !== joint); }

  clear() { this.bodies = []; this.joints = []; }

  pick(point) {
    // Topmost (last added) dynamic or static body containing the point.
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      if (this.bodies[i].containsPoint(point)) return this.bodies[i];
    }
    return null;
  }

  step(dt, iterations = 10) {
    const contacts = [];

    for (const body of this.bodies) body.integrateForces(dt, this.gravity, this.wind);
    for (const joint of this.joints) {
      if (joint instanceof SpringJoint) joint.applyForces();
    }
    // Springs applied forces after integrateForces; fold them in now.
    for (const body of this.bodies) {
      if (body.isStatic || body.asleep) continue;
      body.velocity.x += body.force.x * body.invMass * dt;
      body.velocity.y += body.force.y * body.invMass * dt;
      body.angularVelocity += body.torque * body.invInertia * dt;
    }

    // Broadphase + narrowphase.
    const aabbs = this.bodies.map((b) => b.aabb());
    for (let i = 0; i < this.bodies.length; i++) {
      for (let j = i + 1; j < this.bodies.length; j++) {
        const a = this.bodies[i];
        const b = this.bodies[j];
        if (a.isStatic && b.isStatic) continue;
        if (a.asleep && b.asleep) continue;
        const A = aabbs[i], B = aabbs[j];
        if (A.maxX < B.minX || B.maxX < A.minX || A.maxY < B.minY || B.maxY < A.minY) continue;
        const found = collide(a, b);
        for (const c of found) {
          contacts.push({
            a, b,
            point: c.point,
            normal: c.normal,
            penetration: c.penetration,
            normalImpulse: 0,
            tangentImpulse: 0,
            friction: Math.sqrt(a.friction * b.friction),
            restitution: Math.max(a.restitution, b.restitution),
          });
        }
      }
    }

    // Wake sleeping bodies that were hit by something moving.
    for (const c of contacts) {
      const relSpeed = c.b.velocity.sub(c.a.velocity).length();
      if (c.a.asleep && !c.b.asleep && relSpeed > 30) c.a.wake();
      if (c.b.asleep && !c.a.asleep && relSpeed > 30) c.b.wake();
    }

    // Pre-solve: effective masses, bias, restitution target.
    for (const c of contacts) {
      c.rA = c.point.sub(c.a.position);
      c.rB = c.point.sub(c.b.position);
      const rnA = c.rA.cross(c.normal);
      const rnB = c.rB.cross(c.normal);
      const kn = c.a.invMass + c.b.invMass + c.a.invInertia * rnA * rnA + c.b.invInertia * rnB * rnB;
      c.massNormal = kn > 0 ? 1 / kn : 0;
      c.tangent = c.normal.perp();
      const rtA = c.rA.cross(c.tangent);
      const rtB = c.rB.cross(c.tangent);
      const kt = c.a.invMass + c.b.invMass + c.a.invInertia * rtA * rtA + c.b.invInertia * rtB * rtB;
      c.massTangent = kt > 0 ? 1 / kt : 0;
      c.bias = 0.2 * Math.max(c.penetration - 1, 0) / dt;
      const vn0 = c.b.pointVelocity(c.point).sub(c.a.pointVelocity(c.point)).dot(c.normal);
      c.velocityBias = vn0 < -60 ? -c.restitution * vn0 : 0;
      c.targetVn = Math.max(c.bias, c.velocityBias);
    }

    for (const joint of this.joints) {
      if (joint.preStep) joint.preStep(dt);
    }

    // Sequential impulses.
    for (let iter = 0; iter < iterations; iter++) {
      for (const joint of this.joints) {
        if (joint.applyImpulseStep) joint.applyImpulseStep();
      }
      for (const c of contacts) {
        // Normal impulse.
        let dv = c.b.pointVelocity(c.point).sub(c.a.pointVelocity(c.point));
        const vn = dv.dot(c.normal);
        let dImpulse = c.massNormal * (c.targetVn - vn);
        const oldNormal = c.normalImpulse;
        c.normalImpulse = Math.max(oldNormal + dImpulse, 0);
        dImpulse = c.normalImpulse - oldNormal;
        const impulse = c.normal.scale(dImpulse);
        c.a.applyImpulse(impulse.scale(-1), c.point);
        c.b.applyImpulse(impulse, c.point);
        // Friction impulse.
        dv = c.b.pointVelocity(c.point).sub(c.a.pointVelocity(c.point));
        const vt = dv.dot(c.tangent);
        let dTangent = c.massTangent * (-vt);
        const maxFriction = c.friction * c.normalImpulse;
        const oldTangent = c.tangentImpulse;
        c.tangentImpulse = clamp(oldTangent + dTangent, -maxFriction, maxFriction);
        dTangent = c.tangentImpulse - oldTangent;
        const tImpulse = c.tangent.scale(dTangent);
        c.a.applyImpulse(tImpulse.scale(-1), c.point);
        c.b.applyImpulse(tImpulse, c.point);
      }
    }

    // Report fresh impacts for sound and dust.
    if (this.onImpact) {
      for (const c of contacts) {
        if (c.normalImpulse > 40) {
          this.onImpact(c.a, c.b, c.point, c.normalImpulse);
        }
      }
    }

    for (const body of this.bodies) {
      body.integratePositions(dt);
      body.clearForces();
      body.updateSleep(dt);
    }
  }
}
