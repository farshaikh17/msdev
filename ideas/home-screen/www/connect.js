// Everything the home can be joined to: what works, what's missing, and how to add it.
import { domain, nameOf } from "./model.js";
import { button, canListen, copyLine, el, far, field, hasEar, page, run, S, toggle } from "./ui.js";
import { qr } from "./smartlife.js";

const has = (...d) => S.hub.info.entries.filter((e) => d.includes(e.domain));
const entry = (...d) => { const l = has(...d); return !l.length ? "off" : l.every((e) => ["loaded", "setup_in_progress", "not_loaded"].includes(e.state)) ? "on" : "bad"; };
const BRANDS = { hue: "Philips Hue", tplink: "TP-Link Tapo or Kasa", smartthings: "Samsung SmartThings", lg_thinq: "LG ThinQ", wiz: "WiZ", switchbot: "SwitchBot", shelly: "Shelly", broadlink: "Broadlink remote for AC and TV", matter: "Matter" };

/** [name, what it gives, state, steps, the integration to add (or a Home Assistant page)] */
const list = () => {
  const { hub } = S, { info, home } = hub, speaker = (k) => home.speakers.some((s) => s.kind === k), link = info.link, open = link?.door === "connected";
  return [
    ["Talking", [
      ["Alexa", "Your Echo speaks and takes commands from this screen", speaker("alexa") ? "on" : entry("alexa_devices"), "Turn on two-step verification with an authenticator app in your Amazon account first. Then sign in with your Amazon email, password and the app's code.", "alexa_devices"],
      ["Google speaker", "Your Xiaomi speaker speaks and takes commands, and its answers show here", speaker("google") ? "on" : entry("google_assistant_sdk"), "The longest one. Google asks you to make a free project and copy two codes from it. Home Assistant's own page for it lists each step.", "google_assistant_sdk"],
      ["AI helper", "Understands almost anything, in your own words, and can use your home", info.agents.length ? "on" : "off", "Get a key from Google AI Studio (aistudio.google.com) and paste it in. Google limits how much is free. One key can also do the listening and the voice.", "google_generative_ai_conversation"],
      ["Listening", "Press Talk and speak", canListen() ? "on" : "off", hasEar ? "Allow the microphone when the browser asks." : "This browser can't listen by itself. Add the AI helper, then choose it for speech-to-text in Home Assistant's voice assistant settings.", "page:/config/voice-assistants/assistants"],
      ["Wake word", "Say its name from across the room", entry("esphome"), "Put the free Kiosk Satellite app on the phone and turn on Voice Satellite in it. Then add it here with the address 127.0.0.1 and port 6053.", "esphome"],
      ["Other AI tools", "Lets the AI helper use any app that has an MCP address", entry("mcp"), "Paste the MCP address of the other app. Then pick it in the AI helper's own settings.", "mcp"],
      ["Both speakers by voice", "Lets the wake word and the AI helper use Alexa and Google too", hub.states.has("script.hs_voice_everyone") || [...hub.states.keys()].some((id) => id.startsWith("script.hs_voice_")) || (hub.sample && has("automation").length) ? "on" : "off", home.speakers.length ? "One press. Press it again after adding another speaker." : "Connect Alexa or Google first.", home.speakers.length ? "do:link" : null],
    ]],
    ["Your things", [
      ["Smart Life", "Plugs, lights and vacuums from the Smart Life or Tuya app", entry("tuya"), "Free. You'll need the Smart Life app once, to show who you are.", "go:smartlife"],
      ...Object.entries(BRANDS).map(([d, n]) => [n, null, entry(d), "Sign in with the account you use in its own app. Its lights, plugs and AC then appear in the rooms.", d]).filter(([, , st, , d]) => st !== "off" || ["broadlink"].includes(d)),
      ["Another brand", "Home Assistant knows more than a thousand", "ask", "Open the list and search for the name on the box or the app.", "page:/config/integrations/dashboard/add"],
      ["Only in Alexa or Google", "Things no other way reaches", hub.shared.buttons.length ? "on" : "ask", "List them in Setup. Pressing one sends the speaker the words you'd say.", "go:setup"],
      ["Projector or TV", "Arrows, volume and apps from here, if it runs Android TV", entry("androidtv_remote", "samsungtv", "webostv"), "Needs its address: look in the projector's network settings. It then shows a code to type in.", "androidtv_remote"],
      ["Speakers and TVs that cast", "What's playing, pause and volume", entry("cast"), "Phones can't search the network, so type in the speaker's address. You'll find it in the Google Home app, in the device's settings.", "cast"],
    ]],
    ["Your day", [
      ["Weather", null, home.weather ? "on" : entry("met"), "Uses the home's location.", "met"],
      ["Google Calendar", "The week on every screen", entry("google"), "Uses the same Google project as the Google speaker.", "google"],
      ["Who's home", "People's phones say when they come and go", [...hub.states.values()].some((e) => e.id.startsWith("person.") && !["unknown", "unavailable"].includes(e.state)) ? "on" : "off", null, "phones"],
      ["Photos when resting", null, "ask", "Put pictures in the photos folder in Home Assistant's media, then turn it on in Setup.", "page:/media-browser"],
    ]],
    ["From anywhere, free", [
      ["Your other phones and laptops", "This whole app on any phone, tablet or browser, for everyone at home", open && link.app ? "on" : "ask", null, "app"],
      ["Home link", "A free, private address on the internet, so Google, Alexa, AI apps and your phones can reach this home. No device to buy.", !link ? "off" : open ? "on" : link.address ? "bad" : "off", null, "door"],
      ["Claude and other AI apps", "They can see and control your home, and use these screens", open && link.ai ? "on" : "off", null, "ai"],
      ["Google Home app", "Everything here shows up there as smart devices", !link?.google ? "off" : open && link.google_on !== false ? "on" : "bad", null, "google"],
      ["Alexa app", "Everything here shows up there as smart devices", !link?.alexa ? "off" : open ? "on" : "bad", null, "alexa"],
      ["What both apps see", "Leave out what they already have, so nothing shows twice", "ask", null, "seen"],
    ]],
  ];
};

