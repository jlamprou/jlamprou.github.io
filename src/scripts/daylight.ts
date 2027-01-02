import type { Look } from "./sky-paint"
// The moment that the site shows, and its sky. public/js/theme.js works it out, before the page is painted for the first time
export type Sky = Look & {
  at: number // along the day: 0 is noon, -1 sunrise, 1 sunset, and beyond 1.9 it is night
  lit: number; full: number // how much of the moon is lit, and how far it is through its month, in degrees
  heights: [number, number] // of the sun and the moon, in degrees
}
type Daylight = {
  hours: number; days: number // how far the shown moment is from now
  readonly sky: Sky
  at(moment: number, hour: number, dark: boolean): Sky
  clock(hours?: number): number // what the visitor's clock shows then, from 0 to 24
  moment(): number
  dark(): boolean
  show(hours: number, days: number): void // and tells everybody, with the event "daylight"
}
export const daylight = (window as unknown as { daylight: Daylight }).daylight
