import { SITE } from "@consts"
import type { Page } from "./entries"

// Facts for search engines. Everything here must also be true of what visitors see.
const url = "https://jlamprou.github.io/"
const id = `${url}#ioannis-lamprou`
const PROFILES = [
  "https://scholar.google.com/citations?user=6Ib4SQkAAAAJ",
  "https://orcid.org/0009-0008-7641-402X",
  "https://github.com/jlamprou",
  "https://www.linkedin.com/in/ioannis-lamprou-478b1b223/",
]

const upc = { "@type": "CollegeOrUniversity", name: "Universitat Politècnica de Catalunya", url: "https://www.upc.edu/" }

export const person = {
  "@type": "Person",
  "@id": id,
  name: SITE.AUTHOR,
  alternateName: ["Giannis Lamprou", "John Lamprou"],
  givenName: "Ioannis",
  familyName: "Lamprou",
  jobTitle: "Doctoral Candidate and AI researcher",
  description: SITE.DESCRIPTION,
  url,
  image: `${url}me.png`,
  email: "mailto:glamprou26@protonmail.com",
  worksFor: upc,
  affiliation: [upc, { "@type": "Organization", name: "Barcelona Supercomputing Center", url: "https://www.bsc.es/" }],
  alumniOf: ["Technical University of Crete", "University of Crete"].map((name) => ({ "@type": "CollegeOrUniversity", name })),
  knowsAbout: ["Large language models", "Multi-agent reinforcement learning", "Efficient neural architectures", "Mixture of Experts", "State-space models", "Federated learning", "AI for cybersecurity"],
  identifier: { "@type": "PropertyValue", propertyID: "ORCID", value: "0009-0008-7641-402X" },
  sameAs: PROFILES,
}

export const homeSchema = [
  { "@type": "WebSite", "@id": `${url}#website`, url, name: SITE.TITLE, publisher: { "@id": id } },
  { "@type": "ProfilePage", "@id": `${url}#profile`, url, name: SITE.TITLE, mainEntity: person },
]

const doi = (page: Page) => page.pub?.links.find((link) => link.includes("doi.org/"))?.split("doi.org/")[1]
const arxiv = (page: Page) => page.pub?.links.join(" ").match(/arxiv\.org\/abs\/([\w.]+)/)?.[1]

export function pageSchema(page: Page, section: string) {
  const here = new URL(page.href, url).href
  const author = (page.pub?.authors ?? [SITE.AUTHOR]).map((name) => (name === SITE.AUTHOR ? { "@type": "Person", "@id": id, name, url } : { "@type": "Person", name }))
  const about = page.pub
    ? { "@type": "ScholarlyArticle", headline: page.title, abstract: page.pub.abstract, datePublished: page.pub.date, isPartOf: { "@type": "CreativeWork", name: page.pub.venue }, sameAs: page.pub.links }
    : { "@type": "SoftwareSourceCode", name: page.title, description: page.summary || undefined, dateCreated: page.repo?.created, codeRepository: page.repoUrl, programmingLanguage: page.repo?.language || undefined }
  return [
    { ...about, url: here, mainEntityOfPage: here, author },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE.TITLE, item: url },
        { "@type": "ListItem", position: 2, name: section, item: new URL(page.href.split("/").slice(0, 2).join("/") + "/", url).href },
        { "@type": "ListItem", position: 3, name: page.title, item: here },
      ],
    },
  ]
}

// The tags Google Scholar reads on a paper's page
export function scholarTags(page: Page): [string, string][] {
  if (!page.pub) return []
  const pdf = arxiv(page), number = doi(page)
  return [
    ["citation_title", page.title],
    ...page.pub.authors.map((name): [string, string] => ["citation_author", name]),
    ["citation_publication_date", page.pub.date.replaceAll("-", "/")],
    [page.pub.venue.toLowerCase().includes("arxiv") ? "citation_technical_report_institution" : "citation_conference_title", page.pub.venue.replace(" preprint", "")],
    ...(number ? [["citation_doi", number] as [string, string]] : []),
    ...(pdf ? [["citation_arxiv_id", pdf] as [string, string], ["citation_pdf_url", `https://arxiv.org/pdf/${pdf}`] as [string, string]] : []),
    ["citation_abstract_html_url", new URL(page.href, url).href],
  ]
}
