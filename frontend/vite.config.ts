import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const proxyTarget = process.env.VITE_PROXY_TARGET ?? "http://localhost:8000";
// Local stand-in for the trusted ingress, as in deploy/compose.yaml: requests without
// X-User-Id get this identity. Unset means requests go through unchanged.
const devUserId = process.env.DEV_USER_ID?.trim();

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: proxyTarget,
        changeOrigin: true,
        configure: (proxy) => {
          if (!devUserId) {
            return;
          }
          proxy.on("proxyReq", (proxyReq, req) => {
            if (!req.headers["x-user-id"]) {
              proxyReq.setHeader("X-User-Id", devUserId);
            }
          });
        },
      },
    },
  },
  preview: {
    port: 4173,
  },
  test: {
    environment: "jsdom",
    globals: true,
    css: false,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["e2e/**", "node_modules/**", "dist/**"],
    restoreMocks: true,
  },
});
