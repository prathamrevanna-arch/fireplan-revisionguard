import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const sharedDirectory = fileURLToPath(new URL("../shared", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@shared": sharedDirectory } },
  server: {
    host: "127.0.0.1",
    proxy: { "/api": process.env.SAFEREV_API_PROXY_TARGET ?? "http://127.0.0.1:8000" },
  },
  test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"], css: true },
});
