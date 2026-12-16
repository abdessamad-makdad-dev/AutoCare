import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const serverEnvFile = new URL('../server/.env', import.meta.url);
const serverEnv = existsSync(serverEnvFile) ? parseEnv(readFileSync(serverEnvFile, 'utf8')) : {};
const port = Number(process.env.API_PORT ?? serverEnv.API_PORT ?? '3000');

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${port}`,
    },
  },
  preview: {
    host: '127.0.0.1',
  },
});
