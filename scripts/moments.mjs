// Records the moments that the Models page of the lab asks every model about. Run by scripts/bench-sync.sh
import { build } from "esbuild"
import { writeFileSync } from "node:fs"
const { outputFiles } = await build({ bundle: true, write: false, platform: "node", format: "esm", stdin: { resolveDir: ".", loader: "ts", contents: `
import { readFileSync } from "node:fs"
import { Model } from "./src/bench/onnx"
import { network } from "./src/bench/play"
import { collect } from "./src/scripts/lab-study"
const load = (side: "prey" | "predator", id: string) => network(new Model(readFileSync("public/bench/models/" + side + "/" + id + "/model.onnx")), side)
export const moments = collect(load("prey", "selfish"), load("predator", "champion"))` } })
const { moments } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"))
for (const side in moments) writeFileSync(`public/bench/moments-${side}.bin`, new Uint8Array(moments[side].buffer))
