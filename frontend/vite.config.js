import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

// The built app goes into ../public_html next to the PHP API, so that folder is what you upload.
const out = resolve(__dirname, '../public_html');

export default defineConfig({
  base: './',
  plugins: [
    react(),
    // Remove old built files first, but never touch api/ or setup.php.
    { name: 'clean-assets', buildStart() { rmSync(resolve(out, 'assets'), { recursive: true, force: true }); } },
  ],
  build: { outDir: out, emptyOutDir: false },
  // During development, send API calls to a local PHP server: php -S localhost:8080 -t ../public_html
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
