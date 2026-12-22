import test from "node:test";
import assert from "node:assert/strict";
import { SampleHome } from "../www/sample.js";
import { habitRoutine, habits, ideas, worthAdding } from "../www/ideas.js";
import { understand } from "../www/words.js";

const hub = new SampleHome({ onChange() {} });
await hub.start();
const now = new Date(2026, 11, 22, 19, 12);
const has = (t, want) => { const l = understand(t, hub, { now }); assert.deepEqual(want.map((w, i) => Object.fromEntries(Object.keys(w).map((k) => [k, l[i]?.[k]]))), want, `${t}: ${JSON.stringify(l)}`); assert.equal(l.length, want.length, t); };

test("the robot vacuum by voice", () => {
  const v = (service) => [{ do: "call", domain: "vacuum", service, ids: ["vacuum.robot"] }];
  for (const t of ["start the vacuum", "start cleaning", "vacuum", "vacuum the house", "clean the floor", "turn on the robot vacuum", "run the robot", "turn the vacuum on", "safai karo"]) has(t, v("start"));
  for (const t of ["stop the vacuum", "pause the robot", "turn off the vacuum"]) has(t, v("pause"));
  for (const t of ["send the vacuum home", "dock the vacuum", "send the robot back"]) has(t, v("return_to_base"));
  for (const t of ["where is the vacuum", "find the robot"]) has(t, v("locate"));
  has("vacuum the bedroom", [{ service: "clean_area", data: { cleaning_area_id: ["bed"] } }]);
  has("is the vacuum running", [{ do: "say", text: "Robot vacuum is docked" }]);
  has("start the vacuum and turn off the kitchen lights", [{ service: "start" }, { do: "turn", on: false }]);
  has("clean my email", [{ do: "else" }]);
});
test("things that happen by themselves, in a sentence", () => {
  has("when everyone leaves, start the vacuum", [{ do: "routine", when: "leave", text: "start the vacuum" }]);
  has("whenever I leave home turn off the geyser", [{ do: "routine", when: "leave", text: "turn off the geyser" }]);
  has("turn on the hall light when someone comes home", [{ do: "routine", when: "arrive", text: "turn on the hall light" }]);
  has("at sunset turn on the floor lamp", [{ do: "routine", when: "sunset", text: "turn on the floor lamp" }]);
  has("every day at 11 am start the vacuum", [{ do: "routine", time: "11:00" }]);
  // Off already, but it won't be then.
  has("every day at 10 am turn off the geyser", [{ do: "routine", time: "10:00", text: "turn off the geyser" }]);
  has("when everyone leaves unlock the front door", [{ do: "else" }]);
});
test("on for a while", () => {
  has("turn on the geyser for 20 minutes", [{ do: "turn", on: true, ids: ["switch.geyser"] }, { do: "later", at: +now + 12e5, text: "turn off the geyser" }]);
  has("set a timer for 20 minutes", [{ do: "timer" }]);
});
test("electricity", () => { has("how much electricity did we use today", [{ do: "say", text: "6.6 units today, about 53 rupees. Right now 1138 watts" }]); });

test("ideas suit what's in the home", () => {
  const l = ideas(hub), of = (id) => l.filter((i) => i.about === id).map((i) => i.id.replace(/^hs_idea_([a-z]+).*/, "$1"));
  assert.equal(new Set(l.map((i) => i.id)).size, l.length);
  assert.deepEqual(of("vacuum.robot"), ["clean", "away", "dock", "stuck", "done", "bin"]);
  assert.deepEqual(of("switch.geyser"), ["auto", "night", "leave", "forgot", "done"]);
  assert.deepEqual(of("switch.kettle"), ["auto", "night", "leave", "forgot"]);
  assert.deepEqual(of("light.bath"), ["evening"]); // it can't dim
  assert.ok(l.every((i) => i.make().triggers.length && i.make().actions.length));
  assert.equal(l.find((i) => i.id === "hs_idea_wake_light_bed_side").make({ at: "00:10", days: "end" }).triggers[0].at, "23:55:00");
  hub.shared.prefs = { ...hub.shared.prefs, keep: ["switch.kettle"] };
  assert.equal(ideas(hub).some((i) => i.about === "switch.kettle"), false);
  hub.shared.prefs = {};
  assert.ok(!worthAdding(hub).some((x) => /door sensor|measures power/.test(x.name)) && worthAdding(hub).some((x) => /motion/.test(x.name)));
});
test("a plug that must stay on can't be turned off", async () => {
  hub.shared.prefs = { keep: ["switch.kettle"] };
  await assert.rejects(hub.turn(false, ["switch.kettle"]), /marked to stay on/);
  await hub.turn(true, ["switch.kettle"]);
  hub.shared.prefs = {};
});
test("habits need four days at about the same time", () => {
  const at = (d, h, m) => new Date(2026, 11, d, h, m), e = (d, h, m, on = true, id = "light.living_lamp") => ({ id, on, at: at(d, h, m) });
  const four = [e(14, 19, 2), e(15, 19, 11), e(16, 18, 55), e(17, 19, 6)];
  assert.deepEqual(habits(four.slice(1)), []);
  const [h] = habits(four);
  assert.deepEqual([h.time, h.days.length, h.seen], ["19:05", 7, 4]);
  assert.deepEqual(habits([...four, e(19, 12, 0, false)])[0].days, ["mon", "tue", "wed", "thu", "fri"]); // a weekend went by without it
  assert.deepEqual(habits(four, [h.key]), []);
  assert.deepEqual(habits([14, 15, 16, 17].flatMap((d) => [8, 9, 10, 11, 12].map((x) => e(d, x, 0)))), []); // all day long
  assert.equal(habitRoutine(h, hub).alias, "Every day at 19:05: Floor lamp on");
});
