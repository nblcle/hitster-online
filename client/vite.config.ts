import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, path.resolve(__dirname, '../server'), '');
  const port = serverEnv.PORT || process.env.PORT || '3000';
  const apiTarget = `http://localhost:${port}`;

  return {
    plugins: [react()],
    resolve: {
      // Prefer TypeScript sources over compiled .js files lying next to them
      extensions: ['.tsx', '.ts', '.mts', '.mjs', '.js', '.jsx', '.json'],
      alias: {
        '@shared': path.resolve(__dirname, '../shared'),
      },
    },
    server: {
      host: true, // reachable from other devices on the local network
      proxy: {
        '/socket.io': { target: apiTarget, ws: true },
        '/rooms': { target: apiTarget },
        '/health': { target: apiTarget },
        '/api': { target: apiTarget },
      },
    },
  };
});
