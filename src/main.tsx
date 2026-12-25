import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app';
import './styles.css';

// A new version replaced the files this open page was about to load.
window.addEventListener('vite:preloadError', () => location.reload());
createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
void navigator.storage?.persist?.();
