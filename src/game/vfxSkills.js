/* ===== ALL 48 CLASS SKILL ANIMATIONS, BASIC ATTACKS, DECALS & VFX MANAGER ===== */
import {
  TAU, PI, TILT, cl, lerp, ei, eo, eo3, sm, eob, rr,
  hexA, shadeHex, glowSpr, starSpr,
  GL, SMOKE, STAR, SIGIL, RING, HALF, SEG, FLASH, P3, SHOCK,
  rot3, proj3, MESH, drawMesh3D, RING3D,
  RIBBON, SLASH, ARC3D, HELIX3D, ZAP, PILLAR, BURST,
  drawSword2D, drawAxe2D, drawArrow2D,
  WOLF3D, WINGS3D, DOVE3D, SKULL3D, PETAL, CROSS,
} from './vfxCore.js';
import { AU, buildDome3D, drawHalo3D, drawTotemFx as _drawTotemFx, drawTotemBody as _drawTotemBody } from './vfxAuras.js';

export const SKDUR = {
  // Barbarian
  axe: 0.68, roar: 0.95, quake: 1.15, drop: 0.95, spin: 0.98, berserk: 1.18,
  // Paladin
  shield: 0.68, dome: 0.95, hand: 1.1, sun: 0.95, wings: 1.25, smite: 1.35,
  // Dancer
  cross2: 0.65, wind: 0.92, fan: 0.85, heart: 1.05, note: 1.35, blades: 1.32,
  // Rogue
  dagger: 0.62, poison: 0.92, shadow: 0.62, skull: 1.05, eye: 0.92, slashes: 1.12,
  // Mage
  fire: 1.02, snow: 1.3, bolt: 0.82, orb: 0.95, meteor: 1.48, hole: 1.95,
  // Shaman
  totemh: 0.95, totemf: 0.95, wolf: 1.0, storm: 1.62, spirit: 1.3,
  // Priest
  cross: 1.05, ray: 1.15, halo: 1.05, dove: 1.48, dome2: 1.25,
  // Archer
  target: 0.78, arrows: 0.85, trap: 0.75, boot: 0.75, rain: 1.35, snipe: 1.08,
  // Basic / hit
  slash: 0.45, shotfire: 0.6, shotleaf: 0.6, shotholy: 0.6, shotarrow: 0.52, hit: 0.34,
};

/* --- helper: trigger one-shot side effects (decals / shake) safely once per cast --- */
function once(e, tag, fn) {
  if (!e._once) e._once = {};
  if (e._once[tag]) return;
  e._once[tag] = 1;
  fn();
}

/* --- persistent ground decals --- */
function drawDecal(g, d) {
  const u = d.t / d.dur;
  const fi = cl(d.t / 0.14);
  const fo = 1 - cl((u - 0.55) / 0.45);
  const a = fi * fo * (d.a ?? 1);
  if (a <= 0.005) return;
  const { x, y, r, kind, seed } = d;

  g.save();
  g.translate(x, y);
  g.scale(1, TILT);
  if (kind === 'scorch') {
    const q = g.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
    q.addColorStop(0, `rgba(12,4,2,${(0.76 * a).toFixed(3)})`);
    q.addColorStop(0.55, `rgba(22,8,4,${(0.48 * a).toFixed(3)})`);
    q.addColorStop(1, 'rgba(22,8,4,0)');
    g.fillStyle = q;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    // Cooling ember glow inside crater
    const cool = 1 - cl(u * 1.45);
    if (cool > 0) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = cool * a * 0.72;
      g.strokeStyle = '#ff6a18';
      g.lineWidth = 1.2;
      for (let i = 0; i < 7; i++) {
        const ang = (i / 7) * TAU + rr(seed, i) * 0.5;
        const L = r * (0.45 + rr(seed, i + 9) * 0.38);
        g.beginPath(); g.moveTo(0, 0);
        for (let s = 1; s <= 3; s++) {
          g.lineTo(Math.cos(ang) * L * s / 3 + (rr(seed, i * 5 + s) - 0.5) * 6, Math.sin(ang) * L * s / 3 + (rr(seed, i * 5 + s + 2) - 0.5) * 6);
        }
        g.stroke();
      }
    }
  } else if (kind === 'cracks') {
    const hot = d.hot ? (1 - cl(u * 1.35)) : 0;
    const cnt = d.n || 10;
    for (let i = 0; i < cnt; i++) {
      const ang = (i / cnt) * TAU + (rr(seed, i) - 0.5) * 0.42;
      const L = r * (0.55 + rr(seed, i + 4) * 0.42);
      g.beginPath(); g.moveTo(0, 0);
      for (let s = 1; s <= 5; s++) {
        g.lineTo(Math.cos(ang) * L * s / 5 + (rr(seed, i * 7 + s) - 0.5) * 6.5, Math.sin(ang) * L * s / 5 + (rr(seed, i * 7 + s + 3) - 0.5) * 6.5);
      }
      if (hot > 0) {
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = hexA(d.hot, hot * a * 0.85);
        g.lineWidth = 2.6;
        g.stroke();
      }
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = `rgba(18,8,4,${(0.72 * a).toFixed(3)})`;
      g.lineWidth = 1.05;
      g.stroke();
    }
  } else if (kind === 'frost') {
    const q = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    q.addColorStop(0, `rgba(160,232,255,${(0.42 * a).toFixed(3)})`);
    q.addColorStop(0.68, `rgba(90,190,245,${(0.24 * a).toFixed(3)})`);
    q.addColorStop(1, 'rgba(90,190,245,0)');
    g.fillStyle = q;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    // 6-fold snowflake fracture web
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = `rgba(225,250,255,${(0.55 * a).toFixed(3)})`;
    g.lineWidth = 1.0;
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU + rr(seed, 1) * 0.6;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(ca * r * 0.88, sa * r * 0.88);
      for (const f of [0.42, 0.72]) {
        const bx = ca * r * f, by = sa * r * f, bl = r * 0.18;
        g.moveTo(bx, by); g.lineTo(bx + Math.cos(ang + 0.65) * bl, by + Math.sin(ang + 0.65) * bl);
        g.moveTo(bx, by); g.lineTo(bx + Math.cos(ang - 0.65) * bl, by + Math.sin(ang - 0.65) * bl);
      }
      g.stroke();
    }
  } else if (kind === 'venom') {
    const q = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    q.addColorStop(0, `rgba(52,210,40,${(0.52 * a).toFixed(3)})`);
    q.addColorStop(0.6, `rgba(20,115,24,${(0.32 * a).toFixed(3)})`);
    q.addColorStop(1, 'rgba(20,115,24,0)');
    g.fillStyle = q;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    // Bubbling acid dots
    for (let i = 0; i < 5; i++) {
      const bp = (d.t * 1.4 + i * 0.23) % 1;
      const ba = rr(seed, i) * TAU, bd = rr(seed, i + 7) * r * 0.62;
      g.strokeStyle = `rgba(170,255,120,${(Math.sin(bp * PI) * a * 0.75).toFixed(3)})`;
      g.lineWidth = 0.8;
      g.beginPath(); g.arc(Math.cos(ba) * bd, Math.sin(ba) * bd, 1 + bp * 3, 0, TAU); g.stroke();
    }
  } else if (kind === 'void') {
    const q = g.createRadialGradient(0, 0, r * 0.05, 0, 0, r);
    q.addColorStop(0, `rgba(10,4,22,${(0.82 * a).toFixed(3)})`);
    q.addColorStop(0.65, `rgba(48,14,96,${(0.38 * a).toFixed(3)})`);
    q.addColorStop(1, 'rgba(48,14,96,0)');
    g.fillStyle = q;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  } else if (kind === 'holy') {
    const q = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    q.addColorStop(0, `rgba(255,228,130,${(0.45 * a).toFixed(3)})`);
    q.addColorStop(0.6, `rgba(240,176,54,${(0.2 * a).toFixed(3)})`);
    q.addColorStop(1, 'rgba(240,176,54,0)');
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = q;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  } else if (kind === 'blood') {
    const q = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
    q.addColorStop(0, `rgba(120,8,24,${(0.62 * a).toFixed(3)})`);
    q.addColorStop(0.6, `rgba(60,4,14,${(0.28 * a).toFixed(3)})`);
    q.addColorStop(1, 'rgba(60,4,14,0)');
    g.fillStyle = q;
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  }
  g.restore();
}

/* ===== ALL SKILL RENDERERS: VK[kind](g, e, front, p, env) =====
   env = { post, shake, decal, lite, t }
*/
export const VK = {};

/* ==================== 1. BARBARIAN (Варвар) ==================== */

/* Рассекающий удар — heavy crimson-ember 3D crescent cleave */
VK.axe = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty - 14, d = e.dir;
  if (!f) {
    if (p > 0.24) {
      const q = (p - 0.24) / 0.76;
      SHOCK(g, x, e.ty, 8 + eo3(q) * 28, '#ff7a30', (1 - q) * 0.9, 2.8 * (1 - q * 0.6));
      GL(g, x, e.ty, 26 * (1 - q * 0.35), '#ff4410', 0.45 * (1 - q), true);
    }
    return;
  }
  const h = eo3(cl(p / 0.28)), tl = ei(cl((p - 0.2) / 0.56));
  const a = 1 - cl((p - 0.6) / 0.4);
  SLASH(g, x - d * 2, y, 34, 24, -0.78 * d, -2.6, 0.75, h, tl, '#ff5a18', 11, a, { core: '#fff2c0', darkA: 0.52 });
  SLASH(g, x - d * 2, y, 26, 18, -0.78 * d, -2.4, 0.6, cl((p - 0.03) / 0.26), cl((p - 0.22) / 0.46), '#ffb848', 5.5, a * 0.92, { core: '#ffffff', darkA: 0 });
  if (p > 0.2) {
    const u = (p - 0.2) / 0.8;
    once(e, 'imp', () => {
      env.shake(2.4, 0.22, d, 0.4);
      env.decal('blood', x, e.ty, 18, 2.4, 0.55);
      env.post.chroma(x, y, 6, 30, '#ff8a40', 0.6);
    });
    FLASH(g, x, y, 26 * (1 - u * 0.7), '#ff7a28', (1 - u) * 0.95, true, -0.6 * d);
    env.post.light(x, y, 34 * (1 - u * 0.4), '#ff6a20', 0.5 * (1 - u));
    BURST(g, e.seed, null, x, y, p, 0.2, 0.68, env.lite ? 12 : 20, '#ff9a38', 56, 70, 1.8, 0.45, '#fff4c0');
  }
};

/* Боевой клич — roaring 3D shockwave sigil & war-horn cone */
VK.roar = (g, e, f, p, env) => {
  const x = e.x, y = e.y, d = e.dir;
  const envA = Math.sin(cl(p * 1.15) * PI);
  if (!f) {
    SIGIL(g, x, y, 10 + eo3(cl(p / 0.45)) * 32, p * 1.8, 'war', '#ff6a20', '#ffd460', envA * 0.9, 0.4);
    for (let k = 0; k < 3; k++) {
      const q = cl((p - k * 0.11) / 0.58);
      if (q > 0 && q < 1) SHOCK(g, x, y, 6 + eo3(q) * 42, k % 2 ? '#ffd460' : '#ff6a20', (1 - q) * 0.9, 3 - k * 0.6);
    }
    GL(g, x, y - 16, 40 * envA, '#ff5a18', 0.42 * envA, true);
    PILLAR(g, false, x, y, 56, 13, '#ff7a28', envA * 0.72, e.t, 18, '#ffe080');
  }
  RING3D(g, f, x, y, 14 + eo3(p) * 32, 12 + eo3(p) * 18, 0.15, 0, p * 3, '#ff9a38', '#ffffff', 1.6 * (1 - p), (1 - p) * 0.85, 0, TAU, 30);
  if (f) {
    once(e, 's', () => env.shake(2.6, 0.28, 0, -0.5));
    // Directional war-cry acoustic arcs
    for (let k = 0; k < 3; k++) {
      const u = cl((p - 0.06 - k * 0.1) / 0.55);
      if (u <= 0 || u >= 1) continue;
      const r = 8 + eo3(u) * 38;
      const ang = d > 0 ? 0 : PI;
      RING(g, x + d * 6, y - 24, r, r * 0.78, '#ffe0a0', 2.4 * (1 - u), (1 - u) * 0.9, ang - 0.85, ang + 0.85, true);
    }
    FLASH(g, x, y - 20, 26 * (1 - p), '#ff9a38', (1 - p) * 0.85);
    env.post.light(x, y - 18, 44 * envA, '#ff7a28', 0.42 * envA);
    BURST(g, e.seed, null, x, y - 8, p, 0.05, 0.72, 18, '#ff9a40', 48, 35, 1.7, 0.8, '#fff0b0');
  }
};

/* Землетряс — magma fissures + 12 real tumbling 3D shaded boulders! */
VK.quake = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 48;
  const imp = cl((p - 0.06) / 0.94);
  if (imp <= 0) {
    if (f) FLASH(g, x, y - 24, 18 * (p / 0.06), '#ffb040', 0.7);
    return;
  }
  once(e, 'imp', () => {
    env.shake(4.4, 0.42, 0, 1);
    env.decal('cracks', x, y, R * 1.05, 4.2, 0.95, { hot: '#ff6a18', n: 12 });
    env.decal('scorch', x, y, R * 0.65, 3.8, 0.55);
    env.post.vignette('#ff4a10', 0.16);
    env.post.flare(x, y - 6, 48, '#ff8a30', 0.85, 2.2);
  });
  if (!f) {
    for (let k = 0; k < 2; k++) {
      const q = cl((imp - k * 0.08) / 0.52);
      if (q > 0 && q < 1) SHOCK(g, x, y, eo3(q) * R * (1.12 - k * 0.25), k ? '#ffd460' : '#ff6a18', (1 - q) * 0.95, 4.2 * (1 - q * 0.5));
    }
    // Expanding glowing magma ring
    GL(g, x, y, R * 1.05 * eo(cl(imp / 0.3)), '#ff4a10', 0.45 * (1 - imp), true);
  }
  // Real 3D tumbling shaded rock chunks launching in parabolic arcs
  const rockN = env.lite ? 8 : 13;
  for (let i = 0; i < rockN; i++) {
    const a = (i / rockN) * TAU + (rr(e.seed, i) - 0.5) * 0.45;
    const zDir = Math.sin(a);
    if ((zDir >= 0) !== f) continue;
    const delay = rr(e.seed, i + 4) * 0.12;
    const u = cl((imp - delay) / 0.68);
    if (u <= 0 || u >= 1) continue;
    const dist = R * (0.28 + rr(e.seed, i + 8) * 0.68) * (0.55 + u * 0.55);
    const peak = 26 + rr(e.seed, i + 12) * 30;
    const wz = Math.sin(u * PI) * peak;
    const rx = x + Math.cos(a) * dist;
    const ry = y + zDir * dist * TILT;
    const sz = (3.8 + rr(e.seed, i + 16) * 3.2) * (1 - u * 0.3);
    drawMesh3D(g, MESH.ROCK, rx, ry, wz, {
      sx: sz, sy: sz * 0.85, sz: sz * 1.1,
      rx: e.t * (4 + i % 4), ry: e.t * (3.2 + (i % 3)), rz: i,
      col: '#54463e', dark: '#160e0b', rim: '#ff8a38',
      alpha: 1 - cl((u - 0.72) / 0.28),
      crackCol: u < 0.52 ? '#ff6a18' : null,
      wire: u >= 0.52 ? '#120a08' : null, wireAdd: false, wireW: 0.6, wireA: 0.72,
    });
  }
  // Billowing dust ring
  if (f) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + 0.2;
      const u = cl(imp / 0.78);
      const d = R * 0.92 * eo3(u);
      SMOKE(g, x + Math.cos(a) * d, y + Math.sin(a) * d * TILT - u * 12, 7 + u * 9, '#5e4a38', 0.38 * (1 - u), i + u * 2);
    }
    FLASH(g, x, y - 6, 26 * (1 - cl(imp / 0.4)), '#ff8a28', (1 - cl(imp / 0.4)) * 0.8);
    env.post.light(x, y - 8, R * 1.35 * (1 - imp * 0.35), '#ff5210', 0.72 * (1 - imp));
    BURST(g, e.seed, null, x, y - 4, imp, 0, 0.7, 18, '#ff9a38', R * 1.35, 85, 1.8, 0.65, '#ffe898');
  }
};

