import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 3001,
    strictPort: true, // Fail if port 3001 is unavailable
    open: false,
  },
  root: '.',
  publicDir: false,
});
