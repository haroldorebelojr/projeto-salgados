import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Em desenvolvimento, /api vai para o servidor local na porta 3000.
// `npm run demo` gera um único HTML navegável, sem servidor, com dados de exemplo.
const demo = process.env.VITE_DEMO === '1';
export default defineConfig({
  plugins: [react(), ...(demo ? [viteSingleFile()] : [])],
  publicDir: demo ? false : 'public',
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