/* Жажда крови — 3 spiraling crimson blood-ribbon tendrils siphoning upward */
VK.drop = (g, e, f, p, env) => {
  const x = e.x, y = e.y;
  const envA = Math.sin(cl(p * 1.08) * PI);
  if (!f) {
    SIGIL(g, x, y, 28 * eo3(cl(p / 0.35)), -p * 2.4, 'war', '#ff1838', '#ff90a0', envA * 0.88, 0.48);
    GL(g, x, y - 16, 36 * envA, '#c80828', 0.45 * envA, true);
  }
  const squeeze = 1 - eo(cl(p / 0.65)) * 0.55;
  for (let i = 0; i < 3; i++) {
    HELIX3D(g, f, x, y, 48 * eo3(cl(p / 0.45)), 26 * squeeze, 4 + 6 * squeeze, 1.7, p * 8 + (i * TAU) / 3, i === 0 ? '#ff1c3c' : '#d40a2c', 2.4 * envA, envA * 0.95, { core: '#ffb8c4', darkA: 0.42 });
  }
  if (f) {
    for (let i = 0; i < 12; i++) {
      const u = cl((p - rr(e.seed, i) * 0.25) / 0.6);
      if (u <= 0 || u >= 1) continue;
      const a = rr(e.seed, i + 7) * TAU + u * 4;
      const d = (1 - u) * 28;
      GL(g, x + Math.cos(a) * d, y - 16 + Math.sin(a) * d * TILT + (1 - u) * 10, 2.6 * Math.sin(u * PI), '#ff2a48', Math.sin(u * PI) * 0.92, true);
    }
    if (p > 0.35) {
      const u = (p - 0.35) / 0.65;
      FLASH(g, x, y - 18, 28 * (1 - u), '#ff2a48', (1 - u) * 0.9);
      env.post.light(x, y - 18, 38, '#ff1838', 0.46 * (1 - u));
    }
  }
};

/* Вихрь топоров — 3-rotation stacked 3D cyclone ribbons + 2 spinning battle axes! */
VK.spin = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 46;
  const open = eo3(cl(p / 0.2));
  const fade = 1 - cl((p - 0.72) / 0.28);
  const a = open * fade;
  const spin = p * 21;
  if (!f) {
    GL(g, x, y - 10, R * 0.95 * a, '#ff5a18', 0.28 * a, true);
    RING(g, x, y, R * open, R * open * TILT, '#ff8a38', 1.8, 0.65 * a, spin, spin + PI * 1.4, true);
  }
  for (let k = 0; k < 3; k++) {
    const rad = R * (0.74 + k * 0.13) * open;
    const oz = 10 + k * 8.5;
    const tiltX = (k - 1) * 0.16;
    const col = k === 1 ? '#ff7020' : '#ff9a40';
    ARC3D(g, f, x, y, oz, rad, tiltX, 0.1 * Math.sin(spin + k), spin + k * 2.1, PI * 1.15, col, (6.2 - k * 1.1) * a, a * 0.95, { core: '#fff4d0', darkA: 0.45 });
  }
  // 2 real spinning double-headed battle axes riding the cyclone perimeter
  for (let i = 0; i < 2; i++) {
    const ang = spin + i * PI;
    const z = Math.sin(ang);
    if ((z >= 0) !== f) continue;
    const rad = R * 0.88 * open;
    const [sx, sy] = proj3(Math.cos(ang) * rad, z * rad, 18, x, y);
    drawAxe2D(g, sx, sy, ang + PI / 2, (0.95 + z * 0.18) * open, '#ffb048', a);
  }
  if (f) {
    once(e, 's', () => env.shake(2.2, 0.35));
    for (let i = 0; i < 14; i++) {
      const ang = rr(e.seed, i) * TAU + spin * 0.9;
      const d = R * (0.45 + rr(e.seed, i + 4) * 0.55) * open;
      GL(g, x + Math.cos(ang) * d, y - 10 + Math.sin(ang) * d * TILT + Math.sin(i * 3) * 8, 2.2, i % 2 ? '#ffd478' : '#ff6a20', a * 0.82, true);
    }
    SMOKE(g, x, y - 2, R * 0.65 * open, '#6a4e38', 0.18 * a, spin * 0.4);
    env.post.light(x, y - 14, R * 1.05 * a, '#ff6a20', 0.38 * a);
  }
};

/* Берсерк (ULT) — molten scarlet pillar eruption + vignette + anamorphic flare */
VK.berserk = (g, e, f, p, env) => {
  const x = e.x, y = e.y;
  const envA = Math.sin(cl(p * 1.08) * PI);
  once(e, 'u', () => {
    env.shake(4.2, 0.38, 0, -0.6);
    env.decal('cracks', x, y, 38, 4.0, 0.85, { hot: '#ff2810', n: 9 });
    env.post.vignette('#c81018', 0.24);
    env.post.flare(x, y - 20, 56, '#ff4818', 0.95, 2.6);
  });
  if (!f) {
    SIGIL(g, x, y, 42 * eo3(cl(p / 0.3)), -p * 3.2, 'war', '#ff2410', '#ffd450', envA * 0.95, 0.55);
    for (let k = 0; k < 3; k++) {
      const q = cl((p - k * 0.09) / 0.55);
      if (q > 0 && q < 1) SHOCK(g, x, y, 8 + eo3(q) * 52, k === 0 ? '#ffd450' : '#ff2810', (1 - q) * 0.95, 4 - k);
    }
    PILLAR(g, false, x, y, 96 * eo3(cl(p / 0.25)), 18, '#ff2810', envA * 0.95, e.t, 26, '#ffe078');
  }
  HELIX3D(g, f, x, y, 84, 24, 10, 2.0, p * 11, '#ff3410', 3.4 * envA, envA, { core: '#fff0a0', darkA: 0.45 });
  HELIX3D(g, f, x, y, 76, 18, 22, 1.6, p * 11 + PI, '#ff9a20', 2.2 * envA, envA * 0.88, { core: '#ffffff', darkA: 0.3 });
  PILLAR(g, true, x, y, 96 * eo3(cl(p / 0.25)), 18, '#ff2810', f ? envA * 0.9 : 0, e.t, 26, '#ffe078');
  if (f) {
    FLASH(g, x, y - 20, 40 * (1 - cl(p / 0.7)), '#ff4818', (1 - cl(p / 0.7)), true, p * 2);
    env.post.light(x, y - 22, 62 * envA, '#ff2a10', 0.65 * envA);
    BURST(g, e.seed, null, x, y - 14, p, 0.04, 0.82, env.lite ? 16 : 28, '#ff6a18', 72, 45, 2.1, 0.9, '#ffe880');
  }
};

/* ==================== 2. PALADIN (Паладин) ==================== */

/* Удар щитом — real 3D beveled glowing golden kite shield slam! */
VK.shield = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty, d = e.dir;
  const hit = cl(p / 0.28);
  if (!f) {
    if (p > 0.24) {
      const q = (p - 0.24) / 0.76;
      SHOCK(g, x, y, 8 + eo3(q) * 32, '#ffd454', (1 - q) * 0.95, 3.2 * (1 - q * 0.6));
      GL(g, x, y, 28 * (1 - q * 0.4), '#ffba30', 0.4 * (1 - q), true);
    }
    return;
  }
  const sy = y - 16;
  if (p > 0.24) {
    const u = (p - 0.24) / 0.76;
    once(e, 'imp', () => {
      env.shake(2.6, 0.24, d, 0.2);
      env.decal('cracks', x, y, 20, 2.8, 0.6, { hot: '#ffd454', n: 6 });
    });
    FLASH(g, x, sy, 22 * (1 - u * 0.65), '#ffd860', (1 - u) * 0.72, true, u * 1.5);
    env.post.light(x, sy, 34 * (1 - u * 0.4), '#ffd454', 0.48 * (1 - u));
    // Orbiting stun stars above target
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + u * 5.2;
      STAR(g, x + Math.cos(a) * (10 + u * 12), sy - 12 + Math.sin(a) * 5, 3.2 * (1 - u * 0.4), '#fff0a0', 1 - u, a);
    }
    BURST(g, e.seed, null, x, sy, p, 0.24, 0.68, 16, '#ffe070', 48, 55, 1.7, 0.5, '#ffffff');
  }
  if (p < 0.64) {
    const push = hit < 1 ? (1 - eo3(hit)) * 22 * -d : (p - 0.28) * 10 * -d;
    const al = p < 0.24 ? cl(p / 0.08) : 1 - cl((p - 0.36) / 0.28);
    const sc = hit < 1 ? 0.72 + hit * 0.48 : 1.2 - (p - 0.28) * 0.22;
    const shx = x + push;
    GL(g, shx, sy, 18 * sc, '#ffd454', al * 0.42, true);
    drawMesh3D(g, MESH.SHIELD, shx, y, 17, {
      sx: 13.5 * sc, sy: 12 * sc, sz: 15 * sc,
      rx: -0.14, ry: d * -0.28, rz: 0,
      col: '#ffd860', dark: '#522c04', rim: '#ffffff',
      alpha: al * 0.98, cull: false, wire: '#fff8d4', wireW: 0.75, wireA: 0.85, emissive: 0.4,
    });
    // Radiant golden cross emblem stamped across the shield face
    SEG(g, shx, sy - 9 * sc, shx, sy + 9 * sc, '#ffffff', 1.8 * sc, al * 0.92, true);
    SEG(g, shx - 5.5 * sc, sy - 2 * sc, shx + 5.5 * sc, sy - 2 * sc, '#ffffff', 1.8 * sc, al * 0.92, true);
  }
};

/* Святой барьер (Paladin) vs Барьер веры (Priest) — 3D geodesic dome weave */
VK.dome = (g, e, f, p, env) => {
  const x = e.x, y = e.y, isPala = e.cls === 'pala';
  const col = isPala ? '#ffcf54' : '#7ae8ff';
  const wire = isPala ? '#fff4c0' : '#e4fbff';
  const dark = isPala ? '#4a2a04' : '#0a3048';
  const open = eo3(cl(p / 0.42));
  const envA = Math.sin(cl(p * 1.05) * PI);
  if (!f) {
    SIGIL(g, x, y, 30 * open, p * 2.2, 'holy', col, '#ffffff', envA * 0.92, 0.35);
    SHOCK(g, x, y, 8 + eo3(cl(p / 0.55)) * 32, col, (1 - cl(p / 0.55)) * 0.9, 2.8);
  }
  const r = 10 + open * 16;
  drawMesh3D(g, MESH.DOME, x, y, 0, {
    sx: r, sy: r, sz: r * 1.54,
    rz: p * 2.8, front: f, col, dark, rim: '#ffffff',
    alpha: envA * 0.86, translucent: true, wire, wireW: 0.5, wireA: 0.48,
    scanZ: p * 1.4 - 0.1, scanCol: '#ffffff',
  });
  RING3D(g, f, x, y, open * 38, r * (1.15 - open * 0.2), 0, 0, p * 4, col, '#ffffff', 1.8 * envA, envA, 0, TAU, 30);
  if (f) {
    FLASH(g, x, y - 16, 22 * (1 - cl(p / 0.5)), col, 1 - cl(p / 0.5));
    env.post.light(x, y - 16, 38 * envA, col, 0.44 * envA);
  }
};

/* Возложение рук — warm solar cathedral shaft & descending halo wreath */
VK.hand = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.06) * PI);
  if (!f) {
    SIGIL(g, x, y, 26 * eo3(cl(p / 0.35)), p * 1.4, 'holy', '#ffd866', '#ffffff', envA * 0.88, 0.28);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.55)) * 28, '#ffe27a', (1 - cl(p / 0.55)) * 0.85, 2.2);
    PILLAR(g, false, x, y, 92, 13, '#ffe078', envA * 0.9, e.t, 17, '#ffffff');
  }
  RING3D(g, f, x, y, 54 * (1 - eo3(p)), 15, 0.08, 0, p * 2.5, '#ffe078', '#ffffff', 1.5, envA * 0.88, 0, TAU, 28, 8);
  PILLAR(g, true, x, y, 92, 13, '#ffe078', f ? envA * 0.8 : 0, e.t, 17, '#ffffff');
  if (f) {
    for (let i = 0; i < 10; i++) {
      const u = cl((p - rr(e.seed, i) * 0.28) / 0.65);
      if (u <= 0 || u >= 1) continue;
      const a = rr(e.seed, i + 7) * TAU + u * 2;
      CROSS(g, x + Math.cos(a) * 14, y - 4 - u * 46, 2.5 * Math.sin(u * PI), '#ffe88a', Math.sin(u * PI));
    }
    env.post.light(x, y - 24, 42 * envA, '#ffe078', 0.44 * envA);
  }
};

/* Освящение (bespoke totem cast!) — radiant golden ground slam */
VK.sun = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty, R = e.r || 44, u = eo3(cl(p / 0.45)), envA = 1 - cl((p - 0.55) / 0.45);
  if (!f) {
    SHOCK(g, x, y, 6 + u * R * 1.1, '#ffd454', (1 - cl(p / 0.6)) * 0.95, 3.4);
    SIGIL(g, x, y, R * u, p * 1.5, 'holy', '#ffd454', '#ffffff', envA * 0.85, 0.3);
    PILLAR(g, false, x, y, 76, 16 * (1 - p * 0.4), '#ffd454', envA * 0.85, e.t, 22);
  } else {
    once(e, 's', () => env.shake(1.8, 0.18));
    FLASH(g, x, y - 6, 30 * (1 - cl(p / 0.5)), '#ffe078', 1 - cl(p / 0.5));
    env.post.light(x, y - 10, R * 1.1 * envA, '#ffd454', 0.45 * envA);
    BURST(g, e.seed, null, x, y - 4, p, 0.05, 0.72, 16, '#ffe27a', 46, 30, 1.8, 0.75, '#ffffff');
  }
};

/* Неуязвимость — majestic unfolding 3D seraphic wings & double cathedral sigil */
VK.wings = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.05) * PI), open = eo3(cl(p / 0.38));
  if (!f) {
    SIGIL(g, x, y, 40 * open, p * 1.6, 'holy', '#ffd454', '#ffffff', envA * 0.95, 0.38);
    SIGIL(g, x, y, 26 * open, -p * 2.4, 'holy', '#fff0b0', '#ffffff', envA * 0.82, 0);
    SHOCK(g, x, y, 8 + eo3(cl(p / 0.52)) * 46, '#ffe078', (1 - cl(p / 0.52)) * 0.95, 3.2);
    PILLAR(g, false, x, y, 108, 16, '#ffd860', envA * 0.92, e.t, 24);
    WINGS3D(g, x, y - 24, 0.5 + open * 1.25, '#ffd454', '#fffbe0', envA * 0.98, e.t, Math.sin(p * PI * 1.5));
  }
  RING3D(g, f, x, y, 48, 14 * open, 0.14, 0, p * 3.2, '#ffd454', '#ffffff', 2.0, envA * 0.95, 0, TAU, 32, 12);
  if (f) {
    once(e, 's', () => { env.shake(2.2, 0.24); env.post.flare(x, y - 24, 48, '#ffd454', 0.82, 2.4); });
    for (let i = 0; i < 12; i++) {
      const u = cl((p - 0.1 - rr(e.seed, i) * 0.25) / 0.72);
      if (u <= 0 || u >= 1) continue;
      const a = rr(e.seed, i + 9) * TAU;
      PETAL(g, x + Math.cos(a) * (12 + u * 34), y - 24 - u * 20 + Math.sin(u * 8 + i) * 4, 2.8, a + u * 4, '#fff4c4', Math.sin(u * PI), true);
    }
    env.post.light(x, y - 24, 56 * envA, '#ffd454', 0.55 * envA);
  }
};

