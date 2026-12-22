// The three moments at the front door: going out, coming home and going to bed.
import { domain, nameOf, nextAlarm } from "./model.js";
import { button, choose, el, field, page, run, S } from "./ui.js";
import { brief, clockText, leaving, placed } from "./words.js";
import { saveAlarm } from "./today.js";

const NAMES = { leave: "Leaving", back: "Coming home", night: "Good night" };
let which = "leave";
export const openMoment = (w) => { which = w; S.go("moment"); };

const chosen = (w) => { const id = S.hub.shared.prefs.moments?.[w]; return id && S.hub.states.has(id) ? id : null; };
const runChosen = (id) => id && S.hub.call(domain(id), "turn_on", {}, id);

/** What a moment does when asked for by voice. Returns what to say. */
export async function startMoment(w, scene) {
  const { hub } = S;
  which = w;
  setTimeout(() => S.go("moment"), 0);
  if (w === "back") { await welcome(); return `Welcome home. ${brief(hub, new Date(hub.now()))}`; }
  if (w === "night") { const left = await sleep(scene); return ["Good night", ...left].join(". "); }
  // Leaving asks first: someone else may still be at home.
  const l = leaving(hub, new Date(hub.now()));
  return [l.on.length ? `${l.on.length} thing${l.on.length === 1 ? " is" : "s are"} still on` : "Everything is off", ...l.open, l.rain].filter(Boolean).join(". ");
}

async function welcome() {
  const { hub } = S, dark = hub.states.get("sun.sun")?.state !== "above_horizon", id = chosen("back");
  if (id) return runChosen(id);
  // Without a chosen scene, light the way in when it's dark.
  const hall = hub.home.rooms.find((r) => /entrance|hall|lobby|foyer|door/i.test(r.name)), lights = (hall?.devices || []).filter((x) => domain(x) === "light");
  if (dark && lights.length) await hub.turn(true, lights);
}
async function sleep(scene) {
  const { hub } = S, id = chosen("night") || scene;
  if (id) await runChosen(id);
  else {
    // Fans and AC stay on: they're for sleeping.
    const lit = [...new Set(hub.home.rooms.flatMap((r) => r.devices))].filter((x) => domain(x) === "light" && hub.states.get(x)?.state === "on");
    if (lit.length) await hub.turn(false, lit);
  }
  return leaving(hub).open;
}

export function momentView() {
  const { hub } = S, now = new Date(hub.now()), l = leaving(hub, now), scenes = hub.home.scenes;
  const thing = (e) => el("li", {}, el("span", {}, placed(hub, e)), button("Turn off", () => run(() => hub.turn(false, [e.id])), { "data-key": `off:${e.id}`, "aria-label": `Turn off ${nameOf(e)}` }));
  const notes = hub.shared.notes.slice(0, 3), next = nextAlarm(hub.shared.alarms, now);
  const heads = [...l.open.map((t) => el("p", { class: "warn" }, t)), l.rain && which === "leave" && el("p", { class: "warn" }, `${l.rain}. Take an umbrella.`), l.next && which === "leave" && el("p", {}, `${clockText(new Date(l.next.start))}: ${l.next.name}`), ...(which === "night" ? [] : notes.map((n) => el("p", {}, `Note${n.from ? ` from ${n.from}` : ""}: ${n.text}`)))];
  const lock = l.locks.length > 0 && button(l.locks.length === 1 ? `Lock ${nameOf(l.locks[0])}` : "Lock the doors", () => run(() => hub.call("lock", "lock", {}, l.locks.map((e) => e.id)), "Locked"), { "data-key": "lockAll" });
  const pickScene = scenes.length > 0 && field(`scene:${which}`, "Scene for this moment", { value: chosen(which) || "", onchange: (ev) => run(() => hub.save("prefs", { ...hub.shared.prefs, moments: { ...hub.shared.prefs.moments, [which]: ev.target.value } }), "Saved") }, [["", "None"], ...scenes.map((id) => [id, nameOf(hub.states.get(id))])]);
  const body = {
    leave: () => [
      el("div", { class: "pick" }, l.on.length > 0 && button("Turn it all off", () => run(async () => { await runChosen(chosen("leave")); await hub.turn(false, l.on.map((e) => e.id)); }, "All off. Have a good time."), { class: "go", "data-key": "leaveAll" }), lock),
      l.vacuums.length > 0 && el("div", { class: "pick" }, l.vacuums.map((e) => button(`Clean while we're out`, () => run(() => hub.call("vacuum", "start", {}, e.id), `${nameOf(e)} has started`), { "data-key": `clean:${e.id}`, "aria-label": `${nameOf(e)}: clean while we're out` }))),
      l.on.length ? el("ul", { class: "lines wide" }, l.on.map(thing)) : el("p", {}, "Lights, fans and AC are all off."),
      l.plugs.length > 0 && [el("h3", {}, "Plugs still on"), el("ul", { class: "lines wide" }, l.plugs.map(thing))]],
    back: () => [el("p", { class: "reply" }, brief(hub, now)), el("div", { class: "pick" }, button("Welcome home", () => run(welcome, "Welcome home"), { class: "go", "data-key": "welcomeHome" }))],
    night: () => [
      el("p", {}, next ? `Next alarm: ${clockText(next.at)}, ${next.at.toLocaleDateString([], { weekday: "long" })}` : "No alarm is set."),
      el("form", { class: "row", onsubmit: async (ev) => { ev.preventDefault(); const [h, m] = S.draft.wakeAt.split(":"), d = new Date(now); d.setHours(h, m, 0, 0); if (d <= now) d.setDate(d.getDate() + 1); await run(() => saveAlarm({ time: S.draft.wakeAt, days: [], date: d.toLocaleDateString("en-CA"), label: "Time to wake up" }), "Alarm set"); } }, field("wakeAt", "Wake me at", { type: "time", value: "06:30", required: true }), el("button", { "data-key": "setWake" }, "Set alarm")),
      el("div", { class: "pick" }, button("Good night", () => run(sleep, "Good night"), { class: "go", "data-key": "sleep" }), lock), el("p", { class: "note" }, "Turns off the lights. Fans and AC stay as they are, unless you choose a scene.")],
  }[which]();
  return [page(NAMES[which], choose("Moment", Object.entries(NAMES), which, (v) => { which = v; S.draw(); }), which !== "back" && el("div", { class: "heads" }, heads), body, pickScene)];
}
