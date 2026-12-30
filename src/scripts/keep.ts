// What the browser remembers for the visitor. Some browsers forbid it: then it lasts until the page closes
const here: Record<string, string> = {}
export const kept = (key: string): string | undefined => { try { return localStorage.getItem(key) ?? here[key] } catch { return here[key] } }
export const keep = (key: string, value: string) => { here[key] = value; try { localStorage.setItem(key, value) } catch { /* until the page closes */ } }
