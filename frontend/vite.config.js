import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const { DASHBOARD_API_TARGET } = loadEnv(mode, process.cwd(), 'DASHBOARD_API_');

  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      proxy: {
        '/api': {
          target: process.env.DASHBOARD_API_TARGET || DASHBOARD_API_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
    preview: { host: '127.0.0.1' },
    test: { environment: 'jsdom' },
  };
});
