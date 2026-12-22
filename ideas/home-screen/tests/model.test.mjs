import test from "node:test";
import assert from "node:assert/strict";
import { applyStates, buildHome, glow, isOn, nearest, summary } from "../www/model.js";

const e = (id, state, attr = {}) => ({ id, state, attr });

test("rooms come from areas; hidden things and device settings stay out", () => {
  const states = new Map(["light.a", "light.hidden", "switch.setting", "fan.loose", "sensor.x", "scene.film"].map((id) => [id, e(id, "off")]));
  const home = buildHome({
    areas: [{ area_id: "r1", name: "Living room" }, { area_id: "r2", name: "Empty room" }],
    devices: [{ id: "d1", area_id: "r1", name: "Lamp" }],
    entities: [{ ei: "light.a", di: "d1", pl: "x" }, { ei: "light.hidden", hb: true, ai: "r1" }, { ei: "switch.setting", ec: 0, ai: "r1" }],
    states, services: {},
  });
  assert.deepEqual(home.rooms.map((r) => [r.name, r.devices]), [["Living room", ["light.a"]], ["Not in a room", ["fan.loose"]]]);
  assert.deepEqual(home.scenes, ["scene.film"]);
});

test("an Echo that can speak is a speaker, an Amazon plug isn't; Google appears when it's set up", () => {
  const home = buildHome({
    areas: [], states: new Map(),
    devices: [{ id: "echo", name: "Echo Dot", name_by_user: "Living room Echo" }, { id: "plug", name: "Plug" }],
    entities: [{ ei: "notify.echo_speak", di: "echo", pl: "alexa_devices" }, { ei: "notify.echo_announce", di: "echo", pl: "alexa_devices" }, { ei: "switch.plug", di: "plug", pl: "alexa_devices" }],
    services: { google_assistant_sdk: { send_text_command: {} } },
  });
  assert.deepEqual(home.speakers, [{ kind: "alexa", device: "echo", name: "Living room Echo", say: "notify.echo_announce" }, { kind: "google", name: "Google", say: null }]);
});

test("compact updates change only what they name", () => {
  const states = new Map();
  applyStates(states, { a: { "light.a": { s: "on", a: { brightness: 100, friendly_name: "A" } }, "light.b": { s: "off", a: {} } } });
  applyStates(states, { c: { "light.a": { "+": { s: "off" }, "-": { a: ["brightness"] } } }, r: ["light.b"] });
  assert.deepEqual([...states.values()], [e("light.a", "off", { friendly_name: "A" })]);
});

test("a room glows with its lights, not with lights that are off or not responding", () => {
  assert.equal(glow([e("light.a", "off"), e("light.b", "unavailable"), e("switch.c", "on")]), null);
  assert.equal(glow([e("light.a", "on", { brightness: 51 }), e("light.b", "off")]).strength, 0.2);
});

test("a room's line says what's on", () => {
  assert.equal(summary([e("light.a", "on"), e("light.b", "on"), e("fan.a", "on"), e("climate.a", "cool", { temperature: 24 })]), "2 lights, fan, AC 24°");
  assert.equal(summary([e("light.a", "off"), e("cover.a", "closed")]), "All off");
  assert.equal(isOn(e("media_player.a", "idle")), false);
});

test("arrows on a remote go to the nearest thing that way", () => {
  const b = (x, y) => ({ x, y, w: 10, h: 10 });
  assert.equal(nearest(b(0, 0), [b(50, 100), b(60, 5), b(0, 40)], "ArrowRight"), 1);
  assert.equal(nearest(b(0, 0), [b(50, 100), b(60, 5), b(0, 40)], "ArrowDown"), 2);
  assert.equal(nearest(b(0, 0), [b(50, 100)], "ArrowLeft"), -1);
});
