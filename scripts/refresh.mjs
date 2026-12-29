// Refreshes src/data/publications.json (OpenAlex) and src/data/repos.json (GitHub).
// Run by .github/workflows/deploy.yml every day, or by hand with: npm run refresh
// If a source fails or returns something odd, its last good file is kept.
import { readFile, writeFile } from "node:fs/promises"

const root = new URL("../", import.meta.url)
const read = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"))
const warn = (text) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${text}` : `Warning: ${text}`)
const plain = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

async function get(url, headers = {}, as = "json") {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "personal-site-refresh", ...headers }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res[as]()
    } catch (error) {
      if (tries === 3) throw error
      await new Promise((done) => setTimeout(done, tries * 2000))
    }
  }
}

// OpenAlex stores an abstract as a list of word positions
const unfold = (index) => Object.entries(index ?? {}).flatMap(([word, places]) => places.map((place) => [place, word])).sort((a, b) => a[0] - b[0]).map(([, word]) => word).join(" ")
const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—" }
const tidy = (text) => text.replace(/&(\w+);/g, (all, name) => entities[name] ?? all).replace(/\s+/g, " ").trim().replace(/^abstract[\s.:]+/i, "")

async function fillAbstract(pub, old) {
  if (pub.abstract) return
  const arxiv = pub.links.join(" ").match(/arxiv\.org\/abs\/([\w.]+?)(v\d+)?(\s|$)/)?.[1]
  if (arxiv) {
    const feed = await get(`https://export.arxiv.org/api/query?id_list=${arxiv}`, {}, "text").catch(() => "")
    pub.abstract = tidy(feed.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)?.[1] ?? "")
  }
  const zenodo = !pub.abstract && pub.links.join(" ").match(/zenodo\.(\d+)/)?.[1]
  if (zenodo) {
    const record = await get(`https://zenodo.org/api/records/${zenodo}`).catch(() => ({}))
    pub.abstract = (record.metadata?.description ?? "").split(/<\/p>/).map((part) => tidy(part.replace(/<[^>]+>/g, " "))).filter(Boolean).join("\n\n")
  }
  pub.abstract ||= old.find((p) => p.links.some((link) => pub.links.includes(link)))?.abstract ?? ""
}

