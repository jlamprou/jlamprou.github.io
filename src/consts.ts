import type { Site, Page, Links, Socials } from "@types"

// Global
export const SITE: Site = {
  TITLE: "Ioannis Lamprou",
  DESCRIPTION: "Ioannis Lamprou is an AI researcher and MSCA Doctoral Candidate at UPC in Barcelona, working on efficient language models, multi-agent RL and AI for security.",
  AUTHOR: "Ioannis Lamprou",
}

// Work Page
export const WORK: Page = {
  TITLE: "Experience",
  DESCRIPTION: "Research and engineering roles, education and academic service.",
}

// Publications Page
export const PUBLICATIONS: Page = {
  TITLE: "Publications",
  DESCRIPTION: "Peer-reviewed papers and preprints.",
}

// Projects Page 
export const PROJECTS: Page = {
  TITLE: "Projects",
  DESCRIPTION: "Open-source code on GitHub and tools I helped build.",
}

// Links
export const LINKS: Links = [
  {
    TEXT: "Experience",
    HREF: "/work/",
  },
  {
    TEXT: "Publications",
    HREF: "/publications/",
  },
  {
    TEXT: "Projects",
    HREF: "/projects/",
  },
  {
    TEXT: "Flock",
    HREF: "/play/",
  },
  {
    TEXT: "Flock Lab",
    HREF: "/play/lab/",
  },
]

// Socials
export const SOCIALS: Socials = [
  {
    NAME: "Email",
    ICON: "email",
    TEXT: "glamprou26@protonmail.com",
    HREF: "mailto:glamprou26@protonmail.com",
  },
  {
    NAME: "Scholar",
    ICON: "scholar",
    TEXT: "Google Scholar",
    HREF: "https://scholar.google.com/citations?user=6Ib4SQkAAAAJ",
  },
  {
    NAME: "ORCID",
    ICON: "orcid",
    TEXT: "0009-0008-7641-402X",
    HREF: "https://orcid.org/0009-0008-7641-402X",
  },
  {
    NAME: "GitHub",
    ICON: "github",
    TEXT: "jlamprou",
    HREF: "https://github.com/jlamprou"
  },
  {
    NAME: "LinkedIn",
    ICON: "linkedin",
    TEXT: "ioannis-lamprou",
    HREF: "https://www.linkedin.com/in/ioannis-lamprou-478b1b223/",
  },
]