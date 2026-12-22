// Everything the home can be joined to: what works, what's missing, and how to add it.
import { button, canListen, el, hasEar, page, run, S } from "./ui.js";

const has = (...d) => S.hub.info.entries.filter((e) => d.includes(e.domain));
const entry = (...d) => { const l = has(...d); return !l.length ? "off" : l.every((e) => ["loaded", "setup_in_progress", "not_loaded"].includes(e.state)) ? "on" : "bad"; };
const BRANDS = { tuya: "Tuya or Smart Life", hue: "Philips Hue", tplink: "TP-Link Tapo or Kasa", smartthings: "Samsung SmartThings", lg_thinq: "LG ThinQ", wiz: "WiZ", switchbot: "SwitchBot", shelly: "Shelly", broadlink: "Broadlink remote for AC and TV", matter: "Matter" };

/** [name, what it gives, state, steps, the integration to add (or a Home Assistant page)] */
const list = () => {
  const { hub } = S, { info, home } = hub, speaker = (k) => home.speakers.some((s) => s.kind === k), prefs = info.cloud?.prefs || {};
  return [
    ["Talking", [
      ["Alexa", "Your Echo speaks and takes commands from this screen", speaker("alexa") ? "on" : entry("alexa_devices"), "Turn on two-step verification with an authenticator app in your Amazon account first. Then sign in with your Amazon email, password and the app's code.", "alexa_devices"],
      ["Google speaker", "Your Xiaomi speaker speaks and takes commands, and its answers show here", speaker("google") ? "on" : entry("google_assistant_sdk"), "The longest one. Google asks you to make a free project and copy two codes from it. Home Assistant's own page for it lists each step.", "google_assistant_sdk"],
      ["AI helper", "Understands almost anything, in your own words, and can use your home", info.agents.length ? "on" : "off", "Get a key from Google AI Studio (aistudio.google.com) and paste it in. Google limits how much is free. One key can also do the listening and the voice.", "google_generative_ai_conversation"],
      ["Listening", "Press Talk and speak", canListen() ? "on" : "off", hasEar ? "Allow the microphone when the browser asks." : "This browser can't listen by itself. Add the AI helper, then choose it for speech-to-text in Home Assistant's voice assistant settings.", "page:/config/voice-assistants/assistants"],
      ["Wake word", "Say its name from across the room", entry("esphome"), "Put the free Kiosk Satellite app on the phone and turn on Voice Satellite in it. Then add it here with the address 127.0.0.1 and port 6053.", "esphome"],
      ["Both speakers by voice", "Lets the wake word and the AI helper use Alexa and Google too", hub.states.has("script.hs_voice_everyone") || [...hub.states.keys()].some((id) => id.startsWith("script.hs_voice_")) || (hub.sample && has("automation").length) ? "on" : "off", home.speakers.length ? "One press. Press it again after adding another speaker." : "Connect Alexa or Google first.", home.speakers.length ? "do:link" : null],
    ]],
    ["Your things", [
      ...Object.entries(BRANDS).map(([d, n]) => [n, null, entry(d), "Sign in with the account you use in its own app. Its lights, plugs and AC then appear in the rooms.", d]).filter(([, , st, , d]) => st !== "off" || ["tuya", "broadlink"].includes(d)),
      ["Another brand", "Home Assistant knows more than a thousand", "ask", "Open the list and search for the name on the box or the app.", "page:/config/integrations/dashboard/add"],
      ["Only in Alexa or Google", "Things no other way reaches", hub.shared.buttons.length ? "on" : "ask", "List them in Setup. Pressing one sends the speaker the words you'd say.", "go:setup"],
      ["Projector or TV", "Arrows, volume and apps from here, if it runs Android TV", entry("androidtv_remote", "samsungtv", "webostv"), "Needs its address: look in the projector's network settings. It then shows a code to type in.", "androidtv_remote"],
      ["Speakers and TVs that cast", "What's playing, pause and volume", entry("cast"), "Phones can't search the network, so type in the speaker's address. You'll find it in the Google Home app, in the device's settings.", "cast"],
    ]],
    ["Your day", [
      ["Weather", null, home.weather ? "on" : entry("met"), "Uses the home's location.", "met"],
      ["Google Calendar", "The week on every screen", entry("google"), "Uses the same Google project as the Google speaker.", "google"],
      ["Who's home", "People's phones say when they come and go", [...hub.states.values()].some((e) => e.id.startsWith("person.") && !["unknown", "unavailable"].includes(e.state)) ? "on" : "off", "Install the Home Assistant app on each person's own phone, sign in and allow location. It also gives them home screen widgets.", null],
      ["Photos when resting", null, "ask", "Put pictures in the photos folder in Home Assistant's media, then turn it on in Setup.", "page:/media-browser"],
    ]],
    ["Showing up in the Alexa and Google Home apps", [
      ["Home Assistant Link", "Everything here also appears as smart devices in both apps, so either can control it", info.cloud?.logged_in && (prefs.alexa_enabled || prefs.google_enabled) ? "on" : info.cloud?.logged_in ? "bad" : "off", info.cloud?.logged_in ? "You're signed in. Turn on Alexa and Google Assistant on that page." : "A paid subscription from the makers of Home Assistant, with a free trial. It's the dependable way. Everything else here works without it.", "page:/config/cloud"],
    ]],
  ];
};

const WORD = { on: "Working", bad: "Needs attention", off: "Not connected", ask: "" };
let open = null;
export function connectView() {
  const { hub } = S;
  const act = (name, how) => {
    if (!how) return null;
    if (how === "do:link") return button("Set it up", () => run(async () => { await hub.linkVoices(); await hub.look(); S.draw(); }, "Every voice can use your speakers now"), { class: "go", "data-key": `add:${name}` });
    if (how.startsWith("go:")) return button("Open Setup", () => S.go(how.slice(3)), { "data-key": `add:${name}` });
    if (hub.sample) return el("p", { class: "note" }, "In your real home, a button here opens the sign-in.");
    const href = how.startsWith("page:") ? how.slice(5) : `/_my_redirect/config_flow_start?domain=${how}`;
    return el("a", { class: "button", href, target: window.kioskSatellite || window.fully ? null : "_blank", rel: "noopener", "data-key": `add:${name}` }, how.startsWith("page:") ? "Open" : "Connect");
  };
  return [page("Connections",
    el("p", { class: "intro" }, "Sign-ins happen on Home Assistant's own pages. This screen never sees your passwords. The first time, it asks you to sign in there too."),
    list().map(([title, rows]) => el("section", { class: "joins" }, el("h2", {}, title), el("ul", {}, rows.map(([name, gives, state, steps, how]) => el("li", { class: state },
      el("button", { type: "button", "aria-expanded": String(open === name), "data-key": `open:${name}`, onclick: () => { open = open === name ? null : name; S.draw(); } }, el("i"), el("span", { class: "what" }, el("b", {}, name), gives && el("span", {}, gives)), el("em", {}, WORD[state])),
      open === name && el("div", { class: "how" }, el("p", {}, steps), act(name, how))))))),
    !hub.sample && button("Check again", () => run(() => hub.look(), "Checked"), { class: "quiet" }))];
}
