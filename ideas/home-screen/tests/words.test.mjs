import test from "node:test";
import assert from "node:assert/strict";
import { SampleHome } from "../www/sample.js";
import { alarmDone, alarmDue, nextAlarm, voiceLinks } from "../www/model.js";
import { brief, digits, leaving, readList, understand } from "../www/words.js";

const hub = new SampleHome({ onChange() {} });
await hub.start();
const now = new Date(2026, 11, 22, 19, 12); // a Tuesday evening
const ask = (t, o) => understand(t, hub, { now, ...o });
const one = (t, o) => { const l = ask(t, o); assert.equal(l.length, 1, `${t}: ${JSON.stringify(l)}`); return l[0]; };
const has = (t, want, o) => assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, one(t, o)[k]])), want, t);

test("numbers said as words", () => { for (const [a, b] of [["set twenty five", "set 25"], ["ten minutes", "10 minutes"], ["forty percent", "40 percent"], ["one", "1"], ["the kitchen", "the kitchen"], ["thirty two", "32"]]) assert.equal(digits(a), b); });

test("switching things, by name, room, kind and everything", () => {
  has("Turn off the kitchen lights", { do: "turn", on: false, ids: ["light.kitchen"] });
  has("please turn the bedroom lamp on", { do: "turn", on: true, ids: ["light.bed_side"] });
  has("switch on the geyser", { do: "turn", on: true, ids: ["switch.geyser"] });
  has("turn on the string lights", { do: "turn", on: true, ids: ["light.hs_balcony"] });
  has("turn off all the lights", { do: "turn", ids: ["light.living_ceiling", "light.living_lamp", "light.kitchen", "light.hs_balcony"] });
  has("turn off everything", { do: "turn", ids: ["light.living_ceiling", "light.living_lamp", "fan.living", "fan.bed", "climate.bed", "light.kitchen", "light.hs_balcony"] });
  has("turn off everything in the bedroom", { ids: ["fan.bed", "climate.bed"] });
  has("turn off the living room lights and the fan in the bedroom", { ids: ["light.living_ceiling", "light.living_lamp", "fan.bed"] });
  has("turn on the hall light", { ids: ["light.hall"] });
  has("turn off the AC", { ids: ["climate.bed"] });
  has("turn on the AC", { do: "say", text: "AC is already on" });
});

test("when it isn't clear which one, it asks, unless the screen is in that room", () => {
  has("turn off the fan", { do: "say", text: "Which fan: Living room or Bedroom?" });
  has("turn off the fan", { do: "turn", ids: ["fan.bed"] }, { room: "bed" });
});

test("everyday Hindi", () => {
  has("bedroom ka pankha band karo", { do: "turn", on: false, ids: ["fan.bed"] });
  has("kitchen ki light on kar do", { do: "say", text: "Counter lights is already on" });
  has("किचन की लाइट बंद करो", { do: "turn", on: false, ids: ["light.kitchen"] });
  has("geyser chalu karo", { do: "turn", on: true, ids: ["switch.geyser"] });
});

test("brightness, colour, speed, temperature, curtains and locks", () => {
  has("dim the living room lights to 30%", { domain: "light", data: { brightness_pct: 30 }, ids: ["light.living_ceiling", "light.living_lamp"] });
  has("set the floor lamp to blue", { data: { rgb_color: [60, 110, 255] }, ids: ["light.living_lamp"] });
  has("make the kitchen lights warm", { data: { color_temp_kelvin: 2700 }, ids: ["light.kitchen"] });
  has("set the bedroom fan to half", { domain: "fan", data: { percentage: 50 }, ids: ["fan.bed"] });
  has("set the AC to twenty two degrees", { do: "climate", temperature: 22, ids: ["climate.bed"] });
  has("I'm too hot", { do: "climate", temperature: 23 });
  has("open the curtains", { domain: "cover", service: "open_cover", ids: ["cover.bed"] });
  has("unlock the front door", { domain: "lock", service: "unlock", guard: true, ids: ["lock.front"] });
});

test("timers, alarms and reminders", () => {
  has("set a timer for ten minutes", { do: "timer", minutes: 10, label: "" });
  has("rice timer for 12 minutes", { minutes: 12, label: "Rice" });
  has("set a pasta timer for an hour and 20 minutes", { minutes: 80, label: "Pasta" });
  has("timer for half an hour", { minutes: 30 });
  has("cancel the rice timer", { do: "stopTimers", label: "rice" });
  has("wake me at 6:30", { do: "alarm", time: "06:30", date: "2026-12-23", days: [] });
  has("wake me up at 7 on weekdays", { time: "07:00", days: ["mon", "tue", "wed", "thu", "fri"], date: null });
  has("set an alarm for 9 pm", { time: "21:00", date: "2026-12-22" });
  has("set an alarm for 5 pm", { time: "17:00", date: "2026-12-23" });
  has("remind me in 20 minutes to check the oven", { do: "timer", minutes: 20, label: "Check the oven" });
  has("remind me at 9 to take my medicine", { do: "alarm", time: "21:00", date: "2026-12-22", label: "Take my medicine" });
  has("remind me to call Mum at 5 pm tomorrow", { time: "17:00", date: "2026-12-23", label: "Call Mum" });
});

