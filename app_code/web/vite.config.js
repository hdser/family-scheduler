import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));

// privacy.html and terms.html name who runs this copy of Team Sheet and how to reach them
// (VITE_LEGAL_NAME, VITE_LEGAL_EMAIL in .env.production; see .env.example).
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function legalPages(env) {
  const name = escHtml(env.VITE_LEGAL_NAME || "");
  const email = escHtml(env.VITE_LEGAL_EMAIL || "");
  return {
    name: "teamsheet-legal-pages",
    buildStart() {
      if (env.VITE_FIREBASE_PROJECT_ID && (!name || !email)) {
        this.warn("VITE_LEGAL_NAME or VITE_LEGAL_EMAIL isn't set: the privacy and terms pages say so instead of who runs the app.");
      }
    },
    transformIndexHtml(html) {
      const operator = name || "<b>(name not set)</b>";
      const contact = email ? `<a href="mailto:${email}">${email}</a>` : "<b>(no contact address set)</b>";
      return html.replaceAll("{{operator}}", operator).replaceAll("{{contact}}", contact);
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [legalPages(loadEnv(mode, here, "VITE_"))],
  server: { port: 5173, strictPort: true, fs: { allow: [path.resolve(here, "..")] } },
  // Firestore with its offline cache is ~570 kB; it loads only after sign-in and is cached by the service worker.
  build: {
    target: "es2022",
    sourcemap: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: { main: path.resolve(here, "index.html"), privacy: path.resolve(here, "privacy.html"), terms: path.resolve(here, "terms.html") },
    },
  },
  preview: { port: 4317, strictPort: true },
}));
