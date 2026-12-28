import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Demo build only. The demo must run as plain files inside a locked-down (sandboxed) frame.
 * Such a frame blocks module scripts unless the host sends extra headers, so the page
 * loads one classic script instead.
 */
const classicScript = (): Plugin => ({
  name: 'hematrust-classic-script',
  apply: 'build',
  enforce: 'post',
  transformIndexHtml: {
    order: 'post',
    handler: (html) =>
      html
        .replace(/<script type="module" crossorigin/g, '<script defer')
        .replace(/<link rel="stylesheet" crossorigin/g, '<link rel="stylesheet"'),
  },
});

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    // Relative paths, so the built site also works from a sub-folder.
    base: './',
    plugins: [react(), ...(demo ? [classicScript()] : [])],
    build: {
      // One script and one style sheet in the demo.
      cssCodeSplit: !demo,
      modulePreload: demo ? false : undefined,
      chunkSizeWarningLimit: demo ? 2500 : 1200,
      rollupOptions: {
        output: demo
          ? { format: 'iife' as const, inlineDynamicImports: true }
          : {
              manualChunks: {
                // React has its own file, so the first page does not wait for the 3D code.
                react: ['react', 'react-dom'],
                three: ['three', '@react-three/fiber', '@react-three/drei'],
                motion: ['framer-motion', 'gsap'],
                chain: ['ethers'],
              },
            },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  };
});
