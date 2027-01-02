import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function loadOptionalAppletConfig(): Record<string, string> | null {
  try {
    const configPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const sanitized: Record<string, string> = {};
    for (const key of [
      'projectId',
      'appId',
      'apiKey',
      'authDomain',
      'firestoreDatabaseId',
      'storageBucket',
      'messagingSenderId',
    ]) {
      if (typeof parsed[key] === 'string' && parsed[key].trim().length > 0) {
        sanitized[key] = parsed[key].trim();
      }
    }
    return sanitized;
  } catch {
    return null;
  }
}

const VIRTUAL_FIREBASE_CONFIG_ID = 'virtual:riven-firebase-config';
const RESOLVED_VIRTUAL_FIREBASE_CONFIG_ID = `\0${VIRTUAL_FIREBASE_CONFIG_ID}`;

export default defineConfig(() => {
  const appletFirebaseConfig = loadOptionalAppletConfig();

  return {
    plugins: [
      {
        name: 'optional-firebase-applet-config',
        resolveId(id: string) {
          if (id === VIRTUAL_FIREBASE_CONFIG_ID) {
            return RESOLVED_VIRTUAL_FIREBASE_CONFIG_ID;
          }
          return null;
        },
        load(id: string) {
          if (id === RESOLVED_VIRTUAL_FIREBASE_CONFIG_ID) {
            return `export default ${JSON.stringify(appletFirebaseConfig)};`;
          }
          return null;
        },
      },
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
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
