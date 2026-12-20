/* ===== PERSISTENT BUFF AURAS & TOTEMS / TRAPS =====
   All 15 buff auras (including newly added AU.note and distinct Paladin vs
   Priest 3D geodesic domes) + upgraded 4 totems/traps with levitating 3D
   faceted crystals and rotating pre-baked rune sigils.
*/
import {
  TAU, PI, TILT, cl, rr, hexA, shadeHex,
  GL, SMOKE, STAR, SIGIL, RING, HALF, SEG, P3,
  MESH, drawMesh3D, RING3D, RIBBON, HELIX3D, PILLAR,
  WOLF3D, WINGS3D, PETAL, CROSS,
} from './vfxCore.js';

export function buildDome3D(g, front, x, y, r, col, wire, dark, k, t, grand = false) {
  const h = r * 1.56;
  const scanZ = ((t * 0.42) % 1.45) - 0.22;
  if (!front) {
    GL(g, x, y - h * 0.42, r * 1.35, col, 0.2 * k, true);
    SIGIL(g, x, y, r * 1.04, t * (grand ? 0.35 : 0.28), 'holy', col, '#ffffff', (grand ? 0.56 : 0.4) * k, 0.24);
  }
  drawMesh3D(g, MESH.DOME, x, y, 0, {
    sx: r, sy: r, sz: h,
    rz: t * (grand ? 0.22 : 0.16),
    front,
    col, dark, rim: '#ffffff',
    alpha: (grand ? 0.84 : 0.74) * k,
    translucent: true,
    wire, wireW: grand ? 0.48 : 0.4, wireA: grand ? 0.48 : 0.36,
    scanZ, scanCol: '#ffffff',
  });
  if (grand) {
    // Tilted ornate celestial equator ring orbiting the ultimate dome
    RING3D(g, front, x, y, h * 0.48, r * 1.12, 0.36, 0.18 * Math.sin(t * 0.9), -t * 0.65, '#ffd45a', '#ffffff', 0.85, 0.72 * k, 0, TAU, 36, 12);
    RING3D(g, front, x, y, h * 0.28, r * 1.02, -0.22, 0.14, t * 0.45, '#fff0b0', '#ffffff', 0.55, 0.45 * k, 0, TAU, 32, 0);
  }
  HALF(g, front, x, y, r * 1.02, r * 1.02 * TILT, col, grand ? 1.7 : 1.3, 0.82 * k, true);
  HALF(g, front, x, y, r * 0.99, r * 0.99 * TILT, '#ffffff', 0.55, 0.88 * k, true);
  if (front) {
    const cnt = grand ? 7 : 4;
    for (let i = 0; i < cnt; i++) {
      const u = (t * 0.45 + i / cnt) % 1;
      const a = t * 0.9 + i * 2.1;
      const rx = r * 0.72 * Math.sin(u * PI * 0.85 + 0.15);
      const env = Math.sin(u * PI);
      STAR(g, x + Math.cos(a) * rx, y - 4 - u * h * 0.92, (grand ? 2.8 : 2.1) * env, col, env * k * 0.82, t + i);
    }
  }
}

export function drawHalo3D(g, front, x, y, t, k, r = 9.5, col = '#ffd45a', rays = true) {
  const hy = y - 43 + Math.sin(t * 2.6) * 1.1;
  if (!front && rays) {
    GL(g, x, hy, r * 1.75, col, 0.42 * k, true);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + t * 0.45;
      const len = r * (1.25 + (i % 2 ? 0.25 : 0.65) + Math.sin(t * 3.5 + i) * 0.18);
      SEG(g, x + Math.cos(a) * r * 0.82, hy + Math.sin(a) * r * 0.28, x + Math.cos(a) * len, hy + Math.sin(a) * len * 0.34, '#fff2b0', i % 2 ? 0.55 : 0.9, 0.52 * k, true);
    }
  }
  RING3D(g, front, x, y, 47 + Math.sin(t * 2.6) * 1.2, r, 0.12, 0.06 * Math.sin(t * 1.7), t * 0.7, col, '#ffffff', 1.45, 0.92 * k, 0, TAU, 28, 8);
  if (front) {
    STAR(g, x + Math.cos(t * 2.2) * r, hy + Math.sin(t * 2.2) * r * 0.32, 3.2, col, 0.85 * k, t);
  }
}

