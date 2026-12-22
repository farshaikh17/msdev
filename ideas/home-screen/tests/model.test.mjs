import test from "node:test";
import assert from "node:assert/strict";
import { alerts, applyStates, buildHome, daysText, glow, isOn, layout, left, moveRoom, nearest, overlaps, routine, senses, snapshot, summary, turnSteps } from "../www/model.js";

const e = (id, state, attr = {}) => ({ id, state, attr });
const home = (o) => buildHome({ areas: [], devices: [], entities: [], states: new Map(), ...o });
const map = (...l) => new Map(l.map((x) => [x.id, x]));

test("rooms come from areas; hidden things and device settings stay out", () => {
  const h = home({
    areas: [{ area_id: "r1", name: "Living room" }, { area_id: "r2", name: "Empty room" }],
    devices: [{ id: "d1", area_id: "r1", name: "Lamp" }],
    entities: [{ ei: "light.a", di: "d1", pl: "x" }, { ei: "light.hidden", hb: true, ai: "r1" }, { ei: "switch.setting", ec: 0, ai: "r1" }],
    states: map(...["light.a", "light.hidden", "switch.setting", "fan.loose", "sensor.x", "scene.film"].map((id) => e(id, "off"))),
  });
  assert.deepEqual(h.rooms.map((r) => [r.name, r.devices]), [["Living room", ["light.a"]], ["Not in a room", ["fan.loose"]]]);
  assert.deepEqual(h.scenes, ["scene.film"]);
});

test("something only a speaker controls sits in its room", () => {
  const h = home({ areas: [{ area_id: "r1", name: "Study" }], states: map(e("light.hs_1", "off")), buttons: [{ id: "light.hs_1", room: "r1" }] });
  assert.deepEqual(h.rooms.map((r) => [r.name, r.devices]), [["Study", ["light.hs_1"]]]);
});

test("an Echo that can speak is a speaker, an Amazon plug isn't; Google appears when it's set up", () => {
  const h = home({
    devices: [{ id: "echo", name: "Echo Dot", name_by_user: "Living room Echo" }, { id: "plug", name: "Plug" }],
    entities: [{ ei: "notify.echo_speak", di: "echo", pl: "alexa_devices" }, { ei: "notify.echo_announce", di: "echo", pl: "alexa_devices" }, { ei: "switch.plug", di: "plug", pl: "alexa_devices" }],
    google: { say: false },
  });
  assert.deepEqual(h.speakers.map((s) => [s.kind, s.name, s.say]), [["alexa", "Living room Echo", "notify.echo_announce"], ["google", "Google", null]]);
});

test("only routines made here are listed", () => {
  assert.deepEqual(home({ states: map(e("automation.mine", "on", { id: "hs_1" }), e("automation.other", "on", { id: "99" }), e("automation.yaml", "on")) }).routines, ["automation.mine"]);
});

test("compact updates change only what they name, and say what changed", () => {
  const states = new Map();
  applyStates(states, { a: { "light.a": { s: "on", a: { brightness: 100, friendly_name: "A" } }, "light.b": { s: "off", a: {} } } });
  assert.deepEqual(applyStates(states, { c: { "light.a": { "+": { s: "off" }, "-": { a: ["brightness"] } } }, r: ["light.b"] }), ["light.a"]);
  assert.deepEqual([...states.values()], [e("light.a", "off", { friendly_name: "A" })]);
});

test("a room glows with its lights, not with lights that are off or not responding", () => {
  assert.equal(glow([e("light.a", "off"), e("light.b", "unavailable"), e("switch.c", "on")]), null);
  assert.equal(glow([e("light.a", "on", { brightness: 51 }), e("light.b", "off")]).strength, 0.2);
});

test("a room's line says what's on", () => {
  assert.equal(summary([e("light.a", "on"), e("light.b", "on"), e("fan.a", "on"), e("climate.a", "cool", { temperature: 24 })]), "2 lights, fan, AC 24°");
  assert.equal(summary([e("light.a", "off"), e("cover.a", "closed"), e("lock.a", "locked")]), "All off");
  assert.equal(isOn(e("media_player.a", "idle")), false);
});

test("sensors: averages, open doors, and nothing from a dead sensor", () => {
  assert.equal(senses([e("sensor.a", "25", { device_class: "temperature" }), e("sensor.b", "27", { device_class: "temperature" }), e("sensor.c", "unavailable", { device_class: "humidity" }), e("binary_sensor.w", "on", { device_class: "window", friendly_name: "Window" })]), "26°, Window open");
});

