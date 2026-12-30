import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, mkdirSync, existsSync } from 'fs';
import { resolve } from 'path';

// Plugin to copy extension files that are not Vite entry points.
function copyExtensionFiles() {
  return {
    name: 'copy-extension-files',
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      
      // Ensure icons directory exists
      const iconsDir = resolve(distDir, 'icons');
      if (!existsSync(iconsDir)) {
        mkdirSync(iconsDir, { recursive: true });
      }
      
      // Copy manifest.json
      copyFileSync(
        resolve(__dirname, 'manifest.json'),
        resolve(distDir, 'manifest.json')
      );
      console.log('✅ manifest.json copied to dist/');
      
      // Copy icons if they exist
      const iconsPublicDir = resolve(__dirname, 'public', 'icons');
      if (existsSync(iconsPublicDir)) {
        ['icon16.png', 'icon48.png', 'icon128.png'].forEach(icon => {
          const iconPath = resolve(iconsPublicDir, icon);
          if (existsSync(iconPath)) {
            copyFileSync(iconPath, resolve(iconsDir, icon));
            console.log(`✅ ${icon} copied to dist/icons/`);
          }
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), copyExtensionFiles()],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: mode === 'debug',
    minify: mode === 'debug' ? false : 'esbuild',
    rollupOptions: {
      input: {
        popup: 'index.html',
        background: 'src/background.ts',
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'background'
            ? 'background.js'
            : 'assets/[name]-[hash].js',
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return;
          if (id.includes('/@mui/icons-material/')) return 'mui-icons';
          if (
            id.includes('/@mui/material/') ||
            id.includes('/@mui/system/') ||
            id.includes('/@mui/utils/') ||
            id.includes('/@mui/base/') ||
            id.includes('/@mui/styled-engine/')
          ) {
            return 'mui-core';
          }
          if (id.includes('/@emotion/')) return 'emotion';
          if (
            id.includes('/@reduxjs/') ||
            id.includes('/react-redux/') ||
            id.includes('/redux/') ||
            id.includes('/reselect/') ||
            id.includes('/immer/')
          ) {
            return 'redux';
          }
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/scheduler/')
          ) {
            return 'react';
          }
        },
      },
    },
  },
}));
