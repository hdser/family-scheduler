import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const fragment = path.join(here, ".generated/board-fragment.html");

// Puts the rendered board (see scripts/prepare.mjs) into index.html after Vite has
// processed the page, so Vite leaves the board's own markup and script alone.
function board() {
  return {
    name: "teamsheet-board",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (!fs.existsSync(fragment)) throw new Error("Run `npm run prepare-board` first (it renders the board).");
        return html.replace("<!--BOARD-->", () => fs.readFileSync(fragment, "utf8"));
      },
    },
  };
}

export default defineConfig({
  plugins: [board()],
  server: { port: 5173, strictPort: true, fs: { allow: [path.resolve(here, "..")] } },
  // Firestore with its offline cache is ~570 kB; it loads only after sign-in and is cached by the service worker.
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 700 },
  preview: { port: 4173, strictPort: true },
});
