import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // `npx vite dashboard` gives hot reload. API calls go to the running Docker stack.
  server: { proxy: { "/api": "http://localhost:8080" } },
});
