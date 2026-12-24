// One thing: what it is, what it could do by itself, what it costs and what it did. And the page with every idea.
import { daysText, domain, nameOf } from "./model.js";
import { habitRoutine, habits, ideas, worthAdding } from "./ideas.js";
import { button, el, field, page, run, S, time, toggle } from "./ui.js";
import { clockText } from "./words.js";
import { deviceRow } from "./room.js";
import { favourites } from "./home.js";

let about = null;
export const openThing = (id) => { about = id; did = null; S.go("thing"); };

const isMade = (id) => [...S.hub.states.values()].find((e) => domain(e.id) === "automation" && e.attr.id === id);
export const money = (kwh) => { const { price } = S.hub.shared.prefs; if (!price) return ""; try { return new Intl.NumberFormat([], { style: "currency", currency: S.hub.info.currency || "INR", maximumFractionDigits: 0 }).format(kwh * price); } catch { return ""; } };
export const units = (kwh) => `${kwh < 10 ? kwh.toFixed(1) : Math.round(kwh)} units${price(kwh)}`;
const price = (kwh) => { const m = money(kwh); return m ? `, about ${m}` : ""; };

const NEEDS = { people: ["Needs your phones, to know who's home", () => S.go("connect"), "Connect phones"], update: ["Run the phone's install line again first", null] };
/** One idea with its switch. Changing a time while it's on saves it straight away. */
function ideaRow(i) {
  const { hub } = S, made = isMade(i.id), on = made?.state === "on", needs = !made && i.needs && NEEDS[i.needs], key = (f) => `${i.id}:${f.key}`;
  const values = () => Object.fromEntries(i.fields.map((f) => [f.key, S.draft[key(f)] || f.value]));
  const save = (said) => run(async () => {
    const v = values();
    await hub.saveRoutine(i.id, i.make(v));
    await hub.save("prefs", { ...hub.shared.prefs, ideas: { ...hub.shared.prefs.ideas, [i.id]: v } });
  }, said);
  const was = hub.shared.prefs.ideas?.[i.id] || {};
  return el("li", { class: on ? "on" : "" }, el("div", { class: "what" }, el("b", {}, i.title), el("span", {}, i.does), needs && el("span", { class: "needs" }, needs[0])),
    needs ? needs[1] && button(needs[2], needs[1], { "data-key": `${i.id}:needs`, class: "quiet" })
      : toggle(i.id, `${i.about ? `${nameOf(hub.states.get(i.about))}: ` : ""}${i.title}`, on, () => (on ? run(() => hub.removeRoutine(i.id), "Off") : save("On. It works with every screen off, too."))),
    !needs && i.fields.length > 0 && el("div", { class: "row" }, i.fields.map((f) => field(key(f), f.label, { value: was[f.key] || f.value, ...(f.options ? {} : { type: f.type, min: 1, max: 1440, required: true, class: f.type === "number" ? "short" : "clock-in" }), onchange: (ev) => { S.draft[key(f)] = ev.target.value; if (on && ev.target.value) save("Saved"); } }, f.options))));
}
const ideaList = (l) => el("ul", { class: "devices one ideas" }, l.map(ideaRow));

// ---------- one thing ----------

let did = null;
function lately(id) {
  if (!did) { did = []; did.asked = true; S.hub.activity(48).then((l) => { did = l.filter((e) => e.id === id).slice(0, 8); did.ready = true; S.soon(); }, () => {}); }
  return did.length > 0 && el("section", {}, el("h2", {}, "Lately"), el("ul", { class: "lines" }, did.map((e) => el("li", {}, el("b", {}, `${e.at.toLocaleDateString([], { weekday: "short" })} ${time(e.at, true)}`), el("span", {}, e.what.replace(/_/g, " "))))));
}

