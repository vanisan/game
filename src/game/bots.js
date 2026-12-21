/* ===== ВСЕГДА-ОНЛАЙН АВТОНОМНЫЕ ИГРОКИ-БОТЫ (24/7 МИРОВОЕ ВРЕМЯ) =====
   Два постоянных героя (Арес и Лира), полностью НЕ зависящие от игрока,
   его локации, его входа/выхода или онлайн-статуса.
   Прогресс, экипировка, заточка, квесты и текущая локация вычисляются от
   единого реального времени (WORLD_EPOCH_MS) — одинаково во всех браузерах
   и даже после часов/дней без единого игрока в сети. */

// Единая точка отсчёта мира (UTC) — не зависит от клиента и localStorage
const WORLD_EPOCH_MS = Date.UTC(2026, 11, 21, 9, 0, 0);

const BOT_TEMPLATES = [
  {
    id: 'bot_ares',
    name: 'Арес',
    cls: 'pala',
    skin: 1,
    hair: 2,
    style: 0,
    sidePick: 'hell',
    seed: 4109,
    timeOffsetSec: 1850,   // независимое смещение старта
    staySecBase: 223,      // простое число — почти не совпадает с Лирой
    xpRate: 1.0,
    chatColor: '#ffe28a',
  },
  {
    id: 'bot_lira',
    name: 'Лира',
    cls: 'mage',
    skin: 0,
    hair: 1,
    style: 2,
    sidePick: 'heaven',
    seed: 8837,
    timeOffsetSec: 3420,   // стартовала заметно раньше / в другом темпе
    staySecBase: 281,      // другой цикл смены карт
    xpRate: 1.12,
    chatColor: '#b29cff',
  },
];

// Детерминированный генератор (mulberry32)
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function botScore(item, isMagic) {
  if (!item) return 0;
  const st = item.stats || {};
  return (
    (item.atk || 0) * 1.4 +
    (item.def || 0) * 1.1 +
    (st.str || 0) * (isMagic ? 1 : 4) +
    (st.vit || 0) * 3.5 +
    (st.agi || 0) * 2.5 +
    (st.int || 0) * (isMagic ? 4.5 : 0.8) +
    (item.r || 0) * 14 +
    (item.lvl || 1) * 1.5
  );
}

function townForLevel(lvl) {
  if (lvl >= 32) return 11; // Бухта Чайки
  if (lvl >= 27) return 10; // Приливный причал
  if (lvl >= 21) return 8;  // Златоград
  if (lvl >= 9) return 4;   // Каменный Брод
  return 0;                 // Говорящий Остров
}

