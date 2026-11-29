// Tumbleworks renderer: draws the world on a 2D canvas with procedural
// material textures (wood grain, riveted steel, speckled stone), force
// effects (impact dust, speed streaks, spring coils, sagging ropes), goal
// zones, and the build-mode grid with a ghost of the part being placed.

import { Vec2 } from './physics.js';

// Small deterministic random source so a body's texture never flickers.
function seeded(seed) {
  let s = seed * 2654435761 % 4294967296;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export class Particles {
  constructor() {
    this.items = [];
  }

  dust(point, strength) {
    const count = Math.min(4 + Math.floor(strength / 60), 14);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 20 + Math.random() * 70;
      this.items.push({
        x: point.x, y: point.y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 25,
        life: 0.7, age: 0, size: 3 + Math.random() * 6,
        color: 'rgba(214, 196, 160, ALPHA)', gravity: -30, kind: 'dust',
      });
    }
  }

  confetti(point) {
    const colors = ['#ffb340', '#57c7ff', '#7ee081', '#ff7ab8', '#ffd34d'];
    for (let i = 0; i < 90; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      const speed = 220 + Math.random() * 320;
      this.items.push({
        x: point.x, y: point.y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: 1.6 + Math.random(), age: 0, size: 3 + Math.random() * 4,
        color: colors[i % colors.length], gravity: 500, kind: 'confetti',
        spin: (Math.random() - 0.5) * 12,
      });
    }
  }

  sparks(point) {
    for (let i = 0; i < 8; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 140;
      this.items.push({
        x: point.x, y: point.y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: 0.35, age: 0, size: 2,
        color: '#ffd98a', gravity: 300, kind: 'spark',
      });
    }
  }

  update(dt) {
    for (const p of this.items) {
      p.age += dt;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= (1 - 1.6 * dt);
    }
    this.items = this.items.filter((p) => p.age < p.life);
  }

  draw(ctx) {
    for (const p of this.items) {
      const t = 1 - p.age / p.life;
      if (p.kind === 'dust') {
        ctx.fillStyle = p.color.replace('ALPHA', String(0.35 * t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.age * (p.spin ?? 4));
        ctx.globalAlpha = Math.min(1, t * 2);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = t;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - 1, p.y - 1, 2.5, 2.5);
        ctx.globalAlpha = 1;
      }
    }
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = new Particles();
    this.shake = 0;
    this.time = 0;
  }

  addShake(amount) {
    this.shake = Math.min(this.shake + amount, 14);
  }

  // state: { world, camera, mode, ghost, challenge, grabbed, hoverBody }
  draw(state, dt) {
    this.time += dt;
    this.particles.update(dt);
    this.shake = Math.max(0, this.shake - dt * 30);
    const ctx = this.ctx;
    const { camera } = state;
    const w = this.canvas.width;
    const h = this.canvas.height;

    this.drawSky(ctx, w, h, camera);

    ctx.save();
    const shakeX = (Math.random() - 0.5) * this.shake;
    const shakeY = (Math.random() - 0.5) * this.shake;
    ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    if (state.mode === 'build') this.drawGrid(ctx, camera, w, h);
    if (state.challenge) this.drawGoalZones(ctx, state.challenge);
    for (const joint of state.world.joints) this.drawJoint(ctx, joint);
    for (const body of state.world.bodies) this.drawBody(ctx, body, state);
    if (state.ghost) this.drawGhost(ctx, state.ghost);
    if (state.jointPreview) this.drawJointPreview(ctx, state.jointPreview);
    this.particles.draw(ctx);
    ctx.restore();
  }

  drawSky(ctx, w, h, camera) {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#7ec8e8');
    sky.addColorStop(0.55, '#bfe3f2');
    sky.addColorStop(1, '#f6e3bb');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Sun.
    const sunX = w * 0.82 - camera.x * 0.05;
    const sunY = h * 0.16;
    const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 90);
    glow.addColorStop(0, 'rgba(255, 236, 170, 0.95)');
    glow.addColorStop(0.25, 'rgba(255, 220, 130, 0.55)');
    glow.addColorStop(1, 'rgba(255, 220, 130, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 90, sunY - 90, 180, 180);

    // Distant hills, two parallax layers.
    for (const layer of [{ f: 0.18, y: 0.62, c: '#9db98a', amp: 26 }, { f: 0.35, y: 0.72, c: '#7fa36e', amp: 34 }]) {
      ctx.fillStyle = layer.c;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 24) {
        const wx = x + camera.x * layer.f;
        const y = h * layer.y + Math.sin(wx * 0.008) * layer.amp + Math.sin(wx * 0.021) * layer.amp * 0.4;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawGrid(ctx, camera, w, h) {
    const step = 40;
    const left = camera.x - w / 2 / camera.zoom;
    const right = camera.x + w / 2 / camera.zoom;
    const top = camera.y - h / 2 / camera.zoom;
    const bottom = camera.y + h / 2 / camera.zoom;
    ctx.strokeStyle = 'rgba(60, 80, 110, 0.16)';
    ctx.lineWidth = 1 / camera.zoom;
    ctx.beginPath();
    for (let x = Math.floor(left / step) * step; x <= right; x += step) {
      ctx.moveTo(x, top); ctx.lineTo(x, bottom);
    }
    for (let y = Math.floor(top / step) * step; y <= bottom; y += step) {
      ctx.moveTo(left, y); ctx.lineTo(right, y);
    }
    ctx.stroke();
  }

  drawGoalZones(ctx, challenge) {
    for (const zone of challenge.zones ?? []) {
      if (zone.kind === 'flag') {
        ctx.strokeStyle = '#5a4632';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(zone.x, zone.y);
        ctx.lineTo(zone.x, zone.y - 90);
        ctx.stroke();
        const wave = Math.sin(this.time * 6) * 4;
        ctx.fillStyle = zone.done ? '#7ee081' : '#ffb340';
        ctx.beginPath();
        ctx.moveTo(zone.x, zone.y - 90);
        ctx.lineTo(zone.x + 44, zone.y - 78 + wave);
        ctx.lineTo(zone.x, zone.y - 64);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = 'bold 15px Trebuchet MS, sans-serif';
        ctx.fillText('GOAL', zone.x - 20, zone.y - 100);
        ctx.strokeStyle = zone.done ? 'rgba(126,224,129,0.8)' : 'rgba(255,179,64,0.55)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(zone.x - zone.hw, zone.y - zone.hh * 2, zone.hw * 2, zone.hh * 2);
        ctx.setLineDash([]);
      } else if (zone.kind === 'bin') {
        ctx.strokeStyle = zone.done ? '#7ee081' : '#ffd34d';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(zone.x - zone.hw, zone.y - zone.hh * 2);
        ctx.lineTo(zone.x - zone.hw, zone.y);
        ctx.lineTo(zone.x + zone.hw, zone.y);
        ctx.lineTo(zone.x + zone.hw, zone.y - zone.hh * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,211,77,0.14)';
        ctx.fillRect(zone.x - zone.hw, zone.y - zone.hh * 2, zone.hw * 2, zone.hh * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = 'bold 15px Trebuchet MS, sans-serif';
        ctx.fillText('TARGET', zone.x - 32, zone.y - zone.hh * 2 - 10);
      } else if (zone.kind === 'line') {
        ctx.strokeStyle = 'rgba(255,122,107,0.8)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([10, 7]);
        ctx.beginPath();
        ctx.moveTo(zone.x - zone.hw, zone.y);
        ctx.lineTo(zone.x + zone.hw, zone.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = 'bold 14px Trebuchet MS, sans-serif';
        ctx.fillText('knock them below this line', zone.x - zone.hw, zone.y - 8);
      }
    }
  }

  drawJoint(ctx, joint) {
    const { a, b } = joint.anchors();
    const name = joint.constructor.name;
    if (name === 'SpringJoint') {
      const dist = a.sub(b).length();
      const dir = b.sub(a).normalized();
      const perp = dir.perp();
      const coils = Math.max(4, Math.floor(dist / 14));
      const amp = 7;
      ctx.strokeStyle = '#e8b23a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      for (let i = 1; i < coils; i++) {
        const t = i / coils;
        const p = a.add(dir.scale(dist * t)).add(perp.scale((i % 2 === 0 ? -1 : 1) * amp));
        ctx.lineTo(p.x, p.y);
      }
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      this.drawBolt(ctx, a); this.drawBolt(ctx, b);
    } else if (name === 'RopeJoint') {
      const dist = a.sub(b).length();
      const sag = Math.max(0, (joint.length - dist) * 0.45);
      const mid = a.add(b).scale(0.5);
      ctx.strokeStyle = '#a87c4f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mid.x, mid.y + sag, b.x, b.y);
      ctx.stroke();
      this.drawBolt(ctx, a); this.drawBolt(ctx, b);
    } else {
      this.drawBolt(ctx, a);
    }
  }

  drawBolt(ctx, point) {
    ctx.fillStyle = '#4a4f57';
    ctx.beginPath(); ctx.arc(point.x, point.y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#cfd6df';
    ctx.beginPath(); ctx.arc(point.x - 1.5, point.y - 1.5, 2.4, 0, Math.PI * 2); ctx.fill();
  }

  drawJointPreview(ctx, preview) {
    ctx.strokeStyle = 'rgba(255, 179, 64, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(preview.from.x, preview.from.y);
    ctx.lineTo(preview.to.x, preview.to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    this.drawBolt(ctx, preview.from);
  }

  drawGhost(ctx, ghost) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.translate(ghost.x, ghost.y);
    ctx.rotate(ghost.angle);
    ctx.fillStyle = ghost.valid ? '#7ee081' : '#ff7a6b';
    if (ghost.shape.type === 'circle') {
      ctx.beginPath(); ctx.arc(0, 0, ghost.shape.radius, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillRect(-ghost.shape.halfWidth, -ghost.shape.halfHeight, ghost.shape.halfWidth * 2, ghost.shape.halfHeight * 2);
    }
    ctx.restore();
  }

  drawBody(ctx, body, state) {
    const material = body.userData.material ?? 'wood';
    const partId = body.userData.partId ?? '';
    // Speed streak behind fast bodies.
    const speed = body.velocity.length();
    if (speed > 420 && !body.isStatic) {
      const back = body.velocity.normalized().scale(-Math.min(speed * 0.12, 90));
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(body.position.x, body.position.y);
      ctx.lineTo(body.position.x + back.x, body.position.y + back.y);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    if (body.shape.type === 'circle') {
      this.drawCirclePart(ctx, body, material, partId);
    } else {
      this.drawBoxPart(ctx, body, material, partId);
    }

    // Frozen (build-placed static) parts get a snowflake badge.
    if (body.userData.frozen) {
      ctx.fillStyle = 'rgba(140, 210, 255, 0.9)';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('❄', 0, 5);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    if (state.grabbed === body || state.hoverBody === body) {
      ctx.strokeStyle = state.grabbed === body ? '#ffb340' : 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2.5;
      const bb = body.aabb();
      ctx.strokeRect(bb.minX - 4, bb.minY - 4, bb.maxX - bb.minX + 8, bb.maxY - bb.minY + 8);
    }
  }

  drawBoxPart(ctx, body, material, partId) {
    const hw = body.shape.halfWidth;
    const hh = body.shape.halfHeight;
    const rnd = seeded(body.id);
    const palettes = {
      wood: ['#c98d4b', '#a96f33', '#8a5726'],
      steel: ['#aebccb', '#7d90a6', '#5d7085'],
      stone: ['#a49e94', '#8d8880', '#6f6a62'],
      gold: ['#ffe27a', '#ffd34d', '#d9a51f'],
    };
    const pal = palettes[material] ?? palettes.wood;
    const grad = ctx.createLinearGradient(0, -hh, 0, hh);
    grad.addColorStop(0, pal[0]);
    grad.addColorStop(0.5, pal[1]);
    grad.addColorStop(1, pal[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(-hw, -hh, hw * 2, hh * 2);

    ctx.save();
    ctx.beginPath();
    ctx.rect(-hw, -hh, hw * 2, hh * 2);
    ctx.clip();
    if (material === 'wood') {
      ctx.strokeStyle = 'rgba(90, 55, 20, 0.35)';
      ctx.lineWidth = 1.4;
      const lines = Math.max(2, Math.floor(hh / 7));
      for (let i = 0; i < lines; i++) {
        const y = -hh + (i + 0.5) * (hh * 2 / lines) + (rnd() - 0.5) * 3;
        ctx.beginPath();
        ctx.moveTo(-hw, y);
        ctx.bezierCurveTo(-hw / 2, y + (rnd() - 0.5) * 4, hw / 2, y + (rnd() - 0.5) * 4, hw, y);
        ctx.stroke();
      }
      // Crate cross-brace.
      if (partId === 'crate' || partId === 'goldcrate') {
        ctx.strokeStyle = 'rgba(90, 55, 20, 0.55)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-hw, -hh); ctx.lineTo(hw, hh);
        ctx.moveTo(hw, -hh); ctx.lineTo(-hw, hh);
        ctx.stroke();
      }
    } else if (material === 'steel') {
      ctx.fillStyle = 'rgba(40, 52, 66, 0.8)';
      const rivets = Math.max(2, Math.floor(hw / 22));
      for (let i = 0; i < rivets; i++) {
        const x = -hw + 8 + i * ((hw * 2 - 16) / Math.max(rivets - 1, 1));
        ctx.beginPath(); ctx.arc(x, 0, 2.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(-hw, -hh, hw * 2, hh * 0.5);
    } else if (material === 'stone') {
      ctx.fillStyle = 'rgba(70, 66, 60, 0.5)';
      for (let i = 0; i < 26; i++) {
        ctx.fillRect(-hw + rnd() * hw * 2, -hh + rnd() * hh * 2, 2 + rnd() * 3, 1.5 + rnd() * 2);
      }
    } else if (material === 'gold') {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      const sx = (rnd() - 0.5) * hw;
      const sy = (rnd() - 0.5) * hh;
      ctx.moveTo(sx, sy - 7); ctx.lineTo(sx + 2, sy - 2); ctx.lineTo(sx + 7, sy);
      ctx.lineTo(sx + 2, sy + 2); ctx.lineTo(sx, sy + 7); ctx.lineTo(sx - 2, sy + 2);
      ctx.lineTo(sx - 7, sy); ctx.lineTo(sx - 2, sy - 2);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(30, 22, 14, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
  }

  drawCirclePart(ctx, body, material, partId) {
    const r = body.shape.radius;
    const rnd = seeded(body.id);
    if (partId === 'wheel') {
      ctx.fillStyle = '#2e3138';
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a6068';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#cfd6df';
      ctx.lineWidth = 3;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58);
        ctx.stroke();
      }
      ctx.fillStyle = '#2e3138';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2); ctx.fill();
      return;
    }
    if (partId === 'balloon') {
      const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.2, 0, 0, r);
      grad.addColorStop(0, '#ffc2dd');
      grad.addColorStop(0.6, '#ff7ab8');
      grad.addColorStop(1, '#d94f8f');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d94f8f';
      ctx.beginPath();
      ctx.moveTo(-4, r - 2); ctx.lineTo(4, r - 2); ctx.lineTo(0, r + 6);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(90,60,40,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, r + 6);
      ctx.quadraticCurveTo(4, r + 16, 0, r + 26);
      ctx.stroke();
      return;
    }
    const palettes = {
      rubber: ['#ff8a7a', '#e05252', '#b03030'],
      stone: ['#b5b0a6', '#8d8880', '#66615a'],
    };
    const pal = palettes[material] ?? palettes.rubber;
    const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.15, 0, 0, r);
    grad.addColorStop(0, pal[0]);
    grad.addColorStop(0.6, pal[1]);
    grad.addColorStop(1, pal[2]);
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    if (material === 'stone') {
      ctx.fillStyle = 'rgba(70, 66, 60, 0.45)';
      for (let i = 0; i < 14; i++) {
        const a = rnd() * Math.PI * 2;
        const d = rnd() * r * 0.8;
        ctx.fillRect(Math.cos(a) * d, Math.sin(a) * d, 2 + rnd() * 3, 2);
      }
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, -0.6, 0.9); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(30, 22, 14, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  }
}
