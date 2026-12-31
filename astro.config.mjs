import { defineConfig } from "astro/config"
import mdx from "@astrojs/mdx"
import sitemap from "@astrojs/sitemap"
import tailwind from "@astrojs/tailwind"
import solidJs from "@astrojs/solid-js"
import { execSync } from "node:child_process"

// Which version of the code this is. Models that are trained in the lab link to it
const commit = process.env.GITHUB_SHA ?? execSync("git rev-parse HEAD").toString().trim()

// https://astro.build/config
export default defineConfig({
  site: "https://jlamprou.github.io",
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
  vite: { optimizeDeps: { include: ["fuse.js"] }, define: { "import.meta.env.PUBLIC_COMMIT": JSON.stringify(commit) } },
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