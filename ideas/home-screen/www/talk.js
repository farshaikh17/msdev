// Say or type anything. This does each job itself, or passes it to Home Assistant, an AI helper, Alexa or Google.
import { alarmDone, alarmDue, commandStep, domain, nameOf, routine, sayStep, turnSteps, WHEN } from "./model.js";
import { button, canListen, choose, el, field, hush, listen, me, page, S, speak, stopListening, toast } from "./ui.js";
import { clockText, spanText, understand } from "./words.js";
import { addTimer, saveAlarm } from "./today.js";
import { startMoment } from "./moments.js";
import { knowsWho } from "./ideas.js";
import { icon } from "./icons.js";

const TRY = {
  any: ["Turn off all the lights", "Start the vacuum", "Turn on the plug for 20 minutes", "Wake me at 6:30", "What's on today?", "Add milk to the shopping list", "Play some old Hindi songs", "Remind me at 5 pm to call the plumber"],
  speaker: ["What's the weather?", "Play some music", "Stop", "Volume 4"],
  everyone: ["Dinner is ready", "Come here for a minute", "We're leaving in ten minutes"],
};
let to = "any", hearing = "", unclear = null;
const said = []; // this screen's conversation, newest first

/** Show a message on every screen and say it on every speaker that can. */
export async function tellEveryone(text) {
  const { hub } = S;
  await hub.save("message", { id: `${Date.now()}`, text, from: me.name, by: me.id, at: hub.now() });
  const failed = [];
  for (const s of hub.home.speakers.filter((x) => x.say)) await hub.step(sayStep(s, text)).catch(() => failed.push(s.name));
  return failed.length ? `On every screen, but ${failed.join(" and ")} didn't say it` : "Told everyone";
}

async function askSpeaker(s, text) {
  const r = await S.hub.step(commandStep(s, text), s.kind === "google");
  const reply = r?.responses?.map((x) => x.text).filter(Boolean).join(" ");
  // The speaker answers out loud itself, so this screen stays quiet.
  return reply ? { text: reply, by: s.name } : { text: `Asked ${s.name}: ${text}`, by: s.name, quiet: true };
}

const NEEDED = { text: "I can't answer that by myself yet. Connect Alexa, Google or an AI helper in Setup, Connections." };

