/* ===== 3D / HDR VFX CORE ENGINE =====
   High-DPI layered Canvas 2D VFX renderer with:
   - True 3D isometric-perspective projection & front/back actor Z-splitting
   - Shaded 3D procedural meshes (geodesic dome, faceted crystal, magma rock,
     octahedron, kite shield, forged sword, dagger, battle axe)
   - Tapered variable-width polygon slash & 3D ribbon strips (with contrast rim)
   - Recursive midpoint-displacement branching lightning
   - Pre-baked 256x256 procedural rune/magic-circle sigil textures
   - Pure-hue Gaussian glow, organic smoke puff, 4-point star flare caches
   - Animated 3D-oriented creatures (galloping spectral wolf, seraphic wings,
     soaring dove, sculpted crimson reaper skull)
   - Post-lighting HDR bloom queue, chromatic rings, flares & vignette pulse
*/

export const TAU = Math.PI * 2;
export const PI = Math.PI;
export const TILT = 0.50;   // isometric Y-depth foreshortening
export const VERT = 0.92;   // vertical Z-height projection scale

/* --- math & deterministic RNG --- */
export const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const ei = (p) => p * p;
export const eo = (p) => 1 - (1 - p) * (1 - p);
export const eo3 = (p) => 1 - (1 - p) * (1 - p) * (1 - p);
export const ei3 = (p) => p * p * p;
export const sm = (p) => p * p * (3 - 2 * p);
export const eob = (p) => { const c = 1.70158; const u = p - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
export const rr = (s, i) => {
  const v = Math.sin(s * 12.9898 + i * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/* --- color helpers --- */
const RGB_CACHE = Object.create(null);
export function parseRgb(hex) {
  let r = RGB_CACHE[hex];
  if (r) return r;
  if (hex && hex.startsWith('rgb')) {
    const m = hex.match(/\d+/g);
    r = m ? [+m[0], +m[1], +m[2]] : [255, 255, 255];
    RGB_CACHE[hex] = r;
    return r;
  }
  let h = (hex || '#ffffff').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  r = [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
  RGB_CACHE[hex] = r;
  return r;
}

export function hexA(hex, a) {
  const [r, g, b] = parseRgb(hex);
  return `rgba(${r},${g},${b},${cl(a).toFixed(3)})`;
}

export function shadeHex(hex, k, a = 1) {
  const [r, g, b] = parseRgb(hex);
  const f = (v) => Math.round(cl(k >= 0 ? v + (255 - v) * k : v * (1 + k), 0, 255));
  return `rgba(${f(r)},${f(g)},${f(b)},${cl(a).toFixed(3)})`;
}

export function mixRgb(h1, h2, t, a = 1) {
  const c1 = parseRgb(h1), c2 = parseRgb(h2), u = cl(t);
  return `rgba(${Math.round(c1[0] + (c2[0] - c1[0]) * u)},${Math.round(c1[1] + (c2[1] - c1[1]) * u)},${Math.round(c1[2] + (c2[2] - c1[2]) * u)},${cl(a).toFixed(3)})`;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/* --- sprite caches (pure-hue glow, organic smoke, 4-point star flare) --- */
const GLOW_CACHE = Object.create(null);
const SMOKE_CACHE = Object.create(null);
const STAR_CACHE = Object.create(null);
const SIGIL_CACHE = Object.create(null);

export function glowSpr(col) {
  let c = GLOW_CACHE[col];
  if (c) return c;
  c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  const q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  // Pure saturated hue falloff (no muddy white center when used in source-over)
  q.addColorStop(0, hexA(col, 1));
  q.addColorStop(0.18, hexA(col, 0.85));
  q.addColorStop(0.45, hexA(col, 0.32));
  q.addColorStop(0.75, hexA(col, 0.08));
  q.addColorStop(1, hexA(col, 0));
  g.fillStyle = q;
  g.fillRect(0, 0, 64, 64);
  GLOW_CACHE[col] = c;
  return c;
}

export function smokeSpr(col) {
  let c = SMOKE_CACHE[col];
  if (c) return c;
  c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  const lobes = [[32, 32, 22, 0.72], [23, 30, 16, 0.55], [41, 29, 17, 0.52], [30, 22, 15, 0.45], [35, 39, 15, 0.42]];
  for (const [x, y, r, al] of lobes) {
    const q = g.createRadialGradient(x, y, r * 0.08, x, y, r);
    q.addColorStop(0, hexA(col, al));
    q.addColorStop(0.55, hexA(col, al * 0.42));
    q.addColorStop(1, hexA(col, 0));
    g.fillStyle = q;
    g.fillRect(0, 0, 64, 64);
  }
  SMOKE_CACHE[col] = c;
  return c;
}

export function starSpr(col) {
  let c = STAR_CACHE[col];
  if (c) return c;
  c = makeCanvas(64, 64);
  const g = c.getContext('2d');
  g.translate(32, 32);
  g.globalCompositeOperation = 'lighter';
  // Tight jewel-like central halo
  const q = g.createRadialGradient(0, 0, 0, 0, 0, 14);
  q.addColorStop(0, 'rgba(255,255,255,0.92)');
  q.addColorStop(0.28, hexA(col, 0.48));
  q.addColorStop(1, hexA(col, 0));
  g.fillStyle = q;
  g.fillRect(-16, -16, 32, 32);
  // 4-point crisp razor diamond spikes
  const spike = (len, w, clr, al) => {
    g.globalAlpha = al;
    g.fillStyle = clr;
    for (let k = 0; k < 2; k++) {
      g.save();
      if (k) g.rotate(PI / 2);
      g.beginPath();
      g.moveTo(-len, 0);
      g.quadraticCurveTo(0, -w, 0, -w * 0.35);
      g.quadraticCurveTo(0, -w, len, 0);
      g.quadraticCurveTo(0, w, 0, w * 0.35);
      g.quadraticCurveTo(0, w, -len, 0);
      g.fill();
      g.restore();
    }
  };
  spike(30, 2.0, col, 0.8);
  spike(23, 0.85, '#ffffff', 0.94);
  STAR_CACHE[col] = c;
  return c;
}

/* --- pre-baked ornate 256x256 procedural magic circles / sigils --- */
export function sigilSpr(style, col, col2 = '#ffffff') {
  const key = `${style}|${col}|${col2}`;
  let c = SIGIL_CACHE[key];
  if (c) return c;
  const S = 256, H = S / 2, R = 112;
  c = makeCanvas(S, S);
  const g = c.getContext('2d');
  g.translate(H, H);
  g.lineCap = 'round';
  g.lineJoin = 'round';

  const circle = (r, lw, clr, al, dash) => {
    g.save();
    g.globalAlpha = al;
    g.strokeStyle = clr;
    g.lineWidth = lw;
    if (dash) g.setLineDash(dash);
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
    g.restore();
  };
  const poly = (n, r, rot, lw, clr, al, step = 1) => {
    g.save();
    g.globalAlpha = al;
    g.strokeStyle = clr;
    g.lineWidth = lw;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = rot + (i * step * TAU) / n;
      const px = Math.cos(a) * r, py = Math.sin(a) * r;
      i ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.stroke();
    g.restore();
  };
  const runeTicks = (n, r0, r1, lw, clr, al) => {
    g.save();
    g.globalAlpha = al;
    g.strokeStyle = clr;
    g.lineWidth = lw;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      g.beginPath();
      g.moveTo(ca * r0, sa * r0);
      g.lineTo(ca * r1, sa * r1);
      // Mini rune crossbar
      if (i % 2 === 0) {
        const rm = (r0 + r1) * 0.5, tx = -sa * 3.5, ty = ca * 3.5;
        g.moveTo(ca * rm - tx, sa * rm - ty);
        g.lineTo(ca * rm + tx, sa * rm + ty);
      }
      g.stroke();
    }
    g.restore();
  };

  // Subtle ambient rim bloom baked in
  const bg = g.createRadialGradient(0, 0, R * 0.62, 0, 0, R * 1.12);
  bg.addColorStop(0, hexA(col, 0));
  bg.addColorStop(0.72, hexA(col, 0.22));
  bg.addColorStop(0.88, hexA(col, 0.34));
  bg.addColorStop(1, hexA(col, 0));
  g.fillStyle = bg;
  g.fillRect(-H, -H, S, S);

  if (style === 'holy') {
    circle(R, 3.6, col, 0.95);
    circle(R - 7, 1.4, col2, 0.8);
    circle(R - 20, 2.4, col, 0.85);
    circle(R * 0.52, 2.0, col, 0.8);
    runeTicks(24, R - 18, R - 9, 1.8, col2, 0.78);
    // 8-pointed radiant cathedral star
    poly(4, R - 20, 0, 2.6, col2, 0.88);
    poly(4, R - 20, PI / 4, 2.6, col, 0.88);
    // 8 sunburst needles & tiny petal arcs
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      g.save();
      g.rotate(a);
      g.strokeStyle = col2;
      g.lineWidth = 1.8;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.moveTo(R * 0.32, 0);
      g.lineTo(R - 2, 0);
      g.stroke();
      g.beginPath();
      g.arc(R * 0.68, 0, 12, -PI * 0.45, PI * 0.45);
      g.stroke();
      g.restore();
    }
    circle(R * 0.22, 2.2, col2, 0.9);
  } else if (style === 'arcane') {
    circle(R, 3.2, col, 0.95);
    circle(R - 14, 2.2, col2, 0.85);
    circle(R - 19, 1.1, col, 0.7);
    circle(R * 0.56, 2.0, col, 0.82, [10, 6]);
    runeTicks(36, R - 12, R - 3, 1.5, col2, 0.72);
    // Hexagram (two inverted triangles)
    poly(3, R - 16, -PI / 2, 2.8, col2, 0.9);
    poly(3, R - 16, PI / 2, 2.8, col, 0.9);
    // Secondary offset triangles
    poly(3, R * 0.64, -PI / 6, 1.6, col2, 0.65);
    poly(3, R * 0.64, PI / 6, 1.6, col, 0.65);
    // 6 outer astrolabe nodes
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU - PI / 2;
      const px = Math.cos(a) * (R - 16), py = Math.sin(a) * (R - 16);
      g.strokeStyle = col2;
      g.lineWidth = 1.8;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.arc(px, py, 7, 0, TAU);
      g.stroke();
    }
    circle(R * 0.25, 2.2, col2, 0.85);
  } else if (style === 'void') {
    circle(R, 3.2, col, 0.9, [38, 12, 16, 10]);
    circle(R - 10, 1.8, col2, 0.75);
    circle(R - 22, 2.2, col, 0.8, [22, 14]);
    circle(R * 0.5, 2.4, col, 0.78);
    // Sharp eclipsed thorn wedges pointing inward & outward
    for (let i = 0; i < 12; i++) {
      g.save();
      g.rotate((i / 12) * TAU);
      g.fillStyle = i % 2 ? col : col2;
      g.globalAlpha = i % 2 ? 0.82 : 0.68;
      g.beginPath();
      g.moveTo(R + (i % 2 ? 8 : 2), 0);
      g.lineTo(R - 16, -4.5);
      g.lineTo(R - 26, 0);
      g.lineTo(R - 16, 4.5);
      g.closePath();
      g.fill();
      g.restore();
    }
    // Broken star & crescent runes
    poly(5, R - 24, -PI / 2, 2.0, col2, 0.7, 2);
  } else if (style === 'nature') {
    circle(R, 3.2, col, 0.92);
    circle(R - 12, 2.0, col2, 0.8);
    circle(R * 0.58, 2.2, col, 0.8, [14, 8]);
    // 6-petal botanical/tribal mandala
    for (let i = 0; i < 6; i++) {
      g.save();
      g.rotate((i / 6) * TAU);
      g.strokeStyle = col2;
      g.lineWidth = 2.2;
      g.globalAlpha = 0.85;
      g.beginPath();
      g.moveTo(R * 0.22, 0);
      g.quadraticCurveTo(R * 0.6, -24, R - 14, 0);
      g.quadraticCurveTo(R * 0.6, 24, R * 0.22, 0);
      g.stroke();
      // Tribal outer chevron
      g.strokeStyle = col;
      g.beginPath();
      g.moveTo(R - 8, -10);
      g.lineTo(R + 5, 0);
      g.lineTo(R - 8, 10);
      g.stroke();
      g.restore();
    }
    runeTicks(18, R - 11, R - 2, 1.8, col, 0.75);
    poly(6, R * 0.34, 0, 2.2, col2, 0.85);
  } else if (style === 'war') {
    circle(R, 4.8, col, 0.95);
    circle(R - 12, 2.4, col2, 0.85, [18, 8]);
    circle(R * 0.6, 3.2, col, 0.88);
    // 8 brutal outward chevron spikes
    for (let i = 0; i < 8; i++) {
      g.save();
      g.rotate((i / 8) * TAU);
      g.fillStyle = i % 2 ? col2 : col;
      g.globalAlpha = 0.9;
      g.beginPath();
      g.moveTo(R + 10, 0);
      g.lineTo(R - 14, -7);
      g.lineTo(R - 8, 0);
      g.lineTo(R - 14, 7);
      g.closePath();
      g.fill();
      g.restore();
    }
    poly(4, R * 0.62, PI / 4, 3.2, col2, 0.8);
  } else {
    // 'steel' (Dancer / Archer)
    circle(R, 2.4, col, 0.92);
    circle(R - 8, 1.2, col2, 0.85, [12, 8]);
    circle(R * 0.66, 1.8, col, 0.78);
    // 8 slender compass blades & wind arcs
    for (let i = 0; i < 8; i++) {
      g.save();
      g.rotate((i / 8) * TAU);
      g.strokeStyle = i % 2 ? col : col2;
      g.lineWidth = i % 2 ? 1.5 : 2.2;
      g.globalAlpha = 0.88;
      g.beginPath();
      g.moveTo(R * 0.36, 0);
      g.lineTo(R + (i % 2 ? 0 : 7), 0);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, R - 18, 0.08, 0.56);
      g.stroke();
      g.restore();
    }
    poly(8, R * 0.36, 0, 1.6, col2, 0.8);
  }

  // Crisp inner white highlight pass
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 0.28;
  g.drawImage(c, -H, -H);
  SIGIL_CACHE[key] = c;
  return c;
}

/* --- primitive 2D drawing helpers --- */
export function GL(g, x, y, r, col, a = 1, add = true) {
  if (a <= 0.004 || r <= 0.1) return;
  const prev = g.globalCompositeOperation;
  g.globalCompositeOperation = add ? 'lighter' : 'source-over';
  g.globalAlpha = cl(a);
  g.drawImage(glowSpr(col), x - r, y - r, r * 2, r * 2);
  g.globalCompositeOperation = prev;
  g.globalAlpha = 1;
}

export function SMOKE(g, x, y, r, col, a = 0.5, rot = 0) {
  if (a <= 0.004 || r <= 0.2) return;
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  g.globalAlpha = cl(a);
  g.globalCompositeOperation = 'source-over';
  g.drawImage(smokeSpr(col), -r, -r, r * 2, r * 2);
  g.restore();
}

export function STAR(g, x, y, r, col, a = 1, rot = 0, stretchX = 1) {
  if (a <= 0.004 || r <= 0.2) return;
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  if (stretchX !== 1) g.scale(stretchX, 1);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = cl(a);
  g.drawImage(starSpr(col), -r, -r, r * 2, r * 2);
  g.restore();
}

export function SIGIL(g, x, y, r, rot, style, col, col2, a = 1, darkUnder = 0.35, tilt = TILT) {
  if (a <= 0.004 || r <= 0.5) return;
  const img = sigilSpr(style, col, col2);
  g.save();
  g.translate(x, y);
  g.scale(1, tilt);
  if (darkUnder > 0) {
    // Subtle dark disc under-rim so bright sigils pop on sunlit terrain
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = cl(a * darkUnder);
    const dq = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.05);
    dq.addColorStop(0, 'rgba(6,4,10,0.0)');
    dq.addColorStop(0.75, 'rgba(6,4,10,0.55)');
    dq.addColorStop(1, 'rgba(6,4,10,0.0)');
    g.fillStyle = dq;
    g.beginPath();
    g.arc(0, 0, r * 1.05, 0, TAU);
    g.fill();
  }
  g.rotate(rot);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = cl(a);
  const sz = r * 2.28;
  g.drawImage(img, -sz / 2, -sz / 2, sz, sz);
  g.restore();
}