test("doing things later, and every day", () => {
  has("turn off the kitchen lights in 20 minutes", { do: "later", at: +now + 20 * 6e4, text: "turn off the kitchen lights" });
  has("turn off the fan in the bedroom at 11 pm", { do: "later", at: +new Date(2026, 11, 22, 23), text: "turn off the fan in the bedroom" });
  has("every day at 7 am turn on the geyser", { do: "routine", time: "07:00", text: "turn on the geyser" });
  assert.equal(one("every day at 7 am turn on the geyser").days.length, 7);
});

test("lists, notes and telling everyone", () => {
  has("Add milk, eggs and some bread to the shopping list", { do: "add", items: ["Milk", "Eggs", "Bread"] });
  has("We're out of rice", { do: "add", items: ["Rice"] });
  has("Tell everyone dinner is ready and come down", { do: "everyone", text: "Dinner is ready and come down" });
  has("leave a note saying the plumber comes at four", { do: "note", text: "The plumber comes at four" });
});

test("Alexa and Google by name, music, and everything else", () => {
  has("Ask Alexa to play some jazz", { do: "speaker", device: "echo", text: "play some jazz" });
  has("Alexa, volume 4", { do: "speaker", device: "echo", text: "volume 4" });
  has("Hey Google, what's the capital of Peru?", { do: "speaker", device: "google", text: "whats the capital of peru" });
  has("play some old Hindi songs", { do: "play" });
  has("pause the music", { domain: "media_player", service: "media_pause" });
  has("play lofi beats on YouTube", { do: "open", url: "https://www.youtube.com/results?search_query=lofi%20beats" });
  has("How far is the moon?", { do: "else", text: "How far is the moon?" });
  has("order more washing powder", { do: "else" });
});

test("several things in one sentence", () => {
  assert.deepEqual(ask("Turn off the kitchen lights, open the curtains and play some jazz").map((x) => x.do), ["turn", "call", "play"]);
  assert.deepEqual(ask("movie night and then set a timer for 2 hours").map((x) => x.do), ["scene", "timer"]);
});

test("moments and scenes", () => {
  has("I'm leaving", { do: "moment", which: "leave" }); has("good night", { do: "moment", which: "night", scene: "scene.sleep" }); has("start movie night", { do: "scene", id: "scene.movie" }); has("I'm home", { do: "moment", which: "back" });
});

test("questions this screen can answer", () => {
  const said = (t, re, o) => { const r = one(t, o); assert.equal(r.do, "say", `${t}: ${JSON.stringify(r)}`); assert.match(r.text, re); };
  said("What time is it?", /7:12 pm/); said("what's the weather", /^23° and partly cloudy\. Today: partly cloudy, up to 27°/); said("will it rain tomorrow?", /isn't likely tomorrow/);
  said("What's on the shopping list?", /Milk, Coriander and Bulbs/); said("Is the front door locked?", /lock is locked/); said("are the doors closed", /closed|locked/);
  said("did I leave anything on?", /Living room Ceiling light/); said("is the bedroom fan on?", /^Yes, Fan is on/); said("what's the temperature in the bedroom?", /Bedroom: 26°/); said("who's home?", /Asha/); said("when is my alarm?", /6:30 am tomorrow/);
});

test("what matters before going out", () => {
  const l = leaving(hub, now); assert.ok(l.on.some((e) => e.id === "climate.bed")); assert.deepEqual(l.open, []); assert.match(brief(hub, now), /shopping list/);
});

test("alarms ring on their day until stopped, and one-time alarms go away", () => {
  const a = { id: "1", on: true, time: "06:30", days: ["wed"], label: "Up" }, at = (d, h, m) => new Date(2026, 11, d, h, m);
  assert.equal(alarmDue(a, at(23, 6, 29)), false); assert.equal(alarmDue(a, at(23, 6, 31)), true); assert.equal(alarmDue(a, at(23, 6, 41)), false); assert.equal(alarmDue(a, at(24, 6, 31)), false);
  assert.equal(alarmDue(alarmDone([a], "1", at(23, 6, 31))[0], at(23, 6, 32)), false);
  assert.deepEqual(alarmDone([{ ...a, days: [], date: "2026-12-23" }], "1", at(23, 6, 31)), []);
  assert.equal(+nextAlarm([a], at(23, 7, 0)).at, +at(30, 6, 30)); assert.equal(nextAlarm([{ ...a, on: false }], now), null);
});

test("a pasted list becomes things in rooms", () => assert.deepEqual(readList("Bedroom: Tube light, Fan, AC\n\nKitchen: chimney"), [{ room: "Bedroom", name: "Tube light", kind: "light" }, { room: "Bedroom", name: "Fan", kind: "fan" }, { room: "Bedroom", name: "AC", kind: "climate" }, { room: "Kitchen", name: "chimney", kind: "switch" }]));

test("other voices get both speakers", () => { const v = voiceLinks(hub.home.speakers); assert.deepEqual(Object.keys(v.scripts), ["hs_voice_alexa", "hs_voice_google", "hs_voice_everyone"]); assert.equal(v.automation.triggers.length, 4); });
