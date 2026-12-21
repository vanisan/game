import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatMsg } from '../lib/onlineService';

const CLASS_COLORS: Record<string, string> = {
  barb: '#ff9678',
  pala: '#ffe28a',
  dancer: '#9cf2ff',
  rogue: '#b9f28a',
  archer: '#d5f298',
  mage: '#b29cff',
  shaman: '#7ef0c4',
  priest: '#fff2cf',
};

interface ChatPanelProps {
  messages: ChatMsg[];
  currentZone: number;
  onlineCount: number;
  isOnline: boolean;
  myUid: string | null;
  onSend: (text: string, channel: 'world' | 'zone') => Promise<void>;
  onGoogleLogin: () => void;
  getZoneName: (zone: number) => string;
}

export function ChatPanel({
  messages,
  currentZone,
  onlineCount,
  isOnline,
  myUid,
  onSend,
  onGoogleLogin,
  getZoneName,
}: ChatPanelProps) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<'world' | 'zone'>('world');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [unread, setUnread] = useState(0);
  const lastCountRef = useRef(messages.length);
  const listRef = useRef<HTMLDivElement | null>(null);

  const visibleMessages = useMemo(
    () =>
      channel === 'zone'
        ? messages.filter((m) => m.channel === 'zone' && m.zone === currentZone)
        : messages,
    [messages, channel, currentZone],
  );

  useEffect(() => {
    if (!open && messages.length > lastCountRef.current) {
      const added = messages.length - lastCountRef.current;
      setUnread((u) => Math.min(99, u + added));
    }
    lastCountRef.current = messages.length;
  }, [messages.length, open]);

  useEffect(() => {
    if (open) {
      setUnread(0);
      requestAnimationFrame(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      });
    }
  }, [open, visibleMessages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !isOnline) return;
    setSending(true);
    setErr('');
    try {
      await onSend(text, channel);
      setDraft('');
    } catch {
      setErr('Не удалось отправить сообщение.');
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <div className="ochat-dock">
        <button
          type="button"
          className="ochat-fab"
          onClick={() => setOpen(true)}
          aria-label="Открыть чат"
        >
          <span className={`ochat-dot ${isOnline ? 'on' : ''}`} />
          <span>Чат</span>
          {isOnline && <em className="ochat-cnt">{onlineCount}</em>}
          {unread > 0 && <b className="ochat-badge">{unread > 9 ? '9+' : unread}</b>}
        </button>
      </div>
    );
  }

  return (
    <div
      className="ochat-panel"
      role="region"
      aria-label="Онлайн-чат"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <div className="ochat-head">
        <div className="ochat-tabs">
          <button
            type="button"
            className={channel === 'world' ? 'on' : ''}
            onClick={() => setChannel('world')}
          >
            Мир
          </button>
          <button
            type="button"
            className={channel === 'zone' ? 'on' : ''}
            onClick={() => setChannel('zone')}
          >
            {getZoneName(currentZone)}
          </button>
        </div>
        <span className="ochat-stat">
          <i className={`ochat-dot ${isOnline ? 'on' : ''}`} />
          {isOnline ? `В зоне: ${onlineCount}` : 'Офлайн'}
        </span>
        <button
          type="button"
          className="ochat-x"
          aria-label="Свернуть чат"
          onClick={() => setOpen(false)}
        >
          ×
        </button>
      </div>

      {!isOnline ? (
        <div className="ochat-offline">
          <p>Войдите через Google, чтобы видеть других игроков, сохраняться в облако и писать в чат.</p>
          <button type="button" className="ochat-gbtn" onClick={onGoogleLogin}>
            Войти через Google
          </button>
        </div>
      ) : (
        <>
          <div className="ochat-list" ref={listRef}>
            {visibleMessages.length === 0 ? (
              <div className="ochat-empty">Сообщений пока нет. Напишите первым!</div>
            ) : (
              visibleMessages.map((m) => (
                <div
                  key={m.id}
                  className={`ochat-msg ${m.uid === myUid ? 'mine' : ''}`}
                >
                  {channel === 'world' && m.channel === 'zone' && (
                    <span className="ochat-ztag">[{getZoneName(m.zone)}]</span>
                  )}
                  <b style={{ color: CLASS_COLORS[m.cls] || '#dfc06c' }}>
                    {m.name}
                    <small>{m.lvl}</small>
                  </b>
                  <span>: {m.text}</span>
                </div>
              ))
            )}
          </div>
          {err && <div className="ochat-err">{err}</div>}
          <form className="ochat-form" onSubmit={handleSubmit} autoComplete="off">
            <input
              type="text"
              maxLength={200}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (err) setErr('');
              }}
              placeholder={channel === 'zone' ? 'В локацию…' : 'В общий чат…'}
            />
            <button type="submit" disabled={sending || !draft.trim()}>
              »
            </button>
          </form>
        </>
      )}
    </div>
  );
}