export function RING(g, x, y, rx, ry, col, lw, a, a0 = 0, a1 = TAU, add = true) {
  if (a <= 0.004 || rx <= 0.1 || ry <= 0.05 || lw <= 0.05) return;
  g.save();
  g.globalCompositeOperation = add ? 'lighter' : 'source-over';
  g.globalAlpha = cl(a);
  g.strokeStyle = col;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, a0, a1);
  g.stroke();
  g.restore();
}

export function HALF(g, front, x, y, rx, ry, col, lw, a, add = true) {
  RING(g, x, y, rx, ry, col, lw, a, front ? 0 : PI, front ? PI : TAU, add);
}

export function SEG(g, x1, y1, x2, y2, col, w, a = 1, add = true) {
  if (a <= 0.004 || w <= 0.04) return;
  g.save();
  g.globalCompositeOperation = add ? 'lighter' : 'source-over';
  g.globalAlpha = cl(a);
  g.strokeStyle = col;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  g.restore();
}

export function FLASH(g, x, y, r, col, a = 1, star = true, rot = 0) {
  if (a <= 0.004 || r <= 0.2) return;
  GL(g, x, y, r * 1.15, col, a * 0.85, true);
  GL(g, x, y, r * 0.55, '#ffffff', a * 0.9, true);
  if (star) STAR(g, x, y, r * 1.05, col, a * 0.92, rot);
}

