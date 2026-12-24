// Alarms, timers, notes, the shopping list, the calendar and the week's weather.
import { alarmRoutine, DAY_NAMES, daysText, left, nameOf, sayStep, turnSteps } from "./model.js";
import { icon } from "./icons.js";
import { button, choose, el, field, me, run, S, sky, time, toggle } from "./ui.js";
import { SKIES } from "./home.js";
import { spanText } from "./words.js";

export async function addTimer(minutes, label) {
  const { hub } = S;
  const t = { id: `${Date.now()}`, label: label || `${spanText(minutes)} timer`, end: hub.now() + minutes * 60000, by: me.id };
  await hub.save("timers", [...hub.shared.timers, t].sort((a, b) => a.end - b.end));
}

/** An alarm rings on every screen. Its light and its speaker are done by Home Assistant, even with the screens off. */
export async function saveAlarm({ id = Date.now().toString(36), lights = "", speaker = "", on = true, ...rest }) {
  const { hub } = S, a = { id, lights, speaker, on, ...rest }, room = hub.home.rooms.find((r) => r.id === lights), s = hub.speaker(speaker);
  const actions = [...(room ? turnSteps(true, room.devices.filter((d) => d.startsWith("light.")), hub.shared.buttons, hub.home.speakers) : []), ...(s?.say ? [sayStep(s, a.label)] : [])];
  if (on && actions.length) await hub.saveRoutine(`hs_alarm_${id}`, alarmRoutine(a, actions));
  else if (lights || speaker) await hub.removeRoutine(`hs_alarm_${id}`).catch(() => {});
  await hub.save("alarms", [...hub.shared.alarms.filter((x) => x.id !== id), a].sort((x, y) => x.time.localeCompare(y.time)));
}
const dropAlarm = async (a) => {
  if (a.lights || a.speaker) await S.hub.removeRoutine(`hs_alarm_${a.id}`).catch(() => {});
  await S.hub.save("alarms", S.hub.shared.alarms.filter((x) => x.id !== a.id));
};

let days = [];
function alarmList() {
  const { hub } = S, lit = hub.home.rooms.filter((r) => r.devices.some((d) => d.startsWith("light."))), says = hub.home.speakers.filter((s) => s.say);
  const add = async (ev) => {
    ev.preventDefault();
    const [h, m] = S.draft.alarmAt.split(":"), d = new Date(hub.now());
    d.setHours(h, m, 0, 0);
    if (d <= hub.now()) d.setDate(d.getDate() + 1);
    if (await run(() => saveAlarm({ time: S.draft.alarmAt, days, date: days.length ? null : d.toLocaleDateString("en-CA"), label: S.draft.alarmName.trim() || "Alarm", lights: S.draft.alarmLights, speaker: S.draft.alarmSpeaker }), "Alarm set")) { days = []; S.draft.alarmName = ""; S.draw(); }
  };
  return el("section", {}, el("h2", {}, "Alarms"),
    el("ul", { class: "lines" }, hub.shared.alarms.map((a) => el("li", {}, el("b", { class: "count" }, a.time), el("span", {}, `${a.label}, ${a.days.length ? daysText(a.days).toLowerCase() : new Date(`${a.date}T12:00`).toLocaleDateString([], { weekday: "long" })}`),
      button("Delete", () => run(() => dropAlarm(a), "Alarm deleted"), { class: "quiet", "data-key": `dropAlarm:${a.id}`, "aria-label": `Delete the ${a.time} alarm` }), toggle(`alarm:${a.id}`, `${a.time} alarm`, a.on, () => run(() => saveAlarm({ ...a, on: !a.on })))))),
    el("form", { onsubmit: add },
      el("div", { class: "row" }, field("alarmAt", "Time", { type: "time", value: "06:30", required: true }), field("alarmName", "Name", { placeholder: "Wake up" })),
      el("div", { class: "pick days", role: "group", "aria-label": "Repeat on" }, Object.keys(DAY_NAMES).map((d) => button(DAY_NAMES[d], () => { days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]; S.draw(); }, { "data-key": `alarmDay:${d}`, "aria-pressed": String(days.includes(d)) }))),
      (lit.length > 0 || says.length > 0) && el("div", { class: "row" }, lit.length > 0 && field("alarmLights", "Turn on lights in", {}, [["", "No room"], ...lit.map((r) => [r.id, r.name])]), says.length > 0 && field("alarmSpeaker", "Also say it on", {}, [["", "No speaker"], ...says.map((s) => [s.device, s.name])])),
      el("div", { class: "pick" }, el("button", { "data-key": "addAlarm" }, days.length ? "Set alarm" : "Set for once"))));
}

