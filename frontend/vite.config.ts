import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const sharedDirectory = fileURLToPath(new URL("../shared", import.meta.url));
const fixturesDirectory = fileURLToPath(new URL("../fixtures/layouts", import.meta.url));
const apiProxyTarget = process.env.SAFEREV_API_PROXY_TARGET ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@shared": sharedDirectory,
      "@fixtures": fixturesDirectory,
    },
  },
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api": apiProxyTarget,
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    css: true,
  },
});
