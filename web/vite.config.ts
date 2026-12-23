import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

const backendTarget = process.env.VITE_BACKEND_URL || "http://127.0.0.1:8787";

export default defineConfig({
  base: "/static/",
  plugins: [svelte()],
  publicDir: "public",
  build: {
    outDir: "../static",
    emptyOutDir: false,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/health": backendTarget,
      "/chat-page.js": backendTarget,
      "/session": backendTarget,
      "/chats": backendTarget,
      "/send": backendTarget,
      "/publish": backendTarget,
      "/api": backendTarget,
    },
  },
});
