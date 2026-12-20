// Процедурный движок готической музыки (в духе Lineage 2) и звуков боя на Web Audio API

const STORE_KEY = 'alder_audio';
const DEFAULT_CFG = { on: true, music: 0.42, sfx: 0.68 };

function loadCfg() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    return {
      on: raw.on !== false,
      music: typeof raw.music === 'number' ? Math.max(0, Math.min(1, raw.music)) : DEFAULT_CFG.music,
      sfx: typeof raw.sfx === 'number' ? Math.max(0, Math.min(1, raw.sfx)) : DEFAULT_CFG.sfx,
    };
  } catch {
    return { ...DEFAULT_CFG };
  }
}

function saveCfg(cfg) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

// MIDI -> Гц
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// Описания музыкальных тем (тональность, темп, аккорды, арпеджио, мелодия)
const THEMES = {
  // Экран выбора героя / создание — соборный хор и арфа
  menu: {
    bpm: 64,
    swing: 0,
    padVol: 0.14,
    harpVol: 0.11,
    leadVol: 0.08,
    bassVol: 0.12,
    drumVol: 0,
    padType: 'choir',
    leadType: 'bell',
    chords: [
      [50, 57, 62, 65], // Dm
      [48, 55, 60, 64], // C
      [46, 53, 58, 62], // Bb
      [45, 52, 57, 61], // A (лёгкий свет перед возвратом)
    ],
    arp: [0, 2, 1, 3, 2, 1, 0, 2],
    // по одному тону на полтакта (0 = пауза)
    melody: [
      74, 0, 77, 76,
      72, 0, 74, 72,
      70, 0, 72, 69,
      69, 0, 73, 0,
    ],
  },
  // Города и деревня — лютня, тёплая флейта и струнные
  town: {
    bpm: 76,
    padVol: 0.1,
    harpVol: 0.13,
    leadVol: 0.09,
    bassVol: 0.09,
    drumVol: 0,
    padType: 'strings',
    leadType: 'flute',
    chords: [
      [45, 52, 57, 60], // Am
      [48, 55, 60, 64], // C
      [41, 48, 53, 57], // F
      [43, 50, 55, 59], // G
    ],
    arp: [0, 1, 2, 3, 2, 1, 3, 2],
    melody: [
      69, 72, 74, 72,
      76, 0, 74, 72,
      72, 69, 65, 69,
      71, 0, 67, 0,
    ],
  },
  // Открытые локации — эпическое странствие
  field: {
    bpm: 92,
    padVol: 0.11,
    harpVol: 0.12,
    leadVol: 0.085,
    bassVol: 0.12,
    drumVol: 0.08,
    padType: 'strings',
    leadType: 'flute',
    chords: [
      [40, 47, 52, 55], // Em
      [48, 55, 60, 64], // C
      [43, 50, 55, 59], // G
      [47, 54, 59, 62], // Bm
    ],
    arp: [0, 2, 3, 2, 1, 2, 3, 1],
    melody: [
      71, 0, 74, 76,
      79, 76, 74, 0,
      74, 71, 67, 71,
      74, 0, 71, 0,
    ],
  },
  // Пустоши, топи, скалы, подземелья и берега
  dark: {
    bpm: 82,
    padVol: 0.15,
    harpVol: 0.095,
    leadVol: 0.08,
    bassVol: 0.15,
    drumVol: 0.09,
    padType: 'choir',
    leadType: 'bell',
    chords: [
      [48, 55, 60, 63], // Cm
      [44, 51, 56, 60], // Ab
      [43, 50, 55, 59], // G
      [41, 48, 53, 56], // Fm
    ],
    arp: [0, 3, 1, 2, 0, 2, 3, 1],
    melody: [
      72, 0, 0, 75,
      74, 72, 0, 70,
      67, 0, 71, 0,
      72, 68, 67, 0,
    ],
  },
  // Боссы и рейд Ашгара — боевые литавры, хор и тревожный рог
  boss: {
    bpm: 118,
    padVol: 0.16,
    harpVol: 0.11,
    leadVol: 0.11,
    bassVol: 0.19,
    drumVol: 0.24,
    padType: 'choir',
    leadType: 'horn',
    chords: [
      [38, 45, 50, 53], // Dm
      [34, 41, 46, 50], // Bb
      [31, 38, 43, 46], // Gm
      [33, 40, 45, 49], // A
    ],
    arp: [0, 1, 2, 1, 3, 2, 1, 2],
    melody: [
      62, 62, 65, 64,
      62, 0, 69, 67,
      67, 65, 62, 65,
      64, 0, 61, 0,
    ],
  },
};