/* Гнев небес (ULT) — triple 3D overhead astrolabe + blazing sequential sky-pillars! */
VK.smite = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 60;
  const tg = e.list && e.list.length ? e.list.slice(0, 6) : [{ x: x + e.dir * 26, y }, { x: x - e.dir * 24, y: y - 10 }, { x, y: y + 18 }];
  const envA = Math.sin(cl(p * 1.05) * PI);
  once(e, 'u', () => {
    env.shake(3.8, 0.36, 0, 1);
    env.post.vignette('#ffe070', 0.14);
    env.post.flash('#fff8dc', 0.09);
    env.post.flare(x, y - 18, 42, '#ffd860', 0.68, 2.3);
  });
  if (!f) {
    SIGIL(g, x, y, R * eo3(cl(p / 0.28)), p * 1.4, 'holy', '#ffd454', '#ffffff', envA * 0.9, 0.38);
    SHOCK(g, x, y, R * 1.08 * eo3(cl(p / 0.45)), '#ffe078', (1 - cl(p / 0.45)) * 0.95, 3.6);
    env.post.light(x, y - 14, R * 1.15 * envA, '#ffd454', 0.42 * envA);
  }
  // Overhead rotating 3D celestial astrolabe rings visible in-frame above the battlefield
  const ar = R * 0.56 * eo3(cl(p / 0.22));
  RING3D(g, f, x, y, 52, ar, 0.22, 0.1, p * 3.5, '#ffd454', '#ffffff', 1.5, envA * 0.9, 0, TAU, 34, 12);
  RING3D(g, f, x, y, 60, ar * 0.72, -0.26, 0.14, -p * 4.8, '#fff0b0', '#ffffff', 1.15, envA * 0.82, 0, TAU, 28, 8);

  const fl = Math.floor(e.t * 28);
  tg.forEach((w, i) => {
    const s = 0.04 + i * 0.085;
    const u = cl((p - s) / 0.56);
    if (u <= 0) return;
    const beamA = 1 - cl((u - 0.12) / 0.48);
    if (beamA > 0) {
      once(e, 'h' + i, () => {
        env.decal('holy', w.x, w.y, 24, 3.2, 0.75);
        env.shake(2.2, 0.16, 0, 1);
      });
      PILLAR(g, f, w.x, w.y, 138, 12 * (0.4 + 0.6 * beamA), '#ffd860', beamA * 0.96, e.t + i, 15, '#ffffff');
      if (f) {
        ZAP(g, w.x + (rr(fl, i) - 0.5) * 14, w.y - 135, w.x, w.y - 4, '#ffe880', 2.4, e.seed + fl + i * 7, 10, beamA, 2);
        FLASH(g, w.x, w.y - 6, 34 * beamA, '#fff0a0', beamA, true, i);
        env.post.light(w.x, w.y - 10, 44 * beamA, '#ffd860', 0.62 * beamA);
      }
    }
    if (!f && u < 1) SHOCK(g, w.x, w.y, 8 + eo3(u) * 32, '#ffd860', (1 - u) * 0.92, 2.8 * (1 - u * 0.5));
    if (f) BURST(g, e.seed + i * 31, null, w.x, w.y - 4, p, s + 0.04, 0.62, 12, '#ffe88a', 42, 48, 1.7, 0.7, '#ffffff');
  });
};

/* ==================== 3. DANCER (Танцор клинков) ==================== */

/* Двойной разрез — razor-fast twin opposing cyan-mint X-slashes */
VK.cross2 = (g, e, f, p, env) => {
  if (!f) return;
  const x = e.tx, y = e.ty - 14;
  SLASH(g, x, y, 32, 18, -0.58, -2.55, 0.45, eo3(cl(p / 0.24)), ei(cl((p - 0.18) / 0.48)), '#58f0e8', 8.2, 1 - cl((p - 0.52) / 0.48), { core: '#ffffff', darkA: 0.48 });
  SLASH(g, x, y, 32, 18, 0.58, -0.45, -2.65, eo3(cl((p - 0.14) / 0.24)), ei(cl((p - 0.34) / 0.48)), '#a8fff6', 8.2, 1 - cl((p - 0.68) / 0.32), { core: '#ffffff', darkA: 0.48 });
  if (p > 0.14) {
    const u = (p - 0.14) / 0.86;
    FLASH(g, x, y, 24 * (1 - u * 0.65), '#7af8f0', (1 - u) * 0.92, true, 0.6 + u);
    env.post.light(x, y, 30 * (1 - u * 0.4), '#6cf4ec', 0.42 * (1 - u));
    BURST(g, e.seed, null, x, y, p, 0.14, 0.62, 16, '#8ff8f0', 48, 25, 1.5, 0.3, '#ffffff');
  }
};

/* Танец ветра — 3 interlocking 3D silk-wind ribbons */
VK.wind = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.06) * PI);
  if (!f) {
    SIGIL(g, x, y, 32 * eo3(cl(p / 0.32)), p * 3.8, 'steel', '#6cf4e4', '#ffffff', envA * 0.88, 0.25);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.55)) * 38, '#8ff8ec', (1 - cl(p / 0.55)) * 0.85, 2.2);
  }
  for (let i = 0; i < 3; i++) {
    HELIX3D(g, f, x, y, 52 * eo3(cl(p / 0.38)), 22 - p * 8, 8, 1.8, p * 12 + (i * TAU) / 3, i % 2 ? '#ffffff' : '#6cf4e4', 2.4 * envA, envA * 0.92, { darkA: 0.2 });
  }
  if (f) {
    for (let i = 0; i < 10; i++) {
      const a = rr(e.seed, i) * TAU + p * 8;
      const d = 10 + p * 28;
      PETAL(g, x + Math.cos(a) * d, y - 8 - p * 26 + Math.sin(a) * d * TILT, 2.3, a, '#d8fff8', envA * 0.85, true);
    }
    env.post.light(x, y - 16, 36 * envA, '#6cf4e4', 0.38 * envA);
  }
};

/* Веер клинков (FIXED 360° AoE direction!) — 8 spinning forged 3D throwing blades */
VK.fan = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 48;
  const out = eo3(cl(p / 0.44)), fade = 1 - cl((p - 0.6) / 0.4);
  if (!f) {
    SHOCK(g, x, y, R * out * 1.05, '#7af5e8', fade * 0.88, 2.6);
    GL(g, x, y - 10, R * 0.8 * fade, '#58e8dc', 0.22 * fade, true);
  }
  const N = 8;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + p * 0.55;
    const z = Math.sin(a);
    if ((z >= 0) !== f) continue;
    const d = R * (0.2 + out * 0.88);
    // Tapered silk wind-trail behind blade
    const trail = [];
    for (let j = 0; j <= 8; j++) {
      const k = j / 8;
      const td = d * (0.35 + k * 0.65);
      const ta = a - (1 - k) * 0.32;
      trail.push([x + Math.cos(ta) * td, y - 16 + Math.sin(ta) * td * TILT, 2.8 * k * fade]);
    }
    RIBBON(g, trail, '#6cf4e8', fade * 0.78, { darkA: 0.22, core: '#ffffff' });
    const bx = x + Math.cos(a) * d, by = y - 16 + z * d * TILT;
    drawSword2D(g, bx, by, Math.atan2(z * TILT, Math.cos(a)) + p * 14, 0.78 + z * 0.14, '#aef8ff', '#ffe078', fade);
  }
  if (f) {
    FLASH(g, x, y - 16, 20 * (1 - cl(p / 0.45)), '#a8fff6', 1 - cl(p / 0.45));
    env.post.light(x, y - 14, R * 0.9 * fade, '#6cf4e8', 0.34 * fade);
  }
};

/* Танец жизни — blossoming rose-gold & spring-mint cadence */
VK.heart = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.06) * PI);
  if (!f) {
    SIGIL(g, x, y, 28 * eo3(cl(p / 0.35)), p * 1.6, 'steel', '#ff88b0', '#7dff9a', envA * 0.85, 0.22);
    GL(g, x, y - 14, 30 * envA, '#ff7aa8', 0.28 * envA, true);
  }
  HELIX3D(g, f, x, y, 50, 18, 9, 1.5, p * 6.5, '#ff80ae', 2.0 * envA, envA * 0.9, { core: '#fff0f6', darkA: 0.15 });
  HELIX3D(g, f, x, y, 48, 18, 9, 1.5, p * 6.5 + PI, '#6cff9a', 1.8 * envA, envA * 0.85, { core: '#ffffff', darkA: 0.12 });
  if (f) {
    for (let i = 0; i < 14; i++) {
      const u = cl((p - rr(e.seed, i) * 0.3) / 0.65);
      if (u <= 0 || u >= 1) continue;
      const a = rr(e.seed, i + 8) * TAU + u * 2.5;
      const rad = 10 + rr(e.seed, i + 16) * 14;
      const px = x + Math.cos(a) * rad, py = y - 6 - u * 44;
      if (i % 3 === 0) CROSS(g, px, py, 2.3 * Math.sin(u * PI), '#7dff9a', Math.sin(u * PI));
      else PETAL(g, px, py, 2.6, a + u * 5, '#ffa0c4', Math.sin(u * PI) * 0.92, true);
    }
    env.post.light(x, y - 18, 36 * envA, '#ff88b0', 0.38 * envA);
  }
};

/* Симфония стали — grand harmonic wave + 4 orbiting 3D spectral swords + notes */
VK.note = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 90;
  const envA = Math.sin(cl(p * 1.05) * PI);
  if (!f) {
    SIGIL(g, x, y, R * 0.88 * eo3(cl(p / 0.42)), p * 1.1, 'steel', '#ffd460', '#9ef6ff', envA * 0.78, 0.22);
    for (let k = 0; k < 4; k++) {
      const q = cl((p - k * 0.12) / 0.58);
      if (q > 0 && q < 1) SHOCK(g, x, y, eo3(q) * R, k % 2 ? '#ffd460' : '#9ef6ff', (1 - q) * 0.85, 2.4 - k * 0.4);
    }
  }
  // 4 orbiting shimmering spectral blades chiming around the circle
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + p * 7.5;
    const z = Math.sin(a);
    if ((z >= 0) !== f) continue;
    const d = R * 0.58 * eo3(cl(p / 0.38));
    drawSword2D(g, x + Math.cos(a) * d, y - 16 + z * d * TILT, a + PI / 2, 0.95 + z * 0.15, '#c8f8ff', '#ffd460', envA * 0.9);
  }
  if (f) {
    for (let i = 0; i < 20; i++) {
      const u = cl((p - rr(e.seed, i) * 0.38) / 0.55);
      if (u <= 0 || u >= 1) continue;
      const a = rr(e.seed, i + 20) * TAU, d = R * 0.82 * Math.sqrt(rr(e.seed, i + 40));
      const px = x + Math.cos(a) * d + Math.sin(u * 8 + i) * 3, py = y + Math.sin(a) * d * TILT - 6 - u * 36;
      const al = Math.sin(u * PI);
      g.save();
      g.globalAlpha = al;
      const clr = i % 2 ? '#ffd460' : '#b8f8ff';
      g.strokeStyle = '#1e1404';
      g.lineWidth = 1.6;
      g.fillStyle = clr;
      g.beginPath(); g.ellipse(px, py, 2.4, 1.7, -0.35, 0, TAU); g.stroke(); g.fill();
      g.fillStyle = '#1e1404';
      g.fillRect(px + 1.3, py - 7.4, 1.55, 7.6);
      g.fillStyle = clr;
      g.fillRect(px + 1.6, py - 7, 0.95, 7);
      if (i % 3 === 0) {
        g.fillStyle = '#1e1404'; g.fillRect(px + 1.3, py - 7.4, 4.8, 2.2);
        g.fillStyle = clr; g.fillRect(px + 1.6, py - 7, 4.2, 1.6);
      }
      g.restore();
    }
    FLASH(g, x, y - 16, 26 * (1 - cl(p / 0.45)), '#ffd460', 1 - cl(p / 0.45));
    env.post.light(x, y - 12, R * 0.75 * envA, '#ffd460', 0.36 * envA);
  }
};

/* Тысяча лезвий (ULT) — 12 real 3D hovering swords spin & launch radially! */
VK.blades = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 56;
  const gather = eo3(cl(p / 0.25));
  const launch = ei(cl((p - 0.52) / 0.32));
  const fade = 1 - cl((p - 0.8) / 0.2);
  if (!f) {
    SIGIL(g, x, y, R * 0.96 * gather, -p * 4.5, 'steel', '#6cf4ff', '#ffffff', (1 - cl((p - 0.65) / 0.35)) * 0.92, 0.35);
    if (p > 0.5) {
      const q = (p - 0.5) / 0.5;
      SHOCK(g, x, y, 12 + eo3(q) * R * 1.25, '#9ef8ff', (1 - q) * 0.95, 3.8);
    }
  }
  // Swirling cyclone ribbon storm during gather/spin
  const spinA = gather * (1 - launch * 0.85) * fade;
  ARC3D(g, f, x, y, 14, 18 + gather * 14, 0.22, -0.1, p * 18, PI * 1.35, '#58e8ff', 4.5 * spinA, spinA * 0.9, { core: '#ffffff' });
  ARC3D(g, f, x, y, 22, 16 + gather * 12, -0.2, 0.14, -p * 16 + 2, PI * 1.2, '#ffe078', 3.0 * spinA, spinA * 0.78, { core: '#ffffff' });

  const N = 12;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + p * (launch > 0 ? 10 : 12.5);
    const z = Math.sin(a);
    if ((z >= 0) !== f) continue;
    const d = lerp(10 + gather * 18, R * 1.18, launch);
    const oz = 16 + Math.sin(i * 1.9 + p * 8) * 5 * (1 - launch);
    const [sx, sy] = proj3(Math.cos(a) * d, z * d, oz, x, y);
    // Point tangent while spinning, snap outward radially when launching!
    const tanAng = Math.atan2(Math.cos(a) * TILT, -Math.sin(a));
    const outAng = Math.atan2(z * TILT, Math.cos(a));
    const diff = Math.atan2(Math.sin(outAng - tanAng), Math.cos(outAng - tanAng));
    const ang = tanAng + diff * cl(launch * 2.5);
    if (launch > 0) {
      const td = Math.max(8, d - 20);
      const [tx, ty] = proj3(Math.cos(a) * td, z * td, oz, x, y);
      SEG(g, tx, ty, sx, sy, '#9ef8ff', 2.4 * fade, 0.85 * fade, true);
      SEG(g, tx, ty, sx, sy, '#ffffff', 0.9 * fade, fade, true);
    }
    drawSword2D(g, sx, sy, ang, (0.88 + z * 0.18) * gather, '#b8faff', '#ffd866', fade);
  }
  if (f && p > 0.5) {
    once(e, 'u', () => {
      env.shake(3.4, 0.28);
      env.post.flare(x, y - 16, 36, '#7af5ff', 0.62, 2.0);
      env.post.chroma(x, y - 16, 10, R * 1.15, '#7af5ff', 0.72);
    });
    const u = (p - 0.5) / 0.5;
    FLASH(g, x, y - 16, 20 * (1 - u), '#b8faff', (1 - u) * 0.65, true, u * 2);
    env.post.light(x, y - 16, R * 1.1 * (1 - u * 0.4), '#6cf4ff', 0.46 * (1 - u));
    BURST(g, e.seed, null, x, y - 16, p, 0.5, 0.48, env.lite ? 14 : 24, '#9ef8ff', R * 1.6, 20, 1.8, 0.2, '#ffffff');
  }
};

/* ==================== 4. ROGUE (Разбойник) ==================== */

/* Удар в спину — lethal crimson-magenta twin X-fang ambush slash */
VK.dagger = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty - 14;
  if (!f) {
    SMOKE(g, x, y + 6, 18 * (1 - p * 0.4), '#200428', 0.52 * (1 - p), p * 2);
    return;
  }
  SLASH(g, x, y, 28, 12, -0.75, -2.5, 0.5, eo3(cl(p / 0.22)), ei(cl((p - 0.16) / 0.44)), '#ff2454', 7.2, 1 - cl((p - 0.52) / 0.48), { core: '#ffffff', dark: '#1c020c', darkA: 0.62 });
  SLASH(g, x, y, 28, 12, 0.72, -0.5, -2.55, eo3(cl((p - 0.12) / 0.22)), ei(cl((p - 0.28) / 0.44)), '#ff4878', 6.8, 1 - cl((p - 0.64) / 0.36), { core: '#ffffff', dark: '#1c020c', darkA: 0.58 });
  if (p > 0.12) {
    const u = (p - 0.12) / 0.88;
    once(e, 'imp', () => { env.shake(1.8, 0.14); env.decal('blood', x, e.ty, 14, 2.2, 0.55); });
    FLASH(g, x, y, 24 * (1 - u * 0.65), '#ff2858', 1 - u, true, 0.75);
    env.post.light(x, y, 30 * (1 - u * 0.4), '#ff2454', 0.45 * (1 - u));
    BURST(g, e.seed, null, x, y, p, 0.12, 0.62, 16, '#ff3868', 46, 65, 1.6, 0.35, '#ffd0dc');
  }
};