async function publications(old) {
  const mine = await read("src/data/my-publications.json")
  const key = process.env.OPENALEX_API_KEY ? `&api_key=${process.env.OPENALEX_API_KEY}` : ""
  const data = await get(`${process.env.OPENALEX_URL ?? "https://api.openalex.org"}/works?per-page=200&filter=author.id:${mine.openalexAuthor}${key}`)
  if (!data.results?.length) throw new Error("no papers returned")

  const has = (pub, id) => pub.links.some((link) => link.toLowerCase().includes(id.toLowerCase()))
  const noted = (pub) => mine.notes.some((note) => has(pub, note.match))

  const found = data.results
    .filter((work) => work.title && ["article", "conference-paper", "preprint", "book-chapter", "review"].includes(work.type))
    .map((work) => {
      const place = work.primary_location ?? {}
      const links = [...new Set([work.doi, ...work.locations.map((l) => l.landing_page_url)])].filter((l) => /^https?:\/\//.test(l ?? ""))
      const arxiv = links.find((l) => l.includes("arxiv.org/abs/"))
      const preprint = work.type === "preprint"
      const name = place.source?.display_name ?? ""
      return {
        title: work.title.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
        authors: work.authorships.map((a) => a.author.display_name),
        venue: preprint ? `${arxiv ? "arXiv " : ""}preprint` : (name.match(/\(([A-Z][\w-]{2,})\)$/)?.[1] ?? name),
        year: work.publication_year,
        date: work.publication_date,
        citations: work.cited_by_count ?? 0,
        abstract: tidy(unfold(work.abstract_inverted_index)),
        paper: ((preprint && arxiv) || work.doi || links[0] || "").replace(/^http:/, "https:"),
        links,
        places: work.authorships.filter((a) => a.author.id?.endsWith(mine.openalexAuthor)).flatMap((a) => a.institutions.map((i) => i.display_name)),
      }
    })
    .filter((pub) => pub.paper)

  // The index can mix up people who share a name. A new paper is published only if it
  // shares a co-author with a known paper or lists one of my institutions.
  const known = new Set([...found.filter(noted), ...old.filter(noted)].flatMap((p) => p.authors.map(plain)))
  known.delete(plain(mine.authorName))
  const trusted = mine.trustedInstitutions.map(plain)
  const accepted = found.filter((pub) => {
    if (noted(pub) || mine.approve.some((id) => has(pub, id))) return true
    if (pub.authors.some((a) => known.has(plain(a))) || pub.places.some((p) => trusted.some((t) => plain(p).includes(t)))) return true
    warn(`Not published, may be someone else's paper: "${pub.title}" ${pub.paper}. To show it, add its DOI to "approve" in src/data/my-publications.json`)
    return false
  })

  // A paper I have written notes for never disappears because the index lost it
  for (const pub of old) if (noted(pub) && !accepted.some((p) => mine.notes.some((n) => has(p, n.match) && has(pub, n.match)))) accepted.push(pub)

  // Preprint and published version of one paper: keep the published one
  const unique = new Map()
  for (const { places, ...pub } of accepted.sort((a, b) => a.venue.includes("preprint") - b.venue.includes("preprint"))) {
    const same = unique.get(plain(pub.title))
    if (!same) unique.set(plain(pub.title), pub)
    else { same.links = [...new Set([...same.links, ...pub.links])]; same.citations = Math.max(same.citations, pub.citations); same.abstract ||= pub.abstract }
  }
  for (const pub of unique.values()) await fillAbstract(pub, old)
  return [...unique.values()].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title))
}

async function repos(old) {
  const { user, repos: chosen, hide } = await read("src/data/my-projects.json")
  const token = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}
  const data = await get(`${process.env.GITHUB_API ?? "https://api.github.com"}/users/${user}/repos?per_page=100&sort=created`, token)
  if (!Array.isArray(data) || !data.length) throw new Error("no repositories returned")

  const readme = async (r) => {
    try {
      const file = await get(`${process.env.GITHUB_API ?? "https://api.github.com"}/repos/${r.full_name}/readme`, token)
      return { text: Buffer.from(file.content, "base64").toString("utf8").slice(0, 100000), folder: file.path.replace(/[^/]*$/, "") }
    } catch (error) {
      if (error.message === "HTTP 404") return undefined // no README
      return old.find((o) => o.name === r.name)?.readme
    }
  }

  const items = data
    .filter((r) => !r.private && !hide.includes(r.name) && (chosen.includes(r.name) || r.topics.includes("portfolio")))
    .map((r) => ({
      name: r.name,
      url: r.html_url,
      description: r.description ?? "",
      language: r.language ?? "",
      stars: r.stargazers_count,
      topics: r.topics.filter((t) => t !== "portfolio"),
      created: r.created_at.slice(0, 10),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))

  for (const item of items) item.readme = await readme({ name: item.name, full_name: `${user}/${item.name}` })
  return items
}

// The month is stored so there is at least one commit a month: GitHub stops
// scheduled jobs in repositories that have been quiet for 60 days.
async function update(path, fetchItems) {
  const old = await read(path).catch(() => ({ items: [] }))
  try {
    const items = await fetchItems(old.items)
    const next = JSON.stringify({ checked: new Date().toISOString().slice(0, 7), items }, null, 2) + "\n"
    const changed = next !== JSON.stringify(old, null, 2) + "\n"
    if (changed) await writeFile(new URL(path, root), next)
    console.log(`${path}: ${items.length} items, ${changed ? "updated" : "no change"}`)
  } catch (error) {
    warn(`${path}: kept the last good version (${error.message})`)
  }
}

await Promise.all([update("src/data/publications.json", publications), update("src/data/repos.json", repos)])
