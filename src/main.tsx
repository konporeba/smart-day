import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app';
import { startAppearance } from './lib/appearance-store';
import './styles.css';

// A new version replaced the files this open page was about to load.
window.addEventListener('vite:preloadError', () => location.reload());
// A new version that arrives right after opening starts at once. Once you are working, it waits for the next opening.
let touched = false;
for (const e of ['pointerdown', 'keydown'])
  window.addEventListener(e, () => (touched = true), { once: true, capture: true });
const updating = !!navigator.serviceWorker?.controller;
navigator.serviceWorker?.addEventListener('controllerchange', () => {
  if (updating && !touched && performance.now() < 20_000) location.reload();
});
startAppearance();
createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
void navigator.storage?.persist?.();