export function P3(g, front, x, y, z, r, col, a = 1, add = true) {
  if ((z >= 0) !== front) return;
  GL(g, x, y, r * (1 + z * 0.22), col, a, add);
}

/* --- shockwave ring (with dark rim + colored glow + bright core) --- */
export function SHOCK(g, x, y, r, col, a = 1, lw = 2.6, tilt = TILT) {
  if (a <= 0.004 || r <= 0.3) return;
  const ry = r * tilt;
  RING(g, x, y, r, ry, shadeHex(col, -0.78), lw * 2.1, a * 0.36, 0, TAU, false);
  RING(g, x, y, r, ry, col, lw * 1.5, a * 0.78, 0, TAU, true);
  RING(g, x, y, r * 0.985, ry * 0.985, '#ffffff', lw * 0.45, a * 0.92, 0, TAU, true);
}

/* --- true 3D isometric-perspective projection & math --- */
export function rot3(x, y, z, rx, ry, rz) {
  let x1 = x, y1 = y, z1 = z;
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz), nx = x1 * c - y1 * s; y1 = x1 * s + y1 * c; x1 = nx; }
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx), ny = y1 * c - z1 * s; z1 = y1 * s + z1 * c; y1 = ny; }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry), nx = x1 * c + z1 * s; z1 = -x1 * s + z1 * c; x1 = nx; }
  return [x1, y1, z1];
}

export function proj3(wx, wy, wz, ox, oy, persp = 0.0024) {
  const s = 1 / Math.max(0.45, 1 - wy * persp);
  return [ox + wx * s, oy + (wy * TILT - wz * VERT) * s, wy, s];
}

/* --- procedural 3D meshes --- */
function makeIcosahedron(subdiv = 0, hemi = false, perturb = 0) {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; });
  let faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let s = 0; s < subdiv; s++) {
    const mid = new Map();
    const getM = (a, b) => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (mid.has(k)) return mid.get(k);
      const va = verts[a], vb = verts[b];
      const m = [va[0] + vb[0], va[1] + vb[1], va[2] + vb[2]];
      const l = Math.hypot(m[0], m[1], m[2]);
      const idx = verts.length;
      verts.push([m[0] / l, m[1] / l, m[2] / l]);
      mid.set(k, idx);
      return idx;
    };
    const nf = [];
    for (const [a, b, c] of faces) {
      const ab = getM(a, b), bc = getM(b, c), ca = getM(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nf;
  }
  if (hemi) {
    // Clamp slightly below equator to 0 for crisp dome rim
    verts = verts.map(([x, y, z]) => [x, y, z < 0 ? 0 : z]);
    faces = faces.filter(([a, b, c]) => (verts[a][2] + verts[b][2] + verts[c][2]) > 0.08);
  }
  if (perturb) {
    verts = verts.map(([x, y, z], i) => {
      const d = 1 + (Math.sin(i * 17.3 + x * 5.1) * Math.cos(y * 7.7 - z * 4.3)) * perturb;
      return [x * d, y * d, z * d];
    });
  }
  return { verts, faces };
}

function makeCrystal(sides = 6, top = 1.9, mid = 0.55, bot = 0.0) {
  const verts = [[0, 0, top], [0, 0, bot]];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU;
    verts.push([Math.cos(a) * 0.42, Math.sin(a) * 0.42, mid]);
  }
  const faces = [];
  for (let i = 0; i < sides; i++) {
    const a = 2 + i, b = 2 + ((i + 1) % sides);
    faces.push([0, a, b]);
    if (bot < mid - 0.01) faces.push([1, b, a]);
  }
  return { verts, faces };
}

function makeOcta() {
  return {
    verts: [[0, 0, 1.35], [0, 0, -1.35], [0.75, 0, 0], [0, 0.75, 0], [-0.75, 0, 0], [0, -0.75, 0]],
    faces: [[0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 2], [1, 3, 2], [1, 4, 3], [1, 5, 4], [1, 2, 5]],
  };
}

function makeShield() {
  // Beveled kite crest shield facing +Y, up +Z
  const verts = [
    [-0.78, 0, 0.95], [0.78, 0, 0.95], [0.82, 0, 0.15], [0.46, 0, -0.58], [0, 0, -1.15],
    [-0.46, 0, -0.58], [-0.82, 0, 0.15], [0, 0.34, 0.22], [0, 0.26, 0.88], [0, 0.20, -0.82],
  ];
  const faces = [
    [8, 7, 0], [8, 1, 7], [7, 2, 1], [7, 3, 2], [7, 9, 3], [9, 4, 3],
    [9, 5, 4], [7, 5, 9], [7, 6, 5], [7, 0, 6],
  ];
  return { verts, faces };
}

export const MESH = {
  DOME: makeIcosahedron(1, true, 0),
  ROCK: makeIcosahedron(1, false, 0.26),
  SPIKE: makeCrystal(6, 2.2, 0.28, -0.05),
  GEM: makeCrystal(6, 1.55, 0.0, -1.55),
  OCTA: makeOcta(),
  SHIELD: makeShield(),
};

// Light direction (upper-left-front) normalized
const LD = (() => { const x = -0.45, y = 0.55, z = 0.70, l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; })();
// View direction roughly (0, 0.86, 0.50)
const VD = [0, 0.86, 0.50];