export const AU = {
  /* Barbarian — Боевой клич */
  roar(g, front, x, y, t, k) {
    if (!front) {
      GL(g, x, y - 4, 22, '#ff6a20', 0.22 * k, true);
      SIGIL(g, x, y, 16, t * 0.55, 'war', '#ff8a40', '#ffd480', 0.42 * k, 0.2);
    }
    HALF(g, front, x, y, 16, 16 * TILT, '#ff9a48', 1.35, 0.74 * k, true);
    RING3D(g, front, x, y, 10 + Math.sin(t * 3.2) * 3, 14.5, 0.22, -0.14, t * 2.2, '#ff6a20', '#ffe088', 0.85, 0.46 * k, 0, PI * 1.15, 18);
    for (let i = 0; i < 10; i++) {
      const u = (t * 0.75 + i * 0.1) % 1;
      const a = i * 2.399 + t * 1.4;
      const z = Math.sin(a);
      if ((z >= 0) !== front) continue;
      const env = Math.sin(u * PI);
      GL(g, x + Math.cos(a) * (10 + u * 4.5), y - 2 - u * 40, (2.6 + z * 0.6) * (1 - u * 0.45), i % 2 ? '#ff6a20' : '#ffd878', k * env * 0.94, true);
    }
  },

  /* Barbarian — Жажда крови */
  drop(g, front, x, y, t, k) {
    if (!front) GL(g, x, y - 16, 26, '#c8102e', 0.28 * k, true);
    HELIX3D(g, front, x, y, 42, 13, 8, 1.5, t * 3.1, '#ff2040', 1.55, 0.78 * k, { core: '#ffb0bc', darkA: 0.3 });
    HELIX3D(g, front, x, y, 38, 12, 10, 1.2, t * 3.1 + PI, '#d01030', 1.05, 0.62 * k, { core: '#ff8090', darkA: 0.25 });
    for (let i = 0; i < 5; i++) {
      const u = (t * 0.62 + i * 0.2) % 1;
      const a = i * 2.7 + t * 2;
      if ((Math.sin(a) >= 0) !== front) continue;
      GL(g, x + Math.cos(a) * 12 * (1 - u * 0.3), y - 4 - u * 36, 1.9 * Math.sin(u * PI), '#ff4860', k * 0.85, true);
    }
  },

  /* Barbarian — Берсерк */
  berserk(g, front, x, y, t, k, post) {
    if (!front) {
      GL(g, x, y - 18, 30, '#ff2410', 0.38 * k, true);
      SIGIL(g, x, y, 18.5, -t * 1.15, 'war', '#ff3a18', '#ffc450', 0.62 * k, 0.28);
      if (post) post.light(x, y - 16, 36, '#ff3a18', 0.26 * k);
    }
    HELIX3D(g, front, x, y, 46, 14, 7, 1.6, t * 4.8, '#ff3a18', 2.1, 0.82 * k, { core: '#ffe078', darkA: 0.32 });
    HELIX3D(g, front, x, y, 42, 12, 9, 1.4, t * 4.8 + PI, '#ff8a20', 1.4, 0.68 * k, { core: '#ffffff', darkA: 0.2 });
    for (let i = 0; i < 10; i++) {
      const u = (t * 1.25 + i * 0.1) % 1;
      const a = i * 2.4 + t * 2.8;
      const z = Math.sin(a);
      if ((z >= 0) !== front) continue;
      const env = 1 - u;
      P3(g, front, x + Math.cos(a) * (10 + u * 5), y - 2 - u * 44, z, 3.8 * env + 1.0, u < 0.45 ? '#ffb030' : '#ff2a14', k * env * 0.92);
    }
  },

  /* Paladin / Priest — Святой барьер vs Барьер веры */
  dome(g, front, x, y, t, k, post, cls) {
    const isPala = cls === 'pala';
    const col = isPala ? '#ffcf54' : '#7ee8ff';
    const wire = isPala ? '#fff2b0' : '#e4fbff';
    const dark = isPala ? '#4a2a04' : '#0a3048';
    buildDome3D(g, front, x, y, 25, col, wire, dark, k, t, false);
    if (front && post) post.light(x, y - 18, 30, col, 0.2 * k);
  },

  /* Priest — Купол света (ULT) */
  dome2(g, front, x, y, t, k, post) {
    buildDome3D(g, front, x, y, 28, '#ffe070', '#ffffff', '#4a2e04', k, t, true);
    if (front && post) post.light(x, y - 20, 38, '#ffe070', 0.28 * k);
  },

  /* Paladin — Неуязвимость */
  wings(g, front, x, y, t, k, post) {
    const flap = Math.sin(t * 2.9);
    if (!front) {
      GL(g, x, y - 24, 34, '#ffd45a', 0.34 * k, true);
      WINGS3D(g, x, y - 24, 1.18, '#ffd45a', '#fff8d4', 0.92 * k, t, flap);
      SIGIL(g, x, y, 17, t * 0.42, 'holy', '#ffd45a', '#ffffff', 0.48 * k, 0.22);
      if (post) post.light(x, y - 24, 42, '#ffd45a', 0.24 * k);
    }
    drawHalo3D(g, front, x, y, t, k, 9.2, '#ffd45a', true);
    HELIX3D(g, front, x, y, 42, 13, 10, 1.1, t * 1.8, '#ffe88a', 0.95, 0.52 * k, { darkA: 0 });
    if (front) {
      for (let i = 0; i < 4; i++) {
        const u = (t * 0.38 + i * 0.25) % 1;
        const env = Math.sin(u * PI);
        PETAL(g, x + Math.sin(t * 1.8 + i * 2.5) * 16, y - 12 - u * 30, 2.2, t * 2 + i, '#fff4c4', env * k * 0.85, true);
      }
    }
  },

  /* Priest — Благословение */
  halo(g, front, x, y, t, k, post) {
    if (!front) {
      GL(g, x, y - 22, 26, '#ffe27a', 0.22 * k, true);
      if (post) post.light(x, y - 34, 24, '#ffe27a', 0.2 * k);
    }
    drawHalo3D(g, front, x, y, t, k, 10, '#ffe27a', true);
    if (front) {
      for (let i = 0; i < 5; i++) {
        const u = (t * 0.52 + i * 0.2) % 1;
        const env = Math.sin(u * PI);
        STAR(g, x + Math.sin(i * 2.7 + t * 0.8) * 13, y - 42 + u * 38, 2.0 * env, '#ffe9a0', env * k * 0.82, t + i);
      }
    }
  },

  /* Dancer — Танец ветра */
  wind(g, front, x, y, t, k) {
    HELIX3D(g, front, x, y, 36, 13, 9, 1.4, t * 4.4, '#7af5e0', 1.35, 0.72 * k, { core: '#ffffff', darkA: 0.15 });
    HELIX3D(g, front, x, y, 30, 16, 11, 1.1, t * 4.4 + PI, '#d8fff8', 0.85, 0.52 * k, { darkA: 0 });
    RING3D(g, front, x, y, 4, 15, 0.18, 0.1 * Math.sin(t * 2), t * 3.8, '#8ff8e6', '#ffffff', 0.85, 0.55 * k, 0, PI * 1.3, 20);
  },

  /* Dancer — Танец жизни */
  heart(g, front, x, y, t, k) {
    if (!front) {
      GL(g, x, y - 16, 24, '#6cff9a', 0.24 * k, true);
      SIGIL(g, x, y, 16, t * 0.45, 'nature', '#6cff9a', '#ffb8d4', 0.42 * k, 0.16);
    }
    HELIX3D(g, front, x, y, 38, 13, 8.5, 1.15, t * 2.1, '#ff78a8', 1.25, 0.68 * k, { core: '#fff0f6', darkA: 0.22 });
    HELIX3D(g, front, x, y, 34, 12, 9.5, 1.0, t * 2.1 + PI, '#6cff9a', 0.95, 0.56 * k, { core: '#e8fff0', darkA: 0.16 });
    for (let i = 0; i < 8; i++) {
      const u = (t * 0.52 + i * 0.125) % 1;
      const a = i * 2.3 + t * 1.8;
      if ((Math.sin(a) >= 0) !== front) continue;
      const env = Math.sin(u * PI);
      const px = x + Math.cos(a) * 12, py = y - 4 - u * 40;
      if (i % 2 === 0) CROSS(g, px, py, 2.6 * env, '#7dff9a', env * k * 0.94);
      else PETAL(g, px, py, 2.8, t * 2.5 + i, '#ff8eb8', env * k * 0.92, false);
    }
  },

  /* Dancer — Симфония стали (NEW persistent buff aura!) */
  note(g, front, x, y, t, k) {
    if (!front) {
      SIGIL(g, x, y, 17, t * 0.42, 'steel', '#ffd460', '#c8f6ff', 0.46 * k, 0.18);
    }
    RING3D(g, front, x, y, 14, 15, 0.26, -0.18, t * 1.4, '#ffd460', '#c8f6ff', 0.75, 0.46 * k, 0, PI * 1.35, 22);
    if (front) {
      for (let i = 0; i < 5; i++) {
        const u = (t * 0.42 + i * 0.2) % 1;
        const env = Math.sin(u * PI);
        const px = x + Math.sin(i * 2.1 + t * 1.4) * 13.5;
        const py = y - 8 - u * 36;
        g.save();
        g.globalAlpha = cl(env * k * 0.92);
        g.strokeStyle = '#241804';
        g.lineWidth = 1.4;
        g.fillStyle = i % 2 ? '#ffd460' : '#c8f6ff';
        g.beginPath();
        g.ellipse(px, py, 2.0, 1.4, -0.35, 0, TAU);
        g.stroke(); g.fill();
        g.fillStyle = '#241804';
        g.fillRect(px + 1.0, py - 6.0, 1.3, 6.0);
        g.fillStyle = i % 2 ? '#ffd460' : '#c8f6ff';
        g.fillRect(px + 1.25, py - 5.6, 0.85, 5.4);
        g.restore();
      }
    }
  },

  /* Rogue — Невидимость */
  eye(g, front, x, y, t, k) {
    if (!front) {
      SIGIL(g, x, y, 15.5, -t * 0.65, 'void', '#8a48e8', '#d8b8ff', 0.42 * k, 0.35);
    }
    HELIX3D(g, front, x, y, 36, 12, 8, 1.1, -t * 1.9, '#7a38d8', 1.1, 0.52 * k, { dark: '#140224', darkA: 0.45, core: '#d8b4ff' });
    for (let i = 0; i < 8; i++) {
      const u = (t * 0.48 + i * 0.125) % 1;
      const a = i * 2.1 + t * 1.1;
      if ((Math.sin(a) >= 0) !== front) continue;
      const env = Math.sin(u * PI);
      SMOKE(g, x + Math.cos(a) * (8 + u * 4), y - 6 - u * 36, 7.5 + u * 6, '#280a4e', env * k * 0.58, t + i);
      if (i % 2 === 0) GL(g, x + Math.cos(a) * 10, y - 8 - u * 34, 2.0, '#c898ff', env * k * 0.78, true);
    }
  },

  /* Mage — Чародейский щит (3 spinning 3D faceted octahedron crystals!) */
  orb(g, front, x, y, t, k, post) {
    if (!front) {
      GL(g, x, y - 20, 26, '#7a4ae8', 0.2 * k, true);
      if (post) post.light(x, y - 20, 30, '#8a5aff', 0.16 * k);
    }
    RING3D(g, front, x, y, 22, 18.5, 0.28, -0.18, t * 0.6, '#9a6aff', '#e8dcff', 0.65, 0.48 * k, 0, TAU, 30, 6);
    for (let i = 0; i < 3; i++) {
      const a = t * 2.35 + (i * TAU) / 3;
      const z = Math.sin(a);
      if ((z >= 0) !== front) continue;
      const ox = x + Math.cos(a) * 18.5;
      const oy = y + z * 18.5 * TILT;
      const oz = 22 + Math.sin(a + t) * 4.5;
      // Silky ribbon trail
      const trail = [];
      for (let j = 0; j <= 8; j++) {
        const f = j / 8;
        const b = a - (1 - f) * 0.85;
        const bz = 22 + Math.sin(b + t) * 4.5;
        trail.push([x + Math.cos(b) * 18.5, y + Math.sin(b) * 18.5 * TILT - bz * 0.92, 2.2 * f]);
      }
      RIBBON(g, trail, '#a878ff', k * 0.6, { darkA: 0, core: '#ffffff', outerA: 0.35 });
      const sy = oy - oz * 0.92;
      GL(g, ox, sy, 6.2, '#9a6aff', 0.68 * k, true);
      drawMesh3D(g, MESH.OCTA, ox, oy, oz, {
        sx: 3.1, sy: 3.1, sz: 3.4,
        rx: t * 2.4 + i, ry: t * 1.9, rz: t * 1.2 + i * 2,
        col: '#b890ff', dark: '#2e1068', rim: '#ffffff',
        alpha: 0.95 * k, wire: '#f0e4ff', wireW: 0.45, wireA: 0.8, emissive: 0.45,
      });
    }
  },

  /* Shaman — Дух волка */
  wolf(g, front, x, y, t, k) {
    if (!front) SIGIL(g, x, y, 22, t * 0.45, 'nature', '#6ce8ff', '#a8ffdc', 0.36 * k, 0.16);
    WOLF3D(g, front, x, y, t, k, 1, 22, '#6ce8ff', 2.05);
  },

  /* Shaman — Дух предков (ULT) */
  spirit(g, front, x, y, t, k, post) {
    if (!front) {
      GL(g, x, y - 16, 36, '#4cf0e8', 0.28 * k, true);
      SIGIL(g, x, y, 24, t * 0.55, 'nature', '#4cf0e8', '#d8fff4', 0.58 * k, 0.22);
      RING(g, x, y, 29, 29 * TILT, '#80ffdc', 0.8, 0.42 * k, t, t + 4.2, true);
      if (post) post.light(x, y - 18, 44, '#4cf0e8', 0.26 * k);
    }
    WOLF3D(g, front, x, y, t, k, 3, 24, '#5cf4ff', 1.65);
    for (let i = 0; i < 6; i++) {
      const u = (t * 0.48 + i * 0.167) % 1;
      const a = i * 2.4 + t * 1.1;
      if ((Math.sin(a) >= 0) !== front) continue;
      const env = Math.sin(u * PI);
      STAR(g, x + Math.cos(a) * 18, y - 4 - u * 44, 2.6 * env, '#6cf4ff', env * k * 0.85, t + i);
    }
  },

  /* Archer — Отскок */
  boot(g, front, x, y, t, k, post, cls, dirX = 1) {
    if (!front) {
      SIGIL(g, x, y, 15.5, t * 1.4, 'nature', '#b8ff78', '#ffe9a0', 0.38 * k, 0.14);
      for (let i = 0; i < 6; i++) {
        const u = (t * 2.0 + i * 0.167) % 1;
        SEG(g, x - dirX * u * 18, y - 3 - (i % 4) * 5, x - dirX * (u * 18 + 9), y - 3 - (i % 4) * 5, i % 2 ? '#ffe9a0' : '#a8ff80', 1.45 * (1 - u), 0.72 * k * (1 - u), true);
      }
    }
    RING3D(g, front, x, y, 5, 15, 0.2, 0.12 * Math.sin(t * 3), t * 5.2, '#b8ff78', '#fff8d4', 1.1, 0.72 * k, 0, PI * 1.25, 20);
    RING3D(g, front, x, y, 11, 13, -0.18, 0.08, t * 4.4 + PI, '#ffe88a', '#ffffff', 0.85, 0.56 * k, 0, PI * 1.05, 18);
    if (front) {
      GL(g, x - 5, y - 1, 5.2, '#ffe9a0', 0.58 * k, true);
      GL(g, x + 5, y - 1, 5.2, '#ffe9a0', 0.58 * k, true);
      STAR(g, x - dirX * 4, y - 2, 3.6, '#ffffff', (0.5 + 0.35 * Math.sin(t * 12)) * k, 0, 1.8);
    }
  },
};

