import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Shipmas Nebius requirement: model selected via NEBIUS_MODEL_ID env var.
  // Vite only exposes VITE_-prefixed vars to the client, so inject the
  // build-time value (NEBIUS_MODEL_ID takes precedence) as a constant.
  const nebiusModelId =
    process.env.NEBIUS_MODEL_ID || env.NEBIUS_MODEL_ID || env.VITE_NEBIUS_MODEL_ID || '';
  return {
  define: {
    __NEBIUS_MODEL_ID__: JSON.stringify(nebiusModelId),
  },
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api/nebius': {
        target: 'https://api.tokenfactory.nebius.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/nebius/, ''),
      },
      '/api/bigmodel': {
        target: 'https://open.bigmodel.cn',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/bigmodel/, ''),
      },
    },
  },
  };
});
