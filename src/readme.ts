import { createMarkdownProcessor } from "@astrojs/markdown-remark"

type Node = { type: string; children?: Node[]; url?: string; value?: string; alt?: string; depth?: number; identifier?: string; data?: object }

const text = (value: string): Node => ({ type: "text", value })
const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] ?? ""

// Turns a repository's README into HTML for its page here. Raw HTML is reduced to its text and
// pictures, badges are dropped, and relative links point back to GitHub.
function tidy(repo: string, folder: string) {
  const resolve = (url: string, picture: boolean) => {
    if (url.startsWith("#") && !picture) return url
    try {
      const root = picture ? `https://raw.githubusercontent.com/${repo}/HEAD/` : `https://github.com/${repo}/blob/HEAD/`
      const full = new URL(url.replace(/^\//, ""), root + folder)
      if (!["https:", "http:", "mailto:"].includes(full.protocol)) return ""
      if (!picture) return full.href
      // Only pictures kept on GitHub, so visitors' browsers contact nobody else
      const onGitHub = full.hostname === "github.com" || full.hostname.endsWith(".githubusercontent.com")
      return full.protocol === "https:" && onGitHub && !/badge/i.test(full.pathname) ? full.href.replace(/(github\.com\/[^/]+\/[^/]+)\/blob\//, "$1/raw/") : ""
    } catch {
      return ""
    }
  }

  return () => (tree: Node) => {
    const definitions = new Map<string, string>()
    const collect = (node: Node) => {
      if (node.type === "definition") definitions.set(node.identifier!, node.url!)
      node.children?.forEach(collect)
    }
    collect(tree)

    let titled = false
    const clean = (node: Node, block: boolean): Node[] => {
      if (node.type === "html") {
        const parts = node.value!.replace(/<!--[\s\S]*?-->|<(script|style|iframe)[\s\S]*?(<\/\1>|$)/gi, "").split(/(<img\b[^>]*>)/i)
        const found = parts.flatMap((part): Node[] => {
          if (/^<img/i.test(part)) return clean({ type: "image", url: attribute(part, "src"), alt: attribute(part, "alt") }, false)
          const words = part.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
          return words ? [text(words)] : []
        })
        return found.length && block ? [{ type: "paragraph", children: found }] : found
      }
      if (node.type === "definition") return []
      if (node.type === "imageReference" || node.type === "linkReference") {
        node = { ...node, type: node.type === "imageReference" ? "image" : "link", url: definitions.get(node.identifier!) ?? "" }
      }
      if (node.type === "image") {
        const url = resolve(node.url ?? "", true)
        // A picture is loaded when it is about to come into view
        return url ? [{ ...node, url, data: { hProperties: { loading: "lazy" } } }] : []
      }
      if (node.type === "heading") {
        // The page already shows the title, but a picture in it stays
        if (node.depth === 1 && !titled) {
          titled = true
          const pictures = (node.children ?? []).filter((child) => child.type === "image" || child.children?.some((c) => c.type === "image")).flatMap((child) => clean(child, false))
          return pictures.length ? [{ type: "paragraph", children: pictures }] : []
        }
        node.depth = Math.min(4, Math.max(2, node.depth!))
      }
      if (node.children) {
        const inside = ["root", "blockquote", "listItem", "list"].includes(node.type)
        node.children = node.children.flatMap((child) => clean(child, inside))
        if (!node.children.length && ["paragraph", "link", "heading", "emphasis", "strong"].includes(node.type)) return []
      }
      if (node.type === "link") {
        const url = resolve(node.url ?? "", false)
        return url ? [{ ...node, url }] : node.children!
      }
      return [node]
    }
    clean(tree, true)
  }
}

export async function readmeHtml(repo: string, readme: { text: string; folder: string }) {
  const processor = await createMarkdownProcessor({ remarkPlugins: [tidy(repo, readme.folder) as never], syntaxHighlight: false })
  return (await processor.render(readme.text)).code
}
