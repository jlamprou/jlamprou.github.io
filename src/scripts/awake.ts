// Browsers put a tab to sleep when it works hard in the background. One that holds a lock is left alone, so a training goes on
const held = new Map<string, () => void>()
export function awake(who: string, on: boolean) {
  if (on === held.has(who)) return
  if (!on) { held.get(who)!(); held.delete(who); return }
  const until = new Promise<void>((done) => held.set(who, done))
  navigator.locks?.request(`flock-${who}-${Date.now()}`, () => until).catch(() => {})
}
// It happened anyway: whoever trains should know why it took so long
export const slept = (tell: () => void) => document.addEventListener("resume", () => { if (held.size) tell() })
