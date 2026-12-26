import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SpiderDashGame } from './engine/SpiderDashGame';
import { initPwa } from './pwa/registerPwa';
import { registerGameHost } from './ui/GameHost';
import './styles/comic.css';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('SpiderDash root element #root not found.');
}

initPwa();

const game = new SpiderDashGame();
registerGameHost(game);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    registerGameHost(null);
    game.dispose();
  });
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
