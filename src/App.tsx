import { useCallback, useEffect, useRef, useState } from 'react';
import { startGame, type GameApi } from './game/engine.js';
import { LoginScreen } from './components/LoginScreen';

export default function App() {
  const apiRef = useRef<GameApi | null>(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [audioOn, setAudioOn] = useState(true);
  const [musicVol, setMusicVol] = useState(0.42);
  const [sfxVol, setSfxVol] = useState(0.68);

  useEffect(() => {
    const api = startGame({ startAtLogin: true });
    apiRef.current = api;
    if (api?.getAudioCfg) {
      const cfg = api.getAudioCfg();
      setAudioOn(cfg.on);
      setMusicVol(cfg.music);
      setSfxVol(cfg.sfx);
    }
    return () => {
      api?.destroy?.();
      apiRef.current = null;
    };
  }, []);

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

  return (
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
      {!loggedIn && (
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
  );
}
