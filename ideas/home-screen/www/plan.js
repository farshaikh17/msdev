// The first page: the floor plan, the clock beside it, and arranging the rooms.
import { alerts, COLS, domain, glow, isOn, layout, left, moveRoom, nameOf, summary } from "./model.js";
import { button, date, el, field, me, page, run, S, sky, small, time, toast } from "./ui.js";
import { openMoment } from "./moments.js";
import { people } from "./words.js";

const ent = (id) => S.hub.states.get(id);
export const things = (room) => room.devices.map(ent).filter(Boolean);
export const rooms = () => S.hub.home.rooms.filter((r) => !S.hub.shared.plan?.hidden?.includes(r.id));

export function weatherText() {
  const w = S.hub.home.weather && ent(S.hub.home.weather);
  return !w || w.attr.temperature == null ? null : `${Math.round(w.attr.temperature)}° ${sky(w.state).toLowerCase()}`;
}
export const clock = () => el("div", { class: "clock" }, el("time", { "data-now": "time" }, time()), el("p", { "data-now": "date" }, date()), weatherText() && el("p", {}, weatherText()));
export const playing = () => [...S.hub.states.values()].find((e) => domain(e.id) === "media_player" && e.state === "playing" && e.attr.media_title);

function lookOf(room, cell, rows) {
  const lit = glow(things(room));
  return {
    class: `room${lit ? " lit" : ""}`,
    style: {
      "--x": `${(cell.x / COLS) * 100}%`, "--y": `${(cell.y / rows) * 100}%`, "--w": `${(cell.w / COLS) * 100}%`, "--h": `${(cell.h / rows) * 100}%`, "--span": cell.w > 5 ? 2 : 1,
      ...(lit ? { "--lamp": `rgb(${lit.rgb})`, "--strength": `${Math.round(72 + lit.strength * 28)}%` } : {}),
    },
  };
}

function roomBlock(room, cell, rows) {
  const list = things(room), lights = list.filter((e) => domain(e.id) === "light"), lit = lights.some(isOn);
  return el("section", lookOf(room, cell, rows),
    button("", () => S.go(room.id), { class: "enter", "data-key": `room:${room.id}` }),
    el("div", { class: "words" }, el("b", { class: "name" }, room.name), el("span", { class: "sum" }, summary(list))),
    lights.length > 0 && el("button", {
      class: "lamp", "data-key": `lamp:${room.id}`, "aria-pressed": String(lit), "aria-label": `${room.name} lights`,
      onclick: () => run(() => S.hub.turn(!lit, lights.map((e) => e.id))),
    }, el("i")));
}

export const status = () => (S.hub.sample ? "Sample home. Nothing here is real." : !S.hub.online ? "Connection lost. Trying again." : null);

/** Timers, music, warnings and what's next: only what matters now. */
export function glance() {
  const { hub } = S, warn = alerts(hub.states), song = playing(), next = hub.events.find((e) => !e.allDay && new Date(e.start) - Date.now() < 12 * 36e5);
  return el("div", { class: "glance" },
    warn.slice(0, 2).map((a) => el("p", { class: a.urgent ? "urgent" : "warn" }, a.text)),
    hub.shared.timers.slice(0, 2).map((t) => el("p", {}, el("b", { "data-left": t.end }, left(t.end - hub.now())), ` ${t.label}`)),
    song && (S.resting ? el("p", {}, `Playing ${song.attr.media_title}`) : el("div", { class: "song" }, el("p", {}, song.attr.media_title), button("Pause", () => run(() => hub.call("media_player", "media_pause", {}, song.id)), { "data-key": "pause" }), button("Next", () => run(() => hub.call("media_player", "media_next_track", {}, song.id)), { "data-key": "next" }))),
    next && el("p", {}, `${new Date(next.start) < new Date() ? "Now" : time(new Date(next.start), true)} ${next.name}`),
    hub.shared.notes[0] && el("p", {}, hub.shared.notes[0].text),
    people(hub).some((p) => p.home) && el("p", {}, `Home: ${people(hub).filter((p) => p.home).map((p) => p.name).join(", ")}`),
    status() && el("p", { class: "note" }, status()));
}

function allOff() {
  // Plugs are left alone: one of them may be the fridge or the Wi-Fi router.
  const on = [...new Set(S.hub.home.rooms.flatMap((r) => r.devices))].filter((id) => ["light", "fan", "climate"].includes(domain(id)) && isOn(ent(id)));
  if (!on.length) return toast("Everything is already off");
  run(() => S.hub.turn(false, on)).then((ok) => ok && toast(`Turned off ${on.length} thing${on.length === 1 ? "" : "s"}`, () => run(() => S.hub.turn(true, on))));
}

export const runScene = (id) => run(() => S.hub.call(domain(id), "turn_on", {}, id), `${nameOf(ent(id))} is on`);