test("danger comes before notes; a dead battery sensor isn't a low battery", () => {
  const a = alerts(map(e("binary_sensor.d", "on", { device_class: "door", friendly_name: "Front door" }), e("sensor.b", "9", { device_class: "battery", friendly_name: "Remote battery" }), e("sensor.u", "unavailable", { device_class: "battery" }), e("binary_sensor.g", "on", { device_class: "gas", friendly_name: "Kitchen" })));
  assert.deepEqual(a.map((x) => x.text), ["Gas: Kitchen", "Front door is open", "Remote battery: 9%"]);
});

const rooms = (...n) => n.map((k, i) => ({ id: `r${i}`, devices: Array(k).fill("x") }));
const clash = (cells) => { const l = Object.values(cells); return l.some((a, i) => l.some((b, j) => i < j && overlaps(a, b))); };

test("rooms fill the plan without overlapping, however many there are", () => {
  for (let n = 1; n <= 14; n++) for (const big of [1, 5]) {
    const { cells, rows } = layout(rooms(...Array(n).fill(big)));
    assert.equal(Object.keys(cells).length, n);
    assert.equal(clash(cells), false);
    assert.equal(Object.values(cells).reduce((s, c) => s + c.w * c.h, 0), 12 * rows, `${n} rooms leave a gap`);
  }
});

test("a room added after arranging finds a free spot", () => {
  const { cells } = layout(rooms(1, 1), { r0: { x: 0, y: 0, w: 12, h: 8 } });
  assert.equal(clash(cells), false);
  assert.equal(cells.r1.y, 8);
});

test("moving a room: into space, swapping, and refused when it doesn't fit", () => {
  const c = { a: { x: 0, y: 0, w: 4, h: 4 }, b: { x: 4, y: 0, w: 4, h: 4 } };
  assert.equal(moveRoom(c, "a", { x: 8, y: 0 }).a.x, 8);
  assert.deepEqual(moveRoom(c, "a", { x: 4, y: 0 }), { a: c.b, b: c.a });
  assert.equal(moveRoom(c, "a", { x: 0, y: 0, w: 5, h: 4 }), c);
  assert.equal(moveRoom(c, "a", { x: -1, y: 0 }), c);
});

test("routines are written the way Home Assistant expects", () => {
  const r = routine({ when: "time", time: "06:30", days: ["fri", "mon", "tue", "wed", "thu"], what: "Lights on", actions: [] });
  assert.equal(r.alias, "Weekdays at 06:30: Lights on");
  assert.deepEqual(r.triggers, [{ trigger: "time", at: "06:30:00" }]);
  assert.deepEqual(r.conditions, [{ condition: "time", weekday: ["mon", "tue", "wed", "thu", "fri"] }]);
  assert.deepEqual(routine({ when: "sunset", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], what: "x", actions: [] }).conditions, []);
  assert.equal(daysText(["sun", "sat"]), "Weekends");
});

const speakers = [{ kind: "alexa", device: "echo", say: "notify.echo" }];
const buttons = [{ id: "light.hs_1", speaker: "echo", on: "lamp on", off: "lamp off" }];

test("switching goes to Home Assistant or to the speaker, whichever controls it", () => {
  assert.deepEqual(turnSteps(false, ["light.a", "light.hs_1"], buttons, speakers), [
    { action: "homeassistant.turn_off", target: { entity_id: ["light.a"] } },
    { action: "alexa_devices.send_text_command", data: { device_id: "echo", text_command: "lamp off" } }]);
});

test("a saved scene keeps lights, fans and AC, never plugs", () => {
  const steps = snapshot([e("light.a", "on", { brightness: 90, color_mode: "color_temp", color_temp_kelvin: 2700, rgb_color: [1, 2, 3] }), e("switch.fridge", "on"), e("fan.a", "off", { percentage: 0 }), e("light.dead", "unavailable"), e("light.hs_1", "on")], buttons, speakers);
  assert.deepEqual(steps[0].data.entities, { "light.a": { state: "on", brightness: 90, color_temp_kelvin: 2700 }, "fan.a": { state: "off" } });
  assert.equal(steps[1].data.text_command, "lamp on");
});

test("time left on a timer", () => {
  assert.deepEqual([left(-5), left(59_001), left(3_729_000)], ["0:00", "1:00", "1:02:09"]);
});

test("arrows on a remote go to the nearest thing that way", () => {
  const b = (x, y) => ({ x, y, w: 10, h: 10 });
  assert.equal(nearest(b(0, 0), [b(50, 100), b(60, 5), b(0, 40)], "ArrowRight"), 1);
  assert.equal(nearest(b(0, 0), [b(50, 100), b(60, 5), b(0, 40)], "ArrowDown"), 2);
  assert.equal(nearest(b(0, 0), [b(50, 100)], "ArrowLeft"), -1);
});
