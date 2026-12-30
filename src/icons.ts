import fs from "node:fs"
// The drawings go straight into the page, so that they are there together with the text. They live in public/icons.svg and public/ui.svg
const all = ["icons", "ui"].map((name) => fs.readFileSync(`public/${name}.svg`, "utf8")).join("")
export function drawing(name: string) {
  const found = all.match(new RegExp(`<symbol([^>]*\\sid="${name}"[^>]*)>([\\s\\S]*?)</symbol>`))
  if (!found) throw new Error(`There is no icon called ${name}`)
  const look = found[1].replace(/\s*(viewBox|id)="[^"]*"/g, ""), lines = found[2].replace(/<!--.*?-->/gs, "").replace(/\s*\n\s*/g, " ").trim()
  return { box: found[1].match(/viewBox="([^"]*)"/)![1], lines: look.trim() ? `<g ${look.trim()}>${lines}</g>` : lines }
}
