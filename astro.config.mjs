import { defineConfig } from "astro/config"
import mdx from "@astrojs/mdx"
import sitemap from "@astrojs/sitemap"
import tailwind from "@astrojs/tailwind"
import solidJs from "@astrojs/solid-js"

// https://astro.build/config
export default defineConfig({
  site: "https://jlamprou.github.io",
  // Links load their page as soon as you point at them; the menu does it right away (Header.astro)
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  redirects: {
    "/search": "/projects/",
    // Addresses from before papers and projects were split
    "/projects/project-1": "/publications/white-basilisk/",
    "/projects/project-2": "/publications/twitter-suspension/",
    "/projects/project-3": "/publications/botartist/",
    "/projects/project-4": "/publications/russo-ukrainian-war-dataset/",
    "/projects/project-5": "/projects/",
    "/projects/project-6": "/projects/modern-tabnet/",
  },
  vite: { optimizeDeps: { include: ["fuse.js"] } },
  integrations: [
    mdx(), 
    sitemap(), 
    solidJs(), 
    tailwind({ applyBaseStyles: false })
  ],
  markdown: {
    shikiConfig: {
      theme: 'github-dark-dimmed',
      wrap: true
    }
  }
})