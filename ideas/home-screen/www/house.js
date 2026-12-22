// The whole house at a glance: people, cameras, comfort, power, and what needs looking after.
import { domain, nameOf, senses } from "./model.js";
import { button, el, page, run, S, time } from "./ui.js";
import { people } from "./words.js";

let events = null, asked = 0;
function activity() {
  // Read again when the page is opened after a minute or more.
  if (Date.now() - asked > 60000) { asked = Date.now(); S.hub.activity().then((l) => { events = l; }, () => { events = events || []; }).then(() => S.soon()); }
  return el("section", {}, el("h2", {}, "Lately"), !events ? el("p", {}, "Looking") : !events.length ? el("p", {}, "Nothing in the last twelve hours.")
    : el("ul", { class: "lines" }, events.slice(0, 15).map((e) => el("li", {}, el("b", {}, time(e.at, true)), el("span", {}, `${e.name}: ${e.what.replace(/_/g, " ")}`)))));
}

export function houseView() {
  const { hub } = S, all = [...hub.states.values()], who = people(hub), kind = (k) => all.filter((e) => domain(e.id) === "sensor" && e.attr.device_class === k && e.state !== "" && Number.isFinite(Number(e.state)));
  const watts = (e) => Number(e.state) * (/^kw$/i.test(e.attr.unit_of_measurement) ? 1000 : 1), power = kind("power").filter((e) => watts(e) > 0).sort((a, b) => watts(b) - watts(a));
  const low = kind("battery").filter((e) => Number(e.state) < 20), ids = new Set(hub.home.rooms.flatMap((r) => r.devices)), gone = [...ids].map((id) => hub.states.get(id)).filter((e) => e?.state === "unavailable");
  const cams = all.filter((e) => domain(e.id) === "camera" && e.state !== "unavailable"), feel = hub.home.rooms.map((r) => [r, senses(r.senses.map((id) => hub.states.get(id)).filter(Boolean))]).filter(([, t]) => t);
  const show = (w) => (w >= 1000 ? `${(w / 1000).toFixed(1)} kW` : `${Math.round(w)} W`), top = power.length ? watts(power[0]) : 1;
  const line = (e, text) => el("li", {}, el("span", {}, nameOf(e)), el("b", {}, text));
  return [page("House",
    who.length > 0 && el("div", { class: "people" }, who.map((p) => el("p", { class: p.home ? "in" : "" }, el("b", {}, p.name), p.where))),
    cams.length > 0 && el("div", { class: "cameras" }, cams.map((e) => el("figure", {}, e.attr.access_token ? el("img", { class: "camera", alt: nameOf(e), src: `/api/camera_proxy_stream/${e.id}?token=${e.attr.access_token}`, "data-stay": e.id }) : el("div", { class: "camera none" }, "No picture"), el("figcaption", {}, nameOf(e))))),
    el("div", { class: "columns" },
      el("div", {},
        (low.length > 0 || gone.length > 0) && el("section", {}, el("h2", {}, "Needs a look"), el("ul", { class: "lines" }, low.map((e) => line(e, `${Math.round(e.state)}% battery`)), gone.map((e) => line(e, "Not responding")))),
        feel.length > 0 && el("section", {}, el("h2", {}, "Rooms"), el("ul", { class: "lines" }, feel.map(([r, t]) => el("li", {}, el("span", {}, r.name), el("b", {}, t))))),
        power.length > 0 && el("section", {}, el("h2", {}, "Power now"), el("ul", { class: "bars" }, power.slice(0, 8).map((e) => el("li", { style: { "--at": `${(watts(e) / top) * 100}%` } }, el("span", {}, nameOf(e)), el("b", {}, show(watts(e)))))))),
      activity()),
    !who.length && !cams.length && !power.length && el("p", { class: "note" }, "People, cameras and power meters appear here once they're connected."),
    button("Connections", () => S.go("connect"), { class: "quiet" }))];
}
