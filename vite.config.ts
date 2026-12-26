import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // x2t.wasm from baotlake/office-website is shipped pre-Brotli-compressed (6.8 MB -> 38 MB WASM).
      // Serve it with Content-Encoding: br in dev and preview just like office-website/vite.static.config.ts.
      {
        name: 'serve-office-x2t-brotli',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url && decodeURIComponent(req.url.split('?')[0]) === '/office/x2t-3/x2t.wasm') {
              res.setHeader('Content-Encoding', 'br');
              res.setHeader('Content-Type', 'application/wasm');
              res.setHeader('Cache-Control', 'public, max-age=31556952, immutable');
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url && decodeURIComponent(req.url.split('?')[0]) === '/office/x2t-3/x2t.wasm') {
              res.setHeader('Content-Encoding', 'br');
              res.setHeader('Content-Type', 'application/wasm');
              res.setHeader('Cache-Control', 'public, max-age=31556952, immutable');
            }
            next();
          });
        },
      },
    ],
    // Restrict Vite 8 dep scanning strictly to root index.html (avoids crawling 70+ HTML files
    // in public/ and android/) and pre-bundle all client deps to avoid HMR-disabled reloads.
    optimizeDeps: {
      entries: ['index.html'],
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'pdfjs-dist', 'pdf-lib', 'peerjs'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 950,
    },
    server: {
      allowedHosts: true,
      fs: {
        deny: ['**/android/**', '**/scripts/**'],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? false : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: ['**/android/**', '**/public/**', '**/dist/**', '**/scripts/**', '**/.git/**'],
            },
    },
  };
});
