import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { FirebaseErrorBoundary } from './components/common/FirebaseErrorBoundary';
import { FirebaseProvider } from './contexts/FirebaseContext';

if (typeof window !== 'undefined') {
  // Wake backend server immediately on cold launch in parallel with React mount
  if (navigator.onLine !== false) {
    void fetch('/api/health', { cache: 'no-store', keepalive: true }).catch(() => {});
  }
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/offline-sw.js').catch(() => {});
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <FirebaseErrorBoundary>
    <FirebaseProvider>
      <App />
    </FirebaseProvider>
  </FirebaseErrorBoundary>
);
