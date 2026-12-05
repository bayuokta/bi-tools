import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

interface DevState {
  port?: number;
  token?: string;
}

function readDevState(): DevState | null {
  try {
    const raw = readFileSync(
      new URL("../data/server.json", import.meta.url),
      "utf-8",
    );
    return JSON.parse(raw) as DevState;
  } catch {
    return null;
  }
}

const devState = readDevState();
const target =
  process.env.BI_TOOLS_DEV_TARGET ||
  `http://127.0.0.1:${devState?.port ?? 8765}`;

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target,
        changeOrigin: true,
        configure(proxy: any) {
          proxy.on("proxyReq", (proxyReq: any) => {
            const state = readDevState();
            if (!state?.token) return;
            proxyReq.setHeader("Cookie", `bi_tools_session=${state.token}`);
            proxyReq.setHeader("Origin", target);
          });
        },
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
  },
});
