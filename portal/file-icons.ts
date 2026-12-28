import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import type { Plugin } from 'vite';

const AT = '/file-icons/';

/**
 * Serves the drawings of Material Icon Theme, the ones of VS Code, from Nexus itself. A page asks
 * only for those that it shows, so all of them can be there.
 */
export function fileIcons(): Plugin {
  const names = createRequire(import.meta.url).resolve(
    'material-icon-theme/dist/material-icons.json'
  );
  const folder = join(dirname(names), '..', 'icons');
  const files = new Set(readdirSync(folder).filter((name) => name.endsWith('.svg')));
  return {
    name: 'nexus-file-icons',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0] ?? '';
        const name = path.slice(AT.length);
        if (!path.startsWith(AT) || !files.has(name)) return next();
        response.setHeader('Content-Type', 'image/svg+xml');
        response.end(readFileSync(join(folder, name)));
      });
    },
    generateBundle() {
      for (const name of files) {
        const source = readFileSync(join(folder, name));
        this.emitFile({ type: 'asset', fileName: AT.slice(1) + name, source });
      }
    },
  };
}
