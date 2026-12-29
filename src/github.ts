import data from "./data/repos.json"

export type Repo = {
  name: string
  url: string
  description: string
  language: string
  stars: number
  topics: string[]
  created: string
  readme?: { text: string; folder: string }
}

// Refreshed every day by scripts/refresh.mjs. Which repositories: data/my-projects.json,
// plus any repository with the topic "portfolio" on GitHub.
export const REPOS = data.items as Repo[]

// Small star counts are left out
export const STARS_SHOWN_FROM = 10
