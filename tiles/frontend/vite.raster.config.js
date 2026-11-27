import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist-raster",
    rollupOptions: { input: "raster.html" },
  },
});