/**
 * Render a 3D mesh with directional shading, Fresnel rim glow, optional
 * glowing wireframe lattice, and exact front/back depth split.
 */
export function drawMesh3D(g, mesh, ox, oy, oz, opts = {}) {
  const {
    sx = 12, sy = sx, sz = sx,
    rx = 0, ry = 0, rz = 0,
    front = null, // null = draw both; true = front (y>=0); false = back (y<0)
    col = '#7ae0ff',
    dark = shadeHex(col, -0.68),
    rim = '#ffffff',
    alpha = 1,
    translucent = false,
    wire = null,
    wireW = 0.55,
    wireA = 0.65,
    wireAdd = true,
    cull = true,
    emissive = 0,
    scanZ = -99, // optional animated Fresnel scan band height in local [-1..1]
    scanCol = '#ffffff',
    crackCol = null, // optional magma/energy crack stroke between dark facets
    persp = 0.0024,
    depthBias = 0,
  } = opts;
  if (alpha <= 0.004) return;

  const tv = mesh.verts.length;
  const wx = new Float32Array(tv), wy = new Float32Array(tv), wz = new Float32Array(tv);
  const px = new Float32Array(tv), py = new Float32Array(tv);
  const lx = new Float32Array(tv), lz = new Float32Array(tv);
  for (let i = 0; i < tv; i++) {
    const v = mesh.verts[i];
    lx[i] = v[0];
    lz[i] = v[2];
    const [x, y, z] = rot3(v[0] * sx, v[1] * sy, v[2] * sz, rx, ry, rz);
    wx[i] = x;
    wy[i] = y;
    wz[i] = z + oz;
    const [sx0, sy0] = proj3(x, y, z + oz, ox, oy, persp);
    px[i] = sx0;
    py[i] = sy0;
  }

  const tris = [];
  for (let fi = 0; fi < mesh.faces.length; fi++) {
    const f = mesh.faces[fi];
    const a = f[0], b = f[1], c = f[2];
    const cy = (wy[a] + wy[b] + wy[c]) / 3 + depthBias;
    if (front !== null && (cy >= 0) !== front) continue;
    // Face normal in world space
    const ux = wx[b] - wx[a], uy = wy[b] - wy[a], uz = wz[b] - wz[a];
    const vx = wx[c] - wx[a], vy = wy[c] - wy[a], vz = wz[c] - wz[a];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const ndv = nx * VD[0] + ny * VD[1] + nz * VD[2];
    if (cull && !translucent && ndv <= -0.04) continue;
    tris.push([cy, a, b, c, nx, ny, nz, Math.abs(ndv), (lz[a] + lz[b] + lz[c]) / 3, fi]);
  }
  tris.sort((p, q) => p[0] - q[0]);

  g.save();
  g.lineJoin = 'round';
  for (const [, a, b, c, nx, ny, nz, absNdv, localZ, fi] of tris) {
    const ndl = cl((nx * LD[0] + ny * LD[1] + nz * LD[2]) * 0.55 + 0.45);
    const fres = Math.pow(cl(1 - absNdv), translucent ? 1.85 : 2.6);
    g.beginPath();
    g.moveTo(px[a], py[a]);
    g.lineTo(px[b], py[b]);
    g.lineTo(px[c], py[c]);
    g.closePath();

    if (translucent) {
      const scan = Math.exp(-Math.pow((localZ - scanZ) * 4.5, 2));
      const fa = alpha * (0.08 + fres * 0.46 + scan * 0.34);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = mixRgb(dark, col, 0.35 + ndl * 0.5, fa * 0.65);
      g.fill();
      if (fres > 0.25 || scan > 0.15) {
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = mixRgb(col, scan > 0.25 ? scanCol : rim, fres * 0.55 + scan * 0.65, alpha * (fres * 0.36 + scan * 0.42));
        g.fill();
      }
      if (wire) {
        g.globalCompositeOperation = wireAdd ? 'lighter' : 'source-over';
        g.strokeStyle = hexA(wire, alpha * (wireA * (0.35 + fres * 0.65) + scan * 0.55));
        g.lineWidth = wireW * (1 + scan * 0.7);
        g.stroke();
      }
    } else {
      const lit = cl(ndl * 0.78 + emissive * 0.35 + fres * 0.22);
      g.globalCompositeOperation = 'source-over';
      let fill = lit > 0.72 ? mixRgb(col, rim, (lit - 0.72) * 2.2, alpha) : mixRgb(dark, col, lit / 0.72, alpha);
      if (crackCol && (fi % 7 === 0)) fill = mixRgb(dark, crackCol, 0.28 + emissive * 0.32, alpha);
      g.fillStyle = fill;
      g.fill();
      if (crackCol) {
        if (fi % 3 === 0) {
          g.globalCompositeOperation = 'lighter';
          g.strokeStyle = hexA(crackCol, alpha * (0.48 + emissive * 0.42));
          g.lineWidth = wireW || 0.85;
          g.stroke();
        } else {
          g.globalCompositeOperation = 'source-over';
          g.strokeStyle = hexA('#0e0706', alpha * 0.65);
          g.lineWidth = 0.55;
          g.stroke();
        }
      } else if (wire) {
        g.globalCompositeOperation = wireAdd ? 'lighter' : 'source-over';
        g.strokeStyle = hexA(wire, alpha * wireA);
        g.lineWidth = wireW;
        g.stroke();
      }
    }
  }
  g.restore();
}

/* --- 3D tilted astrolabe ring / glowing halo band --- */
export function RING3D(g, front, ox, oy, oz, r, rx, ry, rz, col, col2, lw, a = 1, a0 = 0, a1 = TAU, segs = 36, ticks = 0) {
  if (a <= 0.004 || r <= 0.3) return;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const ang = a0 + ((a1 - a0) * i) / segs;
    const [wx, wy, wz] = rot3(Math.cos(ang) * r, Math.sin(ang) * r, 0, rx, ry, rz);
    const [sx, sy, depth] = proj3(wx, wy, wz + oz, ox, oy);
    pts.push([sx, sy, depth, ang, wx, wy, wz]);
  }
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const strokeRuns = (clr, w, al, add) => {
    g.globalCompositeOperation = add ? 'lighter' : 'source-over';
    g.globalAlpha = cl(al);
    g.strokeStyle = clr;
    g.lineWidth = w;
    let drawing = false;
    g.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const ok = front === null || (pts[i][2] >= 0) === front;
      if (ok) {
        if (!drawing) { g.moveTo(pts[i][0], pts[i][1]); drawing = true; }
        else g.lineTo(pts[i][0], pts[i][1]);
      } else {
        drawing = false;
      }
    }
    g.stroke();
  };
  strokeRuns(shadeHex(col, -0.75), lw * 2.2, a * 0.28, false);
  strokeRuns(col, lw * 1.45, a * 0.8, true);
  strokeRuns(col2 || '#ffffff', lw * 0.45, a * 0.92, true);

  if (ticks > 0) {
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = col2 || '#ffffff';
    g.lineWidth = Math.max(0.45, lw * 0.42);
    g.globalAlpha = cl(a * 0.72);
    for (let i = 0; i < ticks; i++) {
      const ang = (i / ticks) * TAU;
      const [x1, y1, z1] = rot3(Math.cos(ang) * (r * 0.86), Math.sin(ang) * (r * 0.86), 0, rx, ry, rz);
      const [x2, y2, z2] = rot3(Math.cos(ang) * (r * 1.08), Math.sin(ang) * (r * 1.08), 0, rx, ry, rz);
      const p1 = proj3(x1, y1, z1 + oz, ox, oy);
      if (front !== null && (p1[2] >= 0) !== front) continue;
      const p2 = proj3(x2, y2, z2 + oz, ox, oy);
      g.beginPath();
      g.moveTo(p1[0], p1[1]);
      g.lineTo(p2[0], p2[1]);
      g.stroke();
    }
  }
  g.restore();
}