/* Отравленные клинки — toxic emerald slash + billowing mist + bubbling decal */
VK.poison = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty - 14;
  if (!f) {
    once(e, 'd', () => env.decal('venom', x, e.ty, 22, 4.5, 0.88));
    for (let i = 0; i < 8; i++) {
      const u = cl((p - 0.08 - i * 0.04) / 0.72);
      if (u <= 0 || u >= 1) continue;
      const a = rr(e.seed, i) * TAU;
      SMOKE(g, x + Math.cos(a) * u * 22, e.ty - 4 - u * 20, 6 + u * 9, '#1c6e18', 0.42 * (1 - u), i + u * 2);
    }
    return;
  }
  SLASH(g, x, y, 28, 16, 0.32 * e.dir, -2.55, 0.35, eo3(cl(p / 0.28)), ei(cl((p - 0.22) / 0.48)), '#48ff2a', 7.5, 1 - cl((p - 0.56) / 0.44), { core: '#e4ffc8', dark: '#082604', darkA: 0.55 });
  for (let i = 0; i < 8; i++) {
    const u = cl((p - 0.2 - i * 0.045) / 0.62);
    if (u <= 0 || u >= 1) continue;
    GL(g, x + (rr(e.seed, i) - 0.5) * 24, y - 4 + u * u * 30, 2.5 * (1 - u * 0.4), '#80ff50', 1 - u, true);
  }
  if (p > 0.18) {
    env.post.light(x, y, 28 * (1 - p), '#48ff2a', 0.38 * (1 - p));
    BURST(g, e.seed, null, x, y, p, 0.18, 0.68, 14, '#60ff38', 38, 65, 1.6, 0.3, '#d8ffb8');
  }
};

/* Шаг тени — phantom after-images + dimensional violet rift ribbon */
VK.shadow = (g, e, f, p, env) => {
  const x0 = e.x0, y0 = e.y0 - 16, x1 = e.x, y1 = e.y - 16;
  const fade = 1 - cl((p - 0.45) / 0.55);
  if (!f) {
    once(e, 'd', () => {
      env.decal('void', e.x0, e.y0, 18, 2.4, 0.72);
      env.decal('void', e.x, e.y, 18, 2.4, 0.72);
    });
    SIGIL(g, e.x0, e.y0, 22 * (1 - p * 0.3), p * 5, 'void', '#9a58ff', '#e4c8ff', (1 - p) * 0.85, 0.45);
    SHOCK(g, e.x, e.y, 6 + eo3(cl(p / 0.5)) * 28, '#b478ff', (1 - cl(p / 0.5)) * 0.9, 2.4);
    // 3 fading hooded phantom silhouette after-images along dash path
    for (let i = 0; i < 3; i++) {
      const u = (i + 1) / 4;
      const px = lerp(x0, x1, u), py = lerp(y0, y1, u);
      const al = fade * (0.28 + i * 0.14);
      SMOKE(g, px, py + 2, 12, '#2a0c58', al * 0.9, i);
      g.save();
      g.globalAlpha = al;
      g.fillStyle = '#4a1890';
      g.beginPath(); g.ellipse(px, py + 2, 4.8, 10.5, 0, 0, TAU); g.fill();
      g.beginPath(); g.arc(px, py - 9, 4.0, 0, TAU); g.fill();
      g.restore();
    }
    return;
  }
  const rift = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const perp = (rr(e.seed, i) - 0.5) * 4 * Math.sin(u * PI);
    rift.push([lerp(x0, x1, u), lerp(y0, y1, u) + perp, 3.6 * Math.sin(u * PI) * fade]);
  }
  RIBBON(g, rift, '#a868ff', fade * 0.95, { dark: '#180430', darkA: 0.65, core: '#ffffff' });
  if (p > 0.28) {
    const u = (p - 0.28) / 0.72;
    FLASH(g, x1, y1, 24 * (1 - u), '#b880ff', 1 - u);
    env.post.light(x1, y1, 34 * (1 - u * 0.4), '#9a58ff', 0.48 * (1 - u));
    BURST(g, e.seed, null, x1, y1, p, 0.28, 0.62, 16, '#c898ff', 42, 35, 1.6, 0.3, '#ffffff');
  }
};

/* Невидимость — inward violet smoke veil + blinking amethyst slit-eye sigil */
VK.eye = (g, e, f, p, env) => {
  const x = e.x, y = e.y - 18, envA = Math.sin(cl(p * 1.08) * PI);
  if (!f) {
    SIGIL(g, x, e.y, 26 * (1 - p * 0.35), -p * 3.5, 'void', '#8a48e8', '#e0c4ff', envA * 0.8, 0.4);
    for (let i = 0; i < 12; i++) {
      const u = cl((p - rr(e.seed, i) * 0.2) / 0.72);
      if (u <= 0 || u >= 1) continue;
      const a = rr(e.seed, i + 9) * TAU + u * 3;
      const d = (1 - u * 0.65) * 20;
      SMOKE(g, x + Math.cos(a) * d, y + Math.sin(a) * d * TILT - u * 12, 8 + u * 8, '#280a4e', 0.52 * (1 - u), i + u * 2);
    }
    return;
  }
  // Glowing vertical slit-eye opening then snapping shut overhead
  const openH = Math.sin(cl(p / 0.8) * PI);
  if (openH > 0.04) {
    const ey = y - 18;
    g.save();
    g.translate(x, ey);
    // Dark indigo contrast backing + deep amethyst iris + razor black slit pupil
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = cl(openH * 0.92);
    g.fillStyle = '#180430';
    g.strokeStyle = '#100220';
    g.lineWidth = 2.8;
    g.beginPath();
    g.moveTo(-13, 0);
    g.quadraticCurveTo(0, -8.5 * openH, 13, 0);
    g.quadraticCurveTo(0, 8.5 * openH, -13, 0);
    g.stroke();
    g.fill();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = '#d4a8ff';
    g.lineWidth = 1.4;
    g.globalAlpha = cl(openH);
    g.stroke();
    g.fillStyle = '#a860ff';
    g.beginPath();
    g.ellipse(0, 0, 4.6, 5.2 * openH, 0, 0, TAU);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#0c0018';
    g.beginPath();
    g.ellipse(0, 0, 1.35, 5.0 * openH, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-1.8, -1.6 * openH, 1.0, 0, TAU);
    g.fill();
    g.restore();
    env.post.light(x, ey, 22 * openH, '#9a58ff', 0.42 * openH);
  }
  FLASH(g, x, y, 20 * (1 - cl(p / 0.5)), '#b880ff', (1 - cl(p / 0.5)) * 0.75);
};

/* Казнь — grim vertical blood-scythe slash + sculpted crimson horned reaper skull! */
VK.skull = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty - 14;
  if (!f) {
    once(e, 'imp', () => {
      env.shake(3.4, 0.28, 0, 1);
      env.decal('blood', x, e.ty, 26, 3.6, 0.82);
      env.post.vignette('#880418', 0.18);
      env.post.flare(x, y, 44, '#ff1838', 0.88, 2.2);
    });
    SIGIL(g, x, e.ty, 28 * eo3(cl(p / 0.3)), p * 2, 'void', '#ff1c3c', '#ff98a8', (1 - p) * 0.82, 0.52);
    SHOCK(g, x, e.ty, 6 + eo3(cl(p / 0.52)) * 34, '#ff2044', (1 - cl(p / 0.52)) * 0.92, 3.0);
    return;
  }
  // Dramatic sweeping vertical reaper scythe crescent
  SLASH(g, x, y - 4, 22, 38, 0.18, -2.35, 0.75, eo3(cl(p / 0.24)), ei(cl((p - 0.18) / 0.45)), '#ff1838', 11, 1 - cl((p - 0.52) / 0.48), { core: '#ffe8ec', dark: '#180208', darkA: 0.68 });
  // Sculpted spectral horned skull rising ominously
  const u = cl((p - 0.1) / 0.82);
  if (u > 0 && u < 1) {
    const sc = 0.75 + eo3(cl(u / 0.3)) * 0.62;
    const al = Math.sin(u * PI) * 1.05;
    SKULL3D(g, x, y - 12 - eo(u) * 26, sc, '#ff1838', cl(al));
    env.post.light(x, y - 18 - eo(u) * 22, 38 * al, '#ff1838', 0.52 * cl(al));
  }
  if (p > 0.14) BURST(g, e.seed, null, x, y, p, 0.14, 0.72, 22, '#ff2848', 54, 72, 1.9, 0.45, '#ffd0d8');
};

/* Тысяча порезов (ULT) — 6-angle omnislash phantom flurry + delayed shatter! */
VK.slashes = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty - 14;
  if (!f) {
    SIGIL(g, x, e.ty, 36 * eo3(cl(p / 0.22)), -p * 5, 'void', '#ff1840', '#c870ff', (1 - cl((p - 0.72) / 0.28)) * 0.88, 0.58);
    if (p > 0.68) {
      const q = (p - 0.68) / 0.32;
      SHOCK(g, x, e.ty, 10 + eo3(q) * 44, '#ff2850', (1 - q) * 0.95, 3.6);
    }
    return;
  }
  const angles = [-0.65, 0.78, -0.05, 1.25, -1.18, 0.35];
  for (let i = 0; i < 6; i++) {
    const s = i * 0.095;
    const h = eo3(cl((p - s) / 0.16));
    const tl = ei(cl((p - s - 0.12) / 0.32));
    if (h <= 0 || tl >= 1) continue;
    const col = i % 2 === 0 ? '#ff1c44' : '#b848ff';
    SLASH(g, x + Math.sin(i * 3.1) * 7, y + Math.cos(i * 2.4) * 5, 38, 12, angles[i], -2.6, 0.55, h, tl, col, 8.5, 1 - tl * 0.6, { core: '#ffffff', dark: '#18020e', darkA: 0.6 });
    // Tiny shadow-step zip streak across slash axis
    if (h < 0.95) {
      const ca = Math.cos(angles[i]), sa = Math.sin(angles[i]);
      SEG(g, x - ca * 42, y - sa * 42, x + ca * 42, y + sa * 42, '#ffffff', 1.1, (1 - h) * 0.9, true);
    }
    once(e, 's' + i, () => env.shake(1.8, 0.1));
  }
  if (p > 0.66) {
    const u = (p - 0.66) / 0.34;
    once(e, 'fin', () => {
      env.shake(3.8, 0.28);
      env.decal('blood', x, e.ty, 30, 3.8, 0.85);
      env.post.vignette('#900830', 0.2);
      env.post.flare(x, y, 58, '#ff2858', 0.95, 2.8);
      env.post.chroma(x, y, 8, 42, '#ff2858', 0.72);
    });
    FLASH(g, x, y, 38 * (1 - u), '#ff2858', 1 - u, true, u * 3);
    env.post.light(x, y, 52 * (1 - u * 0.3), '#ff2048', 0.68 * (1 - u));
  } else {
    env.post.light(x, y, 34, '#d83080', 0.42);
  }
  BURST(g, e.seed, null, x, y, p, 0.1, 0.75, env.lite ? 16 : 26, '#ff3860', 62, 68, 1.8, 0.4, '#e0a8ff');
};

/* ==================== 5. MAGE (Маг) ==================== */

/* Огненный шар — blazing 3D-arcing volcanic comet + fiery detonation & scorch */
VK.fire = (g, e, f, p, env) => {
  const x1 = e.x, y1 = e.y - 18, x2 = e.tx, y2 = e.ty - 12, R = e.r || 28;
  const k = cl(p / 0.34);
  const arcY = (q) => -Math.sin(q * PI) * 14;
  if (!f) {
    if (k < 1) {
      const sx = lerp(x1, x2, k), sy = lerp(e.y, e.ty, k);
      GL(g, sx, sy, 10, '#ff5a10', 0.28, true);
    } else {
      const u = (p - 0.34) / 0.66;
      SHOCK(g, x2, e.ty, eo3(u) * R * 1.25, '#ff7a20', (1 - u) * 0.95, 3.4 * (1 - u * 0.5));
      GL(g, x2, e.ty, R * 1.3 * (1 - u * 0.3), '#ff3c08', 0.48 * (1 - u), true);
    }
    return;
  }
  if (k < 1) {
    const x = lerp(x1, x2, k), y = lerp(y1, y2, k) + arcY(k);
    // Tapered fiery comet tail ribbon
    const trail = [];
    for (let i = 0; i <= 12; i++) {
      const q = Math.max(0, k - (1 - i / 12) * 0.42);
      const t = i / 12;
      trail.push([lerp(x1, x2, q) + Math.sin(e.t * 28 + i) * 1.4 * (1 - t), lerp(y1, y2, q) + arcY(q) + Math.cos(e.t * 24 + i) * 1.2 * (1 - t), 6.5 * t]);
    }
    RIBBON(g, trail, '#ff5a10', 0.92, { core: '#fff0a0', dark: '#240804', darkA: 0.4, outerScale: 1.7 });
    for (let i = 0; i < 6; i++) {
      const q = Math.max(0, k - (i + 1) * 0.055);
      SMOKE(g, lerp(x1, x2, q), lerp(y1, y2, q) + arcY(q), 5 + i * 1.1, '#2c1814', 0.28 * (1 - i / 6), e.t * 4 + i);
    }
    GL(g, x, y, 13, '#ff6a14', 0.95, true);
    GL(g, x, y, 7, '#ffe070', 1, true);
    GL(g, x, y, 3.6, '#ffffff', 1, true);
    env.post.light(x, y, 24, '#ff6a14', 0.52);
  } else {
    const u = (p - 0.34) / 0.66;
    once(e, 'imp', () => {
      env.shake(2.8, 0.24);
      env.decal('scorch', x2, e.ty, R * 1.05, 4.2, 0.85);
      env.post.flare(x2, y2, 42, '#ff7a20', 0.85, 2.0);
    });
    const rad = R * eo3(cl(u / 0.38));
    SMOKE(g, x2, y2 - u * 16, rad * (0.7 + u * 0.55), '#2a1612', 0.48 * (1 - u), u * 2.5);
    GL(g, x2, y2 - u * 6, rad * 1.25, '#ff4808', 0.95 * (1 - u), true);
    GL(g, x2, y2 - u * 6, rad * 0.72, '#ffd860', 0.95 * (1 - u), true);
    FLASH(g, x2, y2, rad * 0.9 * (1 - u), '#fff0a0', 1 - u, true, u * 1.8);
    env.post.light(x2, y2 - 4, R * 1.65 * (1 - u * 0.3), '#ff5a10', 0.72 * (1 - u));
    BURST(g, e.seed, null, x2, y2, p, 0.34, 0.64, env.lite ? 14 : 24, '#ff8a28', R * 1.9, 60, 2.0, 0.65, '#fff4b0');
  }
};

/* Ледяная нова — 16 real 3D faceted translucent ice stalagmites + frost decal! */
VK.snow = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 56;
  const melt = 1 - cl((p - 0.68) / 0.32);
  if (!f) {
    once(e, 'd', () => {
      env.shake(2.4, 0.22);
      env.decal('frost', x, y, R * 1.08, 4.8, 0.9);
      env.post.flare(x, y - 10, 46, '#7ce0ff', 0.78, 2.2);
    });
    SIGIL(g, x, y, R * 0.98 * eo3(cl(p / 0.3)), p * 0.8, 'arcane', '#70dcff', '#ffffff', melt * 0.82, 0.28);
    SHOCK(g, x, y, R * 1.12 * eo3(cl(p / 0.42)), '#b8f4ff', (1 - cl(p / 0.42)) * 0.95, 3.4);
    GL(g, x, y, R * 1.05, '#58c8ff', 0.32 * melt, true);
  }
  const N = env.lite ? 10 : 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + (rr(e.seed, i) - 0.5) * 0.28;
    const z = Math.sin(a);
    if ((z >= 0) !== f) continue;
    const dist = R * (0.48 + rr(e.seed, i + 4) * 0.48);
    const delay = rr(e.seed, i + 8) * 0.1;
    const h = eob(cl((p - delay) / 0.24)) * melt * (8.5 + rr(e.seed, i + 12) * 8.5);
    if (h <= 0.4) continue;
    const px = x + Math.cos(a) * dist;
    const py = y + z * dist * TILT;
    drawMesh3D(g, MESH.SPIKE, px, py, 0, {
      sx: 5.5 + rr(e.seed, i + 16) * 2.8, sy: 5.5, sz: h,
      rx: z * 0.28, ry: Math.cos(a) * -0.28, rz: a + i,
      col: '#8ee8ff', dark: '#185488', rim: '#ffffff',
      alpha: melt * 0.94, wire: '#e8fbff', wireW: 0.6, wireA: 0.85, emissive: 0.28,
    });
  }
  if (f) {
    // Swirling diamond snowflakes & cold mist
    for (let i = 0; i < 24; i++) {
      const u = (e.t * 0.65 + rr(e.seed, i)) % 1;
      const a = rr(e.seed, i + 30) * TAU + e.t * 1.4;
      const d = R * Math.sqrt(rr(e.seed, i + 60));
      STAR(g, x + Math.cos(a) * d, y + Math.sin(a) * d * TILT - 28 + u * 34, 2.2 * Math.sin(u * PI), '#d8f8ff', melt * Math.sin(u * PI), e.t * 3 + i);
    }
    SMOKE(g, x, y - 4, R * 0.82 * eo(cl(p / 0.35)), '#b8ecff', 0.18 * melt, p * 0.8);
    env.post.light(x, y - 10, R * 1.3 * melt, '#70dcff', 0.62 * melt);
  }
};

