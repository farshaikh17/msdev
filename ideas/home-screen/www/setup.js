// Settings: some for this screen, some for the whole home.
import { readList } from "./words.js";
import { area, button, chime, choose, el, field, me, page, readySound, remember, hasEar, run, S, shell, small, toast, toggle } from "./ui.js";
import { signOut } from "./home-assistant.js";
import { openRow } from "./connect.js";

const TYPES = [["light", "Light"], ["fan", "Fan"], ["climate", "AC"], ["switch", "TV, plug or something else"]];
const setting = (label, note, control) => el("li", {}, el("div", { class: "what" }, el("b", {}, label), note && el("span", {}, note)), control);
const flip = (key, label, note) => setting(label, note, toggle(`me:${key}`, label, me[key], () => { remember({ [key]: !me[key] }); S.draw(); }));

/** One command that puts the small window on a laptop's desktop, where the microphone and staying on top also work. */
function laptop() {
  const at = `${location.origin}/local/home-screen/index.html#small`, name = "Home screen", here = navigator.userAgent;
  if (/Android|iPhone|iPad/.test(here)) return el("p", { class: "note" }, "On your laptop, open this screen's address and look here for the desktop version.");
  const flags = (dir) => `--app=${at} --window-size=420,760 --user-data-dir=${dir} --unsafely-treat-insecure-origin-as-secure=${location.origin}`;
  const command = /Windows/.test(here)
    ? `$e=@("$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe","\${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\msedge.exe","$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe") | ? {Test-Path $_} | select -First 1; foreach($f in 'Desktop','Startup'){$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath($f)+'\\${name}.lnk'); $s.TargetPath=$e; $s.Arguments='${flags(`"'+$env:LOCALAPPDATA+'\\HomeScreen"`)}'; $s.Save()}; ii ([Environment]::GetFolderPath('Desktop')+'\\${name}.lnk')`
    : /Mac/.test(here)
      ? `mkdir -p ~/Applications && osacompile -o ~/Applications/"${name}.app" -e 'do shell script "open -na \\"Google Chrome\\" --args ${flags("$HOME/.home-screen")}"' && open ~/Applications/"${name}.app"`
      : `mkdir -p ~/.local/share/applications && printf '[Desktop Entry]\\nType=Application\\nName=${name}\\nExec=sh -c "exec $(command -v google-chrome || command -v chromium) ${flags("$HOME/.home-screen")}"\\n' > ~/.local/share/applications/home-screen.desktop && (setsid $(command -v google-chrome || command -v chromium) ${flags("$HOME/.home-screen")} >/dev/null 2>&1 &)`;
  return el("div", { class: "laptop" }, el("h3", {}, "On this laptop"),
    el("p", {}, `Makes a small window you can open like an app${/Windows/.test(here) ? ". It also opens by itself when the laptop starts" : ""}. ${/Windows/.test(here) ? "Press Start, type PowerShell, open it, paste this and press Enter." : "Open Terminal, paste this and press Enter."}`),
    el("textarea", { class: "command", readonly: true, rows: 5, "aria-label": "Command", "data-key": "command", onfocus: (ev) => ev.target.select() }, command),
    button("Copy", async (ev) => { const box = ev.target.previousSibling; box.select(); try { await navigator.clipboard.writeText(command); } catch { document.execCommand("copy"); } toast("Copied"); }));
}

/** The version, and how new ones arrive. */
function about() {
  const engine = Number(navigator.userAgent.match(/Chrome\/(\d+)/)?.[1]);
  const old = engine && engine < 111 && el("p", { class: "warn" }, `This phone's web engine is old (${engine}). Update "Android System WebView" in the Play Store, or parts of the screen will look wrong.`);
  const { hub } = S, l = hub.info.link, line = (k) => l?.release?.match(new RegExp(`^${k}: *(.*)$`, "m"))?.[1];
  if (!l) return [old, el("p", { class: "note" }, "Sign in as the home's owner to see updates here.")];
  return [old, el("p", {}, `Version ${line("version") || "unknown"}. ${l.updates ? "New versions arrive by themselves." : "Run the install line again to update."}`), line("new") && el("p", { class: "note" }, line("new")),
    l.restart && el("p", { class: "warn" }, "Part of the new version starts after a restart. That happens by itself at four in the morning."),
    el("div", { class: "pick" }, l.updates && button("Look for an update", async () => { if (await run(() => hub.update(), "Looking. It takes about a minute.")) setTimeout(() => hub.look?.(), 60000); }), l.restart && button("Restart now", () => run(() => hub.restartServer(), "Restarting. Give it a minute."), { "data-key": "restart" }), button("Add a phone", () => { openRow("Your other phones and laptops"); S.go("connect"); }))];
}