export function createAudio() {
  const cfg = loadCfg();
  let ctx = null;
  let master = null;
  let musicBus = null;
  let musicFilter = null;
  let sfxBus = null;
  let reverb = null;
  let reverbGain = null;
  let noiseBuf = null;
  let unlocked = false;
  let destroyed = false;

  let curTheme = null;
  let stepIdx = 0;
  let nextTime = 0;
  let timer = null;

  // Анти-спам по типам звуков боя (в секундах)
  const lastSfx = {};
  const canPlay = (key, cd = 0.045) => {
    if (!ctx || !cfg.on || cfg.sfx <= 0.001) return false;
    const now = ctx.currentTime;
    if (lastSfx[key] && now - lastSfx[key] < cd) return false;
    lastSfx[key] = now;
    return true;
  };

  function makeNoiseBuffer(ac) {
    const len = ac.sampleRate * 1.5;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function makeReverbIR(ac, dur = 2.4, decay = 2.6) {
    const len = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(2, len, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  function ensure() {
    if (destroyed) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = cfg.on ? 1 : 0;
      master.connect(ctx.destination);

      // Мягкий компрессор для чистого микса во время массовых ударов
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 16;
      comp.ratio.value = 4;
      comp.attack.value = 0.008;
      comp.release.value = 0.16;
      comp.connect(master);

      sfxBus = ctx.createGain();
      sfxBus.gain.value = cfg.sfx;
      sfxBus.connect(comp);

      musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 2600;
      musicFilter.Q.value = 0.6;

      musicBus = ctx.createGain();
      musicBus.gain.value = cfg.music * 0.72;
      musicBus.connect(musicFilter);
      musicFilter.connect(comp);

      reverb = ctx.createConvolver();
      reverb.buffer = makeReverbIR(ctx, 2.3, 2.7);
      reverbGain = ctx.createGain();
      reverbGain.gain.value = 0.36;
      reverb.connect(reverbGain);
      reverbGain.connect(master);

      noiseBuf = makeNoiseBuffer(ctx);
      startScheduler();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function syncGains() {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    master.gain.setTargetAtTime(cfg.on ? 1 : 0, now, 0.04);
    musicBus.gain.setTargetAtTime(cfg.music * 0.72, now, 0.05);
    sfxBus.gain.setTargetAtTime(cfg.sfx, now, 0.04);
  }

  // ===== Инструменты музыки =====
  function playPad(notes, t, dur, vol, type) {
    if (!ctx || !musicBus) return;
    notes.forEach((m, i) => {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      osc.type = type === 'choir' ? 'triangle' : 'sawtooth';
      osc2.type = 'sine';
      const f = mtof(m);
      osc.frequency.setValueAtTime(f, t);
      osc2.frequency.setValueAtTime(f * (i % 2 ? 1.003 : 0.997), t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(type === 'choir' ? 780 : 1050, t);
      lp.Q.value = type === 'choir' ? 1.4 : 0.8;

      const peak = vol / notes.length;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + Math.min(0.9, dur * 0.28));
      g.gain.setValueAtTime(peak * 0.85, t + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.35);

      osc.connect(lp);
      osc2.connect(lp);
      lp.connect(g);
      g.connect(musicBus);
      g.connect(reverb);

      osc.start(t);
      osc2.start(t);
      osc.stop(t + dur + 0.4);
      osc2.stop(t + dur + 0.4);
    });
  }

  function playBass(m, t, dur, vol) {
    if (!ctx || !musicBus) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(mtof(m - 12), t);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(lp);
    lp.connect(g);
    g.connect(musicBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  function playHarp(m, t, dur, vol) {
    if (!ctx || !musicBus) return;
    const osc = ctx.createOscillator();
    const ov = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    osc.type = 'triangle';
    ov.type = 'sine';
    const f = mtof(m);
    osc.frequency.setValueAtTime(f, t);
    ov.frequency.setValueAtTime(f * 2, t);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(900, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(lp);
    ov.connect(lp);
    lp.connect(g);
    g.connect(musicBus);
    g.connect(reverb);
    osc.start(t);
    ov.start(t);
    osc.stop(t + dur + 0.05);
    ov.stop(t + dur + 0.05);
  }

  function playLead(m, t, dur, vol, type) {
    if (!ctx || !musicBus || !m) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    const f = mtof(m);

    if (type === 'bell') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const ov = ctx.createOscillator();
      ov.type = 'triangle';
      ov.frequency.setValueAtTime(f * 3, t);
      const og = ctx.createGain();
      og.gain.setValueAtTime(vol * 0.28, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.5);
      ov.connect(og);
      og.connect(reverb);
      ov.start(t);
      ov.stop(t + dur * 0.6);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.45);
      osc.connect(g);
      g.connect(musicBus);
      g.connect(reverb);
      osc.start(t);
      osc.stop(t + dur * 1.5);
      return;
    }

    if (type === 'horn') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(320, t);
      lp.frequency.linearRampToValueAtTime(1450, t + 0.14);
      lp.frequency.exponentialRampToValueAtTime(620, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.06);
      g.gain.setValueAtTime(vol * 0.85, t + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
      osc.connect(lp);
      lp.connect(g);
      g.connect(musicBus);
      g.connect(reverb);
      osc.start(t);
      osc.stop(t + dur + 0.15);
      return;
    }

    // flute
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    const vib = ctx.createOscillator();
    const vg = ctx.createGain();
    vib.frequency.value = 5.1;
    vg.gain.value = 2.6;
    vib.connect(vg);
    vg.connect(osc.frequency);
    vib.start(t);
    vib.stop(t + dur + 0.1);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.075);
    g.gain.setValueAtTime(vol * 0.82, t + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
    osc.connect(g);
    g.connect(musicBus);
    g.connect(reverb);
    osc.start(t);
    osc.stop(t + dur + 0.12);
  }

  function playWarDrum(t, vol, accent) {
    if (!ctx || !musicBus) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 112 : 84, t);
    osc.frequency.exponentialRampToValueAtTime(36, t + 0.22);
    g.gain.setValueAtTime(vol * (accent ? 1 : 0.62), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    osc.connect(g);
    g.connect(musicBus);
    osc.start(t);
    osc.stop(t + 0.36);

    if (accent && noiseBuf) {
      const n = ctx.createBufferSource();
      n.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 220;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.3, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(musicBus);
      n.start(t);
      n.stop(t + 0.13);
    }
  }

  function scheduleStep(t) {
    const th = THEMES[curTheme || 'menu'];
    if (!th) return;
    const eighth = 60 / th.bpm / 2;
    const inBar = stepIdx % 8;
    const bar = Math.floor(stepIdx / 8) % th.chords.length;
    const chord = th.chords[bar];

    // Аккорд + бас на начале каждого такта
    if (inBar === 0) {
      playPad(chord, t, eighth * 8, th.padVol, th.padType);
      playBass(chord[0], t, eighth * 7.6, th.bassVol);
    }

    // Арпеджио на лютне / арфе
    const arpDegree = th.arp[inBar];
    const arpNote = chord[arpDegree % chord.length] + (inBar >= 4 && arpDegree === 3 ? 12 : 12);
    playHarp(arpNote, t, eighth * 2.2, th.harpVol * (inBar === 0 ? 1.15 : 0.85));

    // Мелодия каждые 2 восьмые (16 шагов на фразу)
    if (stepIdx % 2 === 0) {
      const mIdx = Math.floor(stepIdx / 2) % th.melody.length;
      const mn = th.melody[mIdx];
      if (mn) playLead(mn, t, eighth * 2.1, th.leadVol, th.leadType);
    }

    // Перкуссия для поля / тьмы / боссов
    if (th.drumVol > 0) {
      if (curTheme === 'boss') {
        if (inBar === 0 || inBar === 3 || inBar === 6) playWarDrum(t, th.drumVol, inBar === 0);
        else if (inBar === 4 || inBar === 7) playWarDrum(t, th.drumVol * 0.72, false);
      } else if (inBar === 0 || inBar === 4) {
        playWarDrum(t, th.drumVol, inBar === 0);
      }
    }

    stepIdx = (stepIdx + 1) % 32;
    nextTime += eighth;
  }

  function startScheduler() {
    if (timer) return;
    nextTime = ctx ? ctx.currentTime + 0.08 : 0;
    timer = setInterval(() => {
      if (destroyed || !ctx || ctx.state !== 'running' || !cfg.on || cfg.music <= 0.001 || !curTheme) {
        if (ctx) nextTime = ctx.currentTime + 0.1;
        return;
      }
      if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.05;
      while (nextTime < ctx.currentTime + 0.24) {
        scheduleStep(nextTime);
      }
    }, 80);
  }

  function setTheme(name) {
    const next = THEMES[name] ? name : 'field';
    if (next === curTheme) return;
    curTheme = next;
    stepIdx = 0;
    if (ctx) nextTime = ctx.currentTime + 0.06;
    if (musicFilter && ctx) {
      const cutoff = next === 'dark' ? 1750 : next === 'boss' ? 3400 : next === 'menu' ? 2300 : 2800;
      musicFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.25);
    }
  }

  // ===== Утилиты синтеза боевых звуков =====
  function noiseBurst(t, dur, type, freqStart, freqEnd, q, vol, sendRev = false) {
    if (!ctx || !noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freqStart, t);
    if (freqEnd && freqEnd !== freqStart) {
      f.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
    }
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(sfxBus);
    if (sendRev && reverb) g.connect(reverb);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function tone(t, wave, f0, f1, dur, vol, sendRev = false, attack = 0.005) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(sfxBus);
    if (sendRev && reverb) g.connect(reverb);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  const jit = (n = 0.08) => 1 + (Math.random() * 2 - 1) * n;

  // ===== Боевые и игровые SFX =====
  function sfxAttack(clsKey, isRange) {
    if (!canPlay('atk', 0.06)) return;
    const t = ctx.currentTime;
    const p = jit(0.09);
    if (clsKey === 'archer') {
      // Натяг тетивы + свист стрелы
      tone(t, 'triangle', 190 * p, 92 * p, 0.09, 0.24);
      noiseBurst(t + 0.01, 0.12, 'bandpass', 2800 * p, 1400 * p, 2.2, 0.16);
      return;
    }
    if (isRange) {
      // Магический / святой сгусток
      tone(t, 'sine', 520 * p, 980 * p, 0.14, 0.14, true);
      tone(t, 'triangle', 340 * p, 220 * p, 0.16, 0.1);
      noiseBurst(t, 0.11, 'highpass', 1800, 3200, 1.1, 0.08);
      return;
    }
    if (clsKey === 'rogue' || clsKey === 'dancer') {
      // Быстрый свист парных клинков / кинжалов
      noiseBurst(t, 0.09, 'bandpass', 2100 * p, 680 * p, 1.6, 0.26);
      tone(t, 'sawtooth', 720 * p, 260 * p, 0.07, 0.06);
      return;
    }
    // Тяжёлый меч / топор / булава
    noiseBurst(t, 0.13, 'bandpass', 1200 * p, 290 * p, 1.1, 0.3);
    tone(t, 'triangle', 220 * p, 90 * p, 0.11, 0.16);
  }

  function sfxHit(isCrit, heavy = false) {
    if (!canPlay(isCrit ? 'crit' : 'hit', isCrit ? 0.05 : 0.045)) return;
    const t = ctx.currentTime;
    const p = jit(0.08);
    // Удар по плоти и броне
    tone(t, 'sine', (heavy ? 125 : 165) * p, 44, heavy ? 0.16 : 0.11, isCrit ? 0.38 : 0.28);
    noiseBurst(t, 0.085, 'lowpass', isCrit ? 2800 : 1650, 320, 0.9, isCrit ? 0.32 : 0.22);
    if (isCrit) {
      // Звонкий металлический крит
      tone(t, 'triangle', 1040 * p, 1560 * p, 0.18, 0.18, true);
      tone(t + 0.015, 'sine', 1560 * p, 1170 * p, 0.24, 0.12, true);
    }
  }

  function sfxSkill(kind, clsKey) {
    if (!canPlay('sk_' + kind, 0.06)) return;
    const t = ctx.currentTime;
    const p = jit(0.07);
    if (kind === 'heal') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone(t + i * 0.055, 'sine', f, f * 1.01, 0.42, 0.16, true, 0.012);
      });
      return;
    }
    if (kind === 'buff') {
      [293.66, 440, 587.33].forEach((f, i) => {
        tone(t + i * 0.03, 'triangle', f, f * 1.006, 0.55, 0.12, true, 0.04);
      });
      noiseBurst(t, 0.25, 'highpass', 2400, 4200, 1.2, 0.07, true);
      return;
    }
    if (kind === 'totem') {
      tone(t, 'sine', 140, 52, 0.26, 0.34, true);
      tone(t + 0.04, 'triangle', 440, 660, 0.36, 0.14, true);
      return;
    }
    if (kind === 'aoe' || kind === 'blast') {
      tone(t, 'sawtooth', 160 * p, 42, 0.34, 0.24, true);
      noiseBurst(t, 0.32, 'lowpass', 2200, 260, 1.2, 0.34, true);
      if (clsKey === 'mage' || clsKey === 'shaman' || clsKey === 'priest') {
        tone(t, 'triangle', 680 * p, 190 * p, 0.28, 0.16, true);
      } else {
        tone(t + 0.02, 'triangle', 980 * p, 420 * p, 0.18, 0.12, true);
      }
      return;
    }
    if (kind === 'chan') {
      tone(t, 'sine', 240, 480, 0.36, 0.14, true, 0.05);
      noiseBurst(t, 0.28, 'bandpass', 1200, 2600, 2.0, 0.12, true);
      return;
    }
    // Обычный атакующий скилл ('hit')
    tone(t, 'sawtooth', 290 * p, 84, 0.2, 0.18);
    noiseBurst(t, 0.16, 'bandpass', 1800 * p, 420, 1.4, 0.28, true);
  }

  function sfxPlayerHit(blocked) {
    if (!canPlay('phit', 0.08)) return;
    const t = ctx.currentTime;
    if (blocked) {
      tone(t, 'square', 520, 260, 0.09, 0.1, true);
      tone(t, 'triangle', 760, 380, 0.14, 0.12, true);
      return;
    }
    tone(t, 'sine', 110, 48, 0.14, 0.28);
    noiseBurst(t, 0.09, 'lowpass', 900, 220, 1.0, 0.2);
  }

  function sfxKill(isBoss, isRaid) {
    if (!canPlay(isRaid ? 'kraid' : isBoss ? 'kboss' : 'kill', isBoss ? 0.1 : 0.06)) return;
    const t = ctx.currentTime;
    if (isRaid) {
      tone(t, 'sawtooth', 146.8, 36.7, 0.9, 0.32, true);
      noiseBurst(t, 0.7, 'lowpass', 1200, 140, 1.0, 0.32, true);
      [293.66, 369.99, 440, 587.33].forEach((f, i) => {
        tone(t + 0.16 + i * 0.09, 'triangle', f, f, 0.9, 0.14, true, 0.02);
      });
      return;
    }
    if (isBoss) {
      tone(t, 'sine', 130, 38, 0.55, 0.36, true);
      noiseBurst(t, 0.35, 'lowpass', 1400, 200, 1.0, 0.25, true);
      [293.66, 440, 587.33].forEach((f, i) => {
        tone(t + 0.08 + i * 0.06, 'triangle', f, f, 0.55, 0.12, true);
      });
      return;
    }
    tone(t, 'triangle', 200, 68, 0.17, 0.18);
    noiseBurst(t, 0.12, 'lowpass', 950, 240, 1.0, 0.14);
  }

  function sfxLevelUp() {
    if (!canPlay('lvl', 0.2)) return;
    const t = ctx.currentTime;
    const notes = [293.66, 369.99, 440, 587.33, 739.99, 880];
    notes.forEach((f, i) => {
      tone(t + i * 0.085, 'triangle', f, f * 1.004, 0.85, 0.16, true, 0.02);
      tone(t + i * 0.085, 'sine', f * 0.5, f * 0.5, 0.95, 0.08, true, 0.03);
    });
  }

  function sfxCoin() {
    if (!canPlay('coin', 0.05)) return;
    const t = ctx.currentTime;
    tone(t, 'sine', 1318.5, 1318.5, 0.14, 0.14, true);
    tone(t + 0.055, 'sine', 1760, 1760, 0.22, 0.12, true);
  }

  function sfxShard() {
    if (!canPlay('shard', 0.08)) return;
    const t = ctx.currentTime;
    [880, 1174.7, 1760].forEach((f, i) => {
      tone(t + i * 0.06, 'triangle', f, f * 1.02, 0.5, 0.14, true);
    });
  }

  function sfxItem() {
    if (!canPlay('item', 0.05)) return;
    const t = ctx.currentTime;
    noiseBurst(t, 0.08, 'bandpass', 900, 1600, 1.4, 0.14);
    tone(t, 'triangle', 420, 620, 0.12, 0.1);
  }

  function sfxEquip() {
    if (!canPlay('eq', 0.05)) return;
    const t = ctx.currentTime;
    tone(t, 'triangle', 320, 190, 0.08, 0.16);
    tone(t + 0.04, 'sine', 640, 820, 0.09, 0.09);
  }

  function sfxForge(ok) {
    if (!canPlay('forge', 0.08)) return;
    const t = ctx.currentTime;
    // Удар молота о наковальню
    tone(t, 'square', 920, 460, 0.08, 0.12);
    noiseBurst(t, 0.1, 'bandpass', 2600, 1100, 2.5, 0.24);
    if (ok) {
      tone(t + 0.02, 'sine', 1320, 1320, 0.65, 0.16, true);
      tone(t + 0.04, 'triangle', 1980, 1980, 0.5, 0.09, true);
    } else {
      tone(t + 0.03, 'sawtooth', 180, 95, 0.28, 0.14);
    }
  }

  function sfxQuest(done) {
    if (!canPlay('quest', 0.12)) return;
    const t = ctx.currentTime;
    if (done) {
      [440, 554.37, 659.25, 880].forEach((f, i) => {
        tone(t + i * 0.075, 'triangle', f, f, 0.55, 0.14, true, 0.02);
      });
    } else {
      tone(t, 'triangle', 329.6, 440, 0.24, 0.14, true);
    }
  }

  function sfxTeleport() {
    if (!canPlay('tp', 0.2)) return;
    const t = ctx.currentTime;
    noiseBurst(t, 0.45, 'bandpass', 400, 3200, 2.2, 0.18, true);
    tone(t, 'sine', 330, 880, 0.42, 0.14, true, 0.04);
    tone(t + 0.08, 'triangle', 495, 1320, 0.42, 0.1, true, 0.04);
  }

  function sfxXpStone() {
    if (!canPlay('xps', 0.15)) return;
    const t = ctx.currentTime;
    [523.25, 659.25, 987.77, 1318.5].forEach((f, i) => {
      tone(t + i * 0.055, 'sine', f, f * 1.01, 0.65, 0.14, true, 0.015);
    });
  }

  function sfxFaction(side) {
    if (!canPlay('fac', 0.2)) return;
    const t = ctx.currentTime;
    if (side === 'heaven') {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        tone(t + i * 0.07, 'sine', f, f, 1.0, 0.13, true, 0.03);
      });
    } else {
      [146.83, 174.61, 220, 277.18].forEach((f, i) => {
        tone(t + i * 0.06, 'sawtooth', f, f * 0.99, 0.9, 0.11, true, 0.04);
      });
    }
  }

  function sfxDeath() {
    if (!canPlay('die', 0.25)) return;
    const t = ctx.currentTime;
    tone(t, 'sine', 196, 130.8, 1.1, 0.22, true);
    tone(t + 0.02, 'triangle', 392, 261.6, 0.9, 0.1, true);
  }

  function sfxUi() {
    if (!canPlay('ui', 0.045)) return;
    const t = ctx.currentTime;
    tone(t, 'triangle', 560, 420, 0.045, 0.06);
  }

  // Разблокировка при первом клике/нажатии
  const unlock = () => {
    if (unlocked) {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    unlocked = true;
    ensure();
  };

  function toggle() {
    cfg.on = !cfg.on;
    saveCfg(cfg);
    ensure();
    syncGains();
    if (cfg.on) sfxUi();
    return cfg.on;
  }

  function setMusicVol(v) {
    cfg.music = Math.max(0, Math.min(1, Number(v) || 0));
    if (cfg.music > 0 && !cfg.on) cfg.on = true;
    saveCfg(cfg);
    ensure();
    syncGains();
  }

  function setSfxVol(v) {
    cfg.sfx = Math.max(0, Math.min(1, Number(v) || 0));
    if (cfg.sfx > 0 && !cfg.on) cfg.on = true;
    saveCfg(cfg);
    ensure();
    syncGains();
  }

  function destroy() {
    destroyed = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
    }
  }

  return {
    get cfg() { return { ...cfg }; },
    unlock,
    toggle,
    setMusicVol,
    setSfxVol,
    setTheme,
    sfxAttack,
    sfxHit,
    sfxSkill,
    sfxPlayerHit,
    sfxKill,
    sfxLevelUp,
    sfxCoin,
    sfxShard,
    sfxItem,
    sfxEquip,
    sfxForge,
    sfxQuest,
    sfxTeleport,
    sfxXpStone,
    sfxFaction,
    sfxDeath,
    sfxUi,
    destroy,
  };
}