/* Цепная молния (Mage: arcane violet-blue) vs Разряд (Shaman: primal emerald-jade)! */
VK.bolt = (g, e, f, p, env) => {
  const isShaman = e.cls === 'shaman';
  const col = isShaman ? '#38ff7a' : '#9c68ff';
  const col2 = isShaman ? '#c8ffe0' : '#c8e4ff';
  const x1 = e.x, y1 = e.y - 22;
  const tg = e.list && e.list.length ? e.list.slice(0, 6) : [{ x: e.tx, y: e.ty }];
  const fl = Math.floor(e.t * 36);
  if (!f) {
    for (const w of tg) {
      GL(g, w.x, w.y, 20 * (1 - p), col, 0.42 * (1 - p), true);
      SHOCK(g, w.x, w.y, 6 + eo3(p) * 18, col, (1 - p) * 0.65, 1.8);
    }
    return;
  }
  once(e, 's', () => env.shake(isShaman ? 1.8 : 2.5, 0.18));
  let px = x1, py = y1;
  tg.forEach((w, i) => {
    const start = i * 0.085;
    const u = cl((p - start) / 0.56);
    if (u <= 0 || u >= 1) return;
    const a = (1 - cl((u - 0.18) / 0.82)) * (0.75 + 0.25 * rr(fl, i));
    ZAP(g, px, py, w.x, w.y - 14, col, isShaman ? 2.1 : 2.3, e.seed + fl + i * 11, 10, a, 3);
    // Secondary crackling sub-arc
    if (i < 4) ZAP(g, px, py, w.x, w.y - 14, col2, 1.0, e.seed + fl * 3 + i * 17, 13, a * 0.72, 1);
    // Static arcs leaping off victim
    for (let j = 0; j < 2; j++) {
      ZAP(g, w.x, w.y - 14, w.x + (rr(fl, j * 5 + i) - 0.5) * 32, w.y - 14 + (rr(fl, j * 5 + i + 9) - 0.5) * 26, col2, 0.85, e.seed + fl + i * 13 + j * 19, 6, a * 0.78, 1);
    }
    FLASH(g, w.x, w.y - 14, 18 * a, col, a, true, fl + i);
    env.post.light(w.x, w.y - 14, 28 * a, col, 0.56 * a);
    px = w.x; py = w.y - 14;
  });
  if (p < 0.35) FLASH(g, x1, y1, 16 * (1 - p / 0.35), col, 0.9);
  if (isShaman) {
    // Primal emerald leaf-sparks burst at target
    for (let i = 0; i < 8; i++) {
      const a = rr(e.seed, i) * TAU, d = eo3(p) * 26;
      PETAL(g, e.tx + Math.cos(a) * d, e.ty - 14 + Math.sin(a) * d * TILT - p * 8, 2.2, a + p * 5, '#80ffaa', (1 - p) * 0.9, true);
    }
  }
};

/* Чародейский щит — rotating arcane sigil + dual 3D astrolabe rings + 3 crystals burst */
VK.orb = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.06) * PI), open = eo3(cl(p / 0.36));
  if (!f) {
    SIGIL(g, x, y, 32 * open, p * 2.8, 'arcane', '#8a52ff', '#e4d4ff', envA * 0.92, 0.35);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.55)) * 34, '#a470ff', (1 - cl(p / 0.55)) * 0.9, 2.6);
  }
  RING3D(g, f, x, y, 22, 22 * open, 0.48, 0.25, p * 5.2, '#9a64ff', '#ffffff', 1.4, envA * 0.92, 0, TAU, 32, 12);
  RING3D(g, f, x, y, 22, 17 * open, -0.45, 0.32, -p * 6.4, '#d0b0ff', '#ffffff', 1.0, envA * 0.85, 0, TAU, 28, 8);
  for (let i = 0; i < 3; i++) {
    const a = p * 7.5 + (i * TAU) / 3, z = Math.sin(a);
    if ((z >= 0) !== f) continue;
    const rad = open * 20;
    drawMesh3D(g, MESH.OCTA, x + Math.cos(a) * rad, y + z * rad * TILT, 22, {
      sx: 3.6 * open, sy: 3.6 * open, sz: 4.0 * open,
      rx: p * 6, ry: p * 5, rz: i,
      col: '#c098ff', dark: '#2a0c66', rim: '#ffffff', alpha: envA, wire: '#ffffff', wireW: 0.5, emissive: 0.6,
    });
  }
  if (f) env.post.light(x, y - 18, 40 * envA, '#8a52ff', 0.48 * envA);
};

/* Метеор — tumbling 3D basalt-and-magma boulder plunging into cataclysmic detonation! */
VK.meteor = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty, R = e.r || 54;
  const k = cl((p - 0.02) / 0.44); // 0..1 fall
  if (!f) {
    // Pulsing warning target sigil & growing shadow before impact
    const pre = p < 0.46 ? 1 : 1 - cl((p - 0.46) / 0.25);
    if (pre > 0) {
      const sh = cl(p / 0.46);
      g.save();
      g.fillStyle = `rgba(18,2,0,${(0.58 * pre * sh).toFixed(3)})`;
      g.beginPath(); g.ellipse(x, y, R * 0.55 * (0.25 + sh * 0.75), R * 0.28 * (0.25 + sh * 0.75), 0, 0, TAU); g.fill();
      g.restore();
      SIGIL(g, x, y, R * (0.45 + sh * 0.55), p * 4.5, 'arcane', '#ff4810', '#ffd060', pre * 0.88, 0.4);
    }
    if (p >= 0.46) {
      const u = (p - 0.46) / 0.54;
      for (let i = 0; i < 2; i++) {
        const q = cl((u - i * 0.09) / 0.65);
        if (q > 0 && q < 1) SHOCK(g, x, y, eo3(q) * R * (1.35 - i * 0.3), i ? '#ffd860' : '#ff4a10', (1 - q) * 0.98, 4.8 * (1 - q * 0.5));
      }
      GL(g, x, y, R * 1.4 * (1 - u * 0.25), '#ff3808', 0.55 * (1 - u), true);
    }
    return;
  }
  if (p < 0.46) {
    const startX = x + 64 * e.dir, startZ = 118;
    const fall = Math.pow(k, 1.45);
    const mx = lerp(startX, x, fall);
    const mz = lerp(startZ, 12, fall);
    const my = y - mz * 0.92;
    // Roaring conical reentry flame tail
    const trail = [];
    for (let i = 0; i <= 14; i++) {
      const q = Math.pow(Math.max(0, k - (1 - i / 14) * 0.52), 1.45);
      const t = i / 14;
      trail.push([lerp(startX, x, q) + (rr(e.seed, i) - 0.5) * 3 * (1 - t), y - lerp(startZ, 12, q) * 0.92, 15 * t]);
    }
    RIBBON(g, trail, '#ff4a0c', 0.95, { core: '#ffe880', dark: '#2a0804', darkA: 0.52, outerScale: 1.75 });
    for (let i = 0; i < 8; i++) {
      const q = Math.pow(Math.max(0, k - (i + 1) * 0.055), 1.45);
      SMOKE(g, lerp(startX, x, q), y - lerp(startZ, 12, q) * 0.92, 7 + i * 2.2, '#24100c', 0.46 * (1 - i / 8), e.t * 5 + i);
    }
    // Glowing heat shield glow
    GL(g, mx, my, 24, '#ff5a10', 0.78, true);
    // Real 3D tumbling faceted basalt-and-magma boulder!
    drawMesh3D(g, MESH.ROCK, mx, y, mz, {
      sx: 12.8, sy: 12.8, sz: 12.8,
      rx: e.t * 6.5, ry: e.t * 4.8, rz: e.t * 3.1,
      col: '#542c22', dark: '#160806', rim: '#ff9a38',
      alpha: 1, crackCol: '#ff8a18', wireW: 1.05, emissive: 0.65,
    });
    env.post.light(mx, my, 38, '#ff6a18', 0.65);
  } else {
    const u = (p - 0.46) / 0.54;
    once(e, 'imp', () => {
      env.shake(5.5, 0.48, -e.dir * 0.4, 1);
      env.decal('scorch', x, y, R * 1.18, 5.5, 0.95);
      env.decal('cracks', x, y, R * 1.15, 5.0, 0.95, { hot: '#ff5a10', n: 12 });
      env.post.vignette('#ff3a08', 0.2);
      env.post.flash('#ffe8b0', 0.1);
      env.post.flare(x, y - 10, 48, '#ff6a18', 0.72, 2.3);
      env.post.chroma(x, y - 10, 10, R * 1.35, '#ff6a18', 0.8);
    });
    const rad = R * eo3(cl(u / 0.34));
    // Rising mushroom smoke & incandescent fireball plume
    for (let i = 0; i < 8; i++) {
      const a = rr(e.seed, i) * TAU, d = R * (0.28 + rr(e.seed, i + 4) * 0.65) * eo3(u);
      SMOKE(g, x + Math.cos(a) * d, y - 8 - eo(u) * 34 + Math.sin(a) * d * 0.3, 10 + u * 16, '#22100c', 0.54 * (1 - u), i + u * 2);
    }
    GL(g, x, y - 10 - u * 10, rad * 1.15, '#ff3a08', 0.72 * (1 - u), true);
    GL(g, x, y - 10 - u * 8, rad * 0.62, '#ffd050', 0.72 * (1 - u), true);
    FLASH(g, x, y - 10, rad * 0.66 * (1 - cl(u / 0.52)), '#ffd878', (1 - cl(u / 0.52)) * 0.72, true, u * 2);
    env.post.light(x, y - 14, R * 1.75 * (1 - u * 0.3), '#ff5210', 0.68 * (1 - u));
    // Flying 3D magma rock shards
    const sn = env.lite ? 6 : 10;
    for (let i = 0; i < sn; i++) {
      const a = (i / sn) * TAU + rr(e.seed, i) * 0.5;
      const su = cl(u / 0.82);
      if (su >= 1) continue;
      const d = R * (0.4 + rr(e.seed, i + 9) * 0.95) * su;
      const wz = Math.sin(su * PI) * (34 + rr(e.seed, i + 13) * 36);
      drawMesh3D(g, MESH.ROCK, x + Math.cos(a) * d, y + Math.sin(a) * d * TILT, wz, {
        sx: 3.4 * (1 - su * 0.4), sy: 3.0 * (1 - su * 0.4), sz: 3.4 * (1 - su * 0.4),
        rx: e.t * 8 + i, ry: e.t * 6, rz: i,
        col: '#5a2e22', dark: '#1a0806', crackCol: '#ff8a18', wireW: 0.6, alpha: 1 - su * 0.4,
      });
    }
    BURST(g, e.seed, null, x, y - 8, p, 0.46, 0.52, env.lite ? 18 : 30, '#ff9a30', R * 1.9, 85, 2.2, 0.85, '#fff4b0');
  }
};

/* Чёрная дыра (ULT) — Interstellar Kerr singularity w/ Einstein lensing halo! */
VK.hole = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty, cy = y - 18, R = e.r || 70;
  const grow = eo3(cl(p / 0.2));
  const col = cl((p - 0.78) / 0.22);
  const impl = p > 0.70 && p < 0.78 ? 1 - ((p - 0.70) / 0.08) * 0.35 : 1;
  const r = R * grow * impl * (1 - eo3(col));
  const live = grow * (1 - col);
  const ehR = r * 0.27; // event horizon radius

  if (!f) {
    once(e, 'd', () => env.decal('void', x, y, R * 0.95, 5.2, 0.9));
    if (live > 0.05) env.post.vignette('#220848', 0.26 * live);
    // Darkening gravity depression + rotating void sigil on ground
    GL(g, x, y, r * 1.15, '#120224', 0.55 * live, false);
    SIGIL(g, x, y, r * 0.96, -e.t * 1.9, 'void', '#7a3aff', '#d8a8ff', live * 0.85, 0.45);

    if (ehR > 0.5) {
      // Twin symmetric narrow relativistic polar plasma jets fading away from center
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (const s of [-1, 1]) {
        const jh = r * 0.68;
        const qj = g.createLinearGradient(0, cy, 0, cy + s * jh);
        qj.addColorStop(0, hexA('#ffd8ff', 0.38 * live));
        qj.addColorStop(0.45, hexA('#9a58ff', 0.18 * live));
        qj.addColorStop(1, hexA('#7a3aff', 0));
        g.fillStyle = qj;
        g.beginPath();
        g.moveTo(x - ehR * 0.24, cy);
        g.lineTo(x + ehR * 0.24, cy);
        g.lineTo(x + ehR * 0.08, cy + s * jh);
        g.lineTo(x - ehR * 0.08, cy + s * jh);
        g.closePath();
        g.fill();
      }
      g.restore();
      // Einstein gravitational lensing halo: back of accretion disk bends OVER & UNDER event horizon!
      for (const s of [-1, 1]) {
        const ly = cy + s * ehR * 0.14;
        RING(g, x, ly, ehR * 1.28, ehR * 1.08, '#9a48ff', 4.6, live * 0.58, s < 0 ? PI : 0, s < 0 ? TAU : PI, true);
        RING(g, x, ly, ehR * 1.18, ehR * 0.98, '#ff8838', 2.4, live * 0.85, s < 0 ? PI : 0, s < 0 ? TAU : PI, true);
        RING(g, x, ly, ehR * 1.08, ehR * 0.9, '#fff0c8', 0.95, live * 0.95, s < 0 ? PI : 0, s < 0 ? TAU : PI, true);
      }
      // Back half of equatorial swirling Kerr accretion disk
      for (let k = 0; k < 5; k++) {
        const dr = ehR * (1.28 + k * 0.42);
        const clr = ['#fff0b8', '#ff9438', '#e048b8', '#8a3aff', '#5a24c8'][k];
        const rot = e.t * (5.2 - k * 0.7) + k * 1.3;
        RING(g, x, cy, dr, dr * 0.28, clr, 3.8 - k * 0.52, live * 0.78, PI, TAU, true);
        RING(g, x, cy, dr * 0.96, dr * 0.26, '#ffffff', 0.65, live * 0.45, PI + ((rot) % PI) * 0.5, PI + ((rot) % PI) * 0.5 + 1.1, true);
      }
      // Pitch-black event horizon sphere with razor-thin blazing photon ring
      GL(g, x, cy, ehR * 2.2, '#6a24e8', 0.68 * live, true);
      g.save();
      g.globalAlpha = cl(live * 1.15);
      g.fillStyle = '#020006';
      g.beginPath(); g.arc(x, cy, ehR, 0, TAU); g.fill();
      g.restore();
      RING(g, x, cy, ehR * 1.02, ehR * 1.02, '#ffb860', 1.8, live * 0.95, 0, TAU, true);
      RING(g, x, cy, ehR * 0.99, ehR * 0.99, '#ffffff', 0.7, live, 0, TAU, true);
    }
    return;
  }

  // Front half of Kerr accretion disk sweeping IN FRONT of the black event horizon sphere!
  if (ehR > 0.5) {
    for (let k = 0; k < 5; k++) {
      const dr = ehR * (1.28 + k * 0.42);
      const clr = ['#fff0b8', '#ff9438', '#e048b8', '#8a3aff', '#5a24c8'][k];
      RING(g, x, cy, dr, dr * 0.28, clr, 4.2 - k * 0.55, live * 0.92, 0, PI, true);
    }
    // Offset luminous bloom along left/right accretion arcs so center void stays pitch-black at night
    env.post.light(x - ehR * 1.55, cy, r * 0.72, '#a852ff', 0.42 * live);
    env.post.light(x + ehR * 1.55, cy, r * 0.72, '#ff8838', 0.38 * live);
    env.post.light(x, cy, r * 1.35, '#7a30e8', 0.18 * live);
  }
  // 36 spiraling stretched starlight/plasma streaks pulled into the singularity
  const pn = env.lite ? 20 : 38;
  for (let i = 0; i < pn; i++) {
    const u = (e.t * 0.95 + i / pn + rr(e.seed, i)) % 1;
    const a = rr(e.seed, i + 50) * TAU + ei(u) * 7.5;
    const d = r * 1.18 * (1 - u * 0.82);
    const tiltY = 0.3 + (rr(e.seed, i + 80) - 0.5) * 0.22;
    const px = x + Math.cos(a) * d, py = cy + Math.sin(a) * d * tiltY;
    const aPrev = a - 0.22 - u * 0.28, dPrev = d * 1.12;
    const clr = i % 4 === 0 ? '#ffd880' : i % 3 === 0 ? '#ff80d0' : '#c8a0ff';
    const al = live * Math.sin(u * PI);
    SEG(g, x + Math.cos(aPrev) * dPrev, cy + Math.sin(aPrev) * dPrev * tiltY, px, py, clr, 1.5 * (1 - u * 0.4), al * 0.85, true);
    GL(g, px, py, 2.0 * (1 - u * 0.3), clr, al, true);
  }
  // Supernova collapse detonation at p >= 0.78!
  if (col > 0) {
    once(e, 'boom', () => {
      env.shake(5.2, 0.42);
      env.post.flash('#f0dcff', 0.11);
      env.post.flare(x, cy, 50, '#b870ff', 0.76, 2.5);
      env.post.chroma(x, cy, 10, R * 1.45, '#b870ff', 0.9);
    });
    SHOCK(g, x, cy, eo3(col) * R * 1.45, '#c890ff', (1 - col) * 0.98, 4.2, 0.48);
    SHOCK(g, x, cy, eo3(col) * R * 0.98, '#ffd480', (1 - col) * 0.88, 2.4, 0.48);
    FLASH(g, x, cy, R * 0.68 * (1 - col), '#d8a8ff', (1 - col) * 0.75, true, col * 2.5);
    env.post.light(x, cy, R * 1.65 * (1 - col * 0.2), '#a860ff', 0.62 * (1 - col));
    BURST(g, e.seed, null, x, cy, p, 0.78, 0.22, 24, '#e0b8ff', R * 1.9, 0, 2.1, 0, '#ffe8a0');
  }
};