/* ===== UPGRADED TOTEMS & TRAPS ===== */
const TOTEM_PAL = {
  heal: { c: '#5cff88', c2: '#d8ffe8', style: 'nature', dark: '#0a3a1c' },
  fire: { c: '#ff7a20', c2: '#ffe078', style: 'nature', dark: '#4a1404' },
  holy: { c: '#ffd454', c2: '#fff8d4', style: 'holy', dark: '#4a2e04' },
  trap: { c: '#b8c8d8', c2: '#ffffff', style: 'steel', dark: '#1a222c' },
};

export function drawTotemFx(g, o, t, front, post) {
  const k = o.s.look;
  const pal = TOTEM_PAL[k];
  if (!pal) return;
  const x = o.x, y = o.y, R = o.s.r;
  const fi = cl((o.s.t - o.t) / 0.45);
  const fo = cl(o.t / 0.85);
  const a = Math.min(fi, fo);
  if (a <= 0.004) return;
  const pulse = 0.88 + 0.12 * Math.sin(t * 4.2);

  g.save();
  g.imageSmoothingEnabled = true;
  if (!front) {
    GL(g, x, y, R * 1.15, pal.c, (k === 'trap' ? 0.08 : 0.2) * a * pulse, true);
    SIGIL(g, x, y, R * 0.98, t * (k === 'trap' ? 0.18 : 0.48), pal.style, pal.c, pal.c2, (k === 'trap' ? 0.42 : 0.68) * a * pulse, k === 'trap' ? 0.12 : 0.26);
    if (k === 'holy') {
      SIGIL(g, x, y, R * 0.64, -t * 0.72, 'holy', '#fff2b0', '#ffffff', 0.55 * a, 0);
      PILLAR(g, false, x, y, 66, R * 0.34, '#ffd454', 0.62 * a * pulse, t, R * 0.26);
    }
    if (post && k !== 'trap') post.light(x, y - 6, R * 0.95, pal.c, 0.22 * a);
  }
  HALF(g, front, x, y, R, R * TILT, pal.c, k === 'trap' ? 0.9 : 1.45, (k === 'trap' ? 0.5 : 0.82) * a, true);

  if (k === 'heal') {
    for (let i = 0; i < 10; i++) {
      const u = (t * 0.48 + i * 0.1) % 1;
      const aa = i * 2.399 + t * 0.95;
      if ((Math.sin(aa) >= 0) !== front) continue;
      const env = Math.sin(u * PI);
      const rad = R * (0.18 + 0.68 * rr(i, 7));
      const px = x + Math.cos(aa) * rad, py = y + Math.sin(aa) * rad * TILT - 4 - u * 38;
      if (i % 3 === 0) CROSS(g, px, py, 2.2 * env, '#7dff9a', a * env * 0.9);
      else PETAL(g, px, py, 2.1, t * 2 + i, '#a8ffc4', a * env * 0.82, true);
    }
  } else if (k === 'fire') {
    for (let i = 0; i < 12; i++) {
      const u = (t * 0.78 + i * 0.083) % 1;
      const aa = i * 2.399 + t * 1.65;
      const z = Math.sin(aa);
      if ((z >= 0) !== front) continue;
      const env = 1 - u;
      const rad = R * (0.15 + 0.72 * rr(i, 11)) * (1 - u * 0.18);
      GL(g, x + Math.cos(aa) * rad, y + z * rad * TILT - 2 - u * 30, 3.4 * env + 0.8, u < 0.4 ? '#ffe066' : '#ff4a10', a * env * 0.92, true);
    }
  } else if (k === 'holy') {
    PILLAR(g, true, x, y, 66, R * 0.34, '#ffd454', 0.62 * a * pulse, t, R * 0.26);
    if (front) {
      for (let i = 0; i < 6; i++) {
        const u = (t * 0.45 + i * 0.167) % 1;
        const aa = i * 1.05 + t * 0.5;
        const env = Math.sin(u * PI);
        STAR(g, x + Math.cos(aa) * R * 0.78, y + Math.sin(aa) * R * 0.78 * TILT - u * 28, 2.6 * env, '#ffe88a', a * env * 0.9, t + i);
      }
    }
  } else if (k === 'trap' && front) {
    // Crisp dark-steel serrated bear-trap jaws flush on the ground
    g.globalAlpha = a;
    g.fillStyle = '#1c222a';
    g.strokeStyle = '#6c7c90';
    g.lineWidth = 1.1;
    g.beginPath();
    g.ellipse(x, y, 10.5, 5.2, 0, 0, TAU);
    g.fill();
    g.stroke();
    // Central pressure plate
    g.fillStyle = '#3a4654';
    g.beginPath();
    g.ellipse(x, y, 4.2, 2.1, 0, 0, TAU);
    g.fill();
    // Gleaming serrated steel teeth around rim
    for (let i = 0; i < 12; i++) {
      const aa = (i / 12) * TAU;
      const px = x + Math.cos(aa) * 9.5, py = y + Math.sin(aa) * 4.6;
      g.fillStyle = '#e8f0fa';
      g.beginPath();
      g.moveTo(px - 1.3, py);
      g.lineTo(px, py - 4.2);
      g.lineTo(px + 1.3, py);
      g.closePath();
      g.fill();
    }
    const glint = 0.5 + 0.5 * Math.sin(t * 5.5);
    STAR(g, x, y - 1.5, 4.8 * (0.7 + glint * 0.45), '#d8f0ff', 0.78 * a * glint, t * 0.8);
  }
  g.restore();
}

