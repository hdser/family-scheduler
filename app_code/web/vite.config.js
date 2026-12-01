import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  server: { port: 5173, strictPort: true, fs: { allow: [path.resolve(here, "..")] } },
  // Firestore with its offline cache is ~570 kB; it loads only after sign-in and is cached by the service worker.
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 700 },
  preview: { port: 4317, strictPort: true },
});