export function planView() {
  const { hub } = S, list = rooms(), { cells, rows } = layout(list, hub.shared.plan?.cells);
  const watch = me.big && el("div", { class: "scenes" }, [["YouTube", "https://www.youtube.com/"], ["Netflix", "https://www.netflix.com/browse"], ["Prime Video", "https://www.primevideo.com/"], ["Hotstar", "https://www.hotstar.com/"]].map(([n, href]) => el("a", { class: "button", href, "data-key": n }, n)));
  return [
    el("aside", {}, clock(), glance(),
      el("nav", {}, button("Talk", () => S.talk(), { class: "go talk", "data-key": "go:talk" }), button("Today", () => S.go("today"), { "data-key": "go:today" }), button("House", () => S.go("house"), { "data-key": "go:house" }), button("Leaving", () => openMoment("leave"), { "data-key": "go:moment" }), button("Setup", () => S.go("setup"), { "data-key": "go:setup" }))),
    // A small window on a laptop starts with somewhere to type.
    small && el("form", { class: "ask", onsubmit: (ev) => { ev.preventDefault(); const text = S.draft.words.trim(); if (text) { S.draft.words = ""; S.ask(text); } } }, field("words", "Ask for anything", { placeholder: "Turn off the lights", enterkeyhint: "send" }), el("button", { class: "go", "data-key": "send" }, "Ask")),
    el("div", { class: "main" },
      list.length
        ? el("div", { class: "rooms", style: { "--rows": rows } }, list.map((r) => roomBlock(r, cells[r.id], rows)))
        : hub.online && hub.home.rooms.length === 0 ? el("div", { class: "empty" }, el("h2", {}, "Let's add your first room"),
            el("p", {}, "Things you've already connected to Home Assistant appear here by themselves. Things only Alexa or Google can control are added in Setup."), button("Open Setup", () => S.go("setup")))
        : el("div", { class: "empty" }, el("h2", {}, hub.online ? "Every room is hidden" : "Connecting to your home")),
      watch,
      hub.home.rooms.length > 0 && el("div", { class: "scenes" }, button("Good night", () => openMoment("night"), { "data-key": "good-night" }), hub.home.scenes.filter((id) => !/^good ?night$/i.test(nameOf(ent(id)))).map((id) => button(nameOf(ent(id)), () => runScene(id), { "data-key": id })), button("All off", allOff, { class: "quiet" }))),
  ];
}

// ---------- arranging ----------

let picked = null;
export function arrangeView() {
  const { hub } = S, plan = hub.shared.plan || {}, list = rooms(), { cells, rows } = layout(list, plan.cells);
  const save = (change) => run(() => hub.save("plan", { ...plan, cells, ...change }));
  const shift = (dx, dy, dw, dh) => { const c = cells[picked], next = moveRoom(cells, picked, { x: c.x + dx, y: c.y + dy, w: c.w + dw, h: c.h + dh }); if (next === cells) toast("There's no space that way. Make a neighbour smaller first."); else save({ cells: next }); };
  if (!cells[picked]) picked = null;
  const room = list.find((r) => r.id === picked), hidden = hub.home.rooms.filter((r) => plan.hidden?.includes(r.id));

  const drag = (id, resize) => (ev) => {
    ev.preventDefault();
    picked = id;
    const area = app.querySelector(".rooms").getBoundingClientRect(), from = [ev.clientX, ev.clientY], node = ev.currentTarget.closest(".room"), c = cells[id];
    const by = (e) => [Math.round(((e.clientX - from[0]) / area.width) * COLS), Math.round(((e.clientY - from[1]) / area.height) * rows)];
    node.classList.add("held");
    const move = (e) => {
      const [dx, dy] = resize ? by(e) : [e.clientX - from[0], e.clientY - from[1]];
      if (resize) { node.style.setProperty("--w", `${(Math.max(2, c.w + dx) / COLS) * 100}%`); node.style.setProperty("--h", `${(Math.max(2, c.h + dy) / rows) * 100}%`); } else node.style.translate = `${dx}px ${dy}px`;
    };
    const drop = (e) => {
      removeEventListener("pointermove", move);
      const [dx, dy] = by(e);
      const next = e.type === "pointercancel" || (!dx && !dy) ? cells : moveRoom(cells, id, resize ? { x: c.x, y: c.y, w: Math.max(2, c.w + dx), h: Math.max(2, c.h + dy) } : { x: c.x + dx, y: c.y + dy });
      if (next === cells) S.draw(); else save({ cells: next });
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", drop, { once: true });
    addEventListener("pointercancel", drop, { once: true });
  };

  return [page("Arrange rooms",
    el("p", { class: "note" }, room ? `${room.name} is picked.` : "Drag a room to move it. Drag its corner to change its size."),
    el("div", { class: "rooms arranging", style: { "--rows": rows } }, list.map((r) => {
      const look = lookOf(r, cells[r.id], rows);
      return el("section", { ...look, class: `${look.class}${r.id === picked ? " picked" : ""}` },
        el("button", { class: "enter", "aria-label": `Pick ${r.name}`, "data-key": `pick:${r.id}`, onpointerdown: drag(r.id), onclick: () => { picked = r.id; S.draw(); } }),
        el("div", { class: "words" }, el("b", { class: "name" }, r.name)),
        el("span", { class: "corner", onpointerdown: drag(r.id, true) }));
    })),
    room && el("div", { class: "pick" },
      [["Left", -1, 0, 0, 0], ["Right", 1, 0, 0, 0], ["Up", 0, -1, 0, 0], ["Down", 0, 1, 0, 0], ["Wider", 0, 0, 1, 0], ["Narrower", 0, 0, -1, 0], ["Taller", 0, 0, 0, 1], ["Shorter", 0, 0, 0, -1]].map(([t, ...d]) => button(t, () => shift(...d))),
      button("Hide this room", () => save({ hidden: [...(plan.hidden || []), room.id] }))),
    el("div", { class: "pick" }, hidden.map((r) => button(`Show ${r.name}`, () => save({ hidden: plan.hidden.filter((x) => x !== r.id) }))),
      plan.cells && button("Start over", () => run(() => hub.save("plan", null)), { class: "quiet" })))];
}
