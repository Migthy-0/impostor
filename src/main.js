import './style.css';
import { registerScreen, go, el } from './ui.js';
import { state } from './state.js';
import './screens/home.js';
import './screens/name.js';
import './screens/join.js';
import './screens/lobby.js';
import './screens/config.js';
import './screens/countdown.js';
import './screens/card.js';
import './screens/vote.js';

go('home');

export function startApp() {
  go(state.screen ?? 'home');
}