/* --- tapered variable-width polygon ribbon (razor-sharp slashes & wind trails) --- */
export function RIBBON(g, pts, col, a = 1, opts = {}) {
  // pts: array of [x, y, halfWidth]
  const n = pts.length;
  if (n < 2 || a <= 0.004) return;
  const {
    dark = shadeHex(col, -0.82),
    darkA = 0.42,
    core = '#ffffff',
    coreScale = 0.34,
    outerScale = 1.65,
    outerA = 0.42,
  } = opts;

  const buildPoly = (scale) => {
    const left = [], right = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const prev = pts[i > 0 ? i - 1 : i];
      const next = pts[i < n - 1 ? i + 1 : i];
      let dx = next[0] - prev[0], dy = next[1] - prev[1];
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      const nx = -dy, ny = dx;
      const w = p[2] * scale;
      left.push([p[0] + nx * w, p[1] + ny * w]);
      right.push([p[0] - nx * w, p[1] - ny * w]);
    }
    g.beginPath();
    g.moveTo(left[0][0], left[0][1]);
    for (let i = 1; i < n; i++) g.lineTo(left[i][0], left[i][1]);
    for (let i = n - 1; i >= 0; i--) g.lineTo(right[i][0], right[i][1]);
    g.closePath();
  };

  // Gradient along start->end for lush fade-in tail to blazing head
  const p0 = pts[0], p1 = pts[n - 1];
  const makeGrad = (clr, al0, al1) => {
    const gr = g.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
    gr.addColorStop(0, hexA(clr, al0));
    gr.addColorStop(0.45, hexA(clr, al1 * 0.72));
    gr.addColorStop(0.88, hexA(clr, al1));
    gr.addColorStop(1, hexA(clr, al1 * 0.2));
    return gr;
  };

  g.save();
  if (darkA > 0) {
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = dark;
    g.globalAlpha = cl(a * darkA);
    buildPoly(outerScale * 0.92);
    g.fill();
  }
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 1;
  g.fillStyle = makeGrad(col, 0, a * outerA);
  buildPoly(outerScale);
  g.fill();

  g.fillStyle = makeGrad(col, 0, a * 0.92);
  buildPoly(1.0);
  g.fill();

  if (coreScale > 0) {
    g.fillStyle = makeGrad(core, 0, a * 0.98);
    buildPoly(coreScale);
    g.fill();
  }
  g.restore();
}

/* --- dramatic crescent arc slash (2D/3D tilted, needle tip & swept belly) --- */
export function SLASH(g, cx, cy, rx, ry, rot, a0, a1, head, tail, col, maxW, a = 1, opts = {}) {
  const h = cl(head), tl = cl(tail);
  if (h - tl <= 0.02 || a <= 0.004) return;
  const N = opts.segs || 24;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N; // 0=tail, 1=head
    const u = tl + (h - tl) * f;
    const ang = a0 + (a1 - a0) * u;
    const lx = Math.cos(ang) * rx, ly = Math.sin(ang) * ry;
    const sx = cx + lx * cr - ly * sr;
    const sy = cy + lx * sr + ly * cr;
    // Crescent profile: sleek tail taper, full sweeping belly near 0.72, razor needle tip
    const env = Math.pow(f, 0.9) * Math.pow(1 - Math.pow(f, 3.2), 0.52);
    pts.push([sx, sy, maxW * env * 1.15]);
  }
  RIBBON(g, pts, col, a, opts);
}

/* --- 3D horizontal swirling cyclone slash arc (exact front/back Z split) --- */
export function ARC3D(g, front, ox, oy, oz, r, rx, ry, a0, span, col, maxW, a = 1, opts = {}) {
  if (a <= 0.004 || span <= 0.05) return;
  const N = opts.segs || 26;
  const runs = [];
  let cur = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N;
    const ang = a0 + span * f;
    const [wx, wy, wz] = rot3(Math.cos(ang) * r, Math.sin(ang) * r, 0, rx, ry, 0);
    const [sx, sy, depth] = proj3(wx, wy, wz + oz, ox, oy);
    const ok = front === null || (depth >= 0) === front;
    const env = Math.sin(f * PI) * (0.45 + 0.55 * f);
    if (ok) cur.push([sx, sy, maxW * env]);
    else if (cur.length >= 2) { runs.push(cur); cur = []; }
    else cur = [];
  }
  if (cur.length >= 2) runs.push(cur);
  for (const run of runs) RIBBON(g, run, col, a, opts);
}

/* --- 3D helical energy ribbon spiraling around a vertical axis --- */
export function HELIX3D(g, front, ox, oy, h, r0, r1, turns, phase, col, maxW, a = 1, opts = {}) {
  if (a <= 0.004 || h <= 0.5) return;
  const N = opts.segs || 34;
  const zOff = opts.zOff || 0;
  const runs = [];
  let cur = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N;
    const ang = phase + f * TAU * turns;
    const r = lerp(r0, r1, f);
    const [sx, sy, depth] = proj3(Math.cos(ang) * r, Math.sin(ang) * r, zOff + f * h, ox, oy);
    const ok = front === null || (depth >= 0) === front;
    const env = Math.sin(f * PI);
    if (ok) cur.push([sx, sy, maxW * env]);
    else if (cur.length >= 2) { runs.push(cur); cur = []; }
    else cur = [];
  }
  if (cur.length >= 2) runs.push(cur);
  for (const run of runs) RIBBON(g, run, col, a, { darkA: 0.25, ...opts });
}

/* --- recursive midpoint-displacement branching lightning --- */
function buildBolt(x1, y1, x2, y2, disp, seed, depth) {
  if (depth <= 0) return [[x1, y1], [x2, y2]];
  const mx = (x1 + x2) * 0.5, my = (y1 + y2) * 0.5;
  const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l, ny = dx / l;
  const off = (rr(seed, depth * 31 + 7) - 0.5) * 2 * disp;
  const px = mx + nx * off, py = my + ny * off;
  const left = buildBolt(x1, y1, px, py, disp * 0.54, seed * 1.37 + 11.3, depth - 1);
  const right = buildBolt(px, py, x2, y2, disp * 0.54, seed * 1.73 + 29.1, depth - 1);
  left.pop();
  return left.concat(right);
}

export function ZAP(g, x1, y1, x2, y2, col, w, seed, jit = 9, a = 1, branches = 2) {
  if (a <= 0.004) return [];
  const pts = buildBolt(x1, y1, x2, y2, jit, seed, 3);
  const strokePath = (arr, lw, clr, al, add) => {
    g.globalCompositeOperation = add ? 'lighter' : 'source-over';
    g.globalAlpha = cl(al);
    g.strokeStyle = clr;
    g.lineWidth = lw;
    g.beginPath();
    for (let i = 0; i < arr.length; i++) i ? g.lineTo(arr[i][0], arr[i][1]) : g.moveTo(arr[i][0], arr[i][1]);
    g.stroke();
  };
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  strokePath(pts, w * 4.4, shadeHex(col, -0.82), a * 0.28, false);
  strokePath(pts, w * 3.8, col, a * 0.34, true);
  strokePath(pts, w * 1.7, col, a * 0.78, true);
  strokePath(pts, w * 0.62, '#ffffff', a * 0.98, true);

  for (let b = 0; b < branches; b++) {
    const idx = 2 + Math.floor(rr(seed, b * 17 + 3) * (pts.length - 4));
    const p = pts[idx];
    const ang = Math.atan2(y2 - y1, x2 - x1) + (rr(seed, b * 19 + 5) > 0.5 ? 1 : -1) * (0.45 + rr(seed, b * 23) * 0.55);
    const len = Math.hypot(x2 - x1, y2 - y1) * (0.22 + rr(seed, b * 29) * 0.22);
    const bp = buildBolt(p[0], p[1], p[0] + Math.cos(ang) * len, p[1] + Math.sin(ang) * len, jit * 0.45, seed + b * 97, 2);
    strokePath(bp, w * 1.8, col, a * 0.48, true);
    strokePath(bp, w * 0.38, '#ffffff', a * 0.85, true);
  }
  g.restore();
  return pts;
}