/* ==================== 6. SHAMAN (Шаман) ==================== */

/* Целебный тотем (bespoke cast!) — emerald grove beam + drifting leaves */
VK.totemh = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty, R = e.r || 50, envA = 1 - cl((p - 0.5) / 0.5);
  if (!f) {
    SIGIL(g, x, y, R * eo3(cl(p / 0.42)), p * 1.8, 'nature', '#4cff80', '#d8ffe8', envA * 0.88, 0.28);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.58)) * R, '#6cff9a', (1 - cl(p / 0.58)) * 0.9, 2.6);
    PILLAR(g, false, x, y, 78, 12, '#4cff80', envA * 0.88, e.t, 16);
  } else {
    FLASH(g, x, y - 10, 24 * (1 - cl(p / 0.48)), '#7dff9a', 1 - cl(p / 0.48));
    env.post.light(x, y - 12, R * 0.95 * envA, '#4cff80', 0.44 * envA);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + p * 3, d = 8 + eo3(p) * 32;
      PETAL(g, x + Math.cos(a) * d, y - 6 - p * 26 + Math.sin(a) * d * TILT, 2.6, a + p * 4, '#90ffb0', envA, true);
    }
  }
};

/* Огненный тотем (bespoke cast!) — volcanic magma geyser + spinning embers */
VK.totemf = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty, R = e.r || 56, envA = 1 - cl((p - 0.5) / 0.5);
  if (!f) {
    SIGIL(g, x, y, R * eo3(cl(p / 0.4)), -p * 2.2, 'nature', '#ff6a18', '#ffe078', envA * 0.9, 0.32);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.55)) * R, '#ff7a20', (1 - cl(p / 0.55)) * 0.92, 2.8);
    PILLAR(g, false, x, y, 72, 13, '#ff5a10', envA * 0.9, e.t, 18, '#ffe070');
  } else {
    once(e, 's', () => env.shake(2.0, 0.18));
    FLASH(g, x, y - 10, 26 * (1 - cl(p / 0.46)), '#ff8a28', 1 - cl(p / 0.46));
    env.post.light(x, y - 12, R * 0.95 * envA, '#ff6a18', 0.48 * envA);
    BURST(g, e.seed, null, x, y - 6, p, 0.04, 0.72, 18, '#ff8a28', 52, 48, 1.9, 0.85, '#ffe880');
  }
};

/* Дух волка — sweeping primal spirit wolf eruption + howl rings */
VK.wolf = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.06) * PI);
  if (!f) {
    SIGIL(g, x, y, 34 * eo3(cl(p / 0.35)), p * 2.6, 'nature', '#58e8ff', '#a8ffdc', envA * 0.9, 0.3);
    SHOCK(g, x, y, 8 + eo3(cl(p / 0.52)) * 38, '#6cf0ff', (1 - cl(p / 0.52)) * 0.9, 2.6);
  }
  HELIX3D(g, f, x, y, 48, 22, 8, 1.6, p * 9, '#58e8ff', 2.2 * envA, envA * 0.9, { core: '#e8ffff' });
  WOLF3D(g, f, x, y, e.t * 1.4, envA, 1, 14 + eo3(p) * 14, '#70f2ff', 3.6);
  if (f) {
    RING3D(g, f, x, y, 22 + p * 18, 10 + eo3(p) * 20, 0.2, 0, p * 3, '#a8ffdc', '#ffffff', 1.4, envA * 0.8, 0, TAU, 26);
    env.post.light(x, y - 16, 40 * envA, '#58e8ff', 0.45 * envA);
  }
};

/* Гнев бури — brooding layered 3D storm clouds + 50 rain streaks + 6 branching bolts! */
VK.storm = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 72;
  const tg = [];
  for (let i = 0; i < 6; i++) {
    if (e.list && e.list[i]) tg.push(e.list[i]);
    else {
      const a = rr(e.seed, i * 11) * TAU, d = (0.25 + rr(e.seed, i * 13) * 0.65) * R;
      tg.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * TILT });
    }
  }
  const envA = Math.sin(cl(p * 1.04) * PI);
  const fl = Math.floor(e.t * 24);
  if (!f) {
    SIGIL(g, x, y, R * 0.98, p * 1.4, 'nature', '#68d8ff', '#a8ffea', envA * 0.65, 0.35);
    GL(g, x, y, R * 1.15, '#182442', 0.42 * envA, false);
    return;
  }
  // Swirling gale-wind ribbons near the ground
  ARC3D(g, null, x, y, 6, R * 0.82, 0.08, 0, p * 8.5, PI * 1.3, '#88e8ff', 2.2 * envA, envA * 0.55, { core: '#ffffff', darkA: 0 });
  // Slanted wind-driven gleaming rain streaks
  const rn = env.lite ? 28 : 52;
  for (let i = 0; i < rn; i++) {
    const px = x + (rr(e.seed, i + 50) - 0.5) * R * 2.0;
    const u = (e.t * 2.8 + rr(e.seed, i + 90)) % 1;
    const py = y - 62 + u * 72;
    SEG(g, px, py, px - 2.6, py + 7.5, '#b8e8ff', 0.85, envA * 0.58 * Math.sin(u * PI), true);
  }
  // Brooding overhead layered storm-cloud canopy with internal sheet-lightning flashes
  const sheetFlash = rr(fl, 77) > 0.72 ? 0.55 : 0;
  for (let i = 0; i < 12; i++) {
    const cx = x + (rr(e.seed, i) - 0.5) * R * 1.65 + Math.sin(e.t * 1.5 + i) * 3;
    const cy = y - 66 + (rr(e.seed, i + 9) - 0.5) * 12;
    const cr = 18 + rr(e.seed, i + 3) * 12;
    SMOKE(g, cx, cy, cr, i % 2 ? '#202840' : '#323e5e', 0.56 * envA, i + e.t * 0.25);
    if (sheetFlash && i % 3 === fl % 3) GL(g, cx, cy, cr * 0.9, '#98e8ff', sheetFlash * envA, true);
  }
  // 6 violent branching sky-to-ground lightning bolts
  tg.forEach((w, i) => {
    const s = 0.08 + i * 0.125;
    const u = cl((p - s) / 0.18);
    if (u <= 0 || u >= 1) return;
    const a = 1 - u;
    once(e, 'z' + i, () => env.shake(2.4, 0.14, 0, 1));
    ZAP(g, w.x + (rr(e.seed, i) - 0.5) * 18, y - 64, w.x, w.y - 6, '#70dcff', 2.4, e.seed + fl + i * 13, 12, a, 3);
    SHOCK(g, w.x, w.y, 4 + eo3(u) * 20, '#9ef0ff', a * 0.9, 2.0);
    FLASH(g, w.x, w.y - 8, 22 * a, '#b8f4ff', a, true, fl + i);
    env.post.light(w.x, w.y - 10, 38 * a, '#70dcff', 0.65 * a);
  });
};

/* Дух предков (ULT) — counter-rotating ancestral sigils + 3D levitating gems + 3 wolves */
VK.spirit = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.05) * PI), open = eo3(cl(p / 0.34));
  once(e, 'u', () => {
    env.shake(2.8, 0.3);
    env.post.vignette('#18b8c8', 0.18);
    env.post.flare(x, y - 20, 60, '#5cf4ff', 0.9, 2.6);
  });
  if (!f) {
    SIGIL(g, x, y, 48 * open, p * 2.0, 'nature', '#40f0e0', '#e0fff8', envA * 0.95, 0.36);
    SIGIL(g, x, y, 30 * open, -p * 3.0, 'nature', '#80ffc4', '#ffffff', envA * 0.85, 0);
    for (let k = 0; k < 2; k++) {
      const q = cl((p - k * 0.12) / 0.55);
      if (q > 0 && q < 1) SHOCK(g, x, y, 10 + eo3(q) * 56, k ? '#80ffc4' : '#50f0ff', (1 - q) * 0.95, 3.4);
    }
    PILLAR(g, false, x, y, 102, 18, '#48f0e8', envA * 0.85, e.t, 26);
  }
  WOLF3D(g, f, x, y, e.t * 1.3, envA, 3, 18 + open * 16, '#64f6ff', 2.8);
  // 4 levitating spinning 3D ancestor crystals rising around hero
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + p * 3.8, z = Math.sin(a);
    if ((z >= 0) !== f) continue;
    const rad = 26 * open;
    drawMesh3D(g, MESH.GEM, x + Math.cos(a) * rad, y + z * rad * TILT, 16 + p * 26, {
      sx: 3.4, sy: 3.4, sz: 4.5, rx: 0.18, ry: 0, rz: p * 6 + i,
      col: '#70f8ff', dark: '#0a4854', rim: '#ffffff', alpha: envA, wire: '#e0ffff', wireW: 0.5, emissive: 0.6,
    });
  }
  if (f) {
    FLASH(g, x, y - 20, 32 * (1 - cl(p / 0.52)), '#80fff4', 1 - cl(p / 0.52));
    env.post.light(x, y - 20, 56 * envA, '#4cf0e8', 0.56 * envA);
  }
};

/* ==================== 7. PRIEST (Жрец) ==================== */

/* Исцеление — luminous mint-emerald & pearl-gold restorative helix */
VK.cross = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.06) * PI);
  if (!f) {
    SIGIL(g, x, y, 26 * eo3(cl(p / 0.34)), p * 1.4, 'holy', '#6cff9a', '#fff4c8', envA * 0.88, 0.24);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.55)) * 28, '#7dff9a', (1 - cl(p / 0.55)) * 0.85, 2.2);
    PILLAR(g, false, x, y, 72, 11, '#6cff9a', envA * 0.78, e.t, 14, '#ffffff');
  }
  HELIX3D(g, f, x, y, 48, 15, 7, 1.4, p * 5.8, '#7dff9a', 1.7 * envA, envA * 0.88, { core: '#ffffff', darkA: 0.1 });
  HELIX3D(g, f, x, y, 46, 15, 7, 1.4, p * 5.8 + PI, '#ffe898', 1.2 * envA, envA * 0.72, { core: '#ffffff', darkA: 0 });
  if (f) {
    for (let i = 0; i < 10; i++) {
      const u = cl((p - rr(e.seed, i) * 0.28) / 0.65);
      if (u <= 0 || u >= 1) continue;
      CROSS(g, x + (rr(e.seed, i + 8) - 0.5) * 24, y - 6 - u * 44, 2.6 * Math.sin(u * PI), i % 3 ? '#7dff9a' : '#ffe898', Math.sin(u * PI));
    }
    env.post.light(x, y - 18, 36 * envA, '#6cff9a', 0.44 * envA);
  }
};

/* Кара света — overhead 3D golden halo-iris + piercing volumetric judgment beam */
VK.ray = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty;
  const envA = Math.sin(cl(p * 1.06) * PI);
  const w = 10.5 * eo3(cl(p / 0.18)) * (1 - p * 0.35);
  if (!f) {
    once(e, 'd', () => {
      env.shake(2.0, 0.18, 0, 1);
      env.decal('holy', x, y, 22, 3.0, 0.75);
    });
    SIGIL(g, x, y, 24 * eo3(cl(p / 0.28)), p * 2.2, 'holy', '#ffd860', '#ffffff', envA * 0.92, 0.32);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.52)) * 28, '#ffe88a', (1 - cl(p / 0.52)) * 0.9, 2.4);
  }
  PILLAR(g, f, x, y, 128, w, '#ffd860', envA * 0.96, e.t * 1.4, w * 1.15, '#ffffff');
  HELIX3D(g, f, x, y, 112, 13, 8, 2.6, p * 10, '#fff2b0', 1.4 * envA, envA * 0.85, { darkA: 0 });
  // Overhead rotating halo-iris ring
  RING3D(g, f, x, y, 116, 18 * eo3(cl(p / 0.2)), 0.15, 0, p * 4.2, '#ffd860', '#ffffff', 1.4, envA * 0.92, 0, TAU, 28, 8);
  if (f) {
    FLASH(g, x, y - 6, 28 * envA, '#fff2a0', envA, true, p * 2);
    env.post.light(x, y - 16, 40 * envA, '#ffd860', 0.56 * envA);
  }
};

/* Благословение — descending ornate 3D beveled golden halo crown & sunbeams */
VK.halo = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.06) * PI), open = eo3(cl(p / 0.34));
  if (!f) {
    SIGIL(g, x, y, 30 * open, p * 1.6, 'holy', '#ffe070', '#ffffff', envA * 0.9, 0.28);
    SHOCK(g, x, y, 6 + eo3(cl(p / 0.52)) * 32, '#ffe88a', (1 - cl(p / 0.52)) * 0.88, 2.4);
    PILLAR(g, false, x, y, 88, 13, '#ffe27a', envA * 0.72, e.t, 18);
  }
  const drop = (1 - eo3(cl(p / 0.45))) * 30;
  drawHalo3D(g, f, x, y - drop, e.t * 1.3, envA, 11.5 * open, '#ffd860', true);
  if (f) {
    for (let i = 0; i < 12; i++) {
      const u = cl((p - rr(e.seed, i) * 0.3) / 0.65);
      if (u <= 0 || u >= 1) continue;
      STAR(g, x + Math.sin(i * 2.5 + u * 2) * 16, y - 48 + u * 44, 2.4 * Math.sin(u * PI), '#ffe898', Math.sin(u * PI), e.t * 2 + i);
    }
    env.post.light(x, y - 34, 38 * envA, '#ffe070', 0.48 * envA);
  }
};

