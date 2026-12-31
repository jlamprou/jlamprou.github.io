// The part of WebGPU that bench/gpu.ts uses: TypeScript does not know it yet
interface GPUBuffer { readonly size: number; readonly usage: number; mapAsync(mode: number, at: number, bytes: number): Promise<void>; getMappedRange(at: number, bytes: number): ArrayBuffer; unmap(): void }
interface GPUBindGroupLayout { readonly label: string }
interface GPUBindGroup { readonly label: string }
interface GPUComputePipeline { readonly label: string }
interface GPUShaderModule { readonly label: string }
interface GPUPipelineLayout { readonly label: string }
interface GPUCommandBuffer { readonly label: string }
interface GPUComputePassEncoder { setPipeline(p: GPUComputePipeline): void; setBindGroup(k: number, g: GPUBindGroup): void; dispatchWorkgroups(x: number, y?: number, z?: number): void; end(): void }
interface GPUCommandEncoder { beginComputePass(): GPUComputePassEncoder; copyBufferToBuffer(a: GPUBuffer, from: number, b: GPUBuffer, to: number, bytes: number): void; finish(): GPUCommandBuffer }
interface GPULimits { maxStorageBuffersPerShaderStage: number; maxStorageBufferBindingSize: number; maxBufferSize: number }
interface GPUDevice {
  readonly queue: { writeBuffer(b: GPUBuffer, at: number, data: ArrayBuffer, from: number, bytes: number): void; submit(all: GPUCommandBuffer[]): void; onSubmittedWorkDone(): Promise<void> }
  readonly lost: Promise<{ reason: string; message: string }>
  onuncapturederror: ((e: { error: { message: string } }) => void) | null
  createBuffer(o: { size: number; usage: number }): GPUBuffer
  createBindGroupLayout(o: { entries: { binding: number; visibility: number; buffer: { type: "storage" | "read-only-storage" } }[] }): GPUBindGroupLayout
  createPipelineLayout(o: { bindGroupLayouts: GPUBindGroupLayout[] }): GPUPipelineLayout
  createShaderModule(o: { code: string }): GPUShaderModule
  createComputePipeline(o: { layout: GPUPipelineLayout; compute: { module: GPUShaderModule; entryPoint: string } }): GPUComputePipeline
  createBindGroup(o: { layout: GPUBindGroupLayout; entries: { binding: number; resource: { buffer: GPUBuffer; offset?: number; size?: number } }[] }): GPUBindGroup
  createCommandEncoder(): GPUCommandEncoder
}
interface GPUAdapter { readonly limits: GPULimits; readonly info: { vendor: string; architecture: string; description: string; isFallbackAdapter?: boolean }; requestDevice(o: { requiredLimits: Partial<GPULimits> }): Promise<GPUDevice> }
interface Navigator { readonly gpu: { requestAdapter(o?: { powerPreference?: "high-performance" | "low-power" }): Promise<GPUAdapter | null> } }
interface WorkerNavigator { readonly gpu: Navigator["gpu"] }
declare const GPUBufferUsage: { STORAGE: number; COPY_SRC: number; COPY_DST: number; MAP_READ: number }
declare const GPUShaderStage: { COMPUTE: number }
declare const GPUMapMode: { READ: number }
