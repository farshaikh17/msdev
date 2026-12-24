// The always-on clock. Swipe sideways for another face, touch to open the home.
// Black everywhere, so an OLED screen is mostly switched off, and nudged every minute so nothing burns in.
import { alerts, glow, left, nextAlarm } from "./model.js";
import { icon } from "./icons.js";
import { date, el, me, S, sky, time } from "./ui.js";
import { planBlocks, rooms, things } from "./plan.js";
import { eventTime, playing, SKIES, soonest } from "./home.js";

/** The colours of the lamps that are on, brightest first. The clock is lit by them. */
export function lampColours() {
  const lit = rooms().map((r) => glow(things(r))).filter(Boolean).sort((a, b) => b.strength - a.strength);
  return lit.length ? [lit[0].rgb, (lit[1] || lit[0]).rgb] : null;
}

const hour = () => time().split(/[:.]/)[0], minute = () => time().split(/[:.]/)[1] || "";
export const NOW = { time, date, hour, minute };
const says = (what, cls = "") => el("span", { "data-now": what, class: cls }, NOW[what]());
export const bigTime = () => el("time", { class: "big-time" }, says("hour"), el("i", {}, ":"), says("minute"));

/** One line under the clock: only what's worth knowing from across the room. */
function line() {
  const { hub } = S, warn = alerts(hub.states).find((a) => !/battery/.test(a.text)), t = hub.shared.timers.find((x) => !x.text), w = hub.home.weather && hub.states.get(hub.home.weather), next = soonest(), song = playing(), wake = nextAlarm(hub.shared.alarms, new Date(hub.now()));
  const bit = (name, text, cls) => el("span", { class: cls || "" }, icon(name), text);
  return el("div", { class: "facts" }, warn ? bit("warn", warn.text, "warn") : says("date"),
    t && el("span", { class: "warn" }, icon("timer"), el("b", { "data-left": t.end }, left(t.end - hub.now()))),
    w?.attr.temperature != null && bit(SKIES[w.state] || "cloud", `${Math.round(w.attr.temperature)}°`),
    !t && (song ? bit("speaker", song.attr.media_title) : next ? bit("today", `${eventTime(next)} ${next.name}`) : wake && wake.at - hub.now() < 14 * 36e5 && bit("bell", time(wake.at))),
    !hub.online && el("span", { class: "warn" }, "Reconnecting"));
}

function dial() {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), now = new Date(S.hub.now()), put = (tag, at) => { const n = document.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); s.append(n); };
  s.setAttribute("viewBox", "-100 -100 200 200"); s.setAttribute("class", "dial"); s.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 60; i++) put("line", { x1: 0, x2: 0, y1: -97, y2: i % 5 ? -92 : -84, class: i % 5 ? "minor" : "major", transform: `rotate(${i * 6})` });
  const m = now.getMinutes(), h = (now.getHours() % 12) + m / 60;
  put("line", { x1: 0, x2: 0, y1: 0, y2: -50, class: "hour", transform: `rotate(${h * 30})` });
  put("line", { x1: 0, x2: 0, y1: 0, y2: -78, class: "minute", transform: `rotate(${m * 6})` });
  put("circle", { r: 5, class: "pin-dot" });
  return s;
}

const FACES = {
  glow: ["Clock", () => el("div", { class: "shift" }, bigTime(), line())],
  day: ["Day", () => {
    const { hub } = S, w = hub.home.weather && hub.states.get(hub.home.weather), d = hub.forecast[0], events = hub.events.filter((e) => new Date(e.start) - Date.now() < 36 * 36e5).slice(0, 3), now = new Date(hub.now());
    return el("div", { class: "shift two" }, dial(), el("div", {},
      el("p", { class: "today" }, el("small", {}, now.toLocaleDateString([], { weekday: "long" })), el("strong", {}, `${now.getDate()} ${now.toLocaleDateString([], { month: "long" })}`)),
      w?.attr.temperature != null && el("p", { class: "fact" }, icon(SKIES[w.state] || "cloud"), `${Math.round(w.attr.temperature)}°, ${sky(w.state).toLowerCase()}${d ? `, up to ${Math.round(d.high)}°` : ""}`),
      events.map((e) => el("p", { class: "fact" }, icon("today"), `${e.allDay ? "All day" : eventTime(e)} ${e.name}`)),
      hub.shared.notes[0] && el("p", { class: "fact" }, icon("note"), hub.shared.notes[0].text)));
  }],
  home: ["Home", () => { const lit = rooms().filter((r) => glow(things(r))).map((r) => r.name); return el("div", { class: "shift atlas" }, planBlocks(true), el("div", { class: "facts" }, says("time", "small-time"), el("span", {}, lit.length ? `Lights on in ${lit.join(", ").toLowerCase()}` : "All dark"))); }],
  photo: ["Photos", () => el("div", { class: "frame" }, shown && el("img", { src: shown, alt: "" }), el("div", { class: "shift" }, bigTime(), says("date")))],
};
let pictures = null, shown = null;
export const facesNow = () => ["glow", "day", "home", ...(shown || pictures?.length ? ["photo"] : [])];
/** The next picture from the photos folder, if there is one. */
export async function nextPicture() {
  if (!pictures?.length) pictures = (await S.hub.photos().catch(() => [])).sort(() => Math.random() - 0.5);
  const next = await pictures.pop()?.().catch(() => null);
  if (next) { shown = next; if (S.resting) S.draw(); }
}

export function restView() {
  const list = facesNow(), at = Math.max(0, list.indexOf(me.face));
  return [el("div", { class: "faces", "data-k": "faces", "data-at": at }, list.map((f) => el("section", { class: `face face-${f}`, "data-k": `face:${f}`, "aria-label": FACES[f][0] }, FACES[f][1]()))),
    el("div", { class: "spots", "data-k": "spots", "aria-hidden": "true" }, list.map((_, i) => el("i", { class: i === at ? "on" : "" })))];
}
