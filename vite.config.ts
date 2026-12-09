/**
 * Vite bundler configuration enabling React 19, Tailwind CSS v4, `@` root path alias,
 * and port 3000 dev server bindings.
 */
// Tailwind CSS v4 Vite integration plugin
import tailwindcss from '@tailwindcss/vite';
// React JSX/Fast Refresh Vite plugin
import react from '@vitejs/plugin-react';
// Node path utility for resolving project root aliases
import path from 'path';
// Vite configuration helper
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    // Enable React 19 and Tailwind CSS compilation
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        // Allow root-relative '@' imports
        '@': path.resolve('.'),
      },
    },
    server: {
      // Required preview runtime port and wildcard host binding
      port: 3000,
      host: '0.0.0.0',
      // Optional HMR disable via DISABLE_HMR env var during automated edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
