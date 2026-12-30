import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { FirebaseErrorBoundary } from './components/common/FirebaseErrorBoundary';
import { FirebaseProvider } from './contexts/FirebaseContext';
import { GlobalKeyboardProvider } from './components/keyboard/GlobalKeyboardProvider';

if (typeof window !== 'undefined') {
  // Wake backend server immediately on cold launch in parallel with React mount
  if (navigator.onLine !== false) {
    void fetch('/api/health', { cache: 'no-store', keepalive: true }).catch(() => {});
  }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      if (import.meta.env.DEV) {
        // Never keep cached service workers active in Vite dev preview
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => {});
      } else {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) =>
            Promise.all(
              regs
                .filter((r) => r.active?.scriptURL?.endsWith('/sw.js'))
                .map((r) => r.unregister())
            )
          )
          .catch(() => {})
          .finally(() => {
            navigator.serviceWorker.register('/offline-sw.js').catch(() => {});
          });
      }
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <FirebaseErrorBoundary>
    <FirebaseProvider>
      <GlobalKeyboardProvider>
        <App />
      </GlobalKeyboardProvider>
    </FirebaseProvider>
  </FirebaseErrorBoundary>
);
