/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';

type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date'
  | 'error';

interface UpdateActionResult {
  ok: boolean;
  error?: string;
}

interface DesktopSettings {
  startWithWindows: boolean;
  minimizeToTray: boolean;
}

interface ElectronUpdaterAPI {
  isElectron?: boolean;
  getAppVersion?: () => Promise<string>;
  getSettings?: () => Promise<DesktopSettings>;
  setStartWithWindows?: (enabled: boolean) => Promise<{ ok: boolean; settings?: DesktopSettings }>;
  setMinimizeToTray?: (enabled: boolean) => Promise<{ ok: boolean; settings?: DesktopSettings }>;
  checkForUpdates?: () => Promise<UpdateActionResult>;
  downloadUpdate?: () => Promise<UpdateActionResult>;
  installUpdate?: () => Promise<UpdateActionResult>;
  onUpdateChecking?: (cb: () => void) => () => void;
  onUpdateAvailable?: (cb: (payload?: { version?: string }) => void) => () => void;
  onUpdateNotAvailable?: (cb: () => void) => () => void;
  onUpdateProgress?: (cb: (payload?: { percent?: number }) => void) => () => void;
  onUpdateDownloaded?: (cb: (payload?: { version?: string }) => void) => () => void;
  onUpdateError?: (cb: (payload?: { message?: string }) => void) => () => void;
}

function getElectronAPI(): ElectronUpdaterAPI | null {
  if (typeof window === 'undefined') return null;
  return (window as Window & { electronAPI?: ElectronUpdaterAPI }).electronAPI ?? null;
}

