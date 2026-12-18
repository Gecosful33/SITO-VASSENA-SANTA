import { defineConfig } from "astro/config";

export default defineConfig({
  // Dominio canonico: usato per rel="canonical", hreflang e og:url.
  site: "https://comoriviera.com",
  outDir: "../dist",
  trailingSlash: "always",
  build: { format: "directory" },
});