/* --- volumetric tapered light pillar with spiraling dust motes --- */
export function PILLAR(g, front, x, y, h, wBot, col, a = 1, t = 0, wTop = wBot * 0.72, col2 = '#ffffff') {
  if (a <= 0.004 || h <= 0.5) return;
  g.save();
  if (!front) {
    // Soft feathered multi-layer atmospheric light shaft (no flat boxy edges)
    g.globalCompositeOperation = 'lighter';
    const bands = [
      [1.45, col, 0.14],
      [0.98, col, 0.24],
      [0.54, col2, 0.34],
      [0.24, '#ffffff', 0.32],
    ];
    for (const [wm, clr, ba] of bands) {
      const q = g.createLinearGradient(0, y - h, 0, y);
      q.addColorStop(0, hexA(clr, 0));
      q.addColorStop(0.28, hexA(clr, ba * 0.45 * a));
      q.addColorStop(0.78, hexA(clr, ba * a));
      q.addColorStop(0.95, hexA(clr, ba * 0.85 * a));
      q.addColorStop(1, hexA(clr, 0));
      g.fillStyle = q;
      g.beginPath();
      g.moveTo(x - wTop * wm, y - h);
      g.lineTo(x + wTop * wm, y - h);
      g.lineTo(x + wBot * wm, y + 2);
      g.lineTo(x - wBot * wm, y + 2);
      g.closePath();
      g.fill();
    }
  } else {
    // Delicate shimmering translucent vertical veil ribbons in front
    g.globalCompositeOperation = 'lighter';
    for (let i = -1; i <= 1; i++) {
      const sh = Math.sin(t * 5.5 + i * 2.1) * 0.35 + 0.65;
      const sx = x + i * wBot * 0.38;
      const sw = wBot * 0.12;
      const qs = g.createLinearGradient(0, y - h * 0.86, 0, y);
      qs.addColorStop(0, hexA(col2, 0));
      qs.addColorStop(0.68, hexA(col2, 0.18 * a * sh));
      qs.addColorStop(1, hexA(col2, 0));
      g.fillStyle = qs;
      g.fillRect(sx - sw / 2, y - h * 0.86, sw, h * 0.86);
    }
  }
  // Rising spiral sparks (both back & front)
  for (let i = 0; i < 14; i++) {
    const u = (t * 0.65 + i * 0.0714) % 1;
    const ph = t * 3.4 + i * 1.15;
    const z = Math.sin(ph);
    if ((z >= 0) !== front) continue;
    const r = lerp(wBot, wTop, u) * (0.92 + (i % 3) * 0.16);
    const env = Math.sin(u * PI);
    GL(g, x + Math.cos(ph) * r, y - u * h, (1.6 + z * 0.5) * env, i % 3 ? col : col2, a * env * (0.6 + 0.4 * z), true);
  }
  g.restore();
}

/* --- radial particle spark burst (normalized progress t0..t0+life) --- */
export function BURST(g, seed, front, x, y, p, t0, life, n, col, spd, grav = 55, sz = 1.6, up = 0.25, col2 = '#ffffff') {
  const u = (p - t0) / life;
  if (u <= 0 || u >= 1) return;
  const al = 1 - u * u;
  for (let i = 0; i < n; i++) {
    const a = rr(seed, i * 3) * TAU;
    const v = spd * (0.35 + rr(seed, i * 3 + 1) * 0.72);
    const elev = up + (rr(seed, i * 3 + 2) - 0.3) * 0.65;
    const z = Math.sin(a);
    if (front !== null && (z >= 0) !== front) continue;
    const px = x + Math.cos(a) * v * u * 0.92;
    const py = y + z * v * u * TILT - elev * v * u * 0.75 + grav * u * u * 0.55;
    const vx = Math.cos(a) * v * 0.92;
    const vy = z * v * TILT - elev * v * 0.75 + grav * u * 1.1;
    const clr = i % 3 === 0 ? col2 : col;
    const tail = 0.055 * (1 - u * 0.4);
    SEG(g, px, py, px - vx * tail, py - vy * tail, clr, sz * (0.75 - u * 0.4), al * 0.88, true);
    GL(g, px, py, sz * (1.25 - u * 0.55), clr, al, true);
  }
}

/* --- 3D-oriented forged blade silhouette (for Thousand Blades / Fan of Knives / Symphony) --- */
export function drawSword2D(g, x, y, ang, scale, col = '#c8f4ff', hilt = '#ffd460', a = 1) {
  if (a <= 0.004) return;
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.scale(scale, scale);
  // Subtle dark outline
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = cl(a * 0.85);
  g.fillStyle = shadeHex(col, -0.78);
  g.beginPath();
  g.moveTo(11, 0);
  g.lineTo(-2, -2.8);
  g.lineTo(-4.5, -1.2);
  g.lineTo(-4.5, 1.2);
  g.lineTo(-2, 2.8);
  g.closePath();
  g.fill();
  // Two-tone beveled steel blade (upper lit, lower tinted)
  g.globalAlpha = cl(a);
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(10, 0);
  g.lineTo(-2.5, -2.1);
  g.lineTo(-3.6, 0);
  g.closePath();
  g.fill();
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(10, 0);
  g.lineTo(-3.6, 0);
  g.lineTo(-2.5, 2.1);
  g.closePath();
  g.fill();
  // Golden crossguard & grip
  g.fillStyle = hilt;
  g.fillRect(-4.6, -3.4, 1.6, 6.8);
  g.fillStyle = shadeHex(hilt, -0.45);
  g.fillRect(-8.2, -0.85, 3.8, 1.7);
  g.fillStyle = hilt;
  g.beginPath();
  g.arc(-8.5, 0, 1.25, 0, TAU);
  g.fill();
  // Additive glint on blade spine
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = cl(a * 0.65);
  g.fillStyle = col;
  g.fillRect(-2, -0.5, 10, 1);
  g.restore();
}

/* --- 3D-oriented spinning battle axe silhouette (for Whirlwind) --- */
export function drawAxe2D(g, x, y, ang, scale, col = '#ff9a50', a = 1) {
  if (a <= 0.004) return;
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.scale(scale, scale);
  g.globalAlpha = cl(a);
  g.fillStyle = '#5a341c';
  g.fillRect(-9, -0.9, 17, 1.8);
  // Twin crescent blades
  for (const s of [-1, 1]) {
    g.fillStyle = '#d8dee8';
    g.beginPath();
    g.moveTo(2, s * 0.8);
    g.quadraticCurveTo(6.5, s * 3.5, 8.5, s * 6.8);
    g.quadraticCurveTo(4.2, s * 7.8, 0.5, s * 5.2);
    g.quadraticCurveTo(1.5, s * 2.8, 2, s * 0.8);
    g.fill();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = col;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(8.5, s * 6.8);
    g.quadraticCurveTo(4.2, s * 7.8, 0.5, s * 5.2);
    g.stroke();
    g.globalCompositeOperation = 'source-over';
  }
  g.restore();
}

