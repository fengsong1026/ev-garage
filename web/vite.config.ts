import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const envDir = fileURLToPath(new URL('..', import.meta.url));
const apiPort = process.env.GARAGE_API_PORT ?? '43173';
const webPort = Number(process.env.GARAGE_WEB_PORT ?? 43174);

export default defineConfig({
  root,
  envDir,
  publicDir: 'public',
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: false,
      },
    },
  },
  plugins: [vue()],
});