const hubIsHere = () => !S.hub.sample && ["localhost", "127.0.0.1"].includes(location.hostname);
/** This phone's address on the Wi-Fi, which the server writes down. */
let lan = "http://192.168.1.20:8123";
if (["localhost", "127.0.0.1"].includes(location.hostname)) fetch("address.txt", { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).then((t) => { if (/^http:\/\/[\d.]+:\d+$/.test(t.trim())) lan = t.trim(); }).catch(() => {});
const WORD = { on: "Working", bad: "Needs attention", off: "Not connected", ask: "" };
let open = null;
/** Come to Connections with this one already open. */
export const openRow = (name) => { open = name; };

const steps = (...l) => el("ol", {}, l.map((x) => el("li", {}, x)));
const web = (href, text) => el("a", { href, target: "_blank", rel: "noopener" }, text);
const GUIDE = "https://github.com/farshaikh17/msdev/blob/claude/modest-franklin-satvh2/ideas/home-screen/README.md#from-anywhere-free";
const TROUBLE = { taken: "This link belongs to another home. Make a new one.", "wrong address": "There's no home link at this address.", "no answer": "The link isn't answering. Check the internet connection.", connecting: "Connecting" };

/** The parts of the free link. Each returns what to show under its name. */
const LINK = {
  app(l) {
    const away = l.door === "connected";
    const near = !hubIsHere() ? location.origin : lan, at = l.app && away ? l.address : near && `${near}/local/home-screen/index.html`;
    return [away && el("div", { class: "row" }, el("span", {}, "Open it from anywhere, not just the home Wi-Fi"), toggle("appOn", "Open this app from anywhere", l.app, () => run(() => S.hub.setLink("app", { on: !l.app })))),
      at && el("div", { class: "scan" }, qr(at), el("div", {}, el("p", {}, l.app && away ? "Works on any phone, tablet or laptop, anywhere." : "Works on the home Wi-Fi."),
        steps("Point the other phone's camera at this.", "Sign in with your home's name and password. Use the same ones on every phone, so notes and lists are shared.", "On an iPhone or iPad, press Share, then Add to Home Screen. On Android, press the browser's menu, then Add to Home screen."), copyLine("Or type this address", at))),
      !away && el("p", {}, "To open it away from home too, and as a full-screen app on an iPhone, set up the home link first."), !away && button("Home link", () => { open = "Home link"; S.draw(); }, { "data-key": "toDoor" })];
  },
  door(l) {
    const save = async (address) => { if (await run(() => S.hub.setLink("door", { address }))) for (const wait of [1500, 4000]) setTimeout(() => S.hub.look?.(), wait); };
    return [el("p", {}, "The phone calls out to it, so nothing is opened in your router. Only sign-in, these links and this app work there. It runs on Cloudflare's free plan."),
      l.address ? [copyLine("Link's address", l.address), l.door !== "connected" && el("p", {}, TROUBLE[l.door] || ""), button("Turn the link off", () => save(""), { class: "quiet", "data-key": "closeDoor" })]
        : [el("p", {}, web(GUIDE, "The guide"), " shows how to make one."), el("form", { class: "row", onsubmit: (ev) => { ev.preventDefault(); save(S.draft.doorAt); } }, field("doorAt", "Link's address", { placeholder: "https://home-link.example.workers.dev", required: true, inputmode: "url", autocapitalize: "off" }), el("button", { "data-key": "openDoor" }, "Connect"))]];
  },
  ai(l) {
    if (l.door !== "connected") return LINK.first();
    if (!l.ai) return [el("p", {}, "AI apps will be able to switch your devices, read what's on, and use notes, alarms, timers and messages here. Locks and cameras stay out."), button("Let AI apps in", () => run(() => S.hub.setLink("ai", { on: true }), "AI apps can sign in now"), { class: "go", "data-key": "aiOn" })];
    return [copyLine("MCP address", `${l.address}/api/mcp`),
      steps("In Claude, open Settings, Connectors, and add a custom connector.", "Paste this address. If it asks for an OAuth client, pick Claude's published identity.", "Sign in with your home's name and password."),
      el("p", {}, "ChatGPT, Codex and other apps that take an MCP address work the same way."),
      button("Stop letting AI apps in", () => run(() => S.hub.setLink("ai", { on: false }), "AI apps are out"), { class: "quiet", "data-key": "aiOff" })];
  },
  google(l) {
    if (l.door !== "connected") return LINK.first();
    const id = l.google || S.draft.googleId || "";
    return [steps(["In the ", web("https://console.home.google.com/projects", "Google Home console"), ", make a project. Copy its project ID here."], "In the project, add a cloud-to-cloud integration, tick every device type and copy these lines into it. Any word works as the client secret. Add the scopes email and name, and save.", "In the Google Home app, press Add, Works with Google Home, then pick the one that starts with [test], and sign in to your home."),
      el("form", { class: "row", onsubmit: (ev) => { ev.preventDefault(); run(() => S.hub.setLink("apps", { google: S.draft.googleId.trim() }), "Saved"); } }, field("googleId", "Google project ID", { value: l.google, placeholder: "my-home-2ab12", autocapitalize: "off" }), el("button", { "data-key": "saveGoogle" }, "Save")),
      id && copyLine("OAuth client ID", `https://oauth-redirect.googleusercontent.com/r/${id}`), copyLine("Authorization URL", `${l.address}/auth/authorize`), copyLine("Token URL", `${l.address}/auth/token`), copyLine("Cloud fulfillment URL", `${l.address}/api/google_assistant`),
      el("p", {}, "After adding something new at home, say: Hey Google, sync my devices.")];
  },
  alexa(l) {
    if (l.door !== "connected") return LINK.first();
    return [el("div", { class: "row" }, el("span", {}, "Let the Alexa app in"), toggle("alexaOn", "Let the Alexa app in", l.alexa, () => run(() => S.hub.setLink("apps", { alexa: !l.alexa })))),
      steps(["In the ", web("https://developer.amazon.com/alexa/console/ask", "Alexa developer console"), ", make a skill: English (IN), Smart Home, Provision your own. Copy its skill ID. Use the same Amazon account as your Echo."],
        ["Amazon wants its own small relay. It's free, but the account asks for a card. Sign in to ", web("https://console.aws.amazon.com/cloudshell/home?region=eu-west-1", "AWS CloudShell"), ", paste the first line below with your skill ID in it, and it gives back the default endpoint for the skill."],
        "In the skill, open Account linking and copy in the other lines. Any word works as the secret. Choose credentials in request body, and add the scope smart_home.",
        "In the Alexa app, open More, Skills and Games, Your Skills, Dev. Enable your skill and sign in to your home."),
      copyLine("Line for CloudShell", `curl -fsSL https://raw.githubusercontent.com/farshaikh17/msdev/claude/modest-franklin-satvh2/ideas/home-screen/alexa/link.sh -o link.sh && bash link.sh YOUR-SKILL-ID ${l.address}`),
      copyLine("Authorization URI", `${l.address}/auth/authorize`), copyLine("Access token URI", `${l.address}/auth/token`), copyLine("Client ID", "https://layla.amazon.com/")];
  },
  seen(l) {
    const { hub } = S, spoken = new Set(hub.shared.buttons.map((b) => b.id));
    const all = [...hub.states.values()].filter((e) => l.shown.includes(domain(e.id)) && !l.never.includes(e.id) && !spoken.has(e.id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    return [el("p", {}, "If the Alexa app already has a lamp from its own brand, turn it off here. Locks, cameras, gates and garage doors are never shared."),
      el("ul", { class: "lines" }, all.map((e) => { const on = !l.hidden.includes(e.id); return el("li", {}, el("span", {}, nameOf(e)), toggle(`seen:${e.id}`, `Share ${nameOf(e)}`, on, () => run(() => hub.setLink("apps", { hidden: on ? [...l.hidden, e.id] : l.hidden.filter((x) => x !== e.id) })))); }))];
  },
  phones(l) {
    return [el("p", {}, "This lets the home notice when everyone leaves and when someone comes back, and lets it send alerts to your phones."),
      steps("Install the Home Assistant app on each person's own phone.", ["While on the home Wi-Fi, open it, type in this home's address and sign in: ", el("b", {}, location.origin.replace("localhost", "the phone's address").replace("127.0.0.1", "the phone's address"))], "Allow location all the time, and notifications.",
        l.address ? "In the app's settings, open Companion app, then your server. Add your Wi-Fi's name and this home's address as the internal connection. Then change the main Home Assistant URL to the home link below. That's how your phone reports in when you're out." : "Set up the home link below, then come back here for the last step."),
      l.address && copyLine("Home link", l.address), el("p", {}, "The app itself opens only at home. From outside it just reports whether you're there.")];
  },
  first: () => [el("p", {}, "Set up the home link first."), button("Home link", () => { open = "Home link"; S.draw(); }, { "data-key": "toDoor" })],
};
export function connectView() {
  const { hub } = S;
  const act = (name, how) => {
    if (!how) return null;
    if (how === "do:link") return button("Set it up", () => run(async () => { await hub.linkVoices(); await hub.look(); S.draw(); }, "Every voice can use your speakers now"), { class: "go", "data-key": `add:${name}` });
    if (how.startsWith("go:")) return button(how === "go:setup" ? "Open Setup" : "Bring them across", () => S.go(how.slice(3)), { "data-key": `add:${name}` });
    if (hub.sample) return el("p", { class: "note" }, "In your real home, a button here opens the sign-in.");
    if (far) return el("p", { class: "note" }, "Do this one on the home's own screen, or on the home Wi-Fi.");
    const href = how.startsWith("page:") ? how.slice(5) : `/_my_redirect/config_flow_start?domain=${how}`;
    return el("a", { class: "button", href, target: window.kioskSatellite || window.fully ? null : "_blank", rel: "noopener", "data-key": `add:${name}` }, how.startsWith("page:") ? "Open" : "Connect");
  };
  return [page("Connections",
    el("p", { class: "intro" }, "Sign-ins happen on Home Assistant's own pages. This screen never sees your passwords. The first time, it asks you to sign in there too."),
    list().map(([title, rows]) => el("section", { class: "joins" }, el("h2", {}, title), el("ul", {}, rows.map(([name, gives, state, said, how]) => el("li", { class: state },
      el("button", { type: "button", "aria-expanded": String(open === name), "data-key": `open:${name}`, onclick: () => { open = open === name ? null : name; S.draw(); } }, el("i"), el("span", { class: "what" }, el("b", {}, name), gives && el("span", {}, gives)), el("em", {}, WORD[state])),
      open === name && el("div", { class: "how" }, LINK[how] ? (hub.info.link ? LINK[how](hub.info.link) : el("p", {}, "Run the phone's install line once more to add this part, then come back.")) : [el("p", {}, said), act(name, how)])))))),
    hub.info.link?.restart && el("div", { class: "row" }, el("p", {}, "These changes start working after your home's server restarts. It takes a minute."), button("Restart now", () => run(() => hub.restartServer(), "Restarting"), { class: "go", "data-key": "restart" })),
    !hub.sample && button("Check again", () => run(() => hub.look(), "Checked"), { class: "quiet" }))];
}
