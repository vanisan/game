import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startGame, type BotChatMessage, type BotSummary, type GameApi } from './game/engine.js';
import { LoginScreen } from './components/LoginScreen';
import { ChatPanel } from './components/ChatPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  auth,
  LOGIN_EMAIL_DOMAIN,
  onAuthStateChanged,
  signOutUser,
  type User,
} from './lib/firebase';
import {
  clearPresence,
  loadCloudSlots,
  saveCloudSlots,
  sendChatMessage,
  subscribeChat,
  subscribeZonePresence,
  writePresence,
  type ChatMsg,
  type RemotePlayer,
} from './lib/onlineService';

function displayLogin(u: User | null): string {
  if (!u) return '';
  if (u.displayName) return u.displayName;
  const email = u.email || '';
  if (email.endsWith(`@${LOGIN_EMAIL_DOMAIN}`)) {
    return email.slice(0, -LOGIN_EMAIL_DOMAIN.length - 1);
  }
  return email || 'Игрок';
}

export default function App() {
  const apiRef = useRef<GameApi | null>(null);
  const [audioOn, setAudioOn] = useState(true);
  const [musicVol, setMusicVol] = useState(0.42);
  const [sfxVol, setSfxVol] = useState(0.68);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [cloudState, setCloudState] = useState<'idle' | 'syncing' | 'ok' | 'err'>('idle');
  const [accountOpen, setAccountOpen] = useState(false);

  const [currentZone, setCurrentZone] = useState(0);
  const [inSelect, setInSelect] = useState(true);
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayer[]>([]);
  const [botsInZone, setBotsInZone] = useState(0);
  const [botsSummary, setBotsSummary] = useState<BotSummary[]>([]);
  const [chatMsgs, setChatMsgs] = useState<ChatMsg[]>([]);
  const [optimisticMsgs, setOptimisticMsgs] = useState<ChatMsg[]>([]);
  const [botMsgs, setBotMsgs] = useState<BotChatMessage[]>([]);

  const saveTimerRef = useRef<number | null>(null);
  const lastSentSigRef = useRef('');
  const lastSentMoveRef = useRef(false);
  const lastSentDirRef = useRef('');
  const lastSentSwingRef = useRef(0);
  const lastSentAtRef = useRef(0);
  const cloudReadyRef = useRef(false);
  const enteredRef = useRef(false);
  const userRef = useRef<User | null>(null);
  const pushPresenceRef = useRef<(force?: boolean, immediateZone?: boolean) => void>(() => {});
  userRef.current = user;

  // Merged chat feed (server messages + optimistic local echoes + live bot activity)
  const mergedChatMsgs = useMemo(() => {
    const serverKeys = new Set(chatMsgs.map((m) => `${m.uid}|${m.text}`));
    const pending = optimisticMsgs.filter((m) => !serverKeys.has(`${m.uid}|${m.text}`));
    const all = [...chatMsgs, ...botMsgs, ...pending];
    all.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return all.slice(-60);
  }, [chatMsgs, botMsgs, optimisticMsgs]);

  // Flush debounced cloud save immediately
  const flushCloudSave = useCallback(async (u?: User | null) => {
    const target = u || userRef.current;
    const api = apiRef.current;
    if (!target || !api || !cloudReadyRef.current) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setCloudState('syncing');
    try {
      await saveCloudSlots(target.uid, displayLogin(target), api.getSlotsSnapshot());
      setCloudState('ok');
    } catch {
      setCloudState('err');
    }
  }, []);

  // Debounced cloud save (2s) so actions persist promptly while respecting Firestore quota
  const scheduleCloudSave = useCallback(
    (slots: (Record<string, unknown> | null)[]) => {
      const target = userRef.current;
      if (!target || !cloudReadyRef.current) return;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      setCloudState('syncing');
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void saveCloudSlots(target.uid, displayLogin(target), slots)
          .then(() => setCloudState('ok'))
          .catch(() => setCloudState('err'));
      }, 2000);
    },
    [],
  );

  // Initialize game engine and online hooks once
  useEffect(() => {
    const api = startGame({ startAtLogin: true });
    apiRef.current = api;
    api.setOnlineHooks({
      onSave: (slots) => scheduleCloudSave(slots),
      onImmediateAction: () => pushPresenceRef.current(true),
      onZoneChange: (z) => {
        setCurrentZone(z);
        setBotsInZone(api.getBotsInZoneCount(z));
        setBotsSummary(api.getBotsSummary());
        pushPresenceRef.current(true, true);
      },
      onSelectToggle: (sel) => {
        setInSelect(sel);
        if (sel && userRef.current) {
          void clearPresence(userRef.current.uid);
          lastSentSigRef.current = '';
        }
      },
      onOpenAccount: () => setAccountOpen(true),
      onBotChat: (msg) => {
        setBotMsgs((prev) => [...prev.slice(-24), msg]);
      },
      getAccountLabel: () => (userRef.current ? displayLogin(userRef.current) : 'Онлайн'),
    });
    if (api?.getAudioCfg) {
      const cfg = api.getAudioCfg();
      setAudioOn(cfg.on);
      setMusicVol(cfg.music);
      setSfxVol(cfg.sfx);
    }
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (userRef.current) {
        void clearPresence(userRef.current.uid);
      }
      api?.destroy?.();
      apiRef.current = null;
    };
  }, [scheduleCloudSave]);

  // Listen to Firebase Auth state (online-only gate)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        cloudReadyRef.current = false;
        enteredRef.current = false;
        setCloudState('idle');
        setAccountOpen(false);
        setRemotePlayers([]);
        setChatMsgs([]);
        setOptimisticMsgs([]);
        apiRef.current?.setRemotePlayers([]);
      }
    });
    return unsub;
  }, []);

  // Load cloud saves strictly from the signed-in account and enter character select
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    cloudReadyRef.current = false;
    setCloudState('syncing');

    void (async () => {
      try {
        const cloud = await loadCloudSlots(user.uid);
        if (cancelled) return;
        const api = apiRef.current;
        if (api) {
          if (cloud) {
            api.applyCloudSlots(cloud);
          } else {
            const emptySlots: (Record<string, unknown> | null)[] = [null, null, null];
            api.applyCloudSlots(emptySlots);
            await saveCloudSlots(user.uid, displayLogin(user), emptySlots);
          }
          if (!enteredRef.current) {
            enteredRef.current = true;
            api.enterSelect();
          }
        }
        cloudReadyRef.current = true;
        setCloudState('ok');
      } catch {
        if (!cancelled) {
          cloudReadyRef.current = false;
          setCloudState('err');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Subscribe to real-time chat when signed in
  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = subscribeChat((msgs) => {
      setChatMsgs(msgs);
    });
    return unsub;
  }, [authReady, user]);

  // Subscribe to live players in the current zone (bounded query limit 30)
  useEffect(() => {
    if (!authReady || !user || inSelect) {
      setRemotePlayers([]);
      apiRef.current?.setRemotePlayers([]);
      return;
    }
    const unsub = subscribeZonePresence(currentZone, user.uid, (players) => {
      setRemotePlayers(players);
      apiRef.current?.setRemotePlayers(players);
    });
    return unsub;
  }, [authReady, user, currentZone, inSelect]);

  // Refresh bot-in-zone count and world locations smoothly
  useEffect(() => {
    if (!user || inSelect) return;
    const updateCount = () => {
      const api = apiRef.current;
      if (!api) return;
      setBotsInZone(api.getBotsInZoneCount(currentZone));
      setBotsSummary(api.getBotsSummary());
    };
    updateCount();
    const id = window.setInterval(updateCount, 1500);
    return () => window.clearInterval(id);
  }, [user, currentZone, inSelect]);

  // Low-latency presence sync: 450ms moving throttle + instant push on swing/stop/turn/zone
  useEffect(() => {
    if (!authReady || !user || inSelect) {
      pushPresenceRef.current = () => {};
      return;
    }

    const pushPresence = (force = false, immediateZone = false) => {
      const api = apiRef.current;
      if (!api) return;
      const st = api.getPlayerState();
      if (!st.active) return;

      const rx = Math.round(st.x);
      const ry = Math.round(st.y);
      const sig = `${st.zone}|${rx}|${ry}|${st.dir}|${st.flip ? 1 : 0}|${st.moving ? 1 : 0}|${st.swing}|${st.name}|${st.cls}|${st.lvl}|${st.up}|${st.side}|${st.eq.weapon || ''}|${st.eq.armor || ''}`;
      const now = Date.now();
      const elapsed = now - lastSentAtRef.current;

      const stateChanged =
        st.moving !== lastSentMoveRef.current ||
        st.dir !== lastSentDirRef.current ||
        st.swing !== lastSentSwingRef.current;

      if (!immediateZone && elapsed < 650) return;
      if (!force && !stateChanged && sig === lastSentSigRef.current && elapsed < 20000) return;
      if (!force && !stateChanged && elapsed < 1000) return;

      lastSentSigRef.current = sig;
      lastSentMoveRef.current = st.moving;
      lastSentDirRef.current = st.dir;
      lastSentSwingRef.current = st.swing;
      lastSentAtRef.current = now;

      void writePresence({
        uid: user.uid,
        name: st.name,
        cls: st.cls,
        lvl: st.lvl,
        zone: st.zone,
        x: st.x,
        y: st.y,
        dir: st.dir,
        flip: st.flip,
        skin: st.skin,
        hair: st.hair,
        style: st.style,
        up: st.up,
        side: st.side,
        eq: st.eq,
        moving: st.moving,
        swing: st.swing,
        vx: st.vx,
        vy: st.vy,
      }).catch(() => {
        // Presence is best-effort; avoid crashing the app on transient quota/rate limits
      });
    };

    pushPresenceRef.current = pushPresence;
    pushPresence(true, true);
    const id = window.setInterval(() => pushPresence(false), 1000);

    const handleBeforeUnload = () => {
      void clearPresence(user.uid);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      pushPresenceRef.current = () => {};
      window.clearInterval(id);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [authReady, user, currentZone, inSelect]);

  const syncAudio = useCallback(() => {
    const cfg = apiRef.current?.getAudioCfg();
    if (!cfg) return;
    setAudioOn(cfg.on);
    setMusicVol(cfg.music);
    setSfxVol(cfg.sfx);
  }, []);

  const handleEnter = useCallback(() => {
    apiRef.current?.unlockAudio();
    if (cloudReadyRef.current && !enteredRef.current && userRef.current) {
      enteredRef.current = true;
      apiRef.current?.enterSelect();
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    const current = userRef.current;
    if (current) {
      await flushCloudSave(current);
      await clearPresence(current.uid);
    }
    await signOutUser();
    setAccountOpen(false);
    setInSelect(true);
  }, [flushCloudSave]);

  const handleSendChat = useCallback(
    async (text: string, channel: 'world' | 'zone') => {
      const api = apiRef.current;
      if (!user || !api) return;
      const st = api.getPlayerState();
      const name = st.name || displayLogin(user);
      const tempId = `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const optimistic: ChatMsg = {
        id: tempId,
        uid: user.uid,
        name,
        cls: st.cls || 'barb',
        lvl: st.lvl || 1,
        zone: st.zone || 0,
        channel,
        text: text.trim().slice(0, 200),
        createdAtMs: Date.now(),
      };
      setOptimisticMsgs((prev) => [...prev.slice(-10), optimistic]);
      try {
        await sendChatMessage({
          uid: user.uid,
          name,
          cls: st.cls || 'barb',
          lvl: st.lvl || 1,
          zone: st.zone || 0,
          channel,
          text,
        });
      } catch (err) {
        setOptimisticMsgs((prev) => prev.filter((m) => m.id !== tempId));
        throw err;
      }
    },
    [user],
  );

  const cloudLabel =
    cloudState === 'syncing'
      ? 'Синхронизация…'
      : cloudState === 'ok'
        ? 'Сохранено на сервере'
        : cloudState === 'err'
          ? 'Ошибка сохранения'
          : 'Подключение…';

  const accountName = displayLogin(user);
  const showRealEmail = !!user?.email && !user.email.endsWith(`@${LOGIN_EMAIL_DOMAIN}`);
  const zoneOnlineCount = remotePlayers.length + botsInZone + (user ? 1 : 0);

  return (
    <ErrorBoundary>
      <div id="app">
        <div id="view">
          <canvas id="game" />
          <div id="lcluster">
            <div id="hud">
              <div id="name">
                <b id="lvl">1</b>
                <span id="hname" />
                <span id="goldw">
                  <svg viewBox="0 0 12 12" aria-hidden="true">
                    <circle cx="6" cy="6" r="5" fill="#d8b44c" stroke="#4a3812" strokeWidth="1" />
                    <circle cx="6" cy="6" r="2.8" fill="none" stroke="#fff2b0" strokeWidth=".8" />
                  </svg>
                  <i id="goldt">0</i>
                </span>
              </div>
              <div className="bar bar-hp">
                <i id="hp" />
                <span id="hpt" />
              </div>
              <div className="bar bar-mp">
                <i id="mp" />
                <span id="mpt" />
              </div>
            </div>
            <div id="buffs" />
          </div>
          <div id="tframe" hidden>
            <div className="tf-top">
              <b id="tlvl" />
              <span id="tname" />
              <button id="tclose" type="button" aria-label="Снять цель">
                ×
              </button>
            </div>
            <div className="bar bar-thp">
              <i id="thp" />
              <span id="thpt" />
            </div>
          </div>
          <div id="rcluster">
            <div className="mini-wrap">
              <canvas id="mini" width={76} height={76} />
              <div id="clock" />
            </div>
            <div id="quest" />
          </div>
          <div id="toast" aria-live="polite" />
          {user && !inSelect && (
            <ChatPanel
              messages={mergedChatMsgs}
              currentZone={currentZone}
              onlineCount={zoneOnlineCount}
              myUid={user.uid}
              onSend={handleSendChat}
              getZoneName={(z) => apiRef.current?.getZoneName(z) || 'Локация'}
            />
          )}
        </div>
        <div id="dock">
          <div id="xpbar">
            <i id="xp" />
            <span id="xpt" />
          </div>
          <div className="dock-row">
            <div id="slots" />
            <button id="menub" type="button" aria-label="Меню">
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <rect x="2.5" y="2.5" width="6" height="6" rx="1" />
                <rect x="11.5" y="2.5" width="6" height="6" rx="1" />
                <rect x="2.5" y="11.5" width="6" height="6" rx="1" />
                <rect x="11.5" y="11.5" width="6" height="6" rx="1" />
              </svg>
              <span>Меню</span>
              <em id="mpts" hidden />
            </button>
          </div>
        </div>
        <div id="select" hidden />
        <div className="sheet" id="sheet" data-size="md" hidden>
          <div className="win" id="win" role="dialog" aria-modal="true">
            <header>
              <span className="hl">
                <button id="back" type="button" hidden aria-label="Назад в меню">
                  ‹
                </button>
                <span id="stitle" />
              </span>
              <button id="close" type="button" aria-label="Закрыть">
                ×
              </button>
            </header>
            <div className="body" id="sbody" />
            <div id="sfoot" hidden />
          </div>
        </div>
        {accountOpen && user && (
          <div
            className="oacc-backdrop"
            onClick={() => setAccountOpen(false)}
          >
            <div
              className="oacc-win"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <header>
                <span>Аккаунт</span>
                <button type="button" onClick={() => setAccountOpen(false)} aria-label="Закрыть">
                  ×
                </button>
              </header>
              <div className="oacc-body">
                <div className="oacc-row">
                  <div>
                    <b>{accountName}</b>
                    {showRealEmail && <small>{user.email}</small>}
                    <em className={`oacc-st ${cloudState}`}>{cloudLabel}</em>
                  </div>
                </div>
                <p className="oacc-note">
                  В текущей локации онлайн: <b>{zoneOnlineCount}</b>. Все герои и прогресс хранятся
                  на сервере.
                </p>
                {botsSummary.length > 0 && (
                  <div className="oacc-bots">
                    <div className="oacc-bots-title">В мире всегда онлайн:</div>
                    {botsSummary.map((b) => (
                      <div key={b.id} className="oacc-bot-row">
                        <b>
                          {b.name} <small>Ур. {b.lvl}</small>
                        </b>
                        <span>
                          {b.zoneName} · {b.activity}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="oacc-actions">
                  <button
                    type="button"
                    className="pri"
                    onClick={() => void flushCloudSave()}
                  >
                    Сохранить сейчас
                  </button>
                  <button type="button" onClick={() => void handleSignOut()}>
                    Выйти
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {(!authReady || !user) && (
          <LoginScreen
            onEnter={handleEnter}
            audioOn={audioOn}
            musicVol={musicVol}
            sfxVol={sfxVol}
            onUnlockAudio={() => apiRef.current?.unlockAudio()}
            onToggleAudio={() => {
              apiRef.current?.toggleAudio();
              syncAudio();
            }}
            onMusicVol={(v) => {
              apiRef.current?.setMusicVol(v);
              syncAudio();
            }}
            onSfxVol={(v) => {
              apiRef.current?.setSfxVol(v);
              syncAudio();
            }}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
