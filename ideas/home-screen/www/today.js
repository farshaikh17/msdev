// Timers, the shopping list, the calendar and the week's weather.
import { left, nameOf } from "./model.js";
import { button, choose, el, field, me, page, run, S, sky, time } from "./ui.js";

export async function addTimer(minutes, label) {
  const { hub } = S;
  const t = { id: `${Date.now()}`, label: label || `${minutes} minute timer`, end: hub.now() + minutes * 60000, by: me.id };
  return run(() => hub.save("timers", [...hub.shared.timers, t].sort((a, b) => a.end - b.end)));
}
export const stopTimer = (id) => run(() => S.hub.save("timers", S.hub.shared.timers.filter((t) => t.id !== id)));

function timers() {
  const { hub } = S;
  return el("section", {}, el("h2", {}, "Timers"),
    el("ul", { class: "lines" }, hub.shared.timers.map((t) => el("li", {}, el("b", { class: "count", "data-left": t.end }, left(t.end - hub.now())), el("span", {}, t.label), button("Stop", () => stopTimer(t.id), { "data-key": `stop:${t.id}`, "aria-label": `Stop ${t.label}` })))),
    el("form", { class: "row", onsubmit: async (ev) => {
      ev.preventDefault();
      const n = Number(S.draft.minutes);
      if (n > 0 && n <= 1440 && await addTimer(n, S.draft.timerName.trim())) { S.draft.timerName = ""; S.draw(); }
    } }, field("minutes", "Minutes", { type: "number", min: 1, max: 1440, value: "10", inputmode: "numeric", class: "short" }), field("timerName", "Name", { placeholder: "Rice" }), el("button", { "data-key": "startTimer" }, "Start")),
    el("div", { class: "pick" }, [5, 15, 30].map((n) => button(`${n} minutes`, () => addTimer(n)))));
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
  return el("div", { class: "forecast" }, f.map((x, i) => el("div", {}, el("b", {}, i ? new Date(x.day).toLocaleDateString([], { weekday: "short" }) : "Today"), el("span", { class: "high" }, `${Math.round(x.high)}°`), el("span", {}, [sky(x.sky), x.low != null && `low ${Math.round(x.low)}°`, x.rain >= 20 && `${x.rain}% rain`].filter(Boolean).join(", ")))));
}

export const todayView = () => [page("Today", forecast(), el("div", { class: "columns" }, el("div", {}, timers(), calendar()), list()))];
