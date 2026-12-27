import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, mkdirSync, existsSync } from 'fs';
import { resolve } from 'path';

// Plugin to copy manifest.json and background.js to dist after build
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
      
      // Copy background.js
      copyFileSync(
        resolve(__dirname, 'public', 'background.js'),
        resolve(distDir, 'background.js')
      );
      console.log('✅ background.js copied to dist/');
      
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

export default defineConfig({
  plugins: [react(), copyExtensionFiles()],
  base: './',
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        popup: 'index.html',
      },
    },
  },
});