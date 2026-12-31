import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const { DASHBOARD_API_TARGET } = loadEnv(mode, process.cwd(), 'DASHBOARD_API_');

  const demo = mode === 'demo';
  return {
    publicDir: demo ? 'demo-public' : false,
    build: { outDir: demo ? 'dist-demo' : 'dist' },
    plugins: [react(), {
      name: 'demo-install-metadata',
      transformIndexHtml(html) {
        if (!demo) return html;
        return html.replace(/<meta name="description".*\/>/, `
          <meta name="description" content="Explore a fictional portfolio and see how stock scores change. No sign-in required." />
          <meta name="referrer" content="no-referrer" />
          <link rel="manifest" href="/manifest.webmanifest" />
          <link rel="apple-touch-icon" href="/icon-192.png" />
          <link rel="icon" href="/icon-192.png" />`);
      },
    }],
    server: {
      host: '127.0.0.1',
      proxy: demo ? undefined : {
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
