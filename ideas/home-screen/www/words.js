// Turns what someone said into jobs, using the home as it is now. No network and no drawing.
// Whatever isn't understood here comes back as { do: "else" }, and Home Assistant, an AI helper or a speaker gets it.
import { alerts, domain, isOn, nameOf, nextAlarm, senses } from "./model.js";

const NUMBERS = Object.fromEntries("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((w, i) => [w, i]));
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const COLOURS = { red: [255, 60, 40], orange: [255, 140, 30], yellow: [255, 210, 60], green: [70, 220, 90], blue: [60, 110, 255], purple: [170, 80, 255], pink: [255, 100, 170] };
const WHITES = { warm: 2700, "warm white": 2700, neutral: 4000, white: 4000, cool: 6500, "cool white": 6500, daylight: 6500 };
const LINKS = { youtube: "https://www.youtube.com/", netflix: "https://www.netflix.com/browse", "prime video": "https://www.primevideo.com/", hotstar: "https://www.hotstar.com/", spotify: "https://open.spotify.com/", maps: "https://www.google.com/maps" };
const PAGES = { "shopping list": "today", calendar: "today", timers: "today", alarms: "today", today: "today", cameras: "house", house: "house", ideas: "ideas", suggestions: "ideas", activity: "house", routines: "routines", scenes: "routines", setup: "setup", settings: "setup", connections: "connect", "floor plan": "plan", plan: "plan", home: "home", rooms: "plan" };
// Everyday Hindi in English or Hindi letters, for switching things on and off.
const HINDI = [[/लाइट|लाईट|बत्ती|\bbatti\b/g, "light"], [/पंखा|पंखे|\bpank?ha\b|\bpankhe\b/g, "fan"], [/एसी|ए सी/g, "ac"], [/पर्दे|परदे|पर्दा|\bparde?\b|\bparda\b/g, "curtains"], [/बेडरूम/g, "bedroom"], [/किचन|रसोई|\brasoi\b/g, "kitchen"], [/हॉल/g, "hall"], [/बाथरूम/g, "bathroom"], [/सब कुछ|सभी|सारी|सारे|\bsab kuch\b|\bsaare?\b|\bsaari\b/g, "all"], [/टीवी/g, "tv"], [/गीजर|गीज़र/g, "geyser"]];

const words = (n) => `${n}`.toLowerCase().normalize("NFC").replace(/['’]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const list = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
const ID = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "twenty five" to 25, wherever it is in the sentence. */
export function digits(text) {
  return text.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[ -](one|two|three|four|five|six|seven|eight|nine))?\b/g, (_, a, b) => TENS[a] + (b ? NUMBERS[b] : 0))
    .replace(/\b[a-z]+\b/g, (w) => (Object.hasOwn(NUMBERS, w) ? NUMBERS[w] : w));
}

function clean(text) {
  let t = ` ${text.toLowerCase()} `.replace(/([ap])\.\s?m\b\.?/g, "$1m").replace(/[“”"?!।]/g, " ").replace(/[.](?!\d)/g, " ").replace(/['’]/g, "").replace(/%/g, " percent ").replace(/\s+/g, " ").trim();
  t = t.replace(/^(?:(?:hey|ok|okay|hi) )?(?:home|computer)[, ]+(?=\S)/, "").replace(/^(?:please |can you |could you |would you |will you |i want you to |i want to |kindly )+/, "").replace(/[, ]+(?:please|now|for me|right now)$/, "");
  for (const [re, w] of HINDI) t = t.replace(re, w);
  // "bedroom ka fan band karo" is "turn off bedroom fan"
  const said = t.match(/^(.*?)\s*(?:ko\s+|को\s+)?(band|bandh|bujha|off|बंद|बन्द|बुझा|chalu|chala|jala|on|चालू|चला|जला|ऑन|ऑफ)\s*(?:kar|कर|kardo|karo|do|दो|दीजिए|de)[\p{L}\p{M} ]*$/u);
  if (said) t = `turn ${/^(b|off|ब|ऑफ)/.test(said[2]) ? "off" : "on"} ${said[1].replace(/\b(ka|ki|ke)\b|(^|\s)(का|की|के)(?=\s)/g, " ")}`.replace(/\s+/g, " ").trim();
  return digits(t);
}

const SPAN = String.raw`(?:(\d+(?:\.\d+)?|half an|an|a) ?(hours?|hrs?|minutes?|mins?|seconds?|secs?)(?: and (?:a )?(half|\d+)(?: ?(minutes?|mins?|seconds?))?)?)`;
/** Minutes in "10 minutes", "half an hour", "an hour and 20 minutes", "1 and a half hours". */
function minutes(t) {
  t = t.replace(/(\d+) and a half (hour|minute)s?/, (_, n, u) => `${Number(n) + 0.5} ${u}s`);
  const m = t.match(new RegExp(SPAN));
  if (!m) return null;
  const unit = (u) => (/^h/.test(u) ? 60 : /^s/.test(u) ? 1 / 60 : 1), n = m[1] === "half an" ? 0.5 : /^an?$/.test(m[1]) ? 1 : Number(m[1]);
  return n * unit(m[2]) + (m[3] === "half" ? unit(m[2]) / 2 : m[3] && m[4] ? Number(m[3]) * unit(m[4]) : 0);
}
export const spanText = (min) => { const h = Math.floor(min / 60), m = Math.floor(min % 60), s = Math.round((min * 60) % 60); return [h && count(h, "hour"), m && count(m, "minute"), s && !h && count(s, "second")].filter(Boolean).join(" ") || "0 seconds"; };

const CLOCK = String.raw`(?:(\d{1,2})(?:[:. ](\d{2}))? ?(am|pm|oclock)?|(noon|midnight)|(half|quarter) (past|to) (\d{1,2}) ?(am|pm)?)`;
/** The next moment the clock shows what was said. Without am or pm, `morning` picks am and otherwise it's whichever comes first. */
function moment(t, now, morning) {
  const m = t.match(new RegExp(`\\b(?:at|for|by|to)\\b(?: about| around)? ${CLOCK}(?! ?(?:minute|min|hour|hr|sec|percent|degree))\\b`)) || t.match(/\b(\d{1,2})(?:[:. ](\d{2}))? ?(am|pm)\b/);
  if (!m) return null;
  let h, min = 0, half = m[3] || m[8];
  if (m[4]) { h = m[4] === "noon" ? 12 : 0; half = "set"; }
  else if (m[5]) { h = Number(m[7]); min = m[5] === "half" ? 30 : 15; if (m[6] === "to") { h -= 1; min = 60 - min; } }
  else { h = Number(m[1]); min = Number(m[2] || 0); }
  if (h > 23 || min > 59) return null;
  if (/\b(evening|tonight|night|afternoon)\b/.test(t) && !(h === 12 && /night/.test(t))) half = "pm";
  else if (/\bmorning\b/.test(t)) half = "am";
  if (half === "pm" && h < 12) h += 12;
  if (half === "am" && h === 12) h = 0;
  const d = new Date(now);
  d.setHours(h, min, 0, 0);
  const tomorrow = /\btomorrow\b/.test(t);
  if (tomorrow) d.setDate(d.getDate() + 1);
  else if (d <= now) { if (!["am", "pm", "set"].includes(half) && !morning && h < 12 && now.getHours() < 24 && new Date(+d + 432e5) > now) d.setHours(h + 12); else d.setDate(d.getDate() + 1); }
  return { at: d, said: m[0], time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` };
}
function daysIn(t) {
  if (/\b(every ?day|daily|each day|every (morning|evening|night|afternoon))\b/.test(t)) return [...WEEK];
  if (/\bweekdays?\b/.test(t)) return WEEK.slice(0, 5);
  if (/\bweekends?\b/.test(t)) return WEEK.slice(5);
  return /\b(every|on|each)\b/.test(t) ? WEEK.filter((d) => new RegExp(`\\b${d}(?:s|day|days|sday|nesday|rsday|urday|urdays|sdays|nesdays|rsdays)?\\b`).test(t)) : [];
}
export const clockText = (d) => { const h = d.getHours() % 12 || 12, m = d.getMinutes(); return `${h}${m ? `:${String(m).padStart(2, "0")}` : ""} ${d.getHours() < 12 ? "am" : "pm"}`; };

const KIND = [[/\b(lights?|lamps?|bulbs?|tube ?lights?)\b/, "light", "light"], [/\bfans?\b/, "fan", "fan"], [/\b(acs?|a c|air ?con(ditioner|ditioning)?s?)\b/, "climate", "AC"], [/\b(curtains?|blinds?|shades?|shutters?)\b/, "cover", "curtain"], [/\b(plugs?|switch(es)?)\b/, "switch", "plug"], [/\b(locks?|doors?)\b/, "lock", "lock"], [/\b(vacuum|robot)\b/, "vacuum", "vacuum"]];

/** The things meant by "the bedroom fan", "all lights" or "everything". A string back is a question to ask. */
export function find(phrase, hub, here, kinds) {
  let t = ` ${words(phrase)} `.replace(/ (?:the|my|our|your|in|on|of|at|all|both|please|a|an|every|this|that|to) (?=(?:the|my|our|your|in|on|of|at|all|both|please|a|an|every|this|that|to) )/g, " ").replace(/ (?:the|my|our|your|in|on|of|at|both|please|a|an|this|that|to)(?= )/g, "");
  const all = / (all|every|everything|sab) /.test(t);
  t = t.replace(/ (all|every) /, " ");
  const rooms = hub.home.rooms.filter((r) => r.id !== "_none").map((r) => ({ r, n: words(r.name) })).sort((a, b) => b.n.length - a.n.length);
  let room = rooms.find(({ n }) => t.includes(` ${n} `) || t.includes(` ${n.replace(/ room$/, "")} `) || t.includes(` ${n.replace(/ /g, "")} `));
  // "Hall light" may be a thing's own name, so the words are kept for matching names too.
  const whole = t.trim();
  if (room) t = [room.n, room.n.replace(/ /g, ""), room.n.replace(/ room$/, "")].reduce((s, n) => s.replace(` ${n} `, " "), t);
  if (/ (here|room) /.test(t) && !room && here) room = rooms.find(({ r }) => r.id === here);
  const rest = t.replace(/ (here|room) /g, " ").trim();
  const things = (r) => (r ? [r.r] : hub.home.rooms).flatMap((x) => x.devices).map((id) => hub.states.get(id)).filter((e) => e && (!kinds || kinds.includes(domain(e.id))));
  const inRoom = things(room);
  if (!rest || /^(everything|it all|things)$/.test(rest)) return room || all ? inRoom.filter((e) => (kinds && !kinds.includes("light") ? kinds : ["light", "fan", "climate"]).includes(domain(e.id))) : [];
  // Its exact name first, then any thing whose name has all the words.
  const named = [things(null).filter((e) => words(nameOf(e)) === whole), inRoom.filter((e) => words(nameOf(e)) === rest), inRoom.filter((e) => rest.split(" ").every((w) => words(nameOf(e)).split(" ").some((n) => n === w || `${n}s` === w)))].find((l) => l.length) || [];
  const kind = KIND.find(([re]) => re.test(rest)), plural = all || /\b(lights|lamps|bulbs|fans|acs|curtains|blinds|plugs|switches|locks|doors|shades|shutters)\b/.test(rest);
  const generic = kind && !rest.replace(kind[0], "").trim();
  if (generic) {
    const same = inRoom.filter((e) => domain(e.id) === kind[1]);
    // "The bedroom lamp" is the one called a lamp; "the bedroom light" is any light there.
    const lamp = !plural && /^(lamp|bulb|tube ?light)$/.test(rest) && same.filter((e) => words(nameOf(e)).includes(rest));
    if (lamp?.length === 1) return lamp;
    if (room || plural || same.length < 2) return same;
    const where = (e) => hub.home.rooms.find((r) => r.devices.includes(e.id))?.name, mine = same.filter((e) => hub.home.rooms.find((r) => r.id === here)?.devices.includes(e.id));
    const places = [...new Set(same.map(where))];
    return mine.length ? mine : places.length < 2 ? same : `Which ${kind[2]}: ${places.slice(0, -1).join(", ")} or ${places.at(-1)}?`;
  }
  if (named.length > 1 && !plural && !room) { const mine = named.filter((e) => hub.home.rooms.find((r) => r.id === here)?.devices.includes(e.id)); return mine.length ? mine : named; }
  return named;
}

/** "Bedroom Fan", without saying the room twice or naming a room it isn't in. */
export function placed(hub, e) {
  const r = hub.home.rooms.find((x) => x.id !== "_none" && x.devices.includes(e.id)), n = nameOf(e);
  return !r || words(n).startsWith(words(r.name)) ? n : `${r.name} ${n}`;
}
const called = (l) => (l.length === 1 ? nameOf(l[0]) : l.every((e) => domain(e.id) === "light") ? count(l.length, "light") : count(l.length, "thing"));

/** Everything worth knowing before going out, or before bed. */
export function leaving(hub, now = new Date()) {
  const plugs = new Set(["switch"]), ids = [...new Set(hub.home.rooms.flatMap((r) => r.devices))].map((id) => hub.states.get(id)).filter(Boolean);
  const day = hub.forecast[0], next = hub.events.find((e) => !e.allDay && new Date(e.start) > now && new Date(e.start) - now < 12 * 36e5);
  return {
    on: ids.filter((e) => isOn(e) && ["light", "fan", "climate"].includes(domain(e.id))),
    plugs: ids.filter((e) => isOn(e) && plugs.has(domain(e.id)) && !hub.shared.prefs.keep?.includes(e.id)),
    vacuums: ids.filter((e) => domain(e.id) === "vacuum" && ["docked", "idle"].includes(e.state)),
    open: alerts(hub.states).filter((a) => !a.urgent && /open$|unlocked$|jammed$/.test(a.text)).map((a) => a.text),
    locks: ids.filter((e) => domain(e.id) === "lock" && e.state !== "locked" && e.state !== "unavailable"),
    rain: day && (day.rain >= 40 || /rain|pour|lightning/.test(day.sky)) ? (day.rain ? `${day.rain}% chance of rain today` : "Rain today") : null,
    next,
  };
}
export const people = (hub) => [...hub.states.values()].filter((e) => domain(e.id) === "person").map((e) => ({ id: e.id, name: nameOf(e), home: e.state === "home", where: e.state === "home" ? "Home" : ["not_home", "unknown", "unavailable"].includes(e.state) ? "Out" : e.state }));

const SKY = { "clear-night": "clear", partlycloudy: "partly cloudy", "lightning-rainy": "stormy", exceptional: "unusual" };
function weather(hub, t, now) {
  const w = hub.home.weather && hub.states.get(hub.home.weather), i = /tomorrow/.test(t) ? 1 : 0, day = hub.forecast[i], sky = (s) => SKY[s] || s;
  if (!w && !day) return null;
  if (/rain|umbrella/.test(t)) return !day ? null : day.rain >= 40 || /rain|pour/.test(day.sky) ? `Yes, rain is likely ${i ? "tomorrow" : "today"}${day.rain ? `, ${day.rain}%` : ""}` : `Rain isn't likely ${i ? "tomorrow" : "today"}`;
  const about = day && `${i ? "Tomorrow" : "Today"}: ${sky(day.sky)}, up to ${Math.round(day.high)}°${day.low == null ? "" : `, down to ${Math.round(day.low)}°`}`;
  return i || !w ? about : `${Math.round(w.attr.temperature)}° and ${sky(w.state)}${about ? `. ${about}` : ""}`;
}
function plans(hub, tomorrow, now) {
  const d = new Date(now); if (tomorrow) d.setDate(d.getDate() + 1);
  const l = hub.events.filter((e) => ID(new Date(e.start)) === ID(d)), when = tomorrow ? "tomorrow" : "today";
  return l.length ? `${tomorrow ? "Tomorrow" : "Today"}: ${list(l.map((e) => (e.allDay ? e.name : `${e.name} at ${clockText(new Date(e.start))}`)))}` : `Nothing planned ${when}`;
}
const shopping = (hub) => hub.home.lists.find((id) => /shop|groc/i.test(id)) || hub.home.lists[0];
const toBuy = (hub) => (hub.items.get(shopping(hub)) || []).filter((i) => i.status !== "completed").map((i) => i.summary);

/** The morning summary, as sentences. */
export function brief(hub, now = new Date()) {
  const l = toBuy(hub), out = leaving(hub, now);
  return [weather(hub, "", now), plans(hub, false, now), l.length > 0 && `${count(l.length, "thing")} on the shopping list`, out.open.length > 0 && list(out.open), ...hub.shared.notes.slice(0, 2).map((n) => `Note${n.from ? ` from ${n.from}` : ""}: ${n.text}`)].filter(Boolean).join(". ");
}

/** Answers this screen already knows. */
function answer(t, hub, here, now, raw) {
  if (/^(whats|what is|tell me) (the )?time|^what time is it/.test(t)) return `It's ${clockText(now)}`;
  if (/^(whats|what is) (the |todays )?(date|day)|^what day is it/.test(t)) return `It's ${now.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })}`;
  if (/^(brief me|give me (a|my) (brief|briefing|summary)|whats my day like|how does my day look|good morning brief)/.test(t)) return brief(hub, now);
  if (/\b(weather|forecast|umbrella)\b|\b(will|is|going) (it )?(to )?rain/.test(t) && !/\b(next week|in [a-z]+|weekend)\b/.test(t.replace(/\bin (the )?(morning|evening)\b/, ""))) return weather(hub, t, now);
  if (/^(whats|what is|what do i have|do i have (anything|something)|anything) (on )?(planned|my calendar|the calendar|on)?.*\b(calendar|schedule|agenda|planned|today|tomorrow)\b/.test(t)) return plans(hub, /tomorrow/.test(t), now);
  if (/(whats|what is|read|show).*(shopping|grocery) list|what (do we|should i) (need|buy)/.test(t)) { const l = toBuy(hub); return l.length ? `On the shopping list: ${list(l)}` : "The shopping list is empty"; }
  if (/^(who is|whos|is (anyone|anybody|someone)) (at )?home/.test(t)) { const p = people(hub), h = p.filter((x) => x.home).map((x) => x.name); return !p.length ? "I can't tell who's home yet. Connect everyone's phone in Setup, Connections." : h.length ? `${list(h)} ${h.length === 1 ? "is" : "are"} home` : "Nobody's home"; }
  if (/\b(electricity|power|energy|units)\b/.test(t) && /^(how much|whats|what is|how many)/.test(t)) {
    const sum = (k) => [...hub.used.values()].reduce((n, u) => n + u[k], 0), watts = [...hub.states.values()].filter((e) => domain(e.id) === "sensor" && e.attr.device_class === "power" && Number(e.state) > 0).reduce((n, e) => n + Number(e.state) * (/^kw$/i.test(e.attr.unit_of_measurement) ? 1000 : 1), 0), k = /month/.test(t) ? "month" : "today", p = hub.shared.prefs.price;
    if (hub.used.size && !/\bnow\b/.test(raw || "")) return `${sum(k).toFixed(1)} units ${k === "month" ? "this month" : "today"}${p ? `, about ${Math.round(sum(k) * p)} ${hub.info.currency === "INR" || !hub.info.currency ? "rupees" : hub.info.currency}` : ""}${watts ? `. Right now ${Math.round(watts)} watts` : ""}`;
    return watts ? `${Math.round(watts)} watts right now` : "Nothing here measures electricity yet. A plug that measures power would.";
  }
  if (/(how long|how much time).*(timer|left)|timer.*left/.test(t)) return hub.shared.timers.length ? list(hub.shared.timers.map((x) => `${spanText(Math.max(0, (x.end - +now) / 60000))} left on ${x.label}`)) : "No timers are running";
  if (/^(what|when|is|are|do|which).*\balarms?\b/.test(t)) { const a = nextAlarm(hub.shared.alarms, now); return a ? `Your next alarm is at ${clockText(a.at)}${ID(a.at) === ID(now) ? " today" : ID(a.at) === ID(new Date(+now + 864e5)) ? " tomorrow" : ` on ${a.at.toLocaleDateString("en", { weekday: "long" })}`}` : "No alarms are set"; }
  if (/^(what|whats|which|is|are|did i leave).*\b(still on|left on|leave anything on|leave .*on|anything on|things are on|devices are on|lights are on|any lights on|lights on|everything off)\b/.test(t) || t === "whats on") { const l = leaving(hub, now).on.filter((e) => !/light/.test(t) || domain(e.id) === "light"); return l.length ? `On now: ${list(l.map((e) => placed(hub, e)))}` : /light/.test(t) ? "No lights are on" : "Everything is off"; }
  if (/^(are|is).*\b(doors?|windows?|house|home)\b.*\b(open|closed|shut|secure|locked|unlocked|safe)\b/.test(t)) {
    const what = t.replace(/^(are|is) /, "").replace(/\b(open|closed|shut|secure|locked|unlocked|safe|any|all)\b/g, "").trim();
    const l = [...hub.states.values()].filter((e) => (domain(e.id) === "lock" || ["door", "window", "garage_door", "opening"].includes(e.attr.device_class)) && (/^(the )?(doors?|windows?|house|home)$/.test(what) || words(nameOf(e)).includes(words(what.replace(/^the /, "")))));
    if (!l.length) return null;
    const bad = l.filter((e) => (domain(e.id) === "lock" ? e.state !== "locked" : e.state === "on"));
    return bad.length ? list(bad.map((e) => `${nameOf(e)} is ${domain(e.id) === "lock" ? "unlocked" : "open"}`)) : list(l.map((e) => `${nameOf(e)} is ${domain(e.id) === "lock" ? "locked" : "closed"}`));
  }
  if (/\b(temperature|humidity|how (hot|warm|cold))\b/.test(t) && !/^(set|make|turn)/.test(t)) {
    if (/outside|outdoor/.test(t)) return weather(hub, "", now);
    const r = hub.home.rooms.filter((x) => t.includes(words(x.name)) || (x.id === here && !hub.home.rooms.some((y) => t.includes(words(y.name)))));
    const feel = (r.length ? r : hub.home.rooms).map((x) => [x.name, senses(x.senses.map((id) => hub.states.get(id)).filter(Boolean)).split(", ").filter((s) => /\d/.test(s)).join(", ")]).filter(([, s]) => s);
    return feel.length ? feel.map(([n, s]) => `${n}: ${s}`).join(". ") : null;
  }
  const is = t.match(/^(?:is|are) (.+?) (on|off|running|playing)$/);
  if (is) { const l = find(is[1], hub, here); if (typeof l !== "string" && l.length) { const on = l.filter(isOn); return on.length ? `Yes, ${l.length === 1 ? `${nameOf(l[0])} is` : `${on.length} of ${l.length} are`} on`.replace(/^Yes/, is[2] === "off" ? "No" : "Yes") : `${is[2] === "off" ? "Yes" : "No"}, ${l.length === 1 ? `${nameOf(l[0])} is` : "they're all"} off`; } }
  return null;
}

/** One job from one sentence, or null. */
function one(raw, hub, here, now, always) {
  const t = clean(raw), s = hub.home.speakers, out = (o) => o, say = (text) => ({ do: "say", text });
  if (!t) return null;
  let m;
  const by = (n) => s.find((x) => words(x.name) === n) || (/^(alexa|echo|amazon)$/.test(n) ? s.find((x) => x.kind === "alexa") : /^(google|assistant|google assistant)$/.test(n) ? s.find((x) => x.kind === "google") : null);
  // the speakers, by name
  if ((m = t.match(/^(?:hey |ok |okay )?(alexa|echo|google|google assistant)[, ]+(.+)$/)) || (m = t.match(/^(?:ask|tell|get|have) (.+?) (?:to|that|for|about|if|whether) (.+)$/)) || (m = t.match(/^(?:ask|tell|get|have) (alexa|echo|google|google assistant) (.+)$/))) {
    const x = by(m[1]);
    if (x) return out({ do: "speaker", device: x.device, text: m[2] });
    if (/^(alexa|echo|google|google assistant)$/.test(m[1])) return say(`${/google/.test(m[1]) ? "Google" : "Alexa"} isn't connected yet. Open Setup, then Connections.`);
  }
  if ((m = t.match(/^(.+) (?:on|using|with|from) (alexa|echo|google)$/)) && by(m[2])) return { do: "speaker", device: by(m[2]).device, text: m[1] };
  // everyone, and notes
  const spoken = raw.trim().replace(/[?.!]+$/, "");
  if ((m = spoken.match(/^(?:please )?(?:tell every(?:one|body)|announce|broadcast|let every(?:one|body) know)(?: that| to say)?[,:]? (.+)$/i))) return { do: "everyone", text: m[1][0].toUpperCase() + m[1].slice(1) };
  if ((m = spoken.match(/^(?:please )?(?:leave|write|make|take|add) (?:a )?note(?: for (?:every(?:one|body)))?(?: saying| that| to say)?[,:]? (.+)$/i)) || (m = spoken.match(/^note(?: that|:) (.+)$/i))) return { do: "note", text: m[1][0].toUpperCase() + m[1].slice(1) };
  if (/^(clear|delete|remove) (the |all |all the )?notes?$/.test(t)) return { do: "clearNotes" };
  // stop, timers and alarms
  if (/^(stop|quiet|be quiet|shut up|enough|dismiss|silence)( it| that| the (alarm|timer|music))?$/.test(t)) return /music/.test(t) ? media("media_pause", "Paused") : { do: "stop" };
  if ((m = t.match(/^(?:cancel|stop|delete|clear|remove|turn off) (?:the |my |all |all the |all my )?(.*?) ?timers?$/))) return { do: "stopTimers", label: m[1] };
  if (/^snooze/.test(t)) return { do: "snooze", minutes: minutes(t) || 9 };
  if (/\btimer\b/.test(t) || /^count ?down/.test(t)) {
    const n = minutes(t);
    if (n) { const label = t.replace(new RegExp(SPAN.replace("(?:(", "(?:(?:and )?("), "g"), "").replace(/\b(set|start|put|on|a|an|the|timer|countdown|count down|for|of|called|named|begin|my|minutes?|new)\b/g, " ").replace(/\s+/g, " ").trim(); return { do: "timer", minutes: n, label: label && label[0].toUpperCase() + label.slice(1) }; }
    if (/^(set|start)/.test(t)) return say("For how long? Try: timer for 10 minutes");
  }
  if (/^(cancel|delete|remove|turn off|clear|stop) (the |my |all |all my )?.*alarms?$/.test(t)) return { do: "cancelAlarm", at: moment(`at ${t}`, now, true)?.time };
  if (/\balarm\b|^wake (me|us)/.test(t) && !/^(what|whats|when|whens|is|are|do|which)\b/.test(t)) {
    const n = /\bin\b/.test(t) && minutes(t), a = n ? { at: new Date(+now + n * 6e4) } : moment(t, now, true);
    if (a) { const at = a.at, time = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`, days = daysIn(t); return { do: "alarm", time, days, date: days.length ? null : ID(at), label: /wake/.test(t) ? "Time to wake up" : "Alarm" }; }
    return say("What time? Try: wake me at 6:30");
  }
  if ((m = spoken.match(/^(?:please )?remind (?:me|us) (.+)$/i))) {
    const r = digits(m[1].toLowerCase()), n = /\bin\b/.test(r) && minutes(r), a = !n && moment(r, now), days = daysIn(r);
    const what = m[1].replace(/\b(in|at|by) (an?|half an|about|around)? ?[\w:.]+( and a half| and \w+)? ?(minutes?|mins?|hours?|hrs?|seconds?|a\.?m\.?|p\.?m\.?|o'?clock)?\b/i, "").replace(/\b(tomorrow|tonight|every ?day|on weekdays|every weekday|in the (morning|evening|afternoon))\b/gi, "").replace(/^\s*(to|that|about)\s+/i, "").replace(/\s+/g, " ").trim().replace(/^(to|that) /i, "");
    const label = what ? what[0].toUpperCase() + what.slice(1) : "Reminder";
    if (n) return { do: "timer", minutes: n, label };
    if (a) return { do: "alarm", time: a.time, days, date: days.length ? null : ID(a.at), label, soft: true };
    return say("When? Try: remind me at 5 pm to call the plumber");
  }
  // lists
  if ((m = spoken.match(/^(?:please )?(?:add|put) (.+?) (?:to|on|in|into) (?:the |my |our )?(?:shopping |grocery |groceries |to-?do )?list$/i)) || (m = spoken.match(/^(?:we(?:'re| are) out of|we need(?: to buy)?|i need to buy|buy) (.+)$/i)))
    return { do: "add", items: m[1].split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map((x) => x.replace(/^(some|a|an|the) /i, "").trim()).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)) };
  if ((m = t.match(/^(?:remove|delete|take|tick off|cross off|check off) (.+?) (?:from|off) (?:the |my |our )?(?:shopping |grocery )?list$/)) || (m = t.match(/^(?:i|we) (?:bought|got) (?:the |some )?(.+)$/))) return { do: "tick", item: m[1] };
  // moments, then scenes by name
  if (/^(im|we are|were|i am) (leaving|going out|heading out|off|going to work)|^(good ?bye|bye|see you)( home| house)?$/.test(t)) return { do: "moment", which: "leave" };
  if (/^(im|we are|were|i am) (home|back|back home)$/.test(t)) return { do: "moment", which: "back" };
  const scene = hub.home.scenes.find((id) => words(nameOf(hub.states.get(id))) === words(t.replace(/^(start|activate|run|turn on|switch on|set|do|begin) (the )?/, "").replace(/ (scene|mode)$/, "")));
  if (/^(good ?night|im going to (bed|sleep)|bed ?time|time for bed)$/.test(t)) return { do: "moment", which: "night", scene };
  if (scene) return { do: "scene", id: scene };
  // the robot vacuum
  const robots = [...hub.states.values()].filter((e) => domain(e.id) === "vacuum" && e.state !== "unavailable");
  if (robots.length) {
    const v = robots.find((e) => t.includes(words(nameOf(e)))) || robots[0], bot = "(?:robot(?: vacuum)?(?: cleaner)?|vacuum(?: cleaner)?|cleaner|cleaning|hoover|roomba)", call = (service, text, data) => ({ do: "call", domain: "vacuum", service, ids: [v.id], ...(data ? { data } : {}), text });
    const its = t.replace(words(nameOf(v)), "vacuum");
    if (new RegExp(`^(?:where is|wheres|find|locate) (?:the |my )?${bot}$`).test(its)) return v.attr.supported_features & 512 ? call("locate", "Listen for it") : say(`${nameOf(v)} is ${v.state.replace(/_/g, " ")}`);
    if (new RegExp(`^(?:send|bring|take|call) (?:the |my )?${bot} (?:back|home|to (?:the |its )?(?:dock|base|charger))|^(?:dock|charge) (?:the |my )?${bot}$|^${bot} (?:go )?(?:home|back)$`).test(its)) return call("return_to_base", `${nameOf(v)} is going home`);
    if (new RegExp(`^(?:stop|pause|turn off|switch off) (?:the |my )?${bot}$|^(?:turn|switch) (?:the |my )?${bot} off$`).test(its)) return v.attr.supported_features & 4 ? call("pause", `${nameOf(v)} is paused`) : call("return_to_base", `${nameOf(v)} is going home`);
    if (new RegExp(`^(?:is|whats|what is|hows|how is) (?:the |my )?${bot}`).test(its)) return say(`${nameOf(v)} is ${v.state.replace(/_/g, " ")}`);
    const start = new RegExp(`^(?:start|run|begin|turn on|switch on|resume) (?:the |my )?${bot}$|^(?:turn|switch) (?:the |my )?${bot} on$`).test(its) || /^(?:vacuum|clean|sweep|hoover|mop)(?: up)?(?: (?:the |my )?(?:house|home|floors?|everywhere|everything|place|flat))?$/.test(t) || /^(?:safai|saaf) (?:karo|kar do|shuru karo)$|^jhad(?:u|oo) (?:lagao|laga do|maro)$|सफाई|झाड़ू/.test(t);
    if (start) return call("start", `${nameOf(v)} is cleaning`);
    if ((m = t.match(/^(?:vacuum|clean|sweep|hoover|mop) (?:up )?(?:the |my )?(.+?)(?: floor)?$/))) {
      const r = hub.home.allRooms.find((x) => [words(x.name), words(x.name).replace(/ room$/, "")].includes(m[1]));
      if (r) return v.attr.supported_features & 16384 ? call("clean_area", `Cleaning ${r.name.toLowerCase()}`, { cleaning_area_id: [r.id] }) : say(`${nameOf(v)} can't pick rooms from here. Say "start the vacuum" to clean everywhere.`);
    }
  }
  // switching
  if ((m = t.match(/^(?:turn|switch|put|shut|power) (on|off)(?: (.+))?$/)) || (m = t.match(/^(?:turn|switch|put|shut|power) (.+) (on|off)$/)) || (m = t.match(/^(?:start) (?:the )?(.*(?:fan|ac|light)s?)$/) && [0, "on", t.replace(/^start /, "")])) {
    const [on, what] = /^(on|off)$/.test(m[1]) && !(m[2] === "on" || m[2] === "off") ? [m[1] === "on", m[2]] : [m[2] === "on", m[1]];
    if (!what) return null;
    // "the lights and the fan"
    const sets = what.split(/\s*,\s*|\s+and\s+/).map((w) => find(w, hub, here, ["light", "switch", "fan", "climate", "media_player"]));
    const ask = sets.find((x) => typeof x === "string"); if (ask) return say(ask);
    if (sets.some((x) => !x.length)) return null;
    const l = [...new Set(sets.flat())], change = l.filter((e) => always || isOn(e) !== on || e.attr.spoken);
    return !change.length ? say(`${l.length === 1 ? `${nameOf(l[0])} is` : "They're"} already ${on ? "on" : "off"}`) : { do: "turn", on, ids: change.map((e) => e.id), text: `${called(change)} ${on ? "on" : "off"}` };
  }
  if ((m = t.match(/^(open|close|shut|raise|lower) (.+)$/)) && /curtain|blind|shade|shutter/.test(m[2])) {
    const l = find(m[2], hub, here, ["cover"]), open = /open|raise/.test(m[1]);
    if (typeof l === "string") return say(l);
    if (l.length) return { do: "call", domain: "cover", service: open ? "open_cover" : "close_cover", ids: l.map((e) => e.id), text: `${open ? "Opening" : "Closing"} the curtains` };
  }
  if ((m = t.match(/^(lock|unlock) (.+)$/))) {
    const l = find(m[2], hub, here, ["lock"]);
    if (typeof l === "string") return say(l);
    if (l.length) return { do: "call", domain: "lock", service: m[1], ids: l.map((e) => e.id), guard: m[1] === "unlock", text: `${list(l.map(nameOf))} ${m[1]}ed` };
  }
  // brightness, colour, speed and temperature
  if ((m = t.match(/^(?:set|make|dim|brighten|change|turn|put|keep) (.+?) (?:to|at|on|into)? ?(\d+|half|full|max|maximum|minimum|low|medium|high)(?: ?(percent|degrees?|celsius))?$/)) || (m = t.match(/^(?:set|make|change|turn) (.+?) (?:to )?(warm white|cool white|red|orange|yellow|green|blue|purple|pink|warm|neutral|white|cool|daylight)$/))) {
    const l = find(m[1], hub, here, ["light", "fan", "climate", "media_player"]), v = m[2], n = { half: 50, full: 100, max: 100, maximum: 100, minimum: 5, low: 30, medium: 60, high: 100 }[v] ?? Number(v);
    if (typeof l === "string") return say(l);
    if (l.length) {
      const d = domain(l[0].id), ids = l.filter((e) => domain(e.id) === d).map((e) => e.id);
      if (l.some((e) => e.attr.spoken)) { const b = hub.shared.buttons.find((x) => x.id === l.find((e) => e.attr.spoken).id); return { do: "speaker", device: b.speaker, text: t }; }
      if (COLOURS[v] && d === "light") return { do: "call", domain: "light", service: "turn_on", data: { rgb_color: COLOURS[v] }, ids, text: `${called(l)} ${v}` };
      if (WHITES[v] && d === "light") return { do: "call", domain: "light", service: "turn_on", data: { color_temp_kelvin: WHITES[v] }, ids, text: `${called(l)} ${v}` };
      if (d === "climate" && n >= 16 && n <= 32) return { do: "climate", ids, temperature: n, text: `${called(l)} set to ${n}°` };
      if (Number.isFinite(n) && n <= 100 && d !== "climate") return { do: "call", domain: d, service: { light: "turn_on", fan: "set_percentage", media_player: "volume_set" }[d], data: { light: { brightness_pct: n }, fan: { percentage: n }, media_player: { volume_level: n / 100 } }[d], ids, text: `${called(l)} at ${n}%` };
    }
  }
  if (/^(dim|brighten)\b/.test(t) || /^(make it|its too|it is too|too) (dark|dim|bright|brighter|dimmer)/.test(t)) {
    const l = find(t.replace(/^(dim|brighten|make it|its too|it is too|too)|\b(dark|dim|bright|brighter|dimmer)\b/g, " ").trim() || "lights", hub, here, ["light"]), up = /brighten|brighter|dark|too dim/.test(t);
    if (typeof l !== "string" && l.filter(isOn).length) return { do: "call", domain: "light", service: "turn_on", data: { brightness_step_pct: up ? 25 : -25 }, ids: l.filter(isOn).map((e) => e.id), text: up ? "Brighter" : "Dimmer" };
  }
  if ((m = t.match(/^(?:make it |its too |it is too |too |i(?:m| am) (?:feeling )?(?:too )?)(cooler|colder|warmer|hot|cold|freezing|warm)\b(.*)$/))) {
    const cooler = /cooler|colder|hot|^warm$/.test(m[1]), all = find(m[2].trim() ? `ac ${m[2]}` : "acs", hub, here, ["climate"]), l = typeof all === "string" ? [] : all.filter((e) => isOn(e) && e.attr.temperature != null);
    if (l.length) return { do: "climate", ids: l.map((e) => e.id), temperature: l[0].attr.temperature + (cooler ? -1 : 1), text: `${called(l)} set to ${l[0].attr.temperature + (cooler ? -1 : 1)}°` };
    if (cooler) { const f = find("fans", hub, here, ["fan"]).filter((e) => !isOn(e)); if (here && f.length) return { do: "turn", on: true, ids: f.map((e) => e.id), text: `${called(f)} on` }; }
  }
  // music and watching
  function media(service, text) { const p = [...hub.states.values()].find((e) => domain(e.id) === "media_player" && ["playing", "paused"].includes(e.state)); return p ? { do: "call", domain: "media_player", service, ids: [p.id], text } : { do: "play", text: raw }; }
  if (/^(pause|pause (the |this )?(music|song|it))$/.test(t)) return media("media_pause", "Paused");
  if (/^(resume|continue|play|unpause)( (the |this )?(music|song|it))?$/.test(t) && [...hub.states.values()].some((e) => domain(e.id) === "media_player" && e.state === "paused")) return media("media_play", "Playing");
  if (/^(next|skip)( (the |this )?(song|track|one))?$/.test(t)) return media("media_next_track", "Next one");
  if (/^(previous|last|go back)( (song|track|one))?$/.test(t)) return media("media_previous_track", "Going back");
  if ((m = t.match(/^(?:play|search|find|open|show|watch) (?:for )?(.+) (?:on|in) youtube$/)) || (m = t.match(/^(?:open )?youtube (.+)$/))) return { do: "open", url: `https://www.youtube.com/results?search_query=${encodeURIComponent(m[1])}`, text: `YouTube: ${m[1]}` };
  if ((m = t.match(/^(?:open|launch|start|go to|watch) (.+)$/)) && LINKS[m[1]]) return { do: "open", url: LINKS[m[1]], text: `Opening ${m[1]}` };
  if ((m = t.match(/^(?:show|open|go to|take me to)(?: me)? (?:the |my |our )?(.+)$/))) {
    const room = hub.home.rooms.find((r) => words(r.name) === m[1]);
    if (room) return { do: "go", to: room.id };
    if (PAGES[m[1]]) return { do: "go", to: PAGES[m[1]] };
  }
  if (/^(play|put on|shuffle)\b/.test(t) || /^(volume|turn (it |the volume )?(up|down)|louder|quieter|turn the volume)/.test(t)) return { do: "play", text: t };
  const known = answer(t, hub, here, now, raw.toLowerCase());
  return known ? say(known) : null;
}

const VERB = "(?:turn|switch|set|play|pause|stop|vacuum|clean|send|open|close|lock|unlock|dim|brighten|make|start|add|put|tell|ask|remind|wake|announce|show|cancel|shut)";

/** Everything asked for in one go: "turn off the lights and play some jazz" is two jobs. */
export function understand(text, hub, { room, now = new Date(), always = false } = {}) {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return [];
  const low = clean(t);
  // By itself: "when everyone leaves, start the vacuum", "at sunset turn on the lamp"
  const cue = [["leave", "(?:when|whenever|once|after|if) (?:every ?(?:one|body)|we(?: all)?|i|nobody|no one)(?: has| have| am| are|s|re|m)? ?(?:leaves?|left|goes? out|gone|is home|is out|out|not home)(?: the)?(?: house| home)?"], ["arrive", "(?:when|whenever|once|if) (?:some ?(?:one|body)|any ?(?:one|body)|we|i) (?:comes? (?:back )?home|comes? back|gets? (?:back )?home|gets? back|arrives?(?: home)?|return(?:s)?(?: home)?)"], ["sunset", "(?:every day )?(?:at|when|after) (?:the )?(?:sun ?sets?|sun goes down|it gets dark)(?: every day)?"], ["sunrise", "(?:every day )?(?:at|when|after) (?:the )?(?:sun ?rises?|sun comes up)(?: every day)?"]]
    .map(([when, re]) => [when, low.match(new RegExp(`^${re},? (?:then )?(.+)$`)) || low.match(new RegExp(`^(.+?),? ${re}$`))]).find(([, m]) => m);
  if (cue) {
    const jobs = understand(cue[1][1], hub, { room, now, always: true });
    if (jobs.length && jobs.every((j) => ["turn", "call", "climate", "scene"].includes(j.do) && !j.guard)) return [{ do: "routine", when: cue[0], days: [...WEEK], text: cue[1][1] }];
  }
  // For a while: "turn on the geyser for 20 minutes"
  const spell = low.match(new RegExp(`^((?:turn|switch|put) on|start) (.+?) for ${SPAN}$`));
  if (spell && !/\b(timer|alarm)\b/.test(low)) {
    const [on] = understand(`turn on ${spell[2]}`, hub, { room, now, always: true });
    if (on?.do === "turn") return [on, { do: "later", at: +now + minutes(low.match(new RegExp(`for ${SPAN}$`))[0]) * 6e4, text: `turn off ${spell[2]}` }];
  }
  // Later: "turn off the fan in 20 minutes", "at 11 pm turn off the lights", "every day at 7 turn on the geyser"
  if (/\b(turn|switch|open|close|lock|start|good ?night|dim|set|vacuum|clean)\b/.test(low) && !/^(set|start).*\b(timer|alarm)\b|^(remind|wake|tell|ask|add|play|announce|leave|note|alexa|google)\b/.test(low)) {
    const wait = low.match(new RegExp(`\\b(?:in|after) ${SPAN}$`)) || low.match(new RegExp(`^(?:in|after) ${SPAN},? `)), at = !wait && /\bat\b|\b\d ?(am|pm)\b/.test(low) ? moment(low, now) : null;
    if (wait || (at && !/^at \d+$/.test(low))) {
      const rest = low.replace(wait ? wait[0] : at.said, " ").replace(/\b(every ?day|daily|(on |every )?weekdays?|(on |every )?weekends?|tomorrow|tonight|(in the |every )(morning|evening|night|afternoon)|(on|every) (mon|tues|wednes|thurs|fri|satur|sun)days?)\b/g, " ").replace(/\s+/g, " ").replace(/^[, ]+|[, ]+$/g, "");
      const jobs = rest && rest !== low ? understand(rest, hub, { room, now, always: true }) : [];
      // Already in the state asked for is fine: later it may not be.
      const real = jobs.length && jobs.every((j) => ["turn", "call", "climate", "scene", "moment"].includes(j.do) || (j.do === "say" && /already/.test(j.text)));
      const days = at ? daysIn(low) : [];
      if (real && !jobs.some((j) => j.guard)) return days.length ? [{ do: "routine", time: at.time, days, text: rest }] : [{ do: "later", at: wait ? +now + minutes(wait[0]) * 6e4 : +at.at, text: rest }];
    }
  }
  // Words for a person or a speaker stay whole.
  const whole = /^(please )?(tell|ask|announce|broadcast|remind|leave|write|note|add|buy|we need|let every|hey|ok|okay|alexa|google)\b/i.test(t);
  const parts = whole ? [t] : t.split(new RegExp(`(?:,? and then |,? then |,? and also |,? and |, )(?=(?:please )?${VERB}\\b)`, "i"));
  if (parts.length > 1) return parts.flatMap((p) => understand(p, hub, { room, now, always }));
  return [one(t, hub, room, now, always) || { do: "else", text: t }];
}

/** Things listed one per line, such as "Bedroom: ceiling light, fan, AC". */
export function readList(text) {
  const kind = (n) => (/\bfans?\b/i.test(n) ? "fan" : /\b(ac|air ?con\w*)\b/i.test(n) ? "climate" : /light|lamp|bulb|led|strip|chandelier/i.test(n) ? "light" : "switch");
  return text.split(/\n/).flatMap((line) => {
    const [, room, rest] = line.match(/^\s*([^:]+):\s*(.+)$/) || [];
    return room ? rest.split(",").map((n) => n.trim()).filter(Boolean).map((name) => ({ room: room.trim(), name, kind: kind(name) })) : [];
  });
}
