import rss from "@astrojs/rss"
import { SITE } from "@consts"
import { PAPERS, PROJECTS } from "../entries"

export function GET(context: { site: string }) {
  const pages = [...PROJECTS, ...PAPERS].sort((a, b) => b.date.getTime() - a.date.getTime())

  return rss({
    title: SITE.TITLE,
    description: SITE.DESCRIPTION,
    site: context.site,
    items: pages.map((page) => ({
      title: page.title,
      description: page.pub?.abstract ?? page.summary,
      pubDate: page.date,
      link: page.href,
    })),
  })
}