function notes() {
  const { hub } = S;
  return el("section", {}, el("h2", {}, "Notes for everyone"),
    el("form", { class: "row", onsubmit: async (ev) => {
      ev.preventDefault();
      const text = S.draft.note.trim();
      if (text && await run(() => hub.save("notes", [{ id: `${Date.now()}`, text, from: me.name, at: hub.now() }, ...hub.shared.notes].slice(0, 20)))) { S.draft.note = ""; S.draw(); }
    } }, field("note", "Leave a note", { placeholder: "Plumber comes at four" }), el("button", { "data-key": "addNote" }, "Leave it")),
    el("ul", { class: "lines" }, hub.shared.notes.map((n) => el("li", {}, el("span", {}, n.text, n.from && el("small", {}, ` ${n.from}`)), button("Done", () => run(() => hub.save("notes", hub.shared.notes.filter((x) => x.id !== n.id))), { class: "quiet", "data-key": `note:${n.id}`, "aria-label": `Remove the note ${n.text}` })))));
}
export const stopTimer = (id) => run(() => S.hub.save("timers", S.hub.shared.timers.filter((t) => t.id !== id)));

function timers() {
  const { hub } = S;
  return el("section", {}, el("h2", {}, "Timers"),
    el("ul", { class: "lines" }, hub.shared.timers.map((t) => el("li", {}, el("b", { class: "count", "data-left": t.end }, left(t.end - hub.now())), el("span", {}, t.label), button("Stop", () => stopTimer(t.id), { "data-key": `stop:${t.id}`, "aria-label": `Stop ${t.label}` })))),
    el("form", { class: "row", onsubmit: async (ev) => {
      ev.preventDefault();
      const n = Number(S.draft.minutes);
      if (n > 0 && n <= 1440 && await run(() => addTimer(n, S.draft.timerName.trim()))) { S.draft.timerName = ""; S.draw(); }
    } }, field("minutes", "Minutes", { type: "number", min: 1, max: 1440, value: "10", inputmode: "numeric", class: "short" }), field("timerName", "Name", { placeholder: "Rice" }), el("button", { "data-key": "startTimer" }, "Start")),
    el("div", { class: "pick" }, [5, 15, 30].map((n) => button(`${n} minutes`, () => run(() => addTimer(n))))));
}

let open = null;
function list() {
  const { hub } = S, ids = hub.home.lists;
  if (!ids.length) return el("section", {}, el("h2", {}, "Shopping list"), el("p", {}, "One list for everyone, on every screen."), button("Start a shopping list", () => run(() => hub.startList("Shopping list"), "List started")));
  if (!ids.includes(open)) open = ids.find((id) => /shop|groc/i.test(id)) || ids[0];
  const items = hub.items.get(open) || [], done = items.filter((i) => i.status === "completed");
  const row = (i) => el("li", {}, el("button", { class: "tick", role: "checkbox", "aria-checked": String(i.status === "completed"), "data-key": `item:${i.uid}`, onclick: () => run(() => hub.tickItem(open, i, i.status !== "completed")) }, el("i"), i.summary));
  return el("section", {}, el("h2", {}, nameOf(hub.states.get(open))),
    ids.length > 1 && choose("List", ids.map((id) => [id, nameOf(hub.states.get(id))]), open, (id) => { open = id; S.draw(); }),
    el("form", { class: "row", onsubmit: async (ev) => {
      ev.preventDefault();
      const text = S.draft.item.trim();
      if (text && await run(() => hub.addItem(open, text))) { S.draft.item = ""; S.draw(); }
    } }, field("item", "Add something", { placeholder: "Milk", enterkeyhint: "done" }), el("button", { "data-key": "addItem" }, "Add")),
    el("ul", { class: "ticks" }, items.filter((i) => i.status !== "completed").map(row), done.map(row)),
    done.length > 0 && button(`Clear ${done.length} done`, () => run(() => hub.clearDone(open)), { class: "quiet", "data-key": "clear" }));
}

function calendar() {
  const { hub } = S, days = new Map(), day = (d) => { const n = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return n <= 0 ? "Today" : n === 1 ? "Tomorrow" : new Date(d).toLocaleDateString([], { weekday: "long", day: "numeric" }); };
  for (const e of hub.events) days.set(day(e.start), [...(days.get(day(e.start)) || []), e]);
  return el("section", {}, el("h2", {}, "This week"),
    !hub.home.calendars.length ? el("p", {}, "Connect Google Calendar in Home Assistant and your week shows here.") : !days.size && el("p", {}, "Nothing planned."),
    [...days].map(([d, l]) => [el("h3", {}, d), el("ul", { class: "lines" }, l.map((e) => el("li", {}, el("b", {}, e.allDay ? "All day" : time(new Date(e.start), true)), el("span", {}, e.name))))]));
}

function forecast() {
  const f = S.hub.forecast;
  if (!f.length) return null;
  return el("div", { class: "forecast" }, f.map((x, i) => el("div", {}, el("b", {}, i ? new Date(x.day).toLocaleDateString([], { weekday: "short" }) : "Today"), icon(SKIES[x.sky] || "cloud"), el("span", { class: "high" }, `${Math.round(x.high)}°`), el("span", {}, [sky(x.sky), x.low != null && `low ${Math.round(x.low)}°`, x.rain >= 20 && `${x.rain}% rain`].filter(Boolean).join(", ")))));
}

export const todayLeaf = () => el("div", { class: "page" }, forecast(), el("div", { class: "columns" }, el("div", {}, timers(), list(), notes()), el("div", {}, calendar(), alarmList())), button("Routines", () => S.go("routines"), { class: "link" }));