/* Божественный гимн — cathedral sigil + 6 soaring 3D white-gold doves + god-rays! */
VK.dove = (g, e, f, p, env) => {
  const x = e.x, y = e.y, R = e.r || 70;
  const envA = Math.sin(cl(p * 1.04) * PI), open = eo3(cl(p / 0.34));
  once(e, 'u', () => {
    env.decal('holy', x, y, R * 0.9, 4.5, 0.75);
    env.post.vignette('#ffe898', 0.16);
    env.post.flare(x, y - 18, 60, '#ffe898', 0.88, 2.6);
  });
  if (!f) {
    SIGIL(g, x, y, R * open, p * 1.1, 'holy', '#ffe88a', '#ffffff', envA * 0.92, 0.32);
    SIGIL(g, x, y, R * 0.6 * open, -p * 1.6, 'holy', '#fff8d4', '#ffffff', envA * 0.75, 0);
    SHOCK(g, x, y, R * 1.12 * eo3(cl(p / 0.5)), '#fff2b0', (1 - cl(p / 0.5)) * 0.92, 3.2);
    // Soft wide cathedral sanctuary shaft (kept ethereal so hero & doves shine crisply)
    PILLAR(g, false, x, y, 124, R * 0.38, '#ffe898', envA * 0.46, e.t, R * 0.48, '#ffffff');
  }
  // 6 graceful soaring luminous doves spiraling skyward with golden ribbon contrails
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + p * 5.2;
    const z = Math.sin(a);
    if ((z >= 0) !== f) continue;
    const d = R * 0.88 * eo(p);
    const lift = eo(p) * 34 + Math.sin(p * 4 + i) * 4;
    const px = x + Math.cos(a) * d, py = y - 14 - lift + z * d * TILT;
    const trail = [];
    for (let j = 0; j <= 8; j++) {
      const k = j / 8, q = Math.max(0, p - (1 - k) * 0.16);
      const ba = (i / 6) * TAU + q * 5.2, bd = R * 0.88 * eo(q);
      trail.push([x + Math.cos(ba) * bd, y - 14 - eo(q) * 34 + Math.sin(ba) * bd * TILT, 2.2 * k * envA]);
    }
    RIBBON(g, trail, '#ffe88a', envA * 0.65, { darkA: 0.18, core: '#ffffff' });
    DOVE3D(g, px, py, Math.cos(a), (1.02 + z * 0.2), '#ffe88a', envA, Math.sin(e.t * 22 + i * 1.4));
  }
  if (f) {
    for (let i = 0; i < 16; i++) {
      const u = cl((p - rr(e.seed, i) * 0.3) / 0.68);
      if (u <= 0 || u >= 1) continue;
      PETAL(g, x + (rr(e.seed, i + 9) - 0.5) * R * 1.45, y - 28 + u * 24, 2.6, u * 4 + i, '#fffbe0', Math.sin(u * PI) * 0.9, true);
    }
    env.post.light(x, y - 22, R * 1.15 * envA, '#ffe898', 0.54 * envA);
  }
};

/* Купол света (ULT) — grand double-layered 3D golden cathedral dome descent! */
VK.dome2 = (g, e, f, p, env) => {
  const x = e.x, y = e.y, envA = Math.sin(cl(p * 1.04) * PI), open = eo3(cl(p / 0.38));
  once(e, 'u', () => {
    env.shake(2.4, 0.24);
    env.post.flare(x, y - 20, 60, '#ffe070', 0.92, 2.6);
  });
  if (!f) {
    SIGIL(g, x, y, 42 * open, p * 1.8, 'holy', '#ffd860', '#ffffff', envA * 0.95, 0.35);
    SHOCK(g, x, y, 8 + eo3(cl(p / 0.52)) * 46, '#ffe070', (1 - cl(p / 0.52)) * 0.95, 3.4);
    PILLAR(g, false, x, y, 120, 18, '#ffe070', envA * 0.9, e.t, 24);
  }
  buildDome3D(g, f, x, y, 12 + open * 18, '#ffe070', '#ffffff', '#4a2e04', envA, e.t * 1.8, true);
  if (f) {
    FLASH(g, x, y - 18, 30 * (1 - cl(p / 0.45)), '#fff2a0', 1 - cl(p / 0.45));
    env.post.light(x, y - 20, 54 * envA, '#ffe070', 0.58 * envA);
  }
};

/* ==================== 8. ARCHER (Лучник) ==================== */

/* Меткий выстрел — precision reticle + high-velocity golden arrow + 3 Mach rings! */
VK.target = (g, e, f, p, env) => {
  if (!f) return;
  const x1 = e.x, y1 = e.y - 16, x2 = e.tx, y2 = e.ty - 14;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const k = cl((p - 0.16) / 0.2);
  if (p < 0.26) {
    const u = p / 0.26, r = 20 * (1 - eo3(u)) + 5;
    RING(g, x2, y2, r, r, '#ff4838', 1.2, cl(u * 4), 0, TAU, true);
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2 + u * 2.2;
      SEG(g, x2 + Math.cos(a) * (r - 4), y2 + Math.sin(a) * (r - 4), x2 + Math.cos(a) * (r + 5), y2 + Math.sin(a) * (r + 5), '#ffd880', 0.9, 0.9, true);
    }
    GL(g, x1 + e.dir * 8, y1, 10 * u, '#ffe078', 0.85 * u, true);
  }
  if (k > 0) {
    const fade = 1 - cl((p - 0.42) / 0.58);
    const hx = lerp(x1, x2, k), hy = lerp(y1, y2, k);
    SEG(g, x1, y1, hx, hy, '#ffd454', 3.4 * fade, 0.65 * fade, true);
    SEG(g, x1, y1, hx, hy, '#ffffff', 1.1 * fade, fade, true);
    // 3 circular 3D sonic-boom Mach rings perpendicular to flight path
    for (let m = 0; m < 3; m++) {
      const mf = 0.24 + m * 0.26;
      if (k < mf) continue;
      const mu = cl((p - (0.16 + mf * 0.2)) / 0.35);
      if (mu >= 1) continue;
      const rx = lerp(x1, x2, mf), ry = lerp(y1, y2, mf);
      g.save();
      g.translate(rx, ry);
      g.rotate(ang);
      RING(g, 0, 0, 1.8 + mu * 2, 4 + eo3(mu) * 10, '#ffe898', 1.2 * (1 - mu), (1 - mu) * 0.85, 0, TAU, true);
      g.restore();
    }
    if (k < 1) drawArrow2D(g, hx, hy, ang, 1.15, '#ffe88a', '#ff4838', 1);
    else {
      const u = (p - 0.36) / 0.64;
      once(e, 'imp', () => env.shake(1.8, 0.14, Math.cos(ang), Math.sin(ang)));
      FLASH(g, x2, y2, 24 * (1 - u * 0.6), '#ffe88a', 1 - u, true, ang);
      env.post.light(x2, y2, 30 * (1 - u * 0.4), '#ffd860', 0.48 * (1 - u));
      BURST(g, e.seed, null, x2, y2, p, 0.36, 0.56, 14, '#ffe88a', 48, 35, 1.6, 0.2, '#ffffff');
    }
  }
};

/* Тройной выстрел — 3 staggered feathered arrows with golden silk slipstreams */
VK.arrows = (g, e, f, p, env) => {
  if (!f) return;
  const x1 = e.x, y1 = e.y - 16, x2 = e.tx, y2 = e.ty - 14;
  const baseA = Math.atan2(y2 - y1, x2 - x1), dist = Math.hypot(x2 - x1, y2 - y1);
  for (let i = 0; i < 3; i++) {
    const start = i * 0.085;
    const k = cl((p - start) / 0.3);
    if (k <= 0) continue;
    const sp = (i - 1) * 0.22;
    const posAt = (q) => {
      const a = baseA + sp * (1 - q);
      return [x1 + Math.cos(a) * dist * q, y1 + Math.sin(a) * dist * q - Math.sin(q * PI) * 5];
    };
    const [x, y] = posAt(k);
    if (k < 1) {
      const trail = [];
      for (let j = 0; j <= 8; j++) {
        const q = Math.max(0, k - (1 - j / 8) * 0.42);
        trail.push([...posAt(q), 2.1 * (j / 8)]);
      }
      RIBBON(g, trail, '#ffe078', 0.85, { darkA: 0.15, core: '#ffffff' });
      drawArrow2D(g, x, y, baseA + sp * (1 - k), 1.0, '#ffe898', '#e0483a', 1);
    } else {
      const u = cl((p - start - 0.3) / 0.45);
      if (u < 1) FLASH(g, x2 + (i - 1) * 4, y2 + (i % 2 ? -2 : 2), 14 * (1 - u), '#ffe898', (1 - u) * 0.9, true, i);
    }
  }
  if (p > 0.32) {
    env.post.light(x2, y2, 26 * (1 - cl((p - 0.32) / 0.6)), '#ffe078', 0.36 * (1 - cl((p - 0.32) / 0.6)));
    BURST(g, e.seed, null, x2, y2, p, 0.32, 0.52, 14, '#ffe898', 38, 40, 1.5, 0.25, '#ffffff');
  }
};

/* Капкан (bespoke cast!) — arcing spinning steel bear-trap snapping open */
VK.trap = (g, e, f, p, env) => {
  const x1 = e.x, y1 = e.y - 14, x2 = e.tx, y2 = e.ty;
  const k = cl(p / 0.42);
  if (!f) {
    if (k < 1) {
      // Landing reticle beneath incoming trap
      const tr = (e.r || 26) * (0.45 + 0.55 * (1 - k));
      RING(g, x2, y2, tr, tr * TILT, '#c8dff4', 1.0, k * 0.72, 0, TAU, true);
    } else {
      const u = (p - 0.42) / 0.58;
      SHOCK(g, x2, y2, 6 + eo3(u) * (e.r || 26), '#d0e4f8', (1 - u) * 0.9, 2.2);
    }
    return;
  }
  if (k < 1) {
    const pos = (q) => [lerp(x1, x2, q), lerp(y1, y2, q) - Math.sin(q * PI) * 28];
    const trail = [];
    for (let i = 0; i <= 10; i++) {
      const q = Math.max(0, k - (1 - i / 10) * 0.58);
      trail.push([...pos(q), 2.2 * (i / 10)]);
    }
    RIBBON(g, trail, '#cfe6ff', 0.72, { dark: '#18222e', darkA: 0.3, core: '#ffffff' });
    const [x, y] = pos(k);
    g.save();
    g.translate(x, y);
    g.rotate(k * 14);
    g.fillStyle = '#222c38';
    g.strokeStyle = '#e8f0fa';
    g.lineWidth = 1.25;
    g.beginPath(); g.ellipse(0, 0, 7.5, 4.2, 0, 0, TAU); g.fill(); g.stroke();
    // Serrated jaw teeth on spinning trap
    g.fillStyle = '#ffffff';
    for (let i = -2; i <= 2; i++) {
      g.beginPath();
      g.moveTo(i * 2.4 - 0.9, -3.5); g.lineTo(i * 2.4, -6.2); g.lineTo(i * 2.4 + 0.9, -3.5);
      g.closePath(); g.fill();
    }
    g.restore();
    GL(g, x, y, 7.5, '#d8ecff', 0.62, true);
  } else {
    const u = (p - 0.42) / 0.58;
    FLASH(g, x2, y2 - 2, 18 * (1 - u), '#e4f4ff', 1 - u, true, 0);
    SMOKE(g, x2, y2, 8 + u * 8, '#7a7060', 0.3 * (1 - u), u * 2);
    BURST(g, e.seed, null, x2, y2 - 2, p, 0.42, 0.5, 10, '#e0f0ff', 32, 45, 1.4, 0.5, '#ffe898');
  }
};

/* Отскок — agile emerald-gold wind-gust burst & tailwind ribbons */
VK.boot = (g, e, f, p, env) => {
  const x = e.x, y = e.y, d = e.dir, envA = 1 - p;
  if (!f) {
    SHOCK(g, x, y, 6 + eo3(p) * 32, '#ffe88a', envA * 0.88, 2.4);
    SMOKE(g, x - d * 6, y, 8 + p * 12, '#8a7e64', 0.36 * envA, p * 3);
  } else {
    ARC3D(g, null, x, y, 10, 12 + eo3(p) * 20, 0.25, 0, p * 12, PI * 1.1, '#a8ff98', 2.4 * envA, envA * 0.85, { core: '#ffffff', darkA: 0 });
    FLASH(g, x, y - 6, 18 * envA, '#ffe898', envA * 0.85);
    BURST(g, e.seed, null, x, y - 4, p, 0, 0.72, 12, '#ffe898', 42, 20, 1.5, 0.35, '#ffffff');
  }
};

/* Дождь стрел (channeled) — glowing target reticle + 28 plunging arrows sticking in ground! */
VK.rain = (g, e, f, p, env) => {
  const x = e.tx, y = e.ty, R = e.r || 52;
  const fade = cl(p / 0.12) * (1 - cl((p - 0.82) / 0.18));
  if (!f) {
    SIGIL(g, x, y, R * 0.98, p * 0.85, 'steel', '#ffd866', '#fff4c8', fade * 0.65, 0.18);
    GL(g, x, y, R * 1.05, '#ffd866', 0.14 * fade, true);
    return;
  }
  const N = env.lite ? 16 : 28;
  for (let i = 0; i < N; i++) {
    const start = rr(e.seed, i) * 0.56;
    const k = cl((p - start) / 0.26);
    if (k <= 0) continue;
    const a = rr(e.seed, i + 40) * TAU;
    const d = Math.sqrt(rr(e.seed, i + 80)) * R * 0.88;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * TILT;
    const slant = 20;
    if (k < 1) {
      const yy = py - (1 - k) * 135;
      const xx = px + (1 - k) * slant;
      const ang = Math.atan2(135, -slant);
      SEG(g, xx + slant * 0.22, yy - 30, xx, yy, '#ffd860', 2.0, 0.72, true);
      SEG(g, xx + slant * 0.12, yy - 16, xx, yy, '#ffffff', 0.95, 0.95, true);
      drawArrow2D(g, xx, yy, ang, 0.85, '#ffe898', '#e0483a', 1);
    } else {
      const u = cl((p - start - 0.26) / 0.36);
      if (u < 0.25) {
        const iu = u / 0.25;
        RING(g, px, py, 2 + iu * 6, (2 + iu * 6) * TILT, '#ffe898', 1.0 * (1 - iu), 1 - iu, 0, TAU, true);
        FLASH(g, px, py, 6 * (1 - iu), '#ffe898', 0.85 * (1 - iu), false);
      }
      // Arrow briefly embedded into the ground at an angle!
      if (u < 1) {
        const al = 1 - cl((u - 0.45) / 0.55);
        g.save();
        g.globalAlpha = al * 0.92;
        g.strokeStyle = '#3a2210';
        g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + 2.2, py - 10); g.stroke();
        g.strokeStyle = '#f2e2bc';
        g.lineWidth = 0.9;
        g.stroke();
        g.fillStyle = '#e0483a';
        g.fillRect(px + 1.0, py - 11.5, 2.4, 2.6);
        g.restore();
      }
    }
  }
  env.post.light(x, y - 8, R * 0.8 * fade, '#ffd860', 0.2 * fade);
};

/* Выстрел в сердце (ULT) — triple lock-on reticle + supersonic railgun-bow beam & 6 Mach cones! */
VK.snipe = (g, e, f, p, env) => {
  const x1 = e.x, y1 = e.y - 16, x2 = e.tx, y2 = e.ty - 14;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  if (!f) {
    if (p > 0.42) {
      const u = (p - 0.42) / 0.58;
      SHOCK(g, x2, e.ty, 8 + eo3(u) * 44, '#ff4830', (1 - u) * 0.95, 3.6);
    }
    return;
  }
  if (p < 0.42) {
    const u = p / 0.42;
    const r = 38 * (1 - eo3(u)) + 5;
    // Faint targeting sightline laser
    SEG(g, x1, y1, x2, y2, '#ff4838', 0.7, u * 0.48, true);
    // Triple rotating crimson-gold lock-on reticle
    RING(g, x2, y2, r, r, '#ff3830', 1.4, cl(u * 3), 0, TAU, true);
    RING(g, x2, y2, r * 0.6, r * 0.6, '#ffd470', 1.0, cl(u * 3), 0, TAU, true);
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2 + u * 4.5;
      SEG(g, x2 + Math.cos(a) * (r - 6), y2 + Math.sin(a) * (r - 6), x2 + Math.cos(a) * (r + 8), y2 + Math.sin(a) * (r + 8), '#ff4838', 1.1, 0.95, true);
    }
    // Compressing amber-gold energy at bowtip
    GL(g, x1 + ca * 10, y1 + sa * 10, 14 * (1 - u * 0.35), '#ff9a38', u * 0.95, true);
    STAR(g, x1 + ca * 10, y1 + sa * 10, 12 * u, '#ffe898', u, u * 6);
    return;
  }
  const u = (p - 0.42) / 0.58;
  const fade = 1 - eo(u);
  once(e, 'fire', () => {
    env.shake(4.4, 0.32, -ca, -sa);
    env.post.vignette('#c81810', 0.16);
    env.post.flash('#fff0d0', 0.1);
    env.post.flare(x2, y2, 46, '#ff5a28', 0.74, 2.4);
    env.post.chroma(x2, y2, 8, 48, '#ff5a28', 0.82);
  });
  // Over-penetrating blazing railgun beam-lance extending right through the target!
  const ex = x2 + ca * 56, ey = y2 + sa * 56;
  SEG(g, x1, y1, ex, ey, '#3a0400', 11 * fade, 0.5 * fade, false);
  SEG(g, x1, y1, ex, ey, '#ff4820', 8.5 * fade, 0.85 * fade, true);
  SEG(g, x1, y1, ex, ey, '#ffd868', 4.2 * fade, 0.95 * fade, true);
  SEG(g, x1, y1, ex, ey, '#ffffff', 1.8 * fade, fade, true);
  // 6 expanding 3D tilted sonic-boom shockwave cones along trajectory
  const dist = Math.hypot(x2 - x1, y2 - y1);
  for (let m = 0; m < 6; m++) {
    const mf = (m + 0.5) / 6;
    const mu = cl((u - m * 0.03) / 0.72);
    if (mu <= 0 || mu >= 1) continue;
    g.save();
    g.translate(x1 + ca * dist * mf, y1 + sa * dist * mf);
    g.rotate(ang);
    RING(g, 0, 0, 2.2 + mu * 3, 6 + eo3(mu) * (16 - m * 1.1), m % 2 ? '#ffe078' : '#ff6830', 1.6 * (1 - mu), (1 - mu) * 0.9, 0, TAU, true);
    g.restore();
  }
  FLASH(g, x2, y2, 26 * (1 - u * 0.55), '#ff6828', (1 - u) * 0.76, true, ang);
  env.post.light(x2, y2, 48 * fade, '#ff5a20', 0.62 * fade);
  // Backward exit spray of incandescent sparks
  for (let i = 0; i < 20; i++) {
    const spread = (rr(e.seed, i) - 0.5) * 0.85;
    const spd = 48 + rr(e.seed, i + 7) * 78;
    const sx = x2 + Math.cos(ang + spread) * spd * eo(u);
    const sy = y2 + Math.sin(ang + spread) * spd * eo(u);
    SEG(g, sx, sy, sx - Math.cos(ang + spread) * 8, sy - Math.sin(ang + spread) * 8, i % 2 ? '#ffe078' : '#ff5828', 1.6 * fade, fade, true);
  }
};

