import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

function apiProxy(): ProxyOptions {
  return {
    target: process.env.VITE_API_TARGET || "http://localhost:3002",
    changeOrigin: true,
    configure(proxy) {
      proxy.on("proxyReq", (proxyReq, req) => {
        if (req.headers.host) proxyReq.setHeader("x-forwarded-host", req.headers.host);
        proxyReq.setHeader("x-forwarded-proto", "http");
      });
    },
  };
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  server: {
    port: 5174,
    proxy: {
      "/trpc": apiProxy(),
      "/api": apiProxy(),
      "/mcp": apiProxy(),
      "/oauth/token": apiProxy(),
      "/oauth/revoke": apiProxy(),
      "/oauth/userinfo": apiProxy(),
      "/.well-known": apiProxy(),
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
});
