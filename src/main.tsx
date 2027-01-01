import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Sync --app-h to the exact visible viewport height so mobile browsers (especially
// Android Brave / Chromium fullscreen where CSS 100dvh can over-report height)
// never stretch action scenes or push bottom HUD controls off-screen.
function syncAppViewportHeight(): void {
  const vv = window.visualViewport;
  const innerH = window.innerHeight || document.documentElement.clientHeight;
  const visibleH = vv && vv.height > 0 ? Math.min(innerH, vv.height) : innerH;
  const offsetTop = vv && Number.isFinite(vv.offsetTop) ? Math.max(0, vv.offsetTop) : 0;
  if (visibleH > 120) {
    document.documentElement.style.setProperty('--app-h', `${Math.round(visibleH)}px`);
  }
  document.documentElement.style.setProperty('--app-top', `${Math.round(offsetTop)}px`);
}

function scheduleViewportSync(): void {
  syncAppViewportHeight();
  window.setTimeout(syncAppViewportHeight, 120);
  window.setTimeout(syncAppViewportHeight, 320);
}

syncAppViewportHeight();
window.addEventListener('resize', syncAppViewportHeight, { passive: true });
window.addEventListener('scroll', syncAppViewportHeight, { passive: true });
window.addEventListener('orientationchange', scheduleViewportSync, { passive: true });
document.addEventListener('fullscreenchange', scheduleViewportSync);
document.addEventListener('webkitfullscreenchange', scheduleViewportSync);
window.visualViewport?.addEventListener('resize', syncAppViewportHeight);
window.visualViewport?.addEventListener('scroll', syncAppViewportHeight);

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