/* --- sleek feathered arrow with glowing head --- */
export function drawArrow2D(g, x, y, ang, scale = 1, col = '#ffe9a0', fletch = '#e0483a', a = 1) {
  if (a <= 0.004) return;
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.scale(scale, scale);
  g.globalAlpha = cl(a);
  // Shaft
  g.fillStyle = '#3a2210';
  g.fillRect(-10.5, -0.9, 13, 1.8);
  g.fillStyle = '#f2e2bc';
  g.fillRect(-10, -0.5, 12, 1.0);
  // Fletching feathers
  g.fillStyle = fletch;
  g.beginPath();
  g.moveTo(-7, -0.4); g.lineTo(-11.5, -2.5); g.lineTo(-10, -0.4); g.closePath();
  g.moveTo(-7, 0.4); g.lineTo(-11.5, 2.5); g.lineTo(-10, 0.4); g.closePath();
  g.fill();
  // Broadhead
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(5.6, 0); g.lineTo(0.8, -2.1); g.lineTo(1.8, 0); g.lineTo(0.8, 2.1); g.closePath();
  g.fill();
  g.restore();
  GL(g, x + Math.cos(ang) * 4 * scale, y + Math.sin(ang) * 4 * scale, 4.2 * scale, col, a * 0.65, true);
}

/* --- animated galloping spectral wolf in 3D orbit (Shaman) --- */
export function WOLF3D(g, front, ox, oy, t, k, count, r, col, speed = 1.85) {
  if (k <= 0.004) return;
  for (let w = 0; w < count; w++) {
    const a = t * speed + (w * TAU) / count;
    const z = Math.sin(a);
    if ((z >= 0) !== front) continue;
    const sc = (0.98 + z * 0.18);
    const px = ox + Math.cos(a) * r;
    const py = oy - 6 + z * r * 0.44;
    const dir = -Math.sin(a) >= 0 ? 1 : -1;

    // Flowing misty soul-ribbon trail behind wolf
    const trail = [];
    for (let j = 0; j <= 10; j++) {
      const f = j / 10; // 0=oldest, 1=wolf
      const b = a - (1 - f) * 0.92;
      trail.push([ox + Math.cos(b) * r, oy - 7 + Math.sin(b) * r * 0.44 + Math.sin(t * 10 + j) * 0.8 * (1 - f), 4.0 * f * sc]);
    }
    RIBBON(g, trail, col, k * 0.58, { dark: '#04202c', darkA: 0.26, core: '#ffffff', coreScale: 0.26, outerScale: 1.7, outerA: 0.35 });

    const gait = t * 15 + w * 2.3;
    const bob = Math.sin(gait * 2) * 1.1;
    const fl = Math.sin(gait) * 4.2;
    const fr = Math.sin(gait + 0.8) * 3.8;
    const bl = Math.sin(gait + PI) * 4.4;
    const br = Math.sin(gait + PI + 0.8) * 3.8;
    const tailWag = Math.sin(gait - 1.2) * 2.4;

    g.save();
    g.translate(px, py + bob);
    g.scale(dir * sc, sc);
    // Soft luminous backing
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = cl(k * 0.42);
    g.drawImage(glowSpr(col), -14, -12, 28, 24);

    // Body silhouette gradient with crisp deep-teal contrast rim for daylight clarity
    g.globalCompositeOperation = 'source-over';
    const q = g.createLinearGradient(-10, -7, 10, 6);
    q.addColorStop(0, hexA(col, 0.72 * k));
    q.addColorStop(0.55, mixRgb(col, '#ffffff', 0.52, 0.94 * k));
    q.addColorStop(1, hexA('#ffffff', 0.98 * k));
    g.fillStyle = q;
    g.strokeStyle = hexA('#062a3a', 0.72 * k);
    g.lineWidth = 0.85;

    // Back legs (slightly dimmer)
    const leg = (x0, y0, x1, y1, al) => {
      g.save();
      g.strokeStyle = hexA(col, al * k);
      g.lineWidth = 1.9;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 1, x1, y1);
      g.stroke();
      g.restore();
    };
    leg(-5.2, 0.5, -6.2 + br, 6.2 - Math.max(0, br) * 0.3, 0.55);
    leg(4.8, 0.5, 5.6 + fr, 6.0 - Math.max(0, fr) * 0.3, 0.55);

    // Bushy spectral tail
    g.beginPath();
    g.moveTo(-6.5, -1.5);
    g.quadraticCurveTo(-12.5, -4 + tailWag * 0.5, -15.5, -1.2 + tailWag);
    g.quadraticCurveTo(-11.5, 2.2 + tailWag * 0.4, -6.5, 1.0);
    g.closePath();
    g.fill();

    // Muscular torso + raised wolf head & snout
    g.beginPath();
    g.moveTo(-7.2, -0.5);
    g.quadraticCurveTo(-4, -3.8, 2.5, -3.8);
    g.lineTo(5.6, -5.8); // neck ruff
    g.lineTo(6.8, -8.8); // ear tip
    g.lineTo(8.4, -6.2);
    g.lineTo(12.2, -5.0); // snout
    g.lineTo(11.6, -3.2);
    g.lineTo(8.6, -2.5);
    g.quadraticCurveTo(7.4, 1.4, 4.0, 2.0); // chest
    g.quadraticCurveTo(-1.5, 2.4, -6.2, 1.2); // belly
    g.closePath();
    g.fill();
    g.stroke();

    // Front legs (brighter)
    leg(-4.4, 0.6, -5.4 + bl, 6.4 - Math.max(0, bl) * 0.3, 0.92);
    leg(5.4, 0.4, 6.4 + fl, 6.2 - Math.max(0, fl) * 0.3, 0.92);

    // Glowing eye
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = '#ffffff';
    g.globalAlpha = cl(k);
    g.beginPath();
    g.arc(9.1, -4.9, 0.95, 0, TAU);
    g.fill();
    g.restore();
  }
}

