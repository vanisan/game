import { FormEvent, useEffect, useRef, useState } from 'react';
import harborBg from '../assets/images/l2_harbor_login_1797789347398.jpg';
import {
  formatAuthError,
  registerWithLogin,
  resetPasswordForEmail,
  signInWithLogin,
  validateLoginId,
} from '../lib/firebase';

const LAST_ID_KEY = 'alder_last_id';

function loadLastId(): string {
  try {
    return localStorage.getItem(LAST_ID_KEY) || '';
  } catch {
    return '';
  }
}

function saveLastId(id: string) {
  try {
    if (id) localStorage.setItem(LAST_ID_KEY, id);
    else localStorage.removeItem(LAST_ID_KEY);
  } catch {
    // ignore storage errors
  }
}

interface LoginScreenProps {
  onEnter: () => void;
  audioOn: boolean;
  musicVol: number;
  sfxVol: number;
  onToggleAudio: () => void;
  onMusicVol: (v: number) => void;
  onSfxVol: (v: number) => void;
  onUnlockAudio: () => void;
}

type ModalMode = null | 'register' | 'lost' | 'options' | 'credits';

export function LoginScreen({
  onEnter,
  audioOn,
  musicVol,
  sfxVol,
  onToggleAudio,
  onMusicVol,
  onSfxVol,
  onUnlockAudio,
}: LoginScreenProps) {
  const [loginId, setLoginId] = useState(loadLastId);
  const [password, setPassword] = useState('');
  const [regId, setRegId] = useState('');
  const [regPwd, setRegPwd] = useState('');
  const [regPwd2, setRegPwd2] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [statusKind, setStatusKind] = useState<'err' | 'ok' | 'info'>('info');
  const [modal, setModal] = useState<ModalMode>(null);
  const [leaving, setLeaving] = useState(false);
  const fxRef = useRef<HTMLCanvasElement | null>(null);

  // Живая анимация поверх бухты: дрейф облаков, блики воды, сияние башни и чайки
  useEffect(() => {
    const cnv = fxRef.current;
    if (!cnv) return;
    const g = cnv.getContext('2d');
    if (!g) return;

    let raf = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      const w = cnv.clientWidth || 480;
      const h = cnv.clientHeight || 800;
      cnv.width = Math.round(w * dpr);
      cnv.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const clouds = Array.from({ length: 7 }, (_, i) => ({
      x: ((i * 0.19) % 1.3) - 0.15,
      y: 0.08 + (i % 4) * 0.085,
      w: 0.22 + (i % 3) * 0.11,
      h: 0.045 + (i % 2) * 0.025,
      sp: 0.008 + (i % 3) * 0.004,
      a: 0.1 + (i % 3) * 0.04,
    }));

    const glints = Array.from({ length: 34 }, (_, i) => ({
      x: 0.28 + ((i * 37) % 48) / 100,
      y: 0.77 + ((i * 23) % 21) / 100,
      w: 5 + (i % 4) * 5,
      ph: i * 1.3,
      sp: 1.6 + (i % 5) * 0.45,
    }));

    const motes = Array.from({ length: 22 }, (_, i) => ({
      x: ((i * 47) % 100) / 100,
      y: ((i * 31) % 95) / 100,
      r: 0.9 + (i % 3) * 0.65,
      sp: 0.012 + (i % 4) * 0.006,
      ph: i * 0.9,
    }));

    const birds = Array.from({ length: 5 }, (_, i) => ({
      x: ((i * 0.23) % 1.2) - 0.1,
      y: 0.16 + (i % 3) * 0.055,
      sp: 0.018 + (i % 3) * 0.007,
      sc: 0.7 + (i % 3) * 0.25,
      ph: i * 1.9,
    }));

    let prev = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const t = now / 1000;
      const W = cnv.clientWidth || 480;
      const H = cnv.clientHeight || 800;

      g.clearRect(0, 0, W, H);

      const sx = W * 0.885;
      const sy = H * 0.435;
      const sr = W * (0.14 + Math.sin(t * 1.4) * 0.02);
      const sg = g.createRadialGradient(sx, sy, 2, sx, sy, sr);
      sg.addColorStop(0, `rgba(255, 248, 210, ${0.42 + Math.sin(t * 1.8) * 0.12})`);
      sg.addColorStop(0.4, 'rgba(255, 232, 168, 0.14)');
      sg.addColorStop(1, 'rgba(255, 232, 168, 0)');
      g.fillStyle = sg;
      g.beginPath();
      g.arc(sx, sy, sr, 0, Math.PI * 2);
      g.fill();

      for (const c of clouds) {
        c.x += c.sp * dt;
        if (c.x > 1.25) c.x = -0.35;
        const cx = c.x * W;
        const cy = c.y * H;
        const rx = c.w * W;
        const ry = c.h * H;
        const cg = g.createRadialGradient(cx, cy, ry * 0.15, cx, cy, rx);
        cg.addColorStop(0, `rgba(255, 255, 255, ${c.a})`);
        cg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        g.fillStyle = cg;
        g.beginPath();
        g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
      }

      for (const b of glints) {
        const pulse = 0.5 + 0.5 * Math.sin(t * b.sp + b.ph);
        if (pulse < 0.35) continue;
        const alpha = (pulse - 0.35) * 1.25;
        const gx = b.x * W + Math.sin(t * 0.8 + b.ph) * 4;
        const gy = b.y * H;
        g.fillStyle = `rgba(235, 248, 255, ${alpha * 0.58})`;
        g.fillRect(gx - b.w * 0.5, gy, b.w * (0.6 + pulse * 0.6), 1.6);
        if (pulse > 0.78) {
          g.fillStyle = `rgba(255, 252, 224, ${(pulse - 0.78) * 3.2})`;
          g.fillRect(gx - 1.5, gy - 0.6, 3, 2.8);
        }
      }

      for (const m of motes) {
        m.x += Math.sin(t * 0.4 + m.ph) * 0.004 * dt;
        m.y -= m.sp * dt;
        if (m.y < -0.02) {
          m.y = 1.02;
          m.x = Math.random();
        }
        const a = 0.22 + 0.28 * Math.sin(t * 2 + m.ph);
        g.fillStyle = `rgba(255, 246, 214, ${a})`;
        g.beginPath();
        g.arc(m.x * W, m.y * H, m.r, 0, Math.PI * 2);
        g.fill();
      }

      g.strokeStyle = 'rgba(24, 38, 62, 0.52)';
      g.lineWidth = 1.25;
      g.lineCap = 'round';
      for (const bird of birds) {
        bird.x += bird.sp * dt;
        if (bird.x > 1.15) bird.x = -0.12;
        const bx = bird.x * W;
        const by = bird.y * H + Math.sin(t * 1.6 + bird.ph) * 6;
        const flap = Math.sin(t * 5.2 + bird.ph) * 3.4 * bird.sc;
        const span = 6.5 * bird.sc;
        g.beginPath();
        g.moveTo(bx - span, by - flap);
        g.quadraticCurveTo(bx - span * 0.45, by - 3.2 * bird.sc, bx, by);
        g.quadraticCurveTo(bx + span * 0.45, by - 3.2 * bird.sc, bx + span, by - flap);
        g.stroke();
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const finishLogin = () => {
    setLeaving(true);
    setTimeout(() => onEnter(), 240);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onUnlockAudio();
    const id = loginId.trim();
    const idErr = validateLoginId(id);
    if (idErr) {
      setStatusKind('err');
      setStatus(idErr);
      return;
    }
    if (!password) {
      setStatusKind('err');
      setStatus('Введите пароль (PWD).');
      return;
    }
    setBusy(true);
    setStatusKind('info');
    setStatus('Подключение к серверу…');
    try {
      await signInWithLogin(id, password);
      saveLastId(id);
      setStatusKind('ok');
      setStatus('Вход в Осиновую долину…');
      finishLogin();
    } catch (err) {
      setStatusKind('err');
      setStatus(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onUnlockAudio();
    const id = regId.trim();
    const idErr = validateLoginId(id);
    if (idErr) {
      setStatusKind('err');
      setStatus(idErr);
      return;
    }
    if (regPwd.length < 6) {
      setStatusKind('err');
      setStatus('Пароль должен быть не короче 6 символов.');
      return;
    }
    if (regPwd !== regPwd2) {
      setStatusKind('err');
      setStatus('Пароли не совпадают.');
      return;
    }
    setBusy(true);
    setStatusKind('info');
    setStatus('Создание онлайн-аккаунта…');
    try {
      await registerWithLogin(id, regPwd);
      saveLastId(id);
      setLoginId(id);
      setPassword('');
      setRegId('');
      setRegPwd('');
      setRegPwd2('');
      setModal(null);
      setStatusKind('ok');
      setStatus('Аккаунт создан! Вход в мир…');
      finishLogin();
    } catch (err) {
      setStatusKind('err');
      setStatus(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResetLogin = () => {
    saveLastId('');
    setLoginId('');
    setPassword('');
    setStatusKind('info');
    setStatus('Сохранённый логин очищен.');
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const mail = resetEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      setStatusKind('err');
      setStatus('Укажите настоящий email, привязанный к аккаунту.');
      return;
    }
    setBusy(true);
    try {
      await resetPasswordForEmail(mail);
      setStatusKind('ok');
      setStatus('Письмо для сброса пароля отправлено.');
    } catch (err) {
      setStatusKind('err');
      setStatus(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="l2login" className={leaving ? 'leaving' : ''}>
      <div className="l2-bg-wrap" aria-hidden="true">
        <img
          src={harborBg}
          alt=""
          className="l2-bg-img"
          referrerPolicy="no-referrer"
        />
        <canvas ref={fxRef} className="l2-fx-canvas" />
        <div className="l2-bg-vignette" />
      </div>

      <div className="l2-top">
        <div className="l2-chronicle">
          <em>Онлайн · Бета тест</em>
        </div>
        <button
          type="button"
          className="l2-audio-btn"
          title={audioOn ? 'Выключить звук' : 'Включить звук'}
          aria-label="Звук"
          onClick={() => {
            onUnlockAudio();
            onToggleAudio();
          }}
        >
          <svg viewBox="0 0 24 24">
            {audioOn ? (
              <>
                <path d="M4 9v6h4l5 4V5L8 9H4z" />
                <path d="M16.5 8.5a5 5 0 010 7" />
                <path d="M19 6a8.5 8.5 0 010 12" />
              </>
            ) : (
              <>
                <path d="M4 9v6h4l5 4V5L8 9H4z" />
                <path d="M16 9l5 6M21 9l-5 6" />
              </>
            )}
          </svg>
        </button>
      </div>

      <div className="l2-logo" aria-label="Осиновая долина">
        <span className="l2-logo-blade l2-logo-l" aria-hidden="true" />
        <span className="l2-logo-blade l2-logo-r" aria-hidden="true" />
        <div className="l2-logo-text">
          <b>ОСИНОВАЯ ДОЛИНА</b>
          <small>ASPEN VALLEY</small>
        </div>
      </div>

      {!modal ? (
        <form className="l2-box" onSubmit={handleSubmit} autoComplete="off">
          <label className="l2-field">
            <span>ID</span>
            <input
              id="l2id"
              type="text"
              maxLength={48}
              value={loginId}
              disabled={busy}
              onChange={(e) => {
                setLoginId(e.target.value);
                if (status) setStatus('');
              }}
              placeholder="Логин или email"
              autoFocus={!loginId}
            />
          </label>
          <label className="l2-field">
            <span>PWD</span>
            <input
              id="l2pwd"
              type="password"
              maxLength={64}
              value={password}
              disabled={busy}
              onChange={(e) => {
                setPassword(e.target.value);
                if (status) setStatus('');
              }}
              placeholder="Пароль"
              autoFocus={!!loginId}
            />
          </label>
          {status && <div className={`l2-msg ${statusKind}`}>{status}</div>}
          <div className="l2-actions">
            <button type="submit" className="l2-btn l2-btn-pri" disabled={busy}>
              {busy ? 'Вход…' : 'Войти'}
            </button>
            <button
              type="button"
              className="l2-btn"
              disabled={busy}
              onClick={() => {
                setStatus('');
                setModal('register');
              }}
            >
              Регистрация
            </button>
          </div>
        </form>
      ) : modal === 'register' ? (
        <form className="l2-box l2-box-wide" onSubmit={handleRegister} autoComplete="off">
          <div className="l2-box-title">Новый онлайн-аккаунт</div>
          <label className="l2-field">
            <span>ID</span>
            <input
              type="text"
              maxLength={48}
              value={regId}
              disabled={busy}
              onChange={(e) => setRegId(e.target.value)}
              placeholder="Логин (lat) или email"
              autoFocus
            />
          </label>
          <label className="l2-field">
            <span>PWD</span>
            <input
              type="password"
              maxLength={64}
              value={regPwd}
              disabled={busy}
              onChange={(e) => setRegPwd(e.target.value)}
              placeholder="От 6 символов"
            />
          </label>
          <label className="l2-field">
            <span>Ещё</span>
            <input
              type="password"
              maxLength={64}
              value={regPwd2}
              disabled={busy}
              onChange={(e) => setRegPwd2(e.target.value)}
              placeholder="Повторите пароль"
            />
          </label>
          {status && <div className={`l2-msg ${statusKind}`}>{status}</div>}
          <div className="l2-actions">
            <button type="submit" className="l2-btn l2-btn-pri" disabled={busy}>
              {busy ? 'Создание…' : 'Создать'}
            </button>
            <button
              type="button"
              className="l2-btn"
              disabled={busy}
              onClick={() => {
                setModal(null);
                setStatus('');
              }}
            >
              Отмена
            </button>
          </div>
        </form>
      ) : modal === 'lost' ? (
        <form className="l2-box l2-box-wide" onSubmit={handleResetPassword} autoComplete="off">
          <div className="l2-box-title">Забыли пароль?</div>
          <p className="l2-note">
            Если при регистрации вы указали настоящий email, мы отправим ссылку для сброса пароля.
            Для аккаунтов без email восстановление невозможно — создайте новый аккаунт.
          </p>
          <label className="l2-field">
            <span>Mail</span>
            <input
              type="email"
              maxLength={64}
              value={resetEmail}
              disabled={busy}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="Ваш email"
            />
          </label>
          {status && <div className={`l2-msg ${statusKind}`}>{status}</div>}
          <div className="l2-actions">
            <button type="submit" className="l2-btn l2-btn-pri" disabled={busy}>
              Отправить
            </button>
            <button
              type="button"
              className="l2-btn"
              onClick={() => {
                setModal(null);
                setStatus('');
              }}
            >
              Назад
            </button>
          </div>
        </form>
      ) : modal === 'options' ? (
        <div className="l2-box l2-box-wide">
          <div className="l2-box-title">Настройки звука</div>
          <div className="l2-opt-row">
            <span>Звук: {audioOn ? 'Вкл' : 'Выкл'}</span>
            <button
              type="button"
              className="l2-btn"
              onClick={() => {
                onUnlockAudio();
                onToggleAudio();
              }}
            >
              {audioOn ? 'Выключить' : 'Включить'}
            </button>
          </div>
          <label className="l2-sl">
            <span>Музыка: {Math.round(musicVol * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(musicVol * 100)}
              onChange={(e) => {
                onUnlockAudio();
                onMusicVol(Number(e.target.value) / 100);
              }}
            />
          </label>
          <label className="l2-sl">
            <span>Эффекты: {Math.round(sfxVol * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(sfxVol * 100)}
              onChange={(e) => {
                onUnlockAudio();
                onSfxVol(Number(e.target.value) / 100);
              }}
            />
          </label>
          <div className="l2-actions single">
            <button type="button" className="l2-btn l2-btn-pri" onClick={() => setModal(null)}>
              Готово
            </button>
          </div>
        </div>
      ) : (
        <div className="l2-box l2-box-wide">
          <div className="l2-box-title">Осиновая долина</div>
          <p className="l2-note">
            Онлайн RPG с Говорящим островом, 8 классами, цепочкой сюжета до 49 уровня, Ашгаром,
            облачным сохранением героев, живыми игроками рядом и общим чатом.
          </p>
          <div className="l2-actions single">
            <button type="button" className="l2-btn l2-btn-pri" onClick={() => setModal(null)}>
              Закрыть
            </button>
          </div>
        </div>
      )}

      <div className="l2-side-menu">
        <button
          type="button"
          onClick={() => {
            onUnlockAudio();
            setStatus('');
            setModal('register');
          }}
        >
          Новый аккаунт
        </button>
        <button
          type="button"
          onClick={() => {
            onUnlockAudio();
            setStatus('');
            setModal('lost');
          }}
        >
          Забыли пароль
        </button>
        <button
          type="button"
          onClick={() => {
            onUnlockAudio();
            setModal('options');
          }}
        >
          Настройки
        </button>
        <button
          type="button"
          onClick={() => {
            onUnlockAudio();
            setModal('credits');
          }}
        >
          О мире игры
        </button>
        <button type="button" onClick={handleResetLogin}>
          Сбросить логин
        </button>
      </div>

      <footer className="l2-foot">Осиновая долина · Онлайн RPG</footer>
    </div>
  );
}