export default function App() {
  const electronAPI = getElectronAPI();
  const [appVersion, setAppVersion] = useState<string>('');
  const [status, setStatus] = useState<UpdateStatus>('idle');
  const [nextVersion, setNextVersion] = useState<string>('');
  const [progress, setProgress] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [startWithWindows, setStartWithWindows] = useState<boolean>(true);
  const [minimizeToTray, setMinimizeToTray] = useState<boolean>(false);

  useEffect(() => {
    if (!electronAPI) return;

    let mounted = true;
    electronAPI.getAppVersion?.().then((ver) => {
      if (mounted && ver) setAppVersion(ver);
    }).catch(() => {});

    electronAPI.getSettings?.().then((cfg) => {
      if (!mounted || !cfg) return;
      setStartWithWindows(Boolean(cfg.startWithWindows));
      setMinimizeToTray(Boolean(cfg.minimizeToTray));
    }).catch(() => {});

    const unsubs = [
      electronAPI.onUpdateChecking?.(() => {
        setErrorMsg('');
        setStatus('checking');
      }),
      electronAPI.onUpdateAvailable?.((payload) => {
        setErrorMsg('');
        setNextVersion(payload?.version || '');
        setStatus('available');
      }),
      electronAPI.onUpdateNotAvailable?.(() => {
        setErrorMsg('');
        setStatus('up-to-date');
      }),
      electronAPI.onUpdateProgress?.((payload) => {
        const pct = Math.max(0, Math.min(100, Math.round(payload?.percent ?? 0)));
        setProgress(pct);
        setStatus('downloading');
      }),
      electronAPI.onUpdateDownloaded?.(() => {
        setProgress(100);
        setStatus('downloaded');
      }),
      electronAPI.onUpdateError?.((payload) => {
        setErrorMsg(payload?.message || 'Erro ao atualizar');
        setStatus('error');
      })
    ].filter((fn): fn is () => void => typeof fn === 'function');

    return () => {
      mounted = false;
      unsubs.forEach((unsub) => unsub());
    };
  }, [electronAPI]);

  const handleUpdateClick = async () => {
    if (!electronAPI) {
      window.alert('Auto-update disponível apenas no app instalado');
      return;
    }

    if (status === 'checking' || status === 'downloading') return;

    if (status === 'available') {
      setProgress(0);
      setStatus('downloading');
      const res = await electronAPI.downloadUpdate?.();
      if (res && !res.ok) {
        setErrorMsg(res.error || 'Falha ao baixar atualização');
        setStatus('error');
      }
      return;
    }

    if (status === 'downloaded') {
      await electronAPI.installUpdate?.();
      return;
    }

    setErrorMsg('');
    setStatus('checking');
    const res = await electronAPI.checkForUpdates?.();
    if (res && !res.ok) {
      setErrorMsg(res.error || 'Não foi possível verificar');
      setStatus('error');
    }
  };

  const buttonLabel = (() => {
    switch (status) {
      case 'checking':
        return 'Verificando...';
      case 'available':
        return `Baixar v${nextVersion || 'nova'}`;
      case 'downloading':
        return `Baixando ${progress}%`;
      case 'downloaded':
        return 'Reiniciar e atualizar';
      case 'up-to-date':
        return 'Atualizado';
      default:
        return 'Check Update';
    }
  })();

  const handleToggleStartWithWindows = async () => {
    const next = !startWithWindows;
    setStartWithWindows(next);
    await electronAPI?.setStartWithWindows?.(next);
  };

  const handleToggleMinimizeToTray = async () => {
    const next = !minimizeToTray;
    setMinimizeToTray(next);
    await electronAPI?.setMinimizeToTray?.(next);
  };

  const isBusy = status === 'checking' || status === 'downloading';

  return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 9999 }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          width: '100%',
          height: '56px',
          boxSizing: 'border-box',
          padding: '0 18px',
          backgroundColor: 'rgba(24, 24, 27, 0.95)',
          borderBottom: '1px solid #2a2a30',
          backdropFilter: 'blur(8px)'
        }}
      >
        <h1
          style={{
            margin: 0,
            fontSize: '16px',
            fontWeight: 700,
            color: '#f4f4f5',
            letterSpacing: '-0.01em'
          }}
        >
          Abyss Live
        </h1>
        <span
          style={{
            padding: '2px 8px',
            borderRadius: '999px',
            backgroundColor: '#27272c',
            border: '1px solid #3a3a44',
            fontSize: '12px',
            fontWeight: 600,
            color: '#d4d4d8'
          }}
        >
          v{appVersion || '2.1.7'}
        </span>
        <button
          type="button"
          onClick={handleUpdateClick}
          disabled={isBusy}
          title={errorMsg || undefined}
          style={{
            padding: '6px 14px',
            borderRadius: '8px',
            border: '1px solid #4d9e48',
            backgroundColor: status === 'downloaded' ? '#3b8c37' : '#2e6f2b',
            color: '#ffffff',
            fontSize: '13px',
            fontWeight: 600,
            cursor: isBusy ? 'not-allowed' : 'pointer',
            opacity: isBusy ? 0.65 : 1,
            boxShadow: '0 2px 8px rgba(46, 111, 43, 0.4)'
          }}
        >
          {buttonLabel}
        </button>
        <button
          type="button"
          onClick={() => setSettingsOpen((prev) => !prev)}
          style={{
            marginLeft: 'auto',
            flexShrink: 0,
            whiteSpace: 'nowrap',
            padding: '6px 14px',
            borderRadius: '8px',
            border: settingsOpen ? '1px solid #4d9e48' : '1px solid #3a3a44',
            backgroundColor: settingsOpen ? '#2e6f2b' : '#27272c',
            color: '#f4f4f5',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer'
          }}
        >
          Settings
        </button>
      </header>

      {settingsOpen && (
        <section
          role="dialog"
          aria-label="Settings"
          style={{
            position: 'fixed',
            top: '62px',
            right: '18px',
            zIndex: 10000,
            width: 'min(480px, calc(100vw - 36px))',
            boxSizing: 'border-box',
            padding: '18px',
            borderRadius: '12px',
            backgroundColor: '#18181b',
            border: '1px solid #2a2a30',
            color: '#f4f4f5',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}
        >
          <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#f4f4f5' }}>
            Settings
          </h2>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px', color: '#d4d4d8', cursor: 'pointer' }}>
            <span>Start with Windows</span>
            <input
              type="checkbox"
              checked={startWithWindows}
              onChange={handleToggleStartWithWindows}
              disabled={!electronAPI}
              style={{ width: '16px', height: '16px', accentColor: '#2e6f2b', cursor: electronAPI ? 'pointer' : 'not-allowed' }}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px', color: '#d4d4d8', cursor: 'pointer' }}>
            <span>Minimize to Tray</span>
            <input
              type="checkbox"
              checked={minimizeToTray}
              onChange={handleToggleMinimizeToTray}
              disabled={!electronAPI}
              style={{ width: '16px', height: '16px', accentColor: '#2e6f2b', cursor: electronAPI ? 'pointer' : 'not-allowed' }}
            />
          </label>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', paddingTop: '8px', borderTop: '1px solid #2a2a30' }}>
            <span style={{ fontSize: '13px', color: '#a1a1aa' }}>
              Version: <strong style={{ color: '#f4f4f5' }}>v{appVersion || '2.1.7'}</strong>
            </span>
            <button
              type="button"
              onClick={handleUpdateClick}
              disabled={isBusy}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: '1px solid #4d9e48',
                backgroundColor: status === 'downloaded' ? '#3b8c37' : '#2e6f2b',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: 600,
                cursor: isBusy ? 'not-allowed' : 'pointer',
                opacity: isBusy ? 0.65 : 1
              }}
            >
              {status === 'idle' ? 'Check for Updates' : buttonLabel}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