/** Do one job and say how it went. */
async function perform(j, outside) {
  const { hub } = S, { shared, home } = hub, r = (text) => ({ text });
  switch (j.do) {
    case "say": return r(j.text);
    case "turn": await hub.turn(j.on, j.ids); return r(j.text);
    case "call": {
      if (j.guard && outside) return r("Doors can't be unlocked from outside");
      if (j.guard && !(await S.guard())) return r("That needs the PIN");
      await hub.call(j.domain, j.service, j.data, j.ids);
      return r(j.text);
    }
    case "climate": {
      const off = j.ids.filter((id) => hub.states.get(id).state === "off");
      if (off.length) await hub.turn(true, off);
      await hub.call("climate", "set_temperature", { temperature: j.temperature }, j.ids);
      return r(j.text);
    }
    case "scene": await hub.call(domain(j.id), "turn_on", {}, j.id); return r(`${nameOf(hub.states.get(j.id))} is on`);
    case "moment": return r(await startMoment(j.which, j.scene));
    case "timer": await addTimer(j.minutes, j.label); return r(`${j.label ? `${j.label}: ` : ""}${spanText(j.minutes)}, starting now`);
    case "later": await hub.save("timers", [...shared.timers, { id: `${Date.now()}`, label: j.text, end: j.at + hub.skew, by: me.id, text: j.text }].sort((a, b) => a.end - b.end)); return r(`I'll ${j.text} at ${clockText(new Date(j.at))}`);
    case "stopTimers": {
      const gone = shared.timers.filter((t) => !j.label || t.label.toLowerCase().includes(j.label));
      if (!gone.length) return r("There's no timer like that");
      await hub.save("timers", shared.timers.filter((t) => !gone.includes(t)));
      return r(gone.length === 1 ? `Stopped: ${gone[0].label}` : `Stopped ${gone.length} timers`);
    }
    case "alarm": await saveAlarm({ time: j.time, days: j.days, date: j.date, label: j.label }); { const [h, m] = j.time.split(":"), d = new Date(); d.setHours(h, m); return r(`${j.label === "Alarm" ? "Alarm" : j.label}, ${clockText(d)}${j.days.length === 7 ? " every day" : j.days.length ? " on those days" : ""}`); }
    case "cancelAlarm": {
      const gone = shared.alarms.filter((a) => !j.at || a.time === j.at);
      if (!gone.length) return r("There's no alarm like that");
      for (const a of gone) if (a.lights || a.speaker) await hub.removeRoutine(`hs_alarm_${a.id}`).catch(() => {});
      await hub.save("alarms", shared.alarms.filter((a) => !gone.includes(a)));
      return r(gone.length === 1 ? "Alarm cancelled" : `${gone.length} alarms cancelled`);
    }
    case "routine": {
      if (["leave", "arrive"].includes(j.when) && !knowsWho(hub)) return r("I can't tell who's home yet. Connect everyone's phone in Setup, Connections.");
      const jobs = understand(j.text, hub, { room: me.room, always: true }), actions = jobs.flatMap((x) => (x.do === "turn" ? turnSteps(x.on, x.ids, shared.buttons, home.speakers)
        : x.do === "scene" ? [{ action: `${domain(x.id)}.turn_on`, target: { entity_id: x.id } }]
        : x.do === "call" ? [{ action: `${x.domain}.${x.service}`, target: { entity_id: x.ids }, data: x.data || {} }] : x.do === "climate" ? [{ action: "climate.set_temperature", target: { entity_id: x.ids }, data: { temperature: x.temperature } }] : []));
      if (!actions.length) return r("Set that one up in Routines");
      await hub.saveRoutine(`hs_${Date.now().toString(36)}`, routine({ when: j.when || "time", time: j.time, days: j.days, what: j.text[0].toUpperCase() + j.text.slice(1), actions }));
      return r(`Saved as a routine: ${j.text}${j.when ? ` ${WHEN[j.when]}` : ""}`);
    }
    case "add": {
      const list = home.lists.find((id) => /shop|groc/i.test(id)) || home.lists[0];
      if (!list) return r("Start a shopping list first, on the Today page");
      for (const i of j.items) await hub.addItem(list, i);
      return r(`Added ${j.items.join(", ")}`);
    }
    case "tick": {
      for (const list of home.lists) { const i = (hub.items.get(list) || []).find((x) => x.status !== "completed" && x.summary.toLowerCase().includes(j.item.replace(/^the /, ""))); if (i) { await hub.tickItem(list, i, true); return r(`Ticked off ${i.summary}`); } }
      return r(`${j.item} isn't on the list`);
    }
    case "note": await hub.save("notes", [{ id: `${Date.now()}`, text: j.text, from: me.name, at: hub.now() }, ...shared.notes].slice(0, 20)); return r("Note saved");
    case "clearNotes": await hub.save("notes", []); return r("Notes cleared");
    case "everyone": return r(await tellEveryone(j.text));
    case "speaker": return askSpeaker(hub.speaker(j.device), j.text);
    case "play": { const s = hub.player(); return s ? askSpeaker(s, j.text) : NEEDED; }
    case "stop": case "snooze": {
      hush();
      const now = new Date(hub.now()), t = shared.timers.filter((x) => x.end <= +now), a = shared.alarms.filter((x) => alarmDue(x, now));
      if (t.length) await hub.save("timers", shared.timers.filter((x) => !t.includes(x)));
      if (a.length) await hub.save("alarms", a.reduce((l, x) => alarmDone(l, x.id, now), shared.alarms));
      if (!t.length && !a.length) return j.do === "stop" && hub.player() ? askSpeaker(hub.player(), "stop") : r("Nothing is ringing");
      if (j.do === "snooze") { await addTimer(j.minutes, [...a, ...t][0].label); return r(`Again in ${spanText(j.minutes)}`); }
      return { text: "Stopped", quiet: true };
    }
    case "go": setTimeout(() => S.go(j.to), 0); return { text: "Here it is", quiet: true };
    case "open": setTimeout(() => (S.hub.sample ? toast(j.text) : (location.href = j.url)), 600); return r(j.text);
    default: {
      const own = await hub.converse(j.text).catch((e) => { if (e.message === "offline") throw e; return { understood: false }; });
      if (own.understood) return { text: own.text, by: own.by };
      const s = hub.helper();
      return s ? askSpeaker(s, j.text) : NEEDED;
    }
  }
}

