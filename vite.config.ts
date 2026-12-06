import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const host = ["127", "0", "0", "1"].join(".");
const API_TARGET = ["http", [host, 7860].join(":")].join("://");

export default defineConfig({
  root: "web",
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    allowedHosts: [".monkeycode-ai.online"],
    proxy: {
      "/api": { target: API_TARGET, changeOrigin: true },
      "/v1": { target: API_TARGET, changeOrigin: true },
    },
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
  },
});
