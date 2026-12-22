// Things that happen by themselves, and saved scenes. Both live in Home Assistant, so they work with every screen off.
import { commandStep, DAY_NAMES, domain, nameOf, routine, sayStep, snapshot, turnSteps } from "./model.js";
import { button, choose, el, field, page, run, S, toggle } from "./ui.js";
import { runScene } from "./plan.js";
import { knowsWho } from "./ideas.js";

const ALL = Object.keys(DAY_NAMES);
let when = "time", days = [...ALL];
const newId = () => `hs_${Date.now().toString(36)}`;
const idsOf = (rooms, kinds) => [...new Set(rooms.flatMap((r) => r.devices))].filter((id) => kinds.includes(domain(id)));

function whatOptions() {
  const { hub } = S, { rooms, scenes, speakers } = hub.home, out = [];
  const add = (key, text, actions, needsWords) => out.push({ key, text, actions, needsWords });
  const turn = (on, ids) => () => turnSteps(on, ids, hub.shared.buttons, speakers);
  add("alloff", "Turn off all lights, fans and AC", turn(false, idsOf(rooms, ["light", "fan", "climate"])));
  for (const id of scenes) add(id, nameOf(hub.states.get(id)), () => [{ action: `${domain(id)}.turn_on`, target: { entity_id: id } }]);
  for (const r of rooms) {
    const lights = idsOf([r], ["light"]);
    for (const id of idsOf([r], ["vacuum"])) { const n = nameOf(hub.states.get(id)); add(`clean:${id}`, `${n}: clean`, () => [{ action: "vacuum.start", target: { entity_id: id } }]); add(`dock:${id}`, `${n}: go home`, () => [{ action: "vacuum.return_to_base", target: { entity_id: id } }]); }
    if (lights.length) { add(`on:${r.id}`, `${r.name} lights on`, turn(true, lights)); add(`off:${r.id}`, `${r.name} lights off`, turn(false, lights)); }
    for (const id of idsOf([r], ["fan", "climate", "switch"])) for (const on of [true, false]) add(`${on}:${id}`, `${r.name} ${nameOf(hub.states.get(id))} ${on ? "on" : "off"}`, turn(on, [id]));
  }
  for (const s of speakers) {
    if (s.say) add(`say:${s.device}`, `${s.name} says`, (w) => [sayStep(s, w)], true);
    add(`ask:${s.device}`, `Ask ${s.name} to`, (w) => [commandStep(s, w)], true);
  }
  return out;
}

export function routinesView() {
  const { hub } = S, options = whatOptions();
  if (!options.some((o) => o.key === S.draft.what)) S.draft.what = options[0].key;
  const what = options.find((o) => o.key === S.draft.what);

  const save = async (ev) => {
    ev.preventDefault();
    const words = what.needsWords ? (S.draft.routineWords || "").trim() : "";
    if (!days.length || (what.needsWords && !words)) return run(() => { throw new Error(days.length ? "write what the speaker should hear or say" : "pick at least one day"); });
    const actions = what.actions(words);
    if (!actions.length) return run(() => { throw new Error("there's nothing to switch yet"); });
    if (await run(() => hub.saveRoutine(newId(), routine({ when, time: S.draft.at, days, what: words ? `${what.text} "${words}"` : what.text, actions })), "Routine saved")) { S.draft.routineWords = ""; S.draw(); }
  };
  const saveScene = async (ev) => {
    ev.preventDefault();
    const name = S.draft.sceneName.trim(), list = idsOf(hub.home.rooms, ["light", "fan", "climate", "cover"]).map((id) => hub.states.get(id));
    if (name && await run(() => hub.saveScene(newId(), { alias: name, sequence: snapshot(list, hub.shared.buttons, hub.home.speakers) }), `${name} saved`)) { S.draft.sceneName = ""; S.draw(); }
  };
  const mine = hub.home.scenes.filter((id) => id.startsWith("script."));

  return [page("Routines",
    button("Ideas for your home", () => S.go("ideas"), { "data-key": "ideas" }),
    el("ul", { class: "lines wide" }, hub.home.routines.map((id) => { const e = hub.states.get(id), on = e.state === "on"; return el("li", {}, el("span", {}, nameOf(e)), button("Delete", () => run(() => hub.removeRoutine(e.attr.id), "Routine deleted"), { class: "quiet", "data-key": `del:${id}`, "aria-label": `Delete ${nameOf(e)}` }), toggle(`${id}:on`, nameOf(e), on, () => run(() => hub.call("automation", on ? "turn_off" : "turn_on", {}, id)))); })),
    el("div", { class: "columns" },
      el("section", {}, el("h2", {}, "New routine"), el("form", { onsubmit: save },
        choose("When", [["time", "At a time"], ["sunset", "At sunset"], ["sunrise", "At sunrise"], ...(knowsWho(hub) ? [["leave", "When everyone leaves"], ["arrive", "When someone comes home"]] : [])], when, (v) => { when = v; S.draw(); }),
        when === "time" && field("at", "Time", { type: "time", value: "22:00", required: true }),
        el("div", { class: "pick days", role: "group", "aria-label": "Days" }, ALL.map((d) => button(DAY_NAMES[d], () => { days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]; S.draw(); }, { "aria-pressed": String(days.includes(d)) }))),
        field("what", "Do this", {}, options.map((o) => [o.key, o.text])),
        what.needsWords && field("routineWords", "Words", { placeholder: what.key.startsWith("say") ? "Time for bed" : "play some jazz" }),
        el("button", { class: "go", "data-key": "saveRoutine" }, "Save routine"))),
      el("section", {}, el("h2", {}, "New scene"), el("p", {}, "Set the lights, fans, AC and curtains how you like them, then save that as a button."),
        el("form", { class: "row", onsubmit: saveScene }, field("sceneName", "Name", { placeholder: "Reading" }), el("button", { "data-key": "saveScene" }, "Save")),
        mine.length > 0 && el("ul", { class: "lines wide" }, mine.map((id) => el("li", {}, el("span", {}, nameOf(hub.states.get(id))), button("Try", () => runScene(id), { "data-key": `try:${id}` }), button("Delete", () => run(() => hub.removeScene(id.slice(7)), "Scene deleted"), { class: "quiet", "data-key": `del:${id}` })))))))];
}