export function createBotSystem(env) {
  const {
    T,
    CLASSES,
    ITEMS,
    QUESTS,
    ZONES,
    MAXLV,
    SIDE_LV,
    starter,
    usable,
    xpNeed,
    qXp,
    upAtk,
    free,
    path,
    dist,
    getState,
    onBotChat,
    spawnFxNum,
    spawnAttackFx,
    spawnHitVfx,
    killMobByBot,
  } = env;

  const bots = [];

  function botMaxHp(b) {
    const C = CLASSES[b.cls];
    const vit =
      (C.grow.vit || 0) * (b.lvl - 1) +
      Object.values(b.eq).reduce((a, id) => a + (ITEMS[id]?.stats?.vit || 0), 0);
    return Math.round((110 + (b.lvl - 1) * 14 + vit * 10) * (b.side === 'heaven' ? 1.1 : 1));
  }

  function botAtk(b) {
    const C = CLASSES[b.cls];
    const isMag = !!C.magic;
    const str =
      (C.grow.str || 0) * (b.lvl - 1) +
      Object.values(b.eq).reduce((a, id) => a + (ITEMS[id]?.stats?.str || 0), 0);
    const agi =
      (C.grow.agi || 0) * (b.lvl - 1) +
      Object.values(b.eq).reduce((a, id) => a + (ITEMS[id]?.stats?.agi || 0), 0);
    const intel =
      (C.grow.int || 0) * (b.lvl - 1) +
      Object.values(b.eq).reduce((a, id) => a + (ITEMS[id]?.stats?.int || 0), 0);
    const base = isMag ? 12 + intel * 4 : 12 + str * 3 + agi * 2;
    const wId = b.eq.weapon;
    const gear =
      Object.values(b.eq).reduce((a, id) => a + (ITEMS[id]?.atk || 0), 0) -
      (ITEMS[wId]?.atk || 0) +
      (wId ? upAtk(wId, b.up || 0) : 0);
    return Math.round((base + gear) * (b.side === 'hell' ? 1.1 : 1));
  }

  function botDef(b) {
    const C = CLASSES[b.cls];
    const str =
      (C.grow.str || 0) * (b.lvl - 1) +
      Object.values(b.eq).reduce((a, id) => a + (ITEMS[id]?.stats?.str || 0), 0);
    return Math.round(
      str * 4 + Object.values(b.eq).reduce((a, id) => a + (ITEMS[id]?.def || 0), 0),
    );
  }

  // Детерминированный выбор подходящих зон для уровня бота
  function eligibleHuntZones(lvl) {
    const list = [];
    for (let i = 0; i < ZONES.length; i++) {
      const z = ZONES[i];
      if (!z || z.town || !z.mobs) continue;
      if (z.raid && lvl < 42) continue;
      if (lvl >= z.lv[0] - 2 && lvl <= z.lv[1] + 5) {
        list.push(i);
      }
    }
    if (!list.length) {
      let best = 1;
      for (let i = 0; i < ZONES.length; i++) {
        const z = ZONES[i];
        if (!z || z.town || !z.mobs) continue;
        if (lvl >= z.lv[0] - 1) best = i;
      }
      list.push(best);
    }
    return list;
  }

  // Текущее окно расписания мира (одинаково на всех устройствах)
  function scheduleForNow(tpl, b, nowMs) {
    const elapsedSec = Math.max(0, (nowMs - WORLD_EPOCH_MS) / 1000) + tpl.timeOffsetSec;
    const slot = Math.floor(elapsedSec / tpl.staySecBase);
    const slotRemSec = tpl.staySecBase - (elapsedSec % tpl.staySecBase);
    const rng = makeRng((tpl.seed ^ Math.imul(slot, 2654435761)) >>> 0);

    const home = townForLevel(b.lvl);
    const hunts = eligibleHuntZones(b.lvl);
    const Qq = QUESTS[b.q.i];
    const questZone = Qq && b.q.on && ZONES[Qq.z] ? Qq.z : null;

    // 25% времени — визит в город (торговля, кузнец, квесты), 75% — охота на карте
    const goTown = rng() < 0.25 || (Qq && b.q.on && b.q.n >= Qq.n);
    let zone;
    let activity;
    if (goTown) {
      // Иногда заглядывают в другой город своего диапазона, но чаще в свой по уровню
      const towns = ZONES.filter((z) => z.town && z.lv[0] <= Math.max(1, b.lvl)).map((z) => z.i);
      zone = rng() < 0.72 || !towns.length ? home : towns[Math.floor(rng() * towns.length)];
      activity = Qq && b.q.on && b.q.n >= Qq.n ? 'Сдаёт квест' : 'В городе';
    } else if (questZone !== null && rng() < 0.65) {
      zone = questZone;
      activity = `Квест: ${Qq.title}`;
    } else {
      zone = hunts[Math.floor(rng() * hunts.length)];
      activity = 'Охота';
    }
    return { slot, slotRemSec, zone, activity };
  }

  function botSay(b, text, channel = 'world', force = false) {
    if (!text) return;
    if (!force && b.chatCd > 0) return;
    b.chatCd = 24 + Math.random() * 22;
    if (onBotChat) {
      onBotChat({
        id: `${b.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        uid: b.id,
        name: b.name,
        cls: b.cls,
        lvl: b.lvl,
        zone: b.zone,
        channel,
        text,
        createdAtMs: Date.now(),
      });
    }
  }

  function tryEquipItem(b, id, silent = false, rng = Math.random) {
    void rng;
    const item = ITEMS[id];
    if (!item || item.hidden || !usable(id, b.cls) || item.lvl > b.lvl) return false;
    const curId = b.eq[item.slot];
    const cur = curId ? ITEMS[curId] : null;
    const isMag = !!CLASSES[b.cls].magic;
    if (botScore(item, isMag) > botScore(cur, isMag) + 0.5) {
      b.eq[item.slot] = id;
      if (!silent) botSay(b, `Экипировал: ${item.name}!`);
      return true;
    }
    return false;
  }

  function shopAndUpgrade(b, silent = false, rng = Math.random) {
    const isMag = !!CLASSES[b.cls].magic;
    const candidates = Object.keys(ITEMS).filter((id) => {
      const v = ITEMS[id];
      return (
        v &&
        !v.hidden &&
        !v.pvp &&
        v.r <= 2 &&
        v.lvl <= b.lvl &&
        v.price > 0 &&
        v.price <= b.gold &&
        usable(id, b.cls)
      );
    });
    candidates.sort((a, c) => botScore(ITEMS[c], isMag) - botScore(ITEMS[a], isMag));
    for (const id of candidates) {
      const v = ITEMS[id];
      const cur = b.eq[v.slot] ? ITEMS[b.eq[v.slot]] : null;
      if (botScore(v, isMag) > botScore(cur, isMag) + 2) {
        b.gold -= v.price;
        b.eq[v.slot] = id;
        if (!silent) botSay(b, `Купил снаряжение: ${v.name}`);
        break;
      }
    }
    if ((b.shards | 0) >= 1) {
      const sItems = Object.keys(ITEMS).filter((id) => {
        const v = ITEMS[id];
        return v && v.pvp && !v.hidden && v.lvl <= b.lvl && usable(id, b.cls);
      });
      sItems.sort((a, c) => botScore(ITEMS[c], isMag) - botScore(ITEMS[a], isMag));
      for (const id of sItems) {
        if (tryEquipItem(b, id, silent, rng)) {
          b.shards -= 1;
          break;
        }
      }
    }
    const upCost = 220 + (b.up || 0) * 320;
    const maxUp = Math.min(12, Math.floor(b.lvl / 4) + 1);
    if ((b.up || 0) < maxUp && b.gold >= upCost * 1.4 && rng() < 0.35) {
      b.gold -= upCost;
      b.up = (b.up || 0) + 1;
      if (!silent && b.up >= 4) botSay(b, `Заточил оружие до +${b.up}!`);
    }
  }

  function grantBotXp(b, amount, silent = false, rng = Math.random) {
    b.xp += Math.round(amount);
    let leveled = false;
    while (b.lvl < MAXLV && b.xp >= xpNeed(b.lvl)) {
      b.xp -= xpNeed(b.lvl);
      b.lvl++;
      leveled = true;
    }
    if (b.lvl >= MAXLV) b.xp = 0;
    if (leveled) {
      b.hp = botMaxHp(b);
      b.home = townForLevel(b.lvl);
      shopAndUpgrade(b, silent, rng);
      if (b.lvl >= SIDE_LV && !b.side && b.q.i >= QUESTS.length) {
        b.side = b.sidePick;
        if (!silent) botSay(b, b.side === 'heaven' ? 'Выбрал путь Рая!' : 'Принял силу Ада!');
      } else if (!silent && (b.lvl % 2 === 0 || b.lvl <= 6)) {
        botSay(b, `Достиг ${b.lvl} уровня!`);
      }
    }
  }

  function completeQuestIfReady(b, silent = false, rng = Math.random) {
    const Qq = QUESTS[b.q.i];
    if (!Qq || !b.q.on || b.q.n < Qq.n) return false;
    b.q.i++;
    b.q.n = 0;
    b.q.on = 0;
    const rg = Qq.gold || Qq.lvl * 40;
    b.gold += rg;
    grantBotXp(b, qXp(Qq), silent, rng);
    const rw = Qq.reward ? Qq.reward(b.cls) : [];
    for (const id of rw) tryEquipItem(b, id, true, rng);
    shopAndUpgrade(b, silent, rng);
    if (!silent) botSay(b, `Выполнил квест «${Qq.title}»!`);
    return true;
  }

  // Быстрая детерминированная промотка с WORLD_EPOCH_MS до текущего момента (O(<=1200) шагов)
  function simulateFromEpoch(tpl, b, nowMs) {
    const totalSec = Math.max(0, (nowMs - WORLD_EPOCH_MS) / 1000) + tpl.timeOffsetSec;
    const rng = makeRng(tpl.seed);

    // Ограничиваем число шагов для мгновенного старта даже спустя годы
    const rawStepSec = 28;
    const maxSteps = 900;
    const effSec = Math.min(totalSec, rawStepSec * maxSteps);
    const steps = Math.floor(effSec / rawStepSec);

    for (let s = 0; s < steps; s++) {
      const Qq = QUESTS[b.q.i];
      if (Qq && b.q.on && b.q.n >= Qq.n) {
        completeQuestIfReady(b, true, rng);
        continue;
      }
      if (Qq && !b.q.on && b.lvl >= Qq.lvl) {
        b.q.on = 1;
        continue;
      }
      const huntList = eligibleHuntZones(b.lvl);
      const zIdx =
        Qq && b.q.on && ZONES[Qq.z] && rng() < 0.72
          ? Qq.z
          : huntList[Math.floor(rng() * huntList.length)];
      const Z0 = ZONES[zIdx];
      if (Z0 && Z0.mobs) {
        const kills = 2 + Math.floor(rng() * 3);
        for (let k = 0; k < kills; k++) {
          const mDef = Z0.mobs[rng() < 0.5 ? 0 : Math.min(1, Z0.mobs.length - 1)];
          const mLv = mDef ? mDef[2] : b.lvl;
          const isBoss = !!(Qq && b.q.on && Qq.kind === 'boss' && rng() < 0.22);
          b.gold += Math.round((6 + mLv * 2.4) * (isBoss ? 8 : 1));
          if (Z0.raid && isBoss) b.shards = (b.shards | 0) + 1;
          grantBotXp(b, Math.round((12 + mLv * 8.5) * tpl.xpRate * (isBoss ? 5 : 1)), true, rng);
          if (Qq && b.q.on && Qq.z === zIdx && (Qq.kind === 'boss') === isBoss && b.q.n < Qq.n) {
            b.q.n++;
          }
        }
        if (rng() < 0.28) shopAndUpgrade(b, true, rng);
      }
    }

    // Если с эпохи прошло много дней — гарантируем, что высокоуровневые боты полностью одеты
    if (totalSec > rawStepSec * maxSteps) {
      shopAndUpgrade(b, true, rng);
      shopAndUpgrade(b, true, rng);
    }

    const sched = scheduleForNow(tpl, b, nowMs);
    b.zone = sched.zone;
    b.schedSlot = sched.slot;
    b.activity = sched.activity;
    b.home = townForLevel(b.lvl);
    b.maxHp = botMaxHp(b);
    b.hp = b.maxHp;
  }

  // Независимая точка появления внутри локации — НЕ рядом со спавном игрока!
  function pickIndependentSpot(b, zone, state) {
    const Z0 = ZONES[zone];
    if (!Z0) return;
    const rng = makeRng((hashStr(b.id) ^ Math.imul(zone + 1, 7919) ^ Math.imul((b.schedSlot || 0) + 1, 104729)) >>> 0);
    const mobs = state && state.zone === zone ? state.mobs : null;
    const npcs = state && state.zone === zone ? state.npcs : null;
    const spawn = state && state.zone === zone ? state.spawn : null;

    if (Z0.town && npcs && npcs.length) {
      // В городе бот сам ходит по своим делам: кузница, лавка, гильдия, храм — не у точки входа игрока
      const pick = npcs[Math.floor(rng() * npcs.length)];
      const ox = (rng() * 4 - 2) * T;
      const oy = (1 + rng() * 1.5) * T;
      const tx = pick.x + ox;
      const ty = pick.y + oy;
      if (free(tx, ty)) {
        b.x = tx;
        b.y = ty;
        b.path = [];
        b.placedInZone = zone;
        return;
      }
    }

    if (!Z0.town && mobs && mobs.length) {
      // В охотничьей локации — возле случайного лагеря мобов подальше от спавна игрока
      const far = spawn
        ? mobs.filter((m) => !m.dead && Math.hypot(m.x - spawn[0] * T, m.y - spawn[1] * T) > 10 * T)
        : mobs.filter((m) => !m.dead);
      const pool = far.length ? far : mobs.filter((m) => !m.dead);
      if (pool.length) {
        const m = pool[Math.floor(rng() * pool.length)];
        const tx = m.x + (rng() * 3 - 1.5) * T;
        const ty = m.y + (rng() * 3 - 1.5) * T;
        if (free(tx, ty)) {
          b.x = tx;
          b.y = ty;
          b.path = [];
          b.placedInZone = zone;
          return;
        }
      }
    }

    // Запасной поиск любой свободной точки вдали от угла спавна игрока
    const minX = 4;
    const maxX = Math.max(8, Z0.w - 5);
    const minY = 4;
    const maxY = Math.max(8, Z0.h - 5);
    for (let tries = 0; tries < 24; tries++) {
      const tx = (minX + rng() * (maxX - minX) + 0.5) * T;
      const ty = (minY + rng() * (maxY - minY) + 0.5) * T;
      if (spawn && Math.hypot(tx - spawn[0] * T, ty - spawn[1] * T) < 7 * T) continue;
      if (free(tx, ty)) {
        b.x = tx;
        b.y = ty;
        b.path = [];
        b.placedInZone = zone;
        return;
      }
    }
    b.x = (Z0.w * 0.5) * T;
    b.y = (Z0.h * 0.5) * T;
    b.path = [];
    b.placedInZone = zone;
  }

  function initBots() {
    bots.length = 0;
    const nowMs = Date.now();
    BOT_TEMPLATES.forEach((tpl, idx) => {
      const b = {
        tpl,
        id: tpl.id,
        name: tpl.name,
        cls: tpl.cls,
        skin: tpl.skin,
        hair: tpl.hair,
        style: tpl.style,
        sidePick: tpl.sidePick,
        side: '',
        lvl: 1,
        xp: 0,
        gold: 250,
        shards: 0,
        zone: 0,
        home: 0,
        eq: starter(tpl.cls),
        up: 0,
        q: { i: 0, n: 0, on: 0 },
        x: 0,
        y: 0,
        dir: 'd',
        flip: false,
        moving: false,
        anim: 0,
        swing: 0,
        swingMax: 0.5,
        cd: 0.4 + idx * 0.3,
        hp: 100,
        maxHp: 100,
        path: [],
        target: null,
        taskT: 1.5 + idx * 1.4,
        chatCd: 14 + idx * 11,
        simT: 4 + idx * 3,
        roamGoal: null,
        turn: 0,
        deadT: 0,
        schedSlot: -1,
        activity: 'Охота',
        placedInZone: -1,
      };
      simulateFromEpoch(tpl, b, nowMs);
      bots.push(b);
    });
  }

  initBots();

  function botFace(b, tx, ty) {
    const dx = tx - b.x;
    const dy = ty - b.y;
    const od = b.dir;
    const of = b.flip;
    if (Math.abs(dx) > Math.abs(dy)) {
      b.dir = 's';
      b.flip = dx < 0;
    } else {
      b.dir = dy < 0 ? 'u' : 'd';
      b.flip = false;
    }
    if (od !== b.dir || of !== b.flip) b.turn = 0.14;
  }

  function stepMove(b, dt, tx, ty, stopDist = 14) {
    const d = Math.hypot(tx - b.x, ty - b.y);
    if (d <= stopDist) {
      b.path = [];
      b.moving = false;
      return true;
    }
    const sp = 56 * dt;
    if (!b.path.length) {
      b.path = path((b.x / T) | 0, (b.y / T) | 0, (tx / T) | 0, (ty / T) | 0, true);
      if (!b.path.length) {
        const dx = tx - b.x;
        const dy = ty - b.y;
        const nx = b.x + (dx / d) * sp;
        const ny = b.y + (dy / d) * sp;
        if (free(nx, b.y)) b.x = nx;
        if (free(b.x, ny)) b.y = ny;
        botFace(b, tx, ty);
        b.moving = true;
        return false;
      }
    }
    const node = b.path[0];
    const dx = node.x - b.x;
    const dy = node.y - b.y;
    const nd = Math.hypot(dx, dy);
    if (nd <= sp) {
      b.x = node.x;
      b.y = node.y;
      b.path.shift();
    } else {
      const nx = b.x + (dx / nd) * sp;
      const ny = b.y + (dy / nd) * sp;
      if (free(nx, b.y)) b.x = nx;
      else b.path = [];
      if (free(b.x, ny)) b.y = ny;
      else b.path = [];
      botFace(b, node.x, node.y);
    }
    b.moving = true;
    return false;
  }

  function syncBotSchedule(b, nowMs, state) {
    const sched = scheduleForNow(b.tpl, b, nowMs);
    b.activity = sched.activity;
    if (sched.slot !== b.schedSlot) {
      const prevZone = b.zone;
      b.schedSlot = sched.slot;
      b.zone = sched.zone;
      b.path = [];
      b.target = null;
      b.roamGoal = null;
      b.placedInZone = -1;
      if (prevZone !== b.zone) {
        if (state && prevZone === state.zone) {
          botSay(b, `Перешёл в «${ZONES[b.zone]?.name || 'другую локацию'}»`, 'zone', true);
        } else if (state && b.zone === state.zone) {
          pickIndependentSpot(b, b.zone, state);
          botSay(b, `Зашёл в «${ZONES[b.zone]?.name || 'локацию'}»`, 'zone');
        }
      }
    }
  }

  function updateOffscreenBot(b, dt) {
    b.simT -= dt;
    if (b.simT > 0) return;
    b.simT = 5.5 + Math.random() * 3.5;

    const Qq = QUESTS[b.q.i];
    const inTown = !!ZONES[b.zone]?.town;

    if (b.deadT > 0) {
      b.deadT = Math.max(0, b.deadT - 6);
      if (b.deadT <= 0) b.hp = botMaxHp(b);
      return;
    }

    if (Qq && b.q.on && b.q.n >= Qq.n) {
      if (inTown) completeQuestIfReady(b);
      return;
    }

    if (Qq && !b.q.on && b.lvl >= Qq.lvl) {
      if (inTown) {
        b.q.on = 1;
        botSay(b, `Взял квест: «${Qq.title}»`);
      }
      return;
    }

    if (inTown) {
      if (Math.random() < 0.25) shopAndUpgrade(b);
      return;
    }

    const Z0 = ZONES[b.zone];
    if (Z0 && Z0.mobs) {
      const mDef = Z0.mobs[Math.random() < 0.5 ? 0 : Math.min(1, Z0.mobs.length - 1)];
      const mLv = mDef ? mDef[2] : b.lvl;
      const isBoss = !!(Qq && b.q.on && Qq.kind === 'boss' && Math.random() < 0.16);
      b.gold += Math.round((5 + mLv * 2.2) * (isBoss ? 8 : 1));
      if (Z0.raid && isBoss) b.shards = (b.shards | 0) + 1;
      grantBotXp(b, Math.round((10 + mLv * 7) * b.tpl.xpRate * (isBoss ? 5 : 1)));
      if (Qq && b.q.on && Qq.z === b.zone && (Qq.kind === 'boss') === isBoss && b.q.n < Qq.n) {
        b.q.n++;
      }
      if (Math.random() < 0.15) shopAndUpgrade(b);
    }
  }

  function updateInZoneBot(b, dt, state) {
    const { mobs, npcs, zone } = state;
    if (b.placedInZone !== zone) {
      pickIndependentSpot(b, zone, state);
    }

    b.maxHp = botMaxHp(b);
    if (b.hp <= 0) {
      b.deadT = 8;
      botSay(b, 'Повержен, передышка…', 'zone');
      b.hp = b.maxHp;
      pickIndependentSpot(b, zone, state);
      return;
    }

    if (b.swing > 0) b.swing = Math.max(0, b.swing - dt);
    if (b.turn > 0) b.turn = Math.max(0, b.turn - dt);
    if (b.cd > 0) b.cd -= dt;

    const hasAngry = b.target && !b.target.dead && dist(b.target, b) < 42;
    if (!hasAngry && b.hp < b.maxHp) {
      b.hp = Math.min(b.maxHp, b.hp + dt * (5 + b.maxHp * 0.04));
    }

    const Qq = QUESTS[b.q.i];
    const inTown = !!ZONES[zone]?.town;

    if (inTown) {
      const qNpc = npcs.find((n) => n.role === 'quest');
      const sNpc = npcs.find((n) => n.role === 'smith') || npcs.find((n) => n.role === 'shop');

      if (Qq && b.q.on && b.q.n >= Qq.n && qNpc) {
        const arrived = stepMove(b, dt, qNpc.x + 14, qNpc.y + 8, 18);
        if (arrived) {
          botFace(b, qNpc.x, qNpc.y);
          completeQuestIfReady(b);
          b.taskT = 3;
        }
      } else if (Qq && !b.q.on && b.lvl >= Qq.lvl && qNpc) {
        const arrived = stepMove(b, dt, qNpc.x - 14, qNpc.y + 8, 18);
        if (arrived) {
          botFace(b, qNpc.x, qNpc.y);
          b.q.on = 1;
          botSay(b, `Взял квест: «${Qq.title}»`);
          b.taskT = 2.5;
        }
      } else {
        b.taskT -= dt;
        if (!b.roamGoal || b.taskT <= 0) {
          b.taskT = 6 + Math.random() * 6;
          shopAndUpgrade(b);
          const pick = Math.random();
          if (pick < 0.35 && sNpc) {
            b.roamGoal = { x: sNpc.x + (Math.random() * 24 - 12), y: sNpc.y + 12 };
          } else if (npcs.length) {
            const rndNpc = npcs[(Math.random() * npcs.length) | 0];
            b.roamGoal = { x: rndNpc.x + (Math.random() * 28 - 14), y: rndNpc.y + 12 };
          }
        }
        if (b.roamGoal) {
          stepMove(b, dt, b.roamGoal.x, b.roamGoal.y, 16);
        } else {
          b.moving = false;
        }
      }
    } else {
      if (!b.target || b.target.dead) {
        const wantBoss = Qq && b.q.on && Qq.kind === 'boss';
        const living = mobs.filter((m) => !m.dead && (!m.raid || b.lvl >= 42));
        living.sort((a, c) => {
          const scoreA = dist(a, b) - (wantBoss && a.boss ? 200 : 0);
          const scoreC = dist(c, b) - (wantBoss && c.boss ? 200 : 0);
          return scoreA - scoreC;
        });
        b.target = living[0] || null;
      }
      const tgt = b.target;
      if (tgt && !tgt.dead) {
        const C = CLASSES[b.cls];
        const range = C.range || 24;
        const d = dist(tgt, b);
        if (d <= range + tgt.r - 4) {
          b.path = [];
          b.moving = false;
          botFace(b, tgt.x, tgt.y);
          if (b.cd <= 0) {
            b.cd = Math.max(0.7, (C.cd || 1.0) * 1.15);
            b.swing = b.swingMax = 0.48;
            const dmg = Math.max(2, Math.round(botAtk(b) * (0.85 + Math.random() * 0.3)));
            if (spawnAttackFx) spawnAttackFx(b, tgt, C.range > 30, C.shot || '#ffd480');
            if (spawnHitVfx) spawnHitVfx(tgt.x, tgt.y - Math.max(8, tgt.r * 0.8), '#ffd480');
            if (spawnFxNum) spawnFxNum(tgt.x + (Math.random() * 8 - 4), tgt.y - 18, dmg, '#e6f2ff');
            tgt.hp -= dmg;
            const mDmg = Math.max(
              1,
              Math.round(tgt.dmg * (1 - botDef(b) / (botDef(b) + 50 * tgt.lv + 150)) * 0.7),
            );
            b.hp -= mDmg;
            if (tgt.hp <= 0) {
              const gold = Math.round((4 + tgt.lv * 2 + Math.random() * 8) * (tgt.boss ? 8 : 1));
              b.gold += gold;
              if (tgt.raid) b.shards = (b.shards | 0) + 1;
              grantBotXp(b, tgt.xp);
              if (Qq && b.q.on && Qq.z === zone && (Qq.kind === 'boss') === !!tgt.boss && b.q.n < Qq.n) {
                b.q.n++;
              }
              if (killMobByBot) killMobByBot(tgt);
              b.target = null;
              if (Math.random() < 0.22) shopAndUpgrade(b);
            }
          }
        } else {
          stepMove(b, dt, tgt.x, tgt.y, range * 0.7);
        }
      } else {
        b.moving = false;
      }
    }

    b.anim = b.moving ? (b.anim || 0.01) + dt * 15.5 : 0;
  }

  return {
    getBots: () => bots,
    getBotsInZone: (z) => bots.filter((b) => b.zone === z),
    getSummary: () =>
      bots.map((b) => ({
        id: b.id,
        name: b.name,
        cls: b.cls,
        lvl: b.lvl,
        zone: b.zone,
        zoneName: ZONES[b.zone]?.name || 'Мир',
        activity: b.activity || 'Онлайн',
        side: b.side || '',
      })),
    // Никогда не телепортируем ботов к игроку при входе в локацию — ставим их в собственной независимой точке
    onZoneLoaded: (z) => {
      const state = getState();
      for (const b of bots) {
        if (b.zone === z) {
          pickIndependentSpot(b, z, state);
        }
      }
    },
    update: (dt) => {
      const state = getState();
      const nowMs = Date.now();
      for (const b of bots) {
        if (b.chatCd > 0) b.chatCd -= dt;
        syncBotSchedule(b, nowMs, state);
        if (state && b.zone === state.zone) {
          updateInZoneBot(b, dt, state);
        } else {
          updateOffscreenBot(b, dt);
        }
      }
    },
    getRenderList: (z) =>
      bots
        .filter((b) => b.zone === z && b.placedInZone === z)
        .map((b) => {
          const C = CLASSES[b.cls];
          return {
            id: b.id,
            name: b.name,
            cls: b.cls,
            lvl: b.lvl,
            x: b.x,
            y: b.y,
            dir: b.dir,
            flip: b.flip,
            moving: b.moving,
            anim: b.anim,
            swing: b.swing,
            swingMax: b.swingMax,
            turn: b.turn,
            up: b.up || 0,
            side: b.side || '',
            hp: b.hp,
            maxHp: b.maxHp,
            look: {
              skin: b.skin,
              hair: b.hair,
              style: b.style,
              eq: b.eq,
              dual: C.dual,
              two: C.two,
              cls: b.cls,
            },
          };
        }),
  };
}
