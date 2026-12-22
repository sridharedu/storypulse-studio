import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(__dirname, '..');

const MIME_MAP: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
};

function studioStaticMount(): Plugin {
  const mountDirs = new Map<string, string>([
    ['/assets/', path.join(STUDIO_ROOT, 'assets')],
    ['/scenes/', path.join(STUDIO_ROOT, 'scenes')],
    ['/generated/', path.join(STUDIO_ROOT, 'generated')],
    ['/out/', path.join(STUDIO_ROOT, 'out')],
  ]);

  const handler = (req: any, res: any, next: () => void) => {
    const rawUrl = (req.url || '/').split('?')[0];
    for (const [prefix, dirPath] of mountDirs.entries()) {
      if (rawUrl.startsWith(prefix)) {
        const rel = decodeURIComponent(rawUrl.slice(prefix.length)).replace(/^\/+/, '');
        const full = path.resolve(dirPath, rel);
        if (!full.startsWith(path.resolve(dirPath))) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          const ext = path.extname(full).toLowerCase();
          res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream');
          fs.createReadStream(full).pipe(res);
          return;
        }
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }
    }
    next();
  };

  return {
    name: 'storypulse-static-mount',
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  publicDir: false,
  plugins: [studioStaticMount()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
  },
});
