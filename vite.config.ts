import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Project site: https://atelieraura.github.io/lamplit-key/ so assets live under /lamplit-key/. */
export default defineConfig({
  base: "/lamplit-key/",
  plugins: [react()],
  build: { target: "es2023", sourcemap: false, cssCodeSplit: false },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