export function setupView() {
  const { hub } = S, { speakers, allRooms } = hub.home, buttons = hub.shared.buttons;
  const roomName = allRooms.find((r) => r.id === S.draft.btnRoom)?.name.toLowerCase();
  const phrase = (on) => `turn ${on ? "on" : "off"} the ${roomName ? `${roomName} ` : ""}${(S.draft.btnName || "").trim().toLowerCase() || "light"}`;

  const addButton = async (ev) => {
    ev.preventDefault();
    const name = S.draft.btnName.trim();
    if (!name) return;
    const b = { id: `${S.draft.btnType}.hs_${Date.now().toString(36)}`, name, room: S.draft.btnRoom, speaker: S.draft.btnSpeaker, on: (S.draft.btnOn || "").trim() || phrase(true), off: (S.draft.btnOff || "").trim() || phrase(false), is: false };
    if (await run(() => hub.save("buttons", [...hub.shared.buttons, b]), `${name} added`)) { S.draft.btnName = S.draft.btnOn = S.draft.btnOff = ""; S.draw(); }
  };
  const addRoom = async (ev) => {
    ev.preventDefault();
    const name = S.draft.roomName.trim();
    const r = name && await run(() => hub.addRoom(name), `${name} added`);
    if (r) { S.draft.roomName = ""; S.draft.btnRoom = r.area_id; S.draw(); }
  };

  const addMany = async (ev) => {
    ev.preventDefault();
    const found = readList(S.draft.many || "");
    if (!found.length) return toast("Write one room on each line, like Bedroom: light, fan");
    await run(async () => {
      const ids = new Map(hub.home.allRooms.map((r) => [r.name.toLowerCase(), r.id])), made = [];
      for (const f of found) {
        const k = f.room.toLowerCase();
        if (!ids.has(k)) ids.set(k, (await hub.addRoom(f.room)).area_id);
        const words = (on) => `turn ${on ? "on" : "off"} the ${k} ${f.name.toLowerCase()}`;
        made.push({ id: `${f.kind}.hs_${Date.now().toString(36)}${made.length}`, name: f.name, room: ids.get(k), speaker: S.draft.manySpeaker, on: words(true), off: words(false), is: false });
      }
      await hub.save("buttons", [...hub.shared.buttons, ...made]);
      S.draft.many = "";
    }, `Added ${found.length} things`);
    S.draw();
  };
  const prefs = hub.shared.prefs, prefer = (change) => run(() => hub.save("prefs", { ...prefs, ...change }), "Saved");
  const who = (key, label, auto) => speakers.length > 1 && setting(label, null, choose(label, [["", auto], ...speakers.map((s) => [s.device, s.name])], prefs[key] || "", (v) => prefer({ [key]: v })));
  const setPin = async (ev) => {
    ev.preventDefault();
    const pin = S.draft.pin || "";
    if (pin && !/^\d{4,8}$/.test(pin)) return toast("Use 4 to 8 numbers");
    await prefer({ pin });
    S.draft.pin = ""; S.draw();
  };

  return [page("Setup",
    el("div", { class: "pick" }, button("Connections", () => S.go("connect"), { class: "go" }), button("Ideas", () => S.go("ideas")), button("Routines and scenes", () => S.go("routines")), button("Arrange rooms", () => S.go("arrange"))),
    el("div", { class: "columns" },
      el("section", {}, el("h2", {}, "Your home"),
        el("form", { class: "row", onsubmit: addRoom }, field("roomName", "Add a room", { placeholder: "Bedroom" }), el("button", { "data-key": "addRoom" }, "Add")),
        el("h3", {}, "Things only a speaker controls"),
        el("p", {}, "If Alexa or Google can switch it but Home Assistant can't, add it here. Pressing it sends the speaker the same words you'd say."),
        el("ul", { class: "lines wide" }, buttons.map((b) => el("li", {}, el("span", {}, `${b.name}, ${allRooms.find((r) => r.id === b.room)?.name || "no room"}`), button("Delete", () => run(() => hub.save("buttons", hub.shared.buttons.filter((x) => x.id !== b.id)), `${b.name} deleted`), { class: "quiet", "data-key": `del:${b.id}`, "aria-label": `Delete ${b.name}` })))),
        !speakers.length ? el("p", { class: "note" }, "First connect Alexa or Google, in Connections.")
        : [el("form", { onsubmit: addMany }, area("many", "Add many at once, one room on each line", { placeholder: "Bedroom: tube light, fan, AC\nKitchen: light, chimney" }), el("div", { class: "row" }, field("manySpeaker", "Speaker that knows them", {}, speakers.map((s) => [s.device, s.name])), el("button", { "data-key": "addMany" }, "Add all"))),
          allRooms.length > 0 && el("details", {}, el("summary", { "data-key": "oneByOne" }, "Add one, with your own words"), el("form", { onsubmit: addButton },
            field("btnName", "Name", { placeholder: "Ceiling light", required: true, onchange: () => S.soon() }),
            el("div", { class: "row" }, field("btnType", "Kind", {}, TYPES), field("btnRoom", "Room", {}, allRooms.map((r) => [r.id, r.name])), field("btnSpeaker", "Speaker", {}, speakers.map((s) => [s.device, s.name]))),
            field("btnOn", "Words to turn it on", { placeholder: phrase(true) }), field("btnOff", "Words to turn it off", { placeholder: phrase(false) }),
            el("div", { class: "pick" }, el("button", { class: "go", "data-key": "addButton" }, "Add it"))))],
        el("h3", {}, "Who does what"),
        el("ul", { class: "devices one" },
          who("helper", "Questions the home can't answer", "Automatic"), who("music", "Music", "Automatic"),
          hub.info.agents.length > 1 && setting("AI helper", null, choose("AI helper", hub.info.agents.map((a) => [a.id, a.name]), hub.agent()?.id, (v) => prefer({ agent: v }))),
          speakers.length < 2 && hub.info.agents.length < 2 && setting("One helper", "With two or more speakers or AI helpers, choose here who answers and who plays music", null)),
        el("h3", {}, "PIN"),
        el("p", {}, prefs.pin ? "Setup, routines and unlocking doors ask for the PIN. It keeps guests and children out, not a determined person." : "Ask for a PIN before opening Setup, changing routines or unlocking a door."),
        el("form", { class: "row", onsubmit: setPin }, field("pin", prefs.pin ? "New PIN, or empty to remove it" : "PIN", { type: "password", inputmode: "numeric", autocomplete: "new-password", maxlength: 8 }), el("button", { "data-key": "setPin" }, "Save"))),
      el("section", {}, el("h2", {}, "This app"), about()),
      el("section", {}, el("h2", {}, "This screen"),
        field("meName", "Name", { value: me.name, placeholder: "Living room phone", onchange: (ev) => remember({ name: ev.target.value.trim() }) }),
        field("meRoom", "This screen is in", { value: me.room, onchange: (ev) => remember({ room: ev.target.value }) }, [["", "No room"], ...allRooms.map((r) => [r.id, r.name])]),
        field("meLang", "You speak", { value: me.lang, onchange: (ev) => remember({ lang: ev.target.value }) }, [["", "The phone's language"], ["en-IN", "English (India)"], ["hi-IN", "हिन्दी"], ["en-GB", "English (UK)"], ["en-US", "English (US)"]]),
        el("ul", { class: "devices one" },
          flip("talkBack", "Speak answers", "When you ask out loud"),
          hasEar && flip("handsFree", "Listen for \"hey home\"", "Works best on a laptop. Some phones beep each time. The browser's maker hears what's said while this is on."),
          flip("big", "Big screen", "Larger writing and Watch buttons, for a projector or TV"),
          flip("photos", "Photos when resting", "Uses the photos folder in Home Assistant's media"),
          flip("sayTimers", "Say timers out loud", "Timers started here are also said by your speakers"),
          setting("Rest after", null, choose("Rest after", [[1, "1 min"], [5, "5 min"], [15, "15 min"], [0, "Never"]], me.restAfter, (v) => { remember({ restAfter: v }); S.draw(); })),
          setting("Dim at night", null, choose("Night", [[21, "From 9"], [22, "From 10"], [23, "From 11"], [-1, "Never"]], me.nightFrom, (v) => { remember({ nightFrom: v }); S.draw(); }))),
        shell && [el("p", { class: "note" }, shell.hasInfrared() ? "This phone has an infrared blaster. It can become a remote control later." : "This phone has no infrared blaster."),
          el("div", { class: "pick" }, button("Make this the phone's main app", () => shell.settings("home")), button("Phone settings", () => shell.settings("")))],
        el("div", { class: "pick" },
          !shell && !small && innerWidth > 700 && button("Open as a small window", () => S.popOut()),
          !shell && document.fullscreenEnabled && button(document.fullscreenElement ? "Leave full screen" : "Full screen", async () => { try { await (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); } catch { toast("This browser doesn't allow full screen"); } S.draw(); }, { "data-key": "full" }),
          button("Test the sound", () => { readySound(); chime(2); }),
          !hub.sample && button("Sign out", async () => { await signOut(); location.reload(); }, { class: "quiet" })),
        !hub.sample && !shell && laptop())))];
}
