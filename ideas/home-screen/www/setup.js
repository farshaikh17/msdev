// Settings: some for this screen, some for the whole home.
import { button, chime, choose, el, field, me, page, readySound, remember, run, S, toast, toggle } from "./ui.js";
import { signOut } from "./home-assistant.js";

const TYPES = [["light", "Light"], ["fan", "Fan"], ["climate", "AC"], ["switch", "TV, plug or something else"]];
const setting = (label, note, control) => el("li", {}, el("div", { class: "what" }, el("b", {}, label), note && el("span", {}, note)), control);
const flip = (key, label, note) => setting(label, note, toggle(`me:${key}`, label, me[key], () => { remember({ [key]: !me[key] }); S.draw(); }));

export function setupView() {
  const { hub } = S, { speakers, allRooms } = hub.home, buttons = hub.shared.buttons;
  const roomName = allRooms.find((r) => r.id === S.draft.btnRoom)?.name.toLowerCase();
  const phrase = (on) => `turn ${on ? "on" : "off"} the ${roomName ? `${roomName} ` : ""}${(S.draft.btnName || "").trim().toLowerCase() || "light"}`;

  const addButton = async (ev) => {
    ev.preventDefault();
    const name = S.draft.btnName.trim();
    if (!name) return;
    const b = { id: `${S.draft.btnType}.hs_${Date.now().toString(36)}`, name, room: S.draft.btnRoom, speaker: S.draft.btnSpeaker, on: (S.draft.btnOn || "").trim() || phrase(true), off: (S.draft.btnOff || "").trim() || phrase(false), is: false };
    if (await run(() => hub.save("buttons", [...hub.shared.buttons, b]), `${name} added`)) { S.draft.btnName = S.draft.btnOn = S.draft.btnOff = ""; S.draw(); }
  };
  const addRoom = async (ev) => {
    ev.preventDefault();
    const name = S.draft.roomName.trim();
    const r = name && await run(() => hub.addRoom(name), `${name} added`);
    if (r) { S.draft.roomName = ""; S.draft.btnRoom = r.area_id; S.draw(); }
  };

  return [page("Setup",
    el("div", { class: "columns" },
      el("section", {}, el("h2", {}, "Your home"),
        button("Arrange rooms", () => S.go("arrange")),
        el("form", { class: "row", onsubmit: addRoom }, field("roomName", "Add a room", { placeholder: "Bedroom" }), el("button", { "data-key": "addRoom" }, "Add")),
        el("h3", {}, "Things only a speaker controls"),
        el("p", {}, "If Alexa or Google can switch it but Home Assistant can't, add it here. Pressing it sends the speaker the same words you'd say."),
        el("ul", { class: "lines wide" }, buttons.map((b) => el("li", {}, el("span", {}, `${b.name}, ${allRooms.find((r) => r.id === b.room)?.name || "no room"}`), button("Delete", () => run(() => hub.save("buttons", hub.shared.buttons.filter((x) => x.id !== b.id)), `${b.name} deleted`), { class: "quiet", "data-key": `del:${b.id}`, "aria-label": `Delete ${b.name}` })))),
        !speakers.length ? el("p", { class: "note" }, "First connect your Echo in Home Assistant: Settings, Devices & services, Add integration, Alexa Devices.")
        : !allRooms.length ? el("p", { class: "note" }, "Add a room first.")
        : el("form", { onsubmit: addButton },
            field("btnName", "Name", { placeholder: "Ceiling light", required: true, onchange: () => S.soon() }),
            el("div", { class: "row" }, field("btnType", "Kind", {}, TYPES), field("btnRoom", "Room", {}, allRooms.map((r) => [r.id, r.name])), field("btnSpeaker", "Speaker", {}, speakers.map((s) => [s.device, s.name]))),
            field("btnOn", "Words to turn it on", { placeholder: phrase(true) }), field("btnOff", "Words to turn it off", { placeholder: phrase(false) }),
            el("div", { class: "pick" }, el("button", { class: "go", "data-key": "addButton" }, "Add it")))),
      el("section", {}, el("h2", {}, "This screen"),
        field("meName", "Name", { value: me.name, placeholder: "Living room phone", onchange: (ev) => remember({ name: ev.target.value.trim() }) }),
        el("ul", { class: "devices one" },
          flip("big", "Big screen", "Larger writing and Watch buttons, for a projector or TV"),
          flip("photos", "Photos when resting", "Uses the photos folder in Home Assistant's media"),
          flip("sayTimers", "Say timers out loud", "Timers started here are also said by your speakers"),
          setting("Rest after", null, choose("Rest after", [[1, "1 min"], [5, "5 min"], [15, "15 min"], [0, "Never"]], me.restAfter, (v) => { remember({ restAfter: v }); S.draw(); })),
          setting("Dim at night", null, choose("Night", [[21, "From 9"], [22, "From 10"], [23, "From 11"], [-1, "Never"]], me.nightFrom, (v) => { remember({ nightFrom: v }); S.draw(); }))),
        el("div", { class: "pick" },
          document.fullscreenEnabled && button(document.fullscreenElement ? "Leave full screen" : "Full screen", async () => { try { await (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); } catch { toast("This browser doesn't allow full screen"); } S.draw(); }, { "data-key": "full" }),
          button("Test the sound", () => { readySound(); chime(2); }),
          !hub.sample && button("Sign out", async () => { await signOut(); location.reload(); }, { class: "quiet" })))))];
}