/* ==================== BASIC ATTACKS & HIT SPARK ==================== */

VK.slash = (g, e, f, p) => {
  if (!f) return;
  const x = e.tx, y = e.ty - 14, col = e.col || '#ffffff';
  SLASH(g, x, y, 22, 14, e.dir > 0 ? -0.68 : 0.68, -2.35, 0.45, eo3(cl(p / 0.28)), ei(cl((p - 0.22) / 0.52)), col, 5.2, 1 - cl((p - 0.6) / 0.4), { core: '#ffffff', darkA: 0.36 });
  if (p > 0.22) BURST(g, e.seed, null, x, y, p, 0.22, 0.62, 6, col, 28, 35, 1.3, 0.25, '#ffffff');
};

function drawBasicProj(g, e, f, p, col, kind) {
  if (!f) return;
  const x1 = e.x, y1 = e.y - 16, x2 = e.tx, y2 = e.ty - 14;
  const k = cl(p / 0.42);
  const arc = (q) => (kind === 'arrow' ? -Math.sin(q * PI) * 5 : 0);
  if (k < 1) {
    const x = lerp(x1, x2, k), y = lerp(y1, y2, k) + arc(k);
    const trail = [];
    for (let i = 0; i <= 7; i++) {
      const q = Math.max(0, k - (1 - i / 7) * 0.38);
      trail.push([lerp(x1, x2, q), lerp(y1, y2, q) + arc(q), (kind === 'arrow' ? 1.5 : 3.2) * (i / 7)]);
    }
    RIBBON(g, trail, col, 0.78, { darkA: 0.14, core: '#ffffff' });
    if (kind === 'arrow') drawArrow2D(g, x, y, Math.atan2(y2 - y1, x2 - x1), 0.9, col, '#e0483a', 1);
    else {
      GL(g, x, y, 6.2, col, 0.92, true);
      GL(g, x, y, 2.8, '#ffffff', 1, true);
      if (kind === 'leaf') {
        const fl = Math.floor(e.t * 30);
        ZAP(g, x, y, x + (rr(fl, 1) - 0.5) * 14, y + (rr(fl, 2) - 0.5) * 14, col, 0.6, e.seed + fl, 3, 0.85, 0);
      } else if (kind === 'holy') {
        STAR(g, x, y, 6.2, col, 0.85, e.t * 6);
      }
    }
  } else {
    const u = (p - 0.42) / 0.58;
    FLASH(g, x2, y2, (kind === 'arrow' ? 10 : 14) * (1 - u * 0.5), col, (1 - u) * 0.88, true, u * 2);
    BURST(g, e.seed, null, x2, y2, p, 0.42, 0.56, 8, col, 30, 38, 1.3, 0.25, '#ffffff');
  }
}

VK.shotfire = (g, e, f, p) => drawBasicProj(g, e, f, p, '#ff8a28', 'orb');
VK.shotleaf = (g, e, f, p) => drawBasicProj(g, e, f, p, '#60ff88', 'leaf');
VK.shotholy = (g, e, f, p) => drawBasicProj(g, e, f, p, '#ffe88a', 'holy');
VK.shotarrow = (g, e, f, p) => drawBasicProj(g, e, f, p, '#ffe9a0', 'arrow');

/* Crisp impact spark pop (and sharp 4-point star flare on critical hits!) */
VK.hit = (g, e, f, p, env) => {
  if (!f) return;
  const col = e.col || '#fff2c0', crit = !!e.crit;
  const u = 1 - p;
  FLASH(g, e.x, e.y, (crit ? 14 : 9) * u, crit ? '#ffd43c' : col, u * (crit ? 0.88 : 0.76), true, e.seed + p * 2);
  if (crit) {
    once(e, 'c', () => { env.post.flare(e.x, e.y, 20, '#ffd43c', 0.56, 1.85); env.shake(1.6, 0.12); });
    RING(g, e.x, e.y, 4 + eo3(p) * 16, 4 + eo3(p) * 16, '#ffe880', 1.4 * u, u * 0.9, 0, TAU, true);
    BURST(g, e.seed, null, e.x, e.y, p, 0, 1, 10, '#ffd43c', 38, 30, 1.4, 0.3, '#ffffff');
  }
};

/* ===== VFX SYSTEM FACTORY ===== */
export const ATKCOL = { barb: '#ff9a50', pala: '#ffe27a', dancer: '#7af5e8', rogue: '#c478ff' };
export const SHOTK = { mage: 'shotfire', shaman: 'shotleaf', priest: 'shotholy', archer: 'shotarrow' };

export function createVfxSystem() {
  const VF = [];
  const DECALS = [];
  const postLights = [];
  const postFlares = [];
  const postChromas = [];
  let postVignette = { col: '#000000', a: 0 };
  let postFlash = { col: '#ffffff', a: 0 };
  const SHK = { t: 0, maxT: 0.3, a: 0, dx: 0, dy: 0 };
  let lastCam = { x: 0, y: 0, Z: 2, shx: 0, shy: 0, night: 0, lite: false };
  const reducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function spawn(kind, o) {
    if (!VK[kind]) return;
    VF.push({ kind, t: 0, seed: Math.random() * 1000, dur: SKDUR[kind] || 1, dir: 1, ...o });
    if (VF.length > 90) VF.shift();
  }

  function addDecal(kind, x, y, r, dur = 3.5, a = 0.85, extra = {}) {
    DECALS.push({ kind, x, y, r, t: 0, dur, a, seed: Math.random() * 1000, ...extra });
    if (DECALS.length > 26) DECALS.shift();
  }

  function addShake(amount, dur = 0.25, dx = 0, dy = 0) {
    const scale = reducedMotion() ? 0.2 : 1;
    const a = amount * scale;
    if (a >= SHK.a * (SHK.t / (SHK.maxT || 1)) * 0.7 || SHK.t <= 0) {
      SHK.a = a;
      SHK.t = SHK.maxT = dur;
      SHK.dx = dx;
      SHK.dy = dy;
    }
  }

  const post = {
    light(wx, wy, r, col, a) {
      if (a <= 0.01) return;
      postLights.push([wx, wy, r, col, a]);
    },
    flare(wx, wy, r, col, a, stretch = 2.4) {
      if (a <= 0.01) return;
      postFlares.push({ wx, wy, r, col, a, stretch, t: 0, dur: 0.34 });
    },
    vignette(col, a) {
      const s = reducedMotion() ? 0.35 : 1;
      if (a * s >= postVignette.a * 0.8) postVignette = { col, a: a * s };
    },
    flash(col, a) {
      const s = reducedMotion() ? 0.15 : 1;
      if (a * s >= postFlash.a) postFlash = { col, a: a * s };
    },
    chroma(wx, wy, r0, r1, col, a) {
      postChromas.push({ wx, wy, r0, r1, col, a, t: 0, dur: 0.38 });
    },
  };

  function skillFx(s, t, list, P, clsKey) {
    const dir = P.flip ? -1 : 1;
    const o = {
      x: P.x, y: P.y, r: s.r || 0, dir, col: s.c || '', cls: clsKey || '',
      list: (list || []).map((w) => ({ x: w.x, y: w.y })),
      tx: t ? t.x : P.x + dir * 24,
      ty: t ? t.y : P.y,
    };
    if (s.g === 'shadow') {
      o.x0 = s._x0 == null ? P.x - dir * 50 : s._x0;
      o.y0 = s._y0 == null ? P.y : s._y0;
    }
    spawn(s.g, { ...o, dur: SKDUR[s.g] || 1 });
  }

  function attackFx(t, ranged, P, clsKey) {
    const o = { x: P.x, y: P.y, tx: t.x, ty: t.y, dir: P.flip ? -1 : 1, col: ATKCOL[clsKey] || '#ffffff', cls: clsKey || '', list: [] };
    if (ranged) spawn(SHOTK[clsKey] || 'shotfire', { ...o, dur: 0.58 });
    else spawn('slash', { ...o, dur: 0.44 });
  }

  function hitFx(x, y, col, crit = false) {
    spawn('hit', { x, y, col: col || '#fff2c0', crit, dur: crit ? 0.38 : 0.26 });
  }

  function update(dt) {
    for (let i = VF.length - 1; i >= 0; i--) {
      VF[i].t += dt;
      if (VF[i].t >= VF[i].dur) VF.splice(i, 1);
    }
    for (let i = DECALS.length - 1; i >= 0; i--) {
      DECALS[i].t += dt;
      if (DECALS[i].t >= DECALS[i].dur) DECALS.splice(i, 1);
    }
    for (let i = postFlares.length - 1; i >= 0; i--) {
      postFlares[i].t += dt;
      if (postFlares[i].t >= postFlares[i].dur) postFlares.splice(i, 1);
    }
    for (let i = postChromas.length - 1; i >= 0; i--) {
      postChromas[i].t += dt;
      if (postChromas[i].t >= postChromas[i].dur) postChromas.splice(i, 1);
    }
    SHK.t = Math.max(0, SHK.t - dt);
    postVignette.a = Math.max(0, postVignette.a - dt * 0.65);
    postFlash.a = Math.max(0, postFlash.a - dt * 1.15);
  }

  function shakeOff() {
    if (SHK.t <= 0) return [0, 0];
    const k = SHK.t / (SHK.maxT || 0.3);
    const amp = SHK.a * k * k;
    return [
      (Math.random() - 0.5) * 2 * amp + SHK.dx * amp * 0.55,
      (Math.random() - 0.5) * 2 * amp + SHK.dy * amp * 0.55,
    ];
  }

  function draw(g, front, t, state) {
    const { P, clsKey, skills, totems, cam, Z, shx, shy, night, lite } = state;
    if (!front) {
      postLights.length = 0;
      lastCam = { x: cam.x, y: cam.y, Z, shx, shy, night: night || 0, lite: !!lite };
    }
    const env = { post, shake: addShake, decal: addDecal, lite: !!lite, t };

    g.save();
    g.globalCompositeOperation = 'source-over';
    g.imageSmoothingEnabled = true;

    // Ground decals first, strictly behind all actors
    if (!front) {
      for (const d of DECALS) drawDecal(g, d);
    }

    // Active skill effects
    for (const e of VF) {
      const fn = VK[e.kind];
      if (fn) fn(g, e, front, Math.min(1, e.t / e.dur), env);
    }

    // Totems & traps ground/aura FX
    for (const o of totems) _drawTotemFx(g, o, t, front, post);

    // Persistent hero buff auras
    const dirX = P.flip ? -1 : 1;
    for (const b of P.buffs) {
      const sk = skills.find((s) => s.n === b.id);
      if (!sk || !AU[sk.g]) continue;
      if ((sk.g === 'dome' || sk.g === 'dome2') && b.absorb && P.shield <= 0) continue;
      const k = cl(Math.min((sk.t - b.t) * 3, b.t * 2));
      if (k > 0.005) AU[sk.g](g, front, P.x, P.y, t, k, post, clsKey, dirX);
    }
    g.restore();
    g.globalAlpha = 1;
  }

  /* Post-lighting HDR emissive bloom, anamorphic flares, chromatic rings & vignette */
  function drawPost(g, Cw, Ch) {
    const { x: cx, y: cy, Z, shx, shy, night } = lastCam;
    const boost = 0.68 + night * 0.62; // luminous glow pops softly by day, vividly at night
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = true;

    // 1. Subtle screen-edge vignette tint for ultimates
    if (postVignette.a > 0.006) {
      const r0 = Math.min(Cw, Ch) * 0.34, r1 = Math.hypot(Cw, Ch) * 0.56;
      const q = g.createRadialGradient(Cw / 2, Ch / 2, r0, Cw / 2, Ch / 2, r1);
      q.addColorStop(0, 'rgba(0,0,0,0)');
      q.addColorStop(1, hexA(postVignette.col, postVignette.a));
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = q;
      g.fillRect(0, 0, Cw, Ch);
    }

    // 2. Post-light additive emissive bloom pools (world -> screen)
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < postLights.length; i++) {
      const [wx, wy, r, col, a] = postLights[i];
      const sx = (wx - cx + shx) * Z, sy = (wy - cy + shy) * Z, sr = r * Z;
      if (sx + sr < 0 || sx - sr > Cw || sy + sr < 0 || sy - sr > Ch) continue;
      g.globalAlpha = cl(a * boost);
      g.drawImage(glowSpr(col), sx - sr, sy - sr, sr * 2, sr * 2);
    }

    // 3. Sleek anamorphic horizontal lens-flare streaks on crits & ultimates
    for (const fl of postFlares) {
      const u = fl.t / fl.dur;
      const al = Math.pow(1 - u, 1.55) * fl.a;
      const sx = (fl.wx - cx + shx) * Z, sy = (fl.wy - cy + shy) * Z;
      const sr = fl.r * Z * (0.62 + eo3(u) * 0.25);
      g.save();
      g.translate(sx, sy);
      g.scale(fl.stretch * (0.88 + u * 0.28), 0.38 * (1 - u * 0.4));
      g.globalAlpha = cl(al * 0.72);
      g.drawImage(starSpr(fl.col), -sr, -sr, sr * 2, sr * 2);
      g.restore();
    }

    // 4. Chromatic aberration shockwave rings on heavy impacts
    for (const ch of postChromas) {
      const u = ch.t / ch.dur;
      const al = (1 - u) * ch.a * 0.7;
      const sx = (ch.wx - cx + shx) * Z, sy = (ch.wy - cy + shy) * Z;
      const r = lerp(ch.r0, ch.r1, eo3(u)) * Z;
      const off = (1 - u) * 2.2 * Z;
      g.lineWidth = Math.max(1, 2.2 * (1 - u) * Z * 0.55);
      g.globalAlpha = cl(al * 0.65);
      g.strokeStyle = '#ff4060';
      g.beginPath(); g.ellipse(sx - off, sy, r, r * 0.54, 0, 0, TAU); g.stroke();
      g.strokeStyle = '#40d8ff';
      g.beginPath(); g.ellipse(sx + off, sy, r, r * 0.54, 0, 0, TAU); g.stroke();
      g.globalAlpha = cl(al * 0.85);
      g.strokeStyle = '#ffffff';
      g.beginPath(); g.ellipse(sx, sy, r, r * 0.54, 0, 0, TAU); g.stroke();
    }

    // 5. Brief silky screen impact flash
    if (postFlash.a > 0.006) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = cl(postFlash.a);
      g.fillStyle = postFlash.col;
      g.fillRect(0, 0, Cw, Ch);
    }
    g.restore();
  }

  function clear() {
    VF.length = 0;
    DECALS.length = 0;
    postLights.length = 0;
    postFlares.length = 0;
    postChromas.length = 0;
    postVignette.a = 0;
    postFlash.a = 0;
    SHK.t = 0;
  }

  return {
    VF, DECALS, VK, AU, SKDUR,
    spawn, addDecal, addShake, skillFx, attackFx, hitFx,
    update, shakeOff, draw, drawPost,
    drawTotemFx: (g, o, t, front) => _drawTotemFx(g, o, t, front, post),
    drawTotemBody: _drawTotemBody,
    clear,
  };
}