export function drawTotemBody(g, o, t, front) {
  if (front) return;
  const k = o.s.look;
  if (k !== 'heal' && k !== 'fire') return;
  const pal = TOTEM_PAL[k];
  const x = o.x, y = o.y;
  const fi = cl((o.s.t - o.t) / 0.3);
  const fo = cl(o.t / 0.5);
  const a = Math.min(fi, fo);
  const drop = (1 - fi) * 14; // quick pop-in drop

  g.save();
  g.globalAlpha = a;
  g.fillStyle = 'rgba(0,0,0,0.34)';
  g.beginPath();
  g.ellipse(x + 1, y, 7.5, 3, 0, 0, TAU);
  g.fill();

  const ty = y - drop;
  // Carved tapered wooden totem pillar with beveled highlight
  const q = g.createLinearGradient(x - 5, 0, x + 5, 0);
  q.addColorStop(0, '#c28b52');
  q.addColorStop(0.45, '#8a5a32');
  q.addColorStop(1, '#3d2210');
  g.fillStyle = q;
  g.strokeStyle = '#180e08';
  g.lineWidth = 0.9;
  g.beginPath();
  g.moveTo(x - 4.2, ty - 20);
  g.lineTo(x + 4.2, ty - 20);
  g.lineTo(x + 3.6, ty);
  g.lineTo(x - 3.6, ty);
  g.closePath();
  g.fill();
  g.stroke();

  // Carved tribal wing-collar & glowing etched rune stripes
  g.fillStyle = '#d49e5e';
  g.beginPath();
  g.moveTo(x - 7, ty - 16);
  g.lineTo(x + 7, ty - 16);
  g.lineTo(x + 5.5, ty - 10.5);
  g.lineTo(x - 5.5, ty - 10.5);
  g.closePath();
  g.fill();
  g.stroke();

  // Glowing totem eyes & lower carved rune
  g.fillStyle = pal.c2;
  g.fillRect(x - 3.8, ty - 14, 2.2, 1.5);
  g.fillRect(x + 1.6, ty - 14, 2.2, 1.5);
  g.fillStyle = pal.c;
  g.fillRect(x - 0.8, ty - 8, 1.6, 5);
  g.imageSmoothingEnabled = true;
  GL(g, x - 2.7, ty - 13.2, 3.8, pal.c, 0.85 * a, true);
  GL(g, x + 2.7, ty - 13.2, 3.8, pal.c, 0.85 * a, true);

  // Levitating spinning 3D faceted crystal crown above the totem!
  const hover = 29 + Math.sin(t * 4.5 + x) * 2.2;
  const cy = ty - hover * 0.92;
  GL(g, x, cy, 10.5, pal.c, 0.65 * a, true);
  drawMesh3D(g, MESH.GEM, x, ty, hover, {
    sx: 3.6, sy: 3.6, sz: 4.2,
    rx: 0.22, ry: 0.14 * Math.sin(t * 2), rz: t * 2.4,
    col: pal.c, dark: pal.dark, rim: '#ffffff',
    alpha: 0.96 * a, wire: pal.c2, wireW: 0.45, wireA: 0.85, emissive: 0.55,
  });
  if (k === 'fire') {
    for (let i = 0; i < 4; i++) {
      const u = (t * 2.2 + i * 0.25) % 1;
      GL(g, x + Math.sin(t * 9 + i * 2) * 2.2, cy - u * 10, 3.6 * (1 - u) + 0.8, i % 2 ? '#ffe066' : '#ff4a10', 0.85 * a * (1 - u), true);
    }
  }
  g.restore();
}
