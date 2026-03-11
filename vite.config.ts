import { defineGameConfig } from '@energy8platform/game-engine/vite';

export default defineGameConfig({
  base: './',
  outDir: 'dist',
  devBridge: true,
  assetExtensions: ['png', 'jpg', 'webp', 'avif', 'mp3', 'ogg', 'wav', 'json'],
  vite: {},
});