/** Handle whatever was said. `aloud` means it was spoken, so the answer is spoken too. */
export async function handle(text, aloud, outside) {
  if (!(text = text.trim())) return;
  const turn = { you: text, reply: "", by: "" }, { hub } = S;
  said.unshift(turn);
  said.length = Math.min(said.length, 30);
  S.draw();
  let results = [];
  try {
    const s = hub.speaker(to);
    // "Which fan?" "Bedroom." finishes the earlier sentence.
    const room = unclear && hub.home.rooms.find((r) => text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/^(the|in the) /, "") === r.name.toLowerCase());
    const jobs = s ? [{ do: "speaker", device: s.device, text }] : to === "everyone" ? [{ do: "everyone", text }] : understand(room ? `${unclear} in the ${room.name}` : text, hub, { room: me.room, now: new Date(hub.now()) });
    unclear = jobs.length === 1 && jobs[0].do === "say" && /^Which /.test(jobs[0].text) ? text : null;
    for (const j of jobs) results.push(await perform(j, outside));
  } catch (e) { results.push({ text: e.message === "offline" ? "I'm not connected to your home right now" : `That didn't work: ${e.message}`, failed: true }); }
  results = results.filter(Boolean);
  turn.reply = results.map((r) => r.text).join(". ").replace(/([.?!])\./g, "$1");
  turn.by = [...new Set(results.map((r) => r.by).filter(Boolean))].join(", ");
  const loud = results.filter((r) => !r.quiet).map((r) => r.text).join(". ");
  if (aloud && me.talkBack && loud) speak(loud);
  if (S.view !== "talk") toast(turn.reply);
  S.draw();
}

/** Listen for one sentence and do it. */
export async function hearAndDo() {
  if (hearing) return stopListening();
  if (!canListen()) return;
  hearing = "Listening";
  S.hearing = true;
  S.draw();
  window.kioskSatellite?.setInteractionActive?.(true, "voice");
  try {
    const text = await listen((part) => { hearing = part; const n = document.querySelector("[data-hearing]"); if (n) n.textContent = part; });
    hearing = "";
    await handle(text, true);
  } catch (e) { hearing = ""; if (e.message !== "stopped") toast(e.message[0].toUpperCase() + e.message.slice(1)); S.draw(); }
  S.hearing = false;
  window.kioskSatellite?.setInteractionActive?.(false, "voice");
}
export const forget = () => { said.length = 0; unclear = null; };

export function talkView() {
  const { hub } = S, s = hub.speaker(to);
  if (!s && to !== "everyone") to = "any";
  const kind = s ? "speaker" : to;
  const send = (text) => { S.draft.words = ""; handle(text); };
  return [page("Talk",
    el("form", { class: "ask", onsubmit: (ev) => { ev.preventDefault(); if (S.draft.words.trim()) send(S.draft.words); } },
      canListen() && el("button", { type: "button", class: `mic${hearing ? " on" : ""}`, "data-key": "mic", "aria-label": hearing ? "Stop listening" : "Speak", onclick: hearAndDo }, icon("mic")),
      hearing ? el("p", { class: "hearing", "data-hearing": "", role: "status" }, hearing)
        : field("words", { any: "Ask for anything", everyone: "Shown on every screen and said on every speaker", speaker: `What should ${s?.name} hear?` }[kind], { placeholder: { any: "Turn on the bedroom fan and play some jazz", everyone: "Dinner is ready", speaker: "Turn off the TV" }[kind], class: "large", enterkeyhint: "send" }),
      hearing ? button("Type instead", () => { stopListening(); setTimeout(() => document.getElementById("words")?.focus(), 50); }) : el("button", { class: "go", "data-key": "send" }, kind === "everyone" ? "Tell" : "Ask")),
    choose("Who", [["any", "Whoever can"], ...hub.home.speakers.map((x) => [x.device, x.name]), ["everyone", "Everyone"]], to, (v) => { to = v; S.draw(); }),
    said.length
      ? el("ul", { class: "talked", "aria-live": "polite" }, said.map((t) => el("li", {}, el("p", {}, t.you), el("p", { class: "reply" }, t.reply || "Working on it"), t.by && el("p", { class: "note" }, `Answered by ${t.by}`))))
      : el("div", { class: "pick" }, TRY[kind].map((p) => button(p, () => send(p)))),
    !canListen() && el("p", { class: "note" }, window.isSecureContext ? "To talk instead of typing, use the keyboard's microphone, or connect listening in Setup, Connections." : "To talk instead of typing, use the keyboard's microphone. The Speak button needs the page opened as localhost, or the small window from Setup."))];
}

