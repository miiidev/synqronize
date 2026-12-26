import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  output: "static",
  vite: {
    plugins: [tailwindcss()],
    server: {
      proxy: {
        "/api": "http://localhost:3001",
        "/socket.io": {
          target: "http://localhost:3001",
          ws: true,
        },
      },
    },
  },
});
