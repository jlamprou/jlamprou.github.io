import found from "./data/publications.json"
import mine from "./data/my-publications.json"

export type Publication = {
  title: string
  authors: string[]
  venue: string
  year: number
  date: string
  citations: number
  paper: string
  links: string[]
  abstract?: string
  award?: string
  slug?: string
  code?: string
  best?: { number: string; unit: string; text: string } // comes first on the publications page, in large
  press?: { outlet: string; url: string; date: string }[]
}

type Note = { match: string } & Partial<Publication>

const has = (pub: Publication, id: string) => pub.links.some((link) => link.toLowerCase().includes(id.toLowerCase()))

// The list comes from OpenAlex every day (scripts/refresh.mjs). Awards, corrections, hidden
// papers and papers added by hand live in data/my-publications.json. Newest first.
export const PUBLICATION_LIST: Publication[] = [
  ...(found.items as Publication[]).filter((pub) => !mine.hide.some((id) => has(pub, id))),
  ...(mine.extra as Partial<Publication>[]).map((pub) => ({ authors: [], citations: 0, links: [], date: `${pub.year}-12-31`, ...pub }) as unknown as Publication),
]
  .map((pub) => {
    const { match, ...note } = (mine.notes as Note[]).find((n) => has(pub, n.match)) ?? { match: "" }
    return { ...pub, ...note }
  })
  .sort((a, b) => b.year - a.year || b.date.localeCompare(a.date))
