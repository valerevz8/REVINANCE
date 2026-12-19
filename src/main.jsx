import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { supabase } from './supabaseClient';
import { createErrorLogger } from './lib/errorlog.js';
import './index.css';

// Crashes and uncaught errors go to finance_client_errors (signed-in users only; RLS: insert own rows, no reads).
const logError = createErrorLogger(async (row) => {
  const { data } = await supabase.auth.getSession();
  const uid = data && data.session && data.session.user && data.session.user.id;
  if (!uid) return;
  await supabase.from('finance_client_errors').insert({ ...row, user_id: uid });
}, {
  version: (import.meta.env.VITE_COMMIT_REF || 'dev').slice(0, 7),
  url: () => window.location.pathname + window.location.search.replace(/([?&](order|code|token|access_token)=)[^&]*/gi, '$1…'),
  userAgent: () => navigator.userAgent,
});
window.__rvLogError = logError; // handled failures worth seeing (e.g. a photo that could not be opened) report through this too
window.addEventListener('error', (e) => logError('error', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => logError('rejection', e.reason));

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary onError={(error, info) => logError('crash', error, info)}>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
