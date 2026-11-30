import { createApp } from 'vue';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/geist-mono';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/ui.css';
import './styles/replay.css';
import App from './App.vue';
import { router } from './router';
import { initTheme } from './theme';

initTheme();

createApp(App).use(router).mount('#app');