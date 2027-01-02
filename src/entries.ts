import mine from "./data/my-projects.json"
import { REPOS, STARS_SHOWN_FROM, type Repo } from "./github"
import { PUBLICATION_LIST, type Publication } from "./publications"

// Every page under /publications and /projects is made from the daily refresh:
// a paper shows its abstract, a repository shows its README.
export type Page = {
  href: string
  slug: string
  title: string
  summary: string
  date: Date
  tags: string[]
  paperUrl?: string
  repoUrl?: string
  stars?: number
  pub?: Publication
  repo?: Repo
  icon?: string
  best?: number // its place among the projects that come first, see data/my-projects.json
}

const slugify = (title: string) => title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
const newest = (a: Page, b: Page) => b.date.getTime() - a.date.getTime()

function unique(used: Set<string>, ...options: string[]) {
  const slug = options.find((option) => option && !used.has(option)) ?? `${options[0]}-${used.size}`
  used.add(slug)
  return slug
}

const reserved = new Set(PUBLICATION_LIST.flatMap((pub) => pub.slug ?? []))

// In the order of the publications page. A paper without an abstract has no page.
export const PAPERS: Page[] = PUBLICATION_LIST.filter((pub) => pub.abstract).map((pub) => {
  const slug = pub.slug ?? unique(reserved, slugify(pub.title.split(":")[0]).slice(0, 60).replace(/-$/, ""), slugify(pub.title))
  return { slug, href: `/publications/${slug}/`, title: pub.title, summary: pub.authors.join(", "), date: new Date(pub.date), tags: [], paperUrl: pub.paper, repoUrl: pub.code, pub }
})

// The first heading of the README, or the repository's name
const titleOf = (repo: Repo) => {
  const heading = (repo.readme?.text.match(/^#\s+(.+)$/m)?.[1] ?? "").replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)|<[^>]+>/g, "$1").replace(/[*`#]/g, "").trim()
  return heading && heading.length <= 100 ? heading : repo.name.replace(/[-_]+/g, " ")
}

const icons: Record<string, string> = mine.icons

export const PROJECTS: Page[] = REPOS.map((repo) => {
  const slug = slugify(repo.name)
  const best = mine.best.indexOf(repo.name)
  return { icon: icons[repo.name] ?? "code", best: best < 0 ? undefined : best, slug, href: `/projects/${slug}/`, title: titleOf(repo), summary: repo.description, date: new Date(repo.created), tags: [repo.language, ...repo.topics.filter((topic) => topic !== repo.language.toLowerCase())].filter(Boolean), repoUrl: repo.url, stars: repo.stars >= STARS_SHOWN_FROM ? repo.stars : undefined, repo }
}).sort(newest)

// Projects without a repository only link to where they live
export const PROJECT_LIST: Page[] = [
  ...PROJECTS,
  ...mine.extra.map((item) => ({ slug: "", href: item.url, title: item.title, summary: item.summary, date: new Date(item.date), tags: item.tags, icon: item.icon })),
].sort(newest)

// The best ones first, then whatever order they were in
export const bestFirst = (a: Page, b: Page) => (a.best ?? 99) - (b.best ?? 99)

export const paths = (pages: Page[]) => pages.map((page, i) => ({ params: { slug: page.slug }, props: { page, newer: pages[i - 1], older: pages[i + 1] } }))
