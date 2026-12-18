import React from 'react';

// Last line of defence: if a screen crashes while rendering, show a calm page with a reload button instead of a
// blank white screen, and log the crash. The user's data is never touched here.
export default class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { crashed: false }; }
  static getDerivedStateFromError() { return { crashed: true }; }
  componentDidCatch(error, info) { try { this.props.onError && this.props.onError(error, info); } catch { /* ignore */ } }
  render() {
    if (!this.state.crashed) return this.props.children;
    let dark = true; try { dark = (localStorage.getItem('fc-theme') || 'dark') !== 'light'; } catch { /* ignore */ }
    let id = true; try { id = (navigator.language || 'id').toLowerCase().startsWith('id'); } catch { /* ignore */ }
    const bg = dark ? '#0d0b09' : '#E4DDCC', fg = dark ? '#F8F4EE' : '#252525', dim = dark ? 'rgba(248,244,238,0.6)' : 'rgba(37,37,37,0.6)';
    return (
      <div role="alert" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32, background: bg, color: fg, textAlign: 'center', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{id ? 'Ada yang tidak beres' : 'Something went wrong'}</div>
        <div style={{ fontSize: 14, lineHeight: 1.5, color: dim, maxWidth: 320 }}>
          {id ? 'Datamu aman. Muat ulang app untuk melanjutkan. Masalah ini sudah tercatat otomatis supaya bisa kami perbaiki.' : 'Your data is safe. Reload the app to continue. This problem was logged automatically so we can fix it.'}
        </div>
        <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 6, padding: '12px 28px', borderRadius: 999, border: '1px solid rgba(197,180,157,0.5)', background: 'linear-gradient(135deg, #252525, #443A35)', color: '#F8F4EE', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}>
          {id ? 'Muat ulang' : 'Reload'}
        </button>
      </div>
    );
  }
}