export function thingView() {
  const { hub } = S, e = hub.states.get(about), room = hub.home.rooms.find((r) => r.devices.includes(about)), d = domain(about || "");
  if (!e) return [page("Not found", el("p", {}, "It isn't in your home any more."))];
  const { prefs } = hub.shared, keep = prefs.keep || [], stays = keep.includes(e.id), energy = hub.home.sibling(e.id, "energy"), used = hub.used.get(energy), battery = hub.states.get(hub.home.sibling(e.id, "battery"));
  const rename = async (ev) => { ev.preventDefault(); const name = S.draft[`name:${about}`].trim(); if (name && name !== nameOf(e)) await run(() => hub.rename(e.id, name), "Renamed"); };
  const setKeep = () => run(async () => { await hub.save("prefs", { ...prefs, keep: stays ? keep.filter((x) => x !== e.id) : [...keep, e.id] }); await hub.shareWithVoices(e.id, stays); }, stays ? "It can be turned off again" : "It stays on");
  const favs = prefs.favs?.length ? prefs.favs : favourites().map(([x]) => x.id), first = favs.includes(e.id);
  const setFirst = () => run(() => hub.save("prefs", { ...prefs, favs: first ? favs.filter((x) => x !== e.id) : [...favs, e.id] }), first ? "Taken off the first page" : "On the first page");
  const lamp = async () => { const id = await run(() => hub.makeLamp(e.id), "It's a light now, everywhere"); if (id && id !== true) openThing(id); };
  return [page(nameOf(e),
    el("ul", { class: "devices one" }, deviceRow(e, room || { id: "_none" }, true)),
    battery && d !== "vacuum" && el("p", {}, `Battery ${Math.round(battery.state)}%`),
    used && el("p", { class: "feel" }, `Today ${units(used.today)}. This month ${units(used.month)}.`),
    el("div", { class: "columns" },
      el("section", {}, el("h2", {}, "By itself"), ideaList(ideas(hub).filter((i) => i.about === e.id))),
      el("div", {},
        d === "switch" && !e.attr.spoken && el("section", {}, el("h2", {}, "What's plugged in"), el("ul", { class: "devices one" },
          el("li", {}, el("div", { class: "what" }, el("b", {}, "It must stay on"), el("span", {}, "For a fridge or the Wi-Fi router. Nothing here or by voice turns it off.")), toggle("keep", "It must stay on", stays, setKeep)),
          !stays && el("li", {}, el("div", { class: "what" }, el("b", {}, "It's a lamp"), el("span", {}, "Then it's one of your lights: \"turn off the lights\" includes it.")), button("Make it a light", lamp, { "data-key": "lamp" })))),
        el("section", {}, el("ul", { class: "devices one" }, el("li", {}, el("div", { class: "what" }, el("b", {}, "On the first page"), el("span", {}, "One touch away when you open the home")), toggle("fav", "On the first page", first, setFirst)))),
        !e.attr.spoken && el("section", {}, el("h2", {}, "Name and room"),
          el("form", { class: "row", onsubmit: rename }, field(`name:${about}`, "Name", { value: nameOf(e), required: true }), el("button", { "data-key": "rename" }, "Rename")),
          field(`room:${about}`, "Room", { value: room?.id === "_none" ? "" : room?.id, onchange: (ev) => ev.target.value && run(() => hub.putInRoom(e.id, ev.target.value), "Moved") }, [["", "Not in a room"], ...hub.home.allRooms.map((r) => [r.id, r.name])])),
        lately(about))))];
}

// ---------- every idea ----------

let noticed = null;
/** Look for habits when the page opens, at most once an hour. */
function look() {
  if (noticed && Date.now() - noticed.at < 36e5) return;
  noticed = { at: Date.now(), events: noticed?.events || [] };
  S.hub.switched().then((events) => { noticed.events = events; S.soon(); }, () => {});
}
let shown = null;
export function ideasView() {
  look();
  const { hub } = S, { prefs } = hub.shared, all = ideas(hub), on = all.filter((i) => isMade(i.id)?.state === "on").length, things = [...new Set(all.map((i) => i.about))].filter((id) => id == null || hub.states.has(id)), next = worthAdding(hub);
  const usual = habits(noticed.events.filter((e) => hub.states.has(e.id) && !(prefs.keep || []).includes(e.id)), [...(prefs.noHabit || [])]).filter((h) => !isMade(h.key));
  const words = (h) => `You usually turn ${h.on ? "on" : "off"} ${nameOf(hub.states.get(h.id))} around ${clockText(new Date(2026, 0, 1, ...h.time.split(":")))}${h.days.length === 7 ? "" : `, ${daysText(h.days).toLowerCase()}`}`;
  return [page("Ideas",
    el("p", { class: "intro" }, on ? `${on} on. They run in your home's server, even with every screen off.` : "Things your home can do by itself. Turn on what you like."),
    usual.length > 0 && el("section", {}, el("h2", {}, "I've noticed"), el("ul", { class: "devices one" }, usual.map((h) => el("li", {}, el("div", { class: "what" }, el("b", {}, words(h)), el("span", {}, `On ${h.seen} of the last ten days. Shall I do it for you?`)),
      button("Yes, do it", () => run(() => hub.saveRoutine(h.key, habitRoutine(h, hub)), "I'll do it from now on"), { class: "go", "data-key": `yes:${h.key}` }), button("No", () => run(() => hub.save("prefs", { ...prefs, noHabit: [...(prefs.noHabit || []), h.key] })), { class: "quiet", "data-key": `no:${h.key}` }))))),
    el("section", { class: "joins" }, el("ul", {}, things.map((id) => {
      const mine = all.filter((i) => i.about === id), n = mine.filter((i) => isMade(i.id)?.state === "on").length, key = id || "home", room = hub.home.rooms.find((r) => r.id !== "_none" && (r.devices.includes(id) || r.senses.includes(id)));
      return el("li", { class: n ? "on" : "" }, el("button", { type: "button", "aria-expanded": String(shown === key), "data-key": `ideas:${key}`, onclick: () => { shown = shown === key ? null : key; S.draw(); } }, el("i"), el("span", { class: "what" }, el("b", {}, id ? nameOf(hub.states.get(id)) : "The whole home"), room && el("span", {}, room.name)), el("em", {}, n ? `${n} on` : `${mine.length} idea${mine.length === 1 ? "" : "s"}`)),
        shown === key && ideaList(mine));
    }))),
    next.length > 0 && el("section", {}, el("h2", {}, "Worth adding one day"), el("p", {}, "Nothing here is needed. When you add one, its ideas appear on this page by themselves."), el("ul", { class: "lines wide" }, next.map((x) => el("li", {}, el("span", {}, el("b", {}, x.name), el("br"), x.gives))))),
    el("div", { class: "pick" }, button("Make your own routine", () => S.go("routines"))))];
}
