import './style.css';
import { showHome } from './ui/screens';

showHome();

// Offline support once built and hosted (not during development).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
