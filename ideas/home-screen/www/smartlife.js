// Brings plugs, lights and vacuums across from the Smart Life (Tuya) app, without leaving this app.
import { domain, nameOf } from "./model.js";
import { icon } from "./icons.js";
import { button, el, field, page, run, S } from "./ui.js";
import { iconOf } from "./tiles.js";
import { qrcode } from "./qrcode.js";

/** A QR code as a picture, dark on white so every camera reads it. */
export function qr(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`;
  for (const [k, v] of Object.entries({ viewBox: `0 0 ${n + 6} ${n + 6}`, class: "qr", role: "img", "aria-label": "QR code", "shape-rendering": "crispEdges" })) s.setAttribute(k, v);
  p.setAttribute("d", d); s.append(p);
  return s;
}

let step = "code", flow = null, code = "", before = new Set(), problem = "";
const all = () => S.hub.home.rooms.flatMap((r) => r.devices.map((id) => ({ e: S.hub.states.get(id), room: r }))).filter((x) => x.e && !x.e.attr.spoken);
const codeOf = (r) => r.data_schema?.find((f) => f.selector?.qr_code)?.selector.qr_code.data;

async function begin(ev) {
  ev.preventDefault();
  problem = "";
  before = new Set(all().map((x) => x.e.id));
  await run(async () => {
    const first = await S.hub.flow("tuya"), r = await S.hub.flow("tuya", first.flow_id, { user_code: S.draft.userCode.trim() });
    if (!codeOf(r)) { problem = "Smart Life didn't know that code. Copy it exactly, with its capital and small letters."; return S.draw(); }
    flow = r.flow_id; code = codeOf(r); step = "scan"; S.draw();
  });
}
async function scanned() {
  problem = "";
  await run(async () => {
    const r = await S.hub.flow("tuya", flow, {});
    if (r.type === "create_entry" || r.reason === "already_configured") { step = "done"; for (const ms of [2000, 6000]) setTimeout(() => S.hub.look(), ms); } else { code = codeOf(r) || code; problem = "It hasn't come through yet, so here's a fresh code. Scan it, press Confirm in the app, then press the button."; }
    S.draw();
  });
}

export function smartLifeView() {
  const { hub } = S, found = all().filter((x) => !before.has(x.e.id));
  if (step === "scan") return [page("Scan this with Smart Life", el("div", { class: "scan" }, qr(code), el("div", {},
    problem && el("p", { class: "warn", role: "alert" }, problem),
    el("ol", {}, el("li", {}, "On your own phone, open Smart Life."), el("li", {}, "On its first page press + and then Scan, at the top."), el("li", {}, "Point it here and press Confirm.")),
    el("div", { class: "pick" }, button("I've scanned it", scanned, { class: "go" }), button("Start again", () => { step = "code"; S.draw(); }, { class: "quiet" })))))];
  if (step === "done") return [page("They're here", el("p", { class: "intro" }, found.length ? "Say which room each one is in. You can rename them any time by holding their tile." : "Smart Life is connected. Your things are on their way, which can take a minute."),
    el("ul", { class: "devices" }, found.map(({ e, room }) => el("li", { "data-k": `new:${e.id}` }, el("span", { class: "disc" }, icon(iconOf(e))), el("div", { class: "what" }, el("b", {}, nameOf(e)), el("span", {}, { light: "Light", switch: "Plug or switch", vacuum: "Vacuum", fan: "Fan", climate: "AC" }[domain(e.id)] || "")),
      hub.home.allRooms.length > 0 && el("select", { "aria-label": `Room for ${nameOf(e)}`, "data-key": `newroom:${e.id}`, onchange: (ev) => ev.target.value && run(() => hub.putInRoom(e.id, ev.target.value), "Saved") }, el("option", { value: "" }, "Which room?"), hub.home.allRooms.map((r) => el("option", { value: r.id, selected: r.id === room.id }, r.name)))))),
    el("form", { class: "row", onsubmit: async (ev) => { ev.preventDefault(); const n = S.draft.slRoom.trim(); if (n && await run(() => hub.addRoom(n), `${n} added`)) { S.draft.slRoom = ""; S.draw(); } } }, field("slRoom", "Add a room", { placeholder: "Bedroom" }), el("button", { "data-key": "slAdd" }, "Add")),
    el("div", { class: "pick" }, button("Done", () => { step = "code"; S.go("home"); }, { class: "go" }), button("See ideas for them", () => { step = "code"; S.go("ideas"); })))];
  return [page("Bring your things from Smart Life",
    el("p", { class: "intro" }, "Free, with no subscription and no ads. Your plugs, lights and vacuum keep working in Smart Life too, until you stop opening it."),
    problem && el("p", { class: "warn", role: "alert" }, problem),
    el("div", { class: "how" }, el("ol", {}, el("li", {}, "In Smart Life, press Me, then the gear at the top."), el("li", {}, "Press Account and Security. At the bottom is User Code."), el("li", {}, "Type it here."))),
    hub.sample ? el("p", { class: "note" }, "This is the sample home, so there's nothing to bring across here.") : el("form", { class: "row short-form", onsubmit: begin }, field("userCode", "User Code", { required: true, autocapitalize: "off", spellcheck: "false", class: "large" }), el("button", { class: "go", "data-key": "slCode" }, "Next")),
    el("p", { class: "note" }, "Keep your Smart Life account. You'll only need its app again to set up something brand new."))];
}
