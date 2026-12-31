// The graphics card for Python in the browser. Which programs it runs is decided in py/torch/_gpu.py; here they are
// sent to the card, and its memory is kept in order. Numbers are places in Python's memory
// Without code it is a plain copy: groups then says where to, and how many bytes
type Kernel = { code: string; reads: number[]; write: number; free: number[]; at: number; groups: [number, number, number] }
type Plan = { leaves: number; sizes: number[]; keep: number[]; kernels: (Kernel & { pipe?: GPUComputePipeline; layout: GPUBindGroupLayout })[] }
export type Card = NonNullable<Awaited<ReturnType<typeof card>>>

export async function card(heap: () => Uint8Array) {
  // Python has to wait for answers, and not every browser lets it
  if (!("gpu" in navigator) || !("Suspending" in WebAssembly)) return
  const found = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" }).catch(() => null)
  if (!found) return
  const { maxStorageBuffersPerShaderStage: many, maxStorageBufferBindingSize, maxBufferSize } = found.limits, most = Math.min(many, 16)
  const dev = await found.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: most, maxStorageBufferBindingSize, maxBufferSize } }), { STORAGE, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage
  // After an error the numbers mean nothing any more, so the next time Python asks for some, it hears about it instead
  let broken = ""
  dev.onuncapturederror = (e) => { broken ||= e.error.message.trim().split("\n")[0] }
  dev.lost.then((e) => { broken ||= `it stopped working. ${e.message}` })
  const fine = () => { if (broken) throw new Error(broken) }

  // Memory is used again and again. Sizes are rounded up a little, so that more of it fits
  const pool = new Map<string, GPUBuffer[]>(), places: (GPUBuffer | undefined)[] = [], empty: number[] = []
  const round = (n: number) => { if (n <= 4096) return Math.max(16, Math.ceil(n / 16) * 16); const step = 2 ** (Math.floor(Math.log2(n)) - 3); return Math.ceil(n / step) * step }
  const room = (bytes: number, usage = STORAGE | COPY_SRC | COPY_DST) => { const size = round(bytes); return pool.get(`${usage} ${size}`)?.pop() ?? dev.createBuffer({ size, usage }) }
  const back = (b: GPUBuffer) => { const k = `${b.usage} ${b.size}`, had = pool.get(k); if (had) had.push(b); else pool.set(k, [b]) }
  const keep = (b: GPUBuffer) => { const id = empty.pop() ?? places.length; places[id] = b; return id }
  const ints = (at: number, n: number) => new Int32Array(heap().buffer as ArrayBuffer, at, n), sides = new Map<number, GPUBindGroupLayout>(), pipes = new Map<string, GPUComputePipeline>(), plans: Plan[] = []
  const side = (n: number) => { let l = sides.get(n); if (!l) sides.set(n, (l = dev.createBindGroupLayout({ entries: Array.from({ length: n + 2 }, (_, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type: binding === 1 ? "storage" : "read-only-storage" } as const })) }))); return l }

  return {
    name: found.info.description || [found.info.vendor, found.info.architecture].filter(Boolean).join(" "),
    limit: () => most,
    up(at: number, bytes: number) { const b = room(bytes); if (bytes) dev.queue.writeBuffer(b, 0, heap().buffer as ArrayBuffer, at, bytes); return keep(b) },
    free(at: number, n: number) { for (const id of ints(at, n)) { back(places[id]!); places[id] = undefined; empty.push(id) } },
    plan(text: string) {
      const p = JSON.parse(text) as Plan
      for (const k of p.kernels) {
        if (!k.code) continue
        k.layout = side(k.reads.length)
        let pipe = pipes.get(k.code)
        if (!pipe) pipes.set(k.code, (pipe = dev.createComputePipeline({ layout: dev.createPipelineLayout({ bindGroupLayouts: [k.layout] }), compute: { module: dev.createShaderModule({ code: k.code }), entryPoint: "main" } })))
        k.pipe = pipe
        k.code = ""
      }
      return plans.push(p) - 1
    },
    // leaves: what is there already, consts: single numbers that may be different every time, outs: where the names of the results go
    run(number: number, leaves: number, consts: number, count: number, outs: number) {
      const p = plans[number], at: GPUBuffer[] = Array.from(ints(leaves, p.leaves), (id) => places[id]!), few = room(Math.max(256, count * 4)), e = dev.createCommandEncoder()
      let pass: GPUComputePassEncoder | undefined
      if (count) dev.queue.writeBuffer(few, 0, heap().buffer as ArrayBuffer, consts, count * 4)
      for (const k of p.kernels) {
        const out = (at[k.write] ??= room(p.sizes[k.write - p.leaves]))
        if (k.pipe) {
          pass ??= e.beginComputePass()
          pass.setPipeline(k.pipe)
          pass.setBindGroup(0, dev.createBindGroup({ layout: k.layout, entries: [few, out, ...k.reads.map((s) => at[s])].map((buffer, binding) => ({ binding, resource: binding ? { buffer } : { buffer, offset: k.at, size: 256 } })) }))
          pass.dispatchWorkgroups(...k.groups)
        } else { pass?.end(); pass = undefined; e.copyBufferToBuffer(at[k.reads[0]], 0, out, k.groups[0], k.groups[1]) }
        for (const s of k.free) back(at[s])
      }
      pass?.end()
      dev.queue.submit([e.finish()])
      back(few)
      ints(outs, p.keep.length).set(p.keep.map((s) => keep(at[s])))
    },
    // Several at once: which one, where to, and how many bytes, for each
    async read(at: number, n: number) {
      const ask = ints(at, n * 3).slice(), e = dev.createCommandEncoder(), all: [GPUBuffer, number, number][] = []
      for (let k = 0; k < n; k++) { const [id, to, bytes] = ask.subarray(k * 3), b = room(bytes, MAP_READ | COPY_DST); e.copyBufferToBuffer(places[id]!, 0, b, 0, bytes); all.push([b, to >>> 0, bytes]) }
      dev.queue.submit([e.finish()])
      await Promise.all(all.map(([b, , bytes]) => b.mapAsync(GPUMapMode.READ, 0, bytes)))
      fine()
      for (const [b, to, bytes] of all) { heap().set(new Uint8Array(b.getMappedRange(0, bytes)), to); b.unmap(); back(b) }
    },
    async idle() { await dev.queue.onSubmittedWorkDone(); fine() },
  }
}
