export const GET = () => new Response(`User-agent: *\nAllow: /\n\nSitemap: ${new URL("sitemap-index.xml", import.meta.env.SITE).href}\n`)
