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
        return url ? [{ ...node, url, data: { hProperties: { loading: "lazy", decoding: "async" } } }] : []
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

// Width and height of a PNG, GIF or JPEG, which stand in its first bytes
function size(b: DataView) {
  if (b.getUint32(0) === 0x89504e47) return [b.getUint32(16), b.getUint32(20)]
  if (b.getUint32(0) === 0x47494638) return [b.getUint16(6, true), b.getUint16(8, true)]
  if (b.getUint16(0) !== 0xffd8) return
  for (let i = 2; i + 9 < b.byteLength; i += 2 + b.getUint16(i + 2)) {
    const kind = b.getUint16(i)
    if (kind >= 0xffc0 && kind <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(kind)) return [b.getUint16(i + 7), b.getUint16(i + 5)]
  }
}
// With its size known, a picture has its place before it is loaded, and the page does not jump under the reader
async function sized(html: string) {
  const urls = [...new Set([...html.matchAll(/<img src="([^"]+)"/g)].map((found) => found[1]))]
  const sizes = new Map(await Promise.all(urls.map(async (url) => {
    try {
      const r = await fetch(url.replaceAll("&#x26;", "&").replaceAll("&amp;", "&"), { headers: { Range: "bytes=0-65535" }, signal: AbortSignal.timeout(8000) })
      return [url, r.ok ? size(new DataView(await r.arrayBuffer())) : undefined] as const
    } catch {
      return [url, undefined] as const
    }
  })))
  return html.replace(/<img src="([^"]+)"/g, (tag, url) => { const s = sizes.get(url); return s ? `${tag} width="${s[0]}" height="${s[1]}"` : tag })
}

export async function readmeHtml(repo: string, readme: { text: string; folder: string }) {
  const processor = await createMarkdownProcessor({ remarkPlugins: [tidy(repo, readme.folder) as never], syntaxHighlight: false })
  return sized((await processor.render(readme.text)).code)
}
