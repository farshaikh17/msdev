// Typing or saying something to the home, to a speaker, or to everyone.
import { commandStep, sayStep } from "./model.js";
import { button, canListen, choose, el, field, listen, me, page, run, S, speak, toast } from "./ui.js";

const PHRASES = {
  home: ["Turn off all the lights", "What's the temperature?", "Is the front door locked?"],
  speaker: ["What's the weather?", "Play some music", "Stop", "Volume 4", "What's on my shopping list?"],
  everyone: ["Dinner is ready", "Come here for a minute", "We're leaving in ten minutes"],
};
let to = "home", reply = "";

/** Show a message on every screen and say it on every speaker that can. */
export async function tellEveryone(text) {
  const { hub } = S;
  await hub.save("message", { id: `${Date.now()}`, text, from: me.name, by: me.id, at: hub.now() });
  const failed = [];
  for (const s of hub.home.speakers.filter((x) => x.say)) await hub.step(sayStep(s, text)).catch(() => failed.push(s.name));
  toast(failed.length ? `On every screen, but ${failed.join(" and ")} didn't say it` : "Told everyone");
}

export function askView() {
  const { hub } = S, s = hub.speaker(to);
  if (!s && to !== "everyone") to = "home";
  const kind = s ? "speaker" : to;
  async function send(text) {
    if (!(text = text.trim())) return;
    reply = "";
    const ok = await run(async () => {
      if (kind === "home") { reply = await hub.converse(text); speak(reply); }
      else if (kind === "everyone") await tellEveryone(text);
      else {
        const r = await hub.step(commandStep(s, text), s.kind === "google");
        reply = r?.responses?.map((x) => x.text).filter(Boolean).join(" ") || "";
        if (!reply) toast(`Asked ${s.name}: ${text}`);
      }
    });
    if (ok) S.draft.words = "";
    S.draw();
  }
  return [page("Ask",
    choose("Who", [["home", "Home"], ...hub.home.speakers.map((x) => [x.device, x.name]), ["everyone", "Everyone"]], to, (v) => { to = v; reply = ""; S.draw(); }),
    el("form", { onsubmit: (ev) => { ev.preventDefault(); send(S.draft.words); } },
      field("words", { home: "What should your home do?", everyone: "Shown on every screen and said on every speaker", speaker: `What should ${s?.name} hear?` }[kind], { placeholder: { home: "Turn on the bedroom fan", everyone: "Dinner is ready", speaker: "Turn off the TV" }[kind], class: "large", enterkeyhint: "send" }),
      el("div", { class: "pick" }, el("button", { class: "go", "data-key": "send" }, kind === "everyone" ? "Tell everyone" : "Ask"),
        canListen && button("Speak", () => run(async () => { toast("Listening"); await send(await listen()); })),
        s?.say && button("Say it out loud", () => S.draft.words.trim() && run(() => hub.step(sayStep(s, S.draft.words.trim())), `${s.name} is saying it`)))),
    el("p", { class: "reply", role: "status" }, reply),
    el("div", { class: "pick" }, PHRASES[kind].map((p) => button(p, () => send(p)))),
    !canListen && el("p", { class: "note" }, "To talk instead of typing, press the microphone on the phone's keyboard."))];
}
