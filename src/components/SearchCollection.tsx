import { createMemo, createSignal, For, Show } from "solid-js"
import Fuse from "fuse.js"

type Project = {
  href: string
  title: string
  summary: string
  tags: string[]
  year: number
  note?: string
  language?: string
  icon: string
  best: boolean
}

type Props = {
  tags: string[]
  projects: Project[]
  icons: { calendar: string; star: string; code: string } // drawn in the page itself, see icons.ts
}

export default function SearchCollection(props: Props) {
  const [query, setQuery] = createSignal("")
  const [tag, setTag] = createSignal("")

  const fuse = new Fuse(props.projects, { keys: ["title", "summary", "tags"], threshold: 0.35, ignoreLocation: true })

  // A memo also runs while the page is built, so the list is in the HTML without JavaScript
  const shown = createMemo(() =>
    (query().trim().length < 2 ? props.projects : fuse.search(query().trim()).map((result) => result.item))
      .filter((project) => !tag() || project.tags.includes(tag()))
  )

  return (
    <>
      {/* Search only helps once the list is long */}
      <Show when={props.projects.length >= 8}><div class="tools">
        <input id="project-search" type="search" aria-label="Search projects" placeholder="Search projects" autocomplete="off" value={query()} onInput={(e) => setQuery(e.currentTarget.value)} />
        <div class="chips">
          <For each={props.tags}>
            {(name) => (
              <button type="button" aria-pressed={tag() === name ? "true" : "false"} onClick={() => setTag(tag() === name ? "" : name)}>
                {name}
              </button>
            )}
          </For>
        </div>
      </div></Show>
      <Show when={shown().length} fallback={<p>No project matches. Try another word or clear the filter.</p>}>
        <ul class="panel rows projects">
          <For each={shown()}>
            {(project) => (
              <li classList={{ best: project.best }}>
                <span class="badge"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24" innerHTML={project.icon} /></span>
                <a class="go" href={project.href}>
                  <h3>{project.title}</h3>
                  <p class="soft">{project.summary}</p>
                </a>
                <div class="marks">
                  <div class="when"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24" innerHTML={props.icons.calendar} />{project.year}</div>
                  <Show when={project.note}><div class="fact"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24" innerHTML={props.icons.star} />{project.note}</div></Show>
                  <Show when={project.language}><div class="soft"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24" innerHTML={props.icons.code} />{project.language}</div></Show>
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </>
  )
}