/* --- majestic arched multi-tier feathered seraphic wings (Paladin / Priest) --- */
export function WINGS3D(g, x, y, scale, col, col2, a, t, flap = 0) {
  if (a <= 0.004) return;
  const dark = shadeHex(col, -0.62);
  g.save();
  for (const d of [-1, 1]) {
    g.save();
    g.translate(x + d * 3.2 * scale, y - 1.5 * scale);
    g.scale(d * scale, scale);
    g.rotate(flap * -0.14);

    // Arched upper wing-arm spine: rises from shoulder -> crest -> outer sweep tip
    const ax0 = 0, ay0 = 0;
    const ax1 = 12, ay1 = -16.5 + flap * 1.4;
    const ax2 = 27.5, ay2 = -7.5 + flap * 4.2;
    const spine = (u) => {
      const m = 1 - u;
      return [m * m * ax0 + 2 * m * u * ax1 + u * u * ax2, m * m * ay0 + 2 * m * u * ay1 + u * u * ay2];
    };

    // Soft sculpted backing silhouette so the wing arch reads immediately
    g.globalCompositeOperation = 'source-over';
    const bg = g.createLinearGradient(0, -14, 30, 14);
    bg.addColorStop(0, hexA(col2, 0.88 * a));
    bg.addColorStop(0.55, hexA(col, 0.72 * a));
    bg.addColorStop(1, hexA(col, 0.22 * a));
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(ax0, ay0);
    g.quadraticCurveTo(ax1, ay1 - 1.2, ax2, ay2);
    g.quadraticCurveTo(30, 4 + flap * 2.5, 22, 11 + flap * 1.2);
    g.quadraticCurveTo(13, 13, 4, 8);
    g.closePath();
    g.fill();

    // 3 overlapping tiers of broad curved sweeping plumes hanging along the arched spine
    const tiers = [
      { n: 7, u0: 0.14, u1: 1.0, len0: 11, len1: 20, wid: 3.1, ang0: 1.25, ang1: 0.42, clr: col, rim: col2, al: 0.92 },
      { n: 6, u0: 0.12, u1: 0.86, len0: 8.5, len1: 13.5, wid: 2.7, ang0: 1.18, ang1: 0.56, clr: col2, rim: '#ffffff', al: 0.92 },
      { n: 4, u0: 0.08, u1: 0.62, len0: 6.2, len1: 9.2, wid: 2.2, ang0: 1.05, ang1: 0.68, clr: '#ffffff', rim: '#ffffff', al: 0.88 },
    ];
    for (const tr of tiers) {
      for (let i = 0; i < tr.n; i++) {
        const k = tr.n > 1 ? i / (tr.n - 1) : 0;
        const u = tr.u0 + (tr.u1 - tr.u0) * k;
        const [bx, by] = spine(u);
        const len = lerp(tr.len0, tr.len1, Math.pow(k, 0.72));
        const wid = tr.wid * (1 - k * 0.12);
        const ang = lerp(tr.ang0, tr.ang1, k) + flap * (0.08 + k * 0.14);
        const curve = -wid * 0.75 * (0.6 + k * 0.5);
        g.save();
        g.translate(bx, by);
        g.rotate(ang);
        const fq = g.createLinearGradient(0, 0, len, 0);
        fq.addColorStop(0, hexA(tr.rim, tr.al * a));
        fq.addColorStop(0.55, hexA(tr.clr, tr.al * 0.9 * a));
        fq.addColorStop(1, hexA(tr.clr, tr.al * 0.28 * a));
        g.globalCompositeOperation = 'source-over';
        g.fillStyle = fq;
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(len * 0.48, -wid + curve, len, curve * 0.5);
        g.quadraticCurveTo(len * 0.52, wid * 0.85 + curve, 0, 0.8);
        g.closePath();
        g.fill();
        g.strokeStyle = hexA(dark, 0.36 * a);
        g.lineWidth = 0.55;
        g.stroke();
        // Luminous inner quill line
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = hexA('#ffffff', 0.52 * a);
        g.lineWidth = 0.45;
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(len * 0.5, curve * 0.35, len * 0.82, curve * 0.4);
        g.stroke();
        g.restore();
      }
    }

    // Gleaming golden leading-edge wing crest
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = hexA('#ffffff', 0.85 * a);
    g.lineWidth = 1.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(ax0, ay0);
    g.quadraticCurveTo(ax1, ay1, ax2, ay2);
    g.stroke();
    g.restore();
  }
  g.restore();
  GL(g, x, y - 6 * scale, 16 * scale, col, a * 0.36, true);
}

/* --- soaring luminous dove (Priest Divine Hymn) --- */
export function DOVE3D(g, x, y, ang, scale, col, a, flap) {
  if (a <= 0.004) return;
  g.save();
  g.translate(x, y);
  g.rotate(ang * 0.28);
  g.scale(scale, scale);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = cl(a * 0.45);
  g.drawImage(glowSpr(col), -11, -11, 22, 22);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = cl(a);
  g.strokeStyle = 'rgba(68,46,12,0.52)';
  g.lineWidth = 0.65;
  // Tail fan
  g.fillStyle = mixRgb('#ffffff', col, 0.22, 1);
  g.beginPath();
  g.moveTo(0, 1.4); g.lineTo(-3.2, 5.2); g.lineTo(3.2, 5.2); g.closePath();
  g.fill(); g.stroke();
  // Body
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.ellipse(0, 0, 3.6, 2.0, 0, 0, TAU);
  g.fill(); g.stroke();
  // Arched wings with smooth flap
  const wy = -6.2 - flap * 5.8;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(0, -0.4);
    g.quadraticCurveTo(s * 5.0, wy - 1.8, s * 11.4, wy + 2.0 - flap * 2.5);
    g.quadraticCurveTo(s * 6.0, wy * 0.22 + 1.4, 0, 1.2);
    g.closePath();
    g.fillStyle = s === 1 ? '#ffffff' : mixRgb('#ffffff', col, 0.22, 1);
    g.fill(); g.stroke();
  }
  g.restore();
}

/* --- sculpted crimson horned reaper skull crest (Rogue Execute) --- */
export function SKULL3D(g, x, y, scale, col, a) {
  if (a <= 0.004) return;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  // Dark ominous shadow halo
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = cl(a * 0.72);
  g.drawImage(glowSpr('#180208'), -18, -18, 36, 36);
  // Glowing outer crimson rim
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = cl(a * 0.75);
  g.drawImage(glowSpr(col), -16, -16, 32, 32);

  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = cl(a * 0.94);
  const q = g.createLinearGradient(0, -11, 0, 10);
  q.addColorStop(0, '#fff2f4');
  q.addColorStop(0.55, '#d8c2ca');
  q.addColorStop(1, '#582230');
  g.fillStyle = q;
  g.strokeStyle = col;
  g.lineWidth = 0.9;
  // Curved spectral horns
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 4.8, -5.5);
    g.quadraticCurveTo(s * 10.5, -10.5, s * 7.8, -15.5);
    g.quadraticCurveTo(s * 13.0, -9.5, s * 7.0, -2.5);
    g.closePath();
    g.fill();
    g.stroke();
  }
  // Sculpted cranium & sharp cheekbones
  g.beginPath();
  g.moveTo(0, -9.5);
  g.bezierCurveTo(8.2, -9.5, 9.2, -2.0, 6.8, 2.2);
  g.lineTo(8.2, 4.2);
  g.lineTo(4.6, 6.0);
  g.lineTo(3.8, 9.6);
  g.lineTo(1.8, 8.6);
  g.lineTo(0, 10.2);
  g.lineTo(-1.8, 8.6);
  g.lineTo(-3.8, 9.6);
  g.lineTo(-4.6, 6.0);
  g.lineTo(-8.2, 4.2);
  g.lineTo(-6.8, 2.2);
  g.bezierCurveTo(-9.2, -2.0, -8.2, -9.5, 0, -9.5);
  g.closePath();
  g.fill();
  g.stroke();

  // Deep eye sockets & nasal cavity
  g.fillStyle = '#180208';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 1.4, -0.5);
    g.lineTo(s * 5.6, -2.4);
    g.lineTo(s * 5.0, 1.8);
    g.lineTo(s * 2.0, 2.0);
    g.closePath();
    g.fill();
  }
  g.beginPath();
  g.moveTo(0, 2.4); g.lineTo(1.3, 5.2); g.lineTo(-1.3, 5.2); g.closePath();
  g.fill();

  // Blazing crimson eye pinpoints
  g.globalCompositeOperation = 'lighter';
  for (const s of [-1, 1]) {
    g.drawImage(starSpr('#ff2a4a'), s * 3.5 - 5.5, -0.3 - 5.5, 11, 11);
  }
  g.restore();
}

/* --- delicate drifting petal / feather / leaf helper --- */
export function PETAL(g, x, y, r, rot, col, a = 1, add = true) {
  if (a <= 0.004) return;
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.globalCompositeOperation = add ? 'lighter' : 'source-over';
  g.globalAlpha = cl(a);
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(-r, 0);
  g.quadraticCurveTo(0, -r * 0.6, r, 0);
  g.quadraticCurveTo(0, r * 0.6, -r, 0);
  g.fill();
  g.restore();
}

/* --- crisp glowing healing cross --- */
export function CROSS(g, x, y, r, col, a = 1) {
  if (a <= 0.004) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = cl(a * 0.55);
  g.drawImage(glowSpr(col), x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
  g.globalAlpha = cl(a);
  g.fillStyle = col;
  const t = r * 0.36;
  g.fillRect(x - t, y - r, t * 2, r * 2);
  g.fillRect(x - r, y - t, r * 2, t * 2);
  g.fillStyle = '#ffffff';
  g.fillRect(x - t * 0.45, y - r * 0.65, t * 0.9, r * 1.3);
  g.fillRect(x - r * 0.65, y - t * 0.45, r * 1.3, t * 0.9);
  g.restore();
}
