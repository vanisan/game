import { useCallback, useEffect, useRef, useState } from 'react';
import { startGame, type GameApi } from './game/engine.js';
import { LoginScreen } from './components/LoginScreen';
import { ChatPanel } from './components/ChatPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  auth,
  onAuthStateChanged,
  signInWithGoogle,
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

export default function App() {
  const apiRef = useRef<GameApi | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [audioOn, setAudioOn] = useState(true);
  const [musicVol, setMusicVol] = useState(0.42);
  const [sfxVol, setSfxVol] = useState(0.68);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [cloudState, setCloudState] = useState<'idle' | 'syncing' | 'ok' | 'err'>('idle');
  const [accountOpen, setAccountOpen] = useState(false);

  const [currentZone, setCurrentZone] = useState(0);
  const [inSelect, setInSelect] = useState(true);
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayer[]>([]);
  const [chatMsgs, setChatMsgs] = useState<ChatMsg[]>([]);

  const saveTimerRef = useRef<number | null>(null);
  const lastSentSigRef = useRef('');
  const lastSentAtRef = useRef(0);
  const cloudReadyRef = useRef(false);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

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
      await saveCloudSlots(target.uid, target.displayName || 'Игрок', api.getSlotsSnapshot());
      setCloudState('ok');
    } catch {
      setCloudState('err');
    }
  }, []);

  // Debounced cloud save (3.5s) to protect Firestore write quota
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
        void saveCloudSlots(target.uid, target.displayName || 'Игрок', slots)
          .then(() => setCloudState('ok'))
          .catch(() => setCloudState('err'));
      }, 3500);
    },
    [],
  );

  // Initialize game engine and online hooks once
  useEffect(() => {
    const api = startGame({ startAtLogin: true });
    apiRef.current = api;
    api.setOnlineHooks({
      onSave: (slots) => scheduleCloudSave(slots),
      onZoneChange: (z) => setCurrentZone(z),
      onSelectToggle: (sel) => {
        setInSelect(sel);
        if (sel && userRef.current) {
          void clearPresence(userRef.current.uid);
          lastSentSigRef.current = '';
        }
      },
      onOpenAccount: () => setAccountOpen(true),
      getAccountLabel: () => (userRef.current ? 'Онлайн · Google' : 'Офлайн · войти'),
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

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        cloudReadyRef.current = false;
        setCloudState('idle');
        setRemotePlayers([]);
        setChatMsgs([]);
        apiRef.current?.setRemotePlayers([]);
      }
    });
    return unsub;
  }, []);

  // Load cloud saves on sign-in (merge local slots if cloud is empty so progress is never lost)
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
          if (cloud && cloud.some(Boolean)) {
            api.applyCloudSlots(cloud);
            api.showToast('Облачное сохранение загружено', '#7de6ff');
          } else {
            const local = api.getSlotsSnapshot();
            if (local.some(Boolean)) {
              await saveCloudSlots(user.uid, user.displayName || 'Игрок', local);
              api.showToast('Герои сохранены в облако', '#7de6ff');
            }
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

  // Throttled presence sync (never every frame — only >= 1.8s when changed or 15s heartbeat)
  useEffect(() => {
    if (!authReady || !user || inSelect) return;

    const pushPresence = (force: boolean) => {
      const api = apiRef.current;
      if (!api) return;
      const st = api.getPlayerState();
      if (!st.active) return;

      const rx = Math.round(st.x / 2) * 2;
      const ry = Math.round(st.y / 2) * 2;
      const sig = `${st.zone}|${rx}|${ry}|${st.dir}|${st.flip ? 1 : 0}|${st.name}|${st.cls}|${st.lvl}|${st.up}|${st.side}|${st.eq.weapon || ''}|${st.eq.armor || ''}`;
      const now = Date.now();
      const elapsed = now - lastSentAtRef.current;

      if (!force && sig === lastSentSigRef.current && elapsed < 15000) return;

      lastSentSigRef.current = sig;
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
      });
    };

    pushPresence(true);
    const id = window.setInterval(() => pushPresence(false), 1800);

    const handleBeforeUnload = () => {
      void clearPresence(user.uid);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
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
    setLoggedIn(true);
    apiRef.current?.enterSelect();
  }, []);

  const handleGoogleLogin = useCallback(async () => {
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
    } finally {
      setGoogleBusy(false);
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
    apiRef.current?.showToast('Вы вышли из аккаунта Google');
  }, [flushCloudSave]);

  const handleSendChat = useCallback(
    async (text: string, channel: 'world' | 'zone') => {
      const api = apiRef.current;
      if (!user || !api) return;
      const st = api.getPlayerState();
      await sendChatMessage({
        uid: user.uid,
        name: st.name || user.displayName || 'Герой',
        cls: st.cls || 'barb',
        lvl: st.lvl || 1,
        zone: st.zone || 0,
        channel,
        text,
      });
    },
    [user],
  );

  const cloudLabel =
    cloudState === 'syncing'
      ? 'Синхронизация…'
      : cloudState === 'ok'
        ? 'Сохранено в облаке'
        : cloudState === 'err'
          ? 'Ошибка облака'
          : 'Офлайн';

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
          {loggedIn && !inSelect && (
            <ChatPanel
              messages={chatMsgs}
              currentZone={currentZone}
              onlineCount={remotePlayers.length + (user ? 1 : 0)}
              isOnline={!!user}
              myUid={user?.uid || null}
              onSend={handleSendChat}
              onGoogleLogin={() => void handleGoogleLogin()}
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
        {accountOpen && (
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
                <span>Аккаунт и онлайн</span>
                <button type="button" onClick={() => setAccountOpen(false)} aria-label="Закрыть">
                  ×
                </button>
              </header>
              <div className="oacc-body">
                {user ? (
                  <>
                    <div className="oacc-row">
                      {user.photoURL && (
                        <img
                          src={user.photoURL}
                          alt=""
                          className="oacc-ava"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div>
                        <b>{user.displayName || 'Игрок'}</b>
                        <small>{user.email || ''}</small>
                        <em className={`oacc-st ${cloudState}`}>{cloudLabel}</em>
                      </div>
                    </div>
                    <p className="oacc-note">
                      В текущей локации онлайн: <b>{remotePlayers.length + 1}</b>. Прогресс
                      автоматически сохраняется в облако.
                    </p>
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
                  </>
                ) : (
                  <>
                    <p className="oacc-note">
                      Сейчас вы играете локально. Войдите через Google, чтобы включить облачные
                      сохранения, видеть других игроков на карте и общаться в чате.
                    </p>
                    <div className="oacc-actions single">
                      <button
                        type="button"
                        className="pri"
                        disabled={googleBusy}
                        onClick={() => void handleGoogleLogin()}
                      >
                        {googleBusy ? 'Вход…' : 'Войти через Google'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
        {!loggedIn && (
          <LoginScreen
            onEnter={handleEnter}
            onGoogleLogin={handleGoogleLogin}
            googleBusy={googleBusy}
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
