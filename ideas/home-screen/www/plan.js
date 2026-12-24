// The rooms as a floor plan that glows where the lights are on, and arranging it.
import { COLS, domain, glow, isOn, layout, moveRoom, summary } from "./model.js";
import { icon } from "./icons.js";
import { button, el, me, page, run, S, toast } from "./ui.js";

const ent = (id) => S.hub.states.get(id);
export const things = (room) => room.devices.map(ent).filter(Boolean);
export const rooms = () => S.hub.home.rooms.filter((r) => !S.hub.shared.plan?.hidden?.includes(r.id));

function lookOf(room, cell, rows) {
  const lit = glow(things(room));
  return {
    class: `room${lit ? " lit" : ""}`, "data-k": `room-${room.id}`,
    style: {
      "--x": `${(cell.x / COLS) * 100}%`, "--y": `${(cell.y / rows) * 100}%`, "--w": `${(cell.w / COLS) * 100}%`, "--h": `${(cell.h / rows) * 100}%`, "--span": cell.w > 5 ? 2 : 1,
      ...(lit ? { "--lamp": `rgb(${lit.rgb})`, "--strength": `${Math.round(60 + lit.strength * 40)}%` } : {}),
    },
  };
}

function roomBlock(room, cell, rows) {
  const list = things(room), lights = list.filter((e) => domain(e.id) === "light"), lit = lights.some(isOn);
  return el("section", lookOf(room, cell, rows),
    el("button", { type: "button", class: "enter", "data-key": `room:${room.id}`, "aria-label": room.name, onclick: () => S.go(room.id) }),
    el("div", { class: "words" }, el("b", { class: "name" }, room.name), el("span", { class: "sum" }, summary(list))),
    lights.length > 0 && el("button", {
      type: "button", class: "lamp", "data-key": `lamp:${room.id}`, "aria-pressed": String(lit), "aria-label": `${room.name} lights`,
      onclick: () => run(() => S.hub.turn(!lit, lights.map((e) => e.id))),
    }, icon("light")));
}

/** The plan itself. `quiet` is for the resting screen: only the shapes and the light in them. */
export function planBlocks(quiet) {
  const list = rooms(), { cells, rows } = layout(list, S.hub.shared.plan?.cells);
  return el("div", { class: "rooms", "data-k": "rooms", style: { "--rows": rows } }, list.map((r) => (quiet ? el("section", lookOf(r, cells[r.id], rows)) : roomBlock(r, cells[r.id], rows))));
}
export function planLeaf() {
  const { hub } = S;
  if (!rooms().length) return el("div", { class: "empty" }, el("h2", {}, !hub.online ? "Connecting to your home" : hub.home.rooms.length ? "Every room is hidden" : "No rooms yet"), hub.online && button("Open Setup", () => S.go("setup")));
  return el("div", { class: "plan" }, planBlocks(), me.big && el("div", { class: "scenes" }, [["YouTube", "https://www.youtube.com/"], ["Netflix", "https://www.netflix.com/browse"], ["Prime Video", "https://www.primevideo.com/"], ["Hotstar", "https://www.hotstar.com/"]].map(([n, href]) => el("a", { class: "button scene", href, "data-key": n }, icon("play"), n))));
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
    const area = document.querySelector(".arranging").getBoundingClientRect(), from = [ev.clientX, ev.clientY], node = ev.currentTarget.closest(".room"), c = cells[id];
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
      return el("section", { ...look, "data-k": `arr-${r.id}`, class: `${look.class}${r.id === picked ? " picked" : ""}` },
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
