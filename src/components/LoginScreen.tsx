import { FormEvent, useEffect, useRef, useState } from 'react';
import harborBg from '../assets/images/l2_harbor_login_1797789347398.jpg';

const ACC_KEY = 'alder_acc';

interface LocalAccounts {
  lastId: string;
  users: Record<string, string>;
}

function hashPwd(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function loadAcc(): LocalAccounts {
  try {
    const raw = JSON.parse(localStorage.getItem(ACC_KEY) || '{}');
    return {
      lastId: typeof raw.lastId === 'string' ? raw.lastId : '',
      users: raw.users && typeof raw.users === 'object' ? raw.users : {},
    };
  } catch {
    return { lastId: '', users: {} };
  }
}

function saveAcc(acc: LocalAccounts) {
  try {
    localStorage.setItem(ACC_KEY, JSON.stringify(acc));
  } catch {
    // ignore storage errors
  }
}

interface LoginScreenProps {
  onEnter: (loginId: string) => void;
  onGoogleLogin: () => Promise<void>;
  googleBusy: boolean;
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
  onGoogleLogin,
  googleBusy,
  audioOn,
  musicVol,
  sfxVol,
  onToggleAudio,
  onMusicVol,
  onSfxVol,
  onUnlockAudio,
}: LoginScreenProps) {
  const [loginId, setLoginId] = useState(() => loadAcc().lastId);
  const [password, setPassword] = useState('');
  const [regId, setRegId] = useState('');
  const [regPwd, setRegPwd] = useState('');
  const [regPwd2, setRegPwd2] = useState('');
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
      x: (i * 0.19) % 1.3 - 0.15,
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
      x: (i * 0.23) % 1.2 - 0.1,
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

      // Мягкое дыхание солнечного света на правой дальней башне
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

      // Плывущие полупрозрачные облака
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

      // Лёгкие морские волны и солнечные блики в бухте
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

      // Золотистая пыльца и морской бриз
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

      // Далёкие чайки над крепостью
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

  const finishLogin = (id: string) => {
    setLeaving(true);
    setTimeout(() => onEnter(id), 260);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onUnlockAudio();
    const id = loginId.trim();
    if (!id) {
      setStatusKind('err');
      setStatus('Введите логин (ID).');
      return;
    }
    if (!password) {
      setStatusKind('err');
      setStatus('Введите пароль (PWD).');
      return;
    }
    const acc = loadAcc();
    const key = id.toLowerCase();
    const hashed = hashPwd(password);
    if (acc.users[key] && acc.users[key] !== hashed) {
      setStatusKind('err');
      setStatus('Неверный пароль для этого логина.');
      return;
    }
    if (!acc.users[key]) {
      acc.users[key] = hashed;
    }
    acc.lastId = id;
    saveAcc(acc);
    setStatusKind('ok');
    setStatus('Вход в Осиновую долину…');
    finishLogin(id);
  };

  const handleRegister = (e: FormEvent) => {
    e.preventDefault();
    onUnlockAudio();
    const id = regId.trim();
    if (id.length < 3) {
      setStatusKind('err');
      setStatus('Логин должен быть не короче 3 символов.');
      return;
    }
    if (regPwd.length < 3) {
      setStatusKind('err');
      setStatus('Пароль должен быть не короче 3 символов.');
      return;
    }
    if (regPwd !== regPwd2) {
      setStatusKind('err');
      setStatus('Пароли не совпадают.');
      return;
    }
    const acc = loadAcc();
    const key = id.toLowerCase();
    if (acc.users[key]) {
      setStatusKind('err');
      setStatus('Такой логин уже существует.');
      return;
    }
    acc.users[key] = hashPwd(regPwd);
    acc.lastId = id;
    saveAcc(acc);
    setLoginId(id);
    setPassword('');
    setRegId('');
    setRegPwd('');
    setRegPwd2('');
    setModal(null);
    setStatusKind('ok');
    setStatus(`Аккаунт «${id}» создан. Введите пароль для входа.`);
  };

  const handleResetLogin = () => {
    const acc = loadAcc();
    acc.lastId = '';
    saveAcc(acc);
    setLoginId('');
    setPassword('');
    setStatusKind('info');
    setStatus('Сохранённый логин очищен.');
  };

  const handleResetPassword = () => {
    const id = loginId.trim();
    const acc = loadAcc();
    if (id && acc.users[id.toLowerCase()]) {
      delete acc.users[id.toLowerCase()];
      saveAcc(acc);
      setPassword('');
      setModal(null);
      setStatusKind('ok');
      setStatus(`Пароль для «${id}» сброшен. Введите новый при входе.`);
    } else {
      acc.users = {};
      saveAcc(acc);
      setPassword('');
      setModal(null);
      setStatusKind('info');
      setStatus('Локальные пароли сброшены. Можно войти с новым паролем.');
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

      {/* Верхняя строка: хроника слева и звук справа */}
      <div className="l2-top">
        <div className="l2-chronicle">
          <em>Бета тест</em>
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

      {/* Логотип в стиле Lineage 2 */}
      <div className="l2-logo" aria-label="Осиновая долина">
        <span className="l2-logo-blade l2-logo-l" aria-hidden="true" />
        <span className="l2-logo-blade l2-logo-r" aria-hidden="true" />
        <div className="l2-logo-text">
          <b>ОСИНОВАЯ ДОЛИНА</b>
          <small>ASPEN VALLEY</small>
        </div>
      </div>

      {/* Центральное полупрозрачное окно входа */}
      {!modal ? (
        <form className="l2-box" onSubmit={handleSubmit} autoComplete="off">
          <label className="l2-field">
            <span>ID</span>
            <input
              id="l2id"
              type="text"
              maxLength={20}
              value={loginId}
              onChange={(e) => {
                setLoginId(e.target.value);
                if (status) setStatus('');
              }}
              placeholder="Логин"
              autoFocus={!loginId}
            />
          </label>
          <label className="l2-field">
            <span>PWD</span>
            <input
              id="l2pwd"
              type="password"
              maxLength={24}
              value={password}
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
            <button type="submit" className="l2-btn l2-btn-pri">
              Войти
            </button>
            <button
              type="button"
              className="l2-btn"
              onClick={() => {
                setPassword('');
                setStatusKind('info');
                setStatus('Сеанс сброшен. Введите логин и пароль.');
              }}
            >
              Выход
            </button>
          </div>
          <div className="l2-sep"><span>онлайн</span></div>
          <button
            type="button"
            className="l2-google-btn"
            disabled={googleBusy}
            onClick={async () => {
              onUnlockAudio();
              setStatus('');
              try {
                await onGoogleLogin();
                setStatusKind('ok');
                setStatus('Подключение к миру…');
                finishLogin('google');
              } catch {
                setStatusKind('err');
                setStatus('Не удалось войти через Google. Попробуйте ещё раз.');
              }
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.2-1.5 3.6-5.5 3.6-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 2.8 14.7 1.8 12 1.8 6.4 1.8 1.8 6.3 1.8 12S6.4 22.2 12 22.2c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z" />
            </svg>
            <span>{googleBusy ? 'Вход…' : 'Войти через Google'}</span>
          </button>
        </form>
      ) : modal === 'register' ? (
        <form className="l2-box l2-box-wide" onSubmit={handleRegister} autoComplete="off">
          <div className="l2-box-title">Новый аккаунт</div>
          <label className="l2-field">
            <span>ID</span>
            <input
              type="text"
              maxLength={20}
              value={regId}
              onChange={(e) => setRegId(e.target.value)}
              placeholder="От 3 символов"
              autoFocus
            />
          </label>
          <label className="l2-field">
            <span>PWD</span>
            <input
              type="password"
              maxLength={24}
              value={regPwd}
              onChange={(e) => setRegPwd(e.target.value)}
              placeholder="Пароль"
            />
          </label>
          <label className="l2-field">
            <span>Ещё</span>
            <input
              type="password"
              maxLength={24}
              value={regPwd2}
              onChange={(e) => setRegPwd2(e.target.value)}
              placeholder="Повторите пароль"
            />
          </label>
          {status && <div className={`l2-msg ${statusKind}`}>{status}</div>}
          <div className="l2-actions">
            <button type="submit" className="l2-btn l2-btn-pri">
              Создать
            </button>
            <button
              type="button"
              className="l2-btn"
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
        <div className="l2-box l2-box-wide">
          <div className="l2-box-title">Забыли пароль?</div>
          <p className="l2-note">
            Аккаунты хранятся локально в этом браузере. Можно сбросить пароль{' '}
            {loginId.trim() ? `для «${loginId.trim()}»` : 'для всех локальных записей'} — герои
            не удалятся.
          </p>
          <div className="l2-actions">
            <button type="button" className="l2-btn l2-btn-pri" onClick={handleResetPassword}>
              Сбросить пароль
            </button>
            <button type="button" className="l2-btn" onClick={() => setModal(null)}>
              Назад
            </button>
          </div>
        </div>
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
            Классическая портретная RPG с готическими городами, 8 классами, цепочкой сюжета до 49
            уровня, Ашгаром и выбором пути Ада или Рая.
          </p>
          <div className="l2-actions single">
            <button type="button" className="l2-btn l2-btn-pri" onClick={() => setModal(null)}>
              Закрыть
            </button>
          </div>
        </div>
      )}

      {/* Нижняя правая колонка кнопок как в Lineage 2 */}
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

      <footer className="l2-foot">Осиновая долина · Портретная RPG</footer>
    </div>
  );
}
