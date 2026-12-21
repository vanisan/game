import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Произошла непредвиденная ошибка.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App error boundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Не удалось выполнить операцию с сервером.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed && typeof parsed.error === 'string') {
          friendly = parsed.error.includes('permissions')
            ? 'Недостаточно прав доступа. Проверьте вход в аккаунт Google и правила безопасности.'
            : parsed.error;
        }
      } catch {
        friendly = this.state.message;
      }

      return (
        <div
          style={{
            minHeight: '100dvh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            background: '#0c0a08',
            color: '#efe6d4',
            fontFamily: "'PT Sans', system-ui, sans-serif",
          }}
        >
          <div
            style={{
              maxWidth: '360px',
              width: '100%',
              background: '#17130f',
              border: '1px solid #5c5042',
              padding: '18px',
              textAlign: 'center',
            }}
          >
            <h2 style={{ margin: '0 0 8px', color: '#dfc06c', fontSize: '18px' }}>
              Осиновая долина
            </h2>
            <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#cfc4b2' }}>
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 18px',
                background: 'linear-gradient(180deg, #5c4932, #322719)',
                border: '1px solid #c4a464',
                color: '#f7e3a4',
                cursor: 'pointer',
                fontWeight: 700,
              }}
            >
              Перезагрузить
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
