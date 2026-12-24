"""Tools for AI apps such as Claude: this screen's notes, alarms, timers, messages and speaker-only devices."""

from datetime import timedelta
import re
from typing import Any
from uuid import uuid4

import probatio as vol

from homeassistant.components.frontend.storage import async_user_store
from homeassistant.const import __version__ as HA_VERSION
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er, llm
from homeassistant.util import dt as dt_util

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
ID, NAME = "home_screen", "Home screen"
PROMPT = (
    "These tools reach the screens in the home: notes, alarms, timers, messages, and devices only a smart speaker can switch. "
    "Look at the home screen first when you need what's already there. Times are the home's local time."
)


class HomeScreenTools(llm.API):
    """The set of tools."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Name it."""
        super().__init__(hass=hass, id=ID, name=NAME)

    async def async_get_api_instance(self, llm_context: llm.LLMContext) -> llm.APIInstance:
        """Hand out the tools."""
        return llm.APIInstance(api=self, api_prompt=PROMPT, llm_context=llm_context, tools=[t() for t in TOOLS])


class Shared:
    """What every screen signed in to one account shares."""

    def __init__(self, store: Any) -> None:
        """Keep the account's store."""
        self.store = store

    def get(self, key: str, empty: Any = None) -> Any:
        """Read a list or a value."""
        return self.store.data.get(f"hs_{key}") or ([] if empty is None else empty)

    async def save(self, key: str, value: Any) -> None:
        """Save it. Every screen sees it at once."""
        await self.store.async_set_item(f"hs_{key}", value)


class Tool(llm.Tool):
    """One tool that works on the shared things."""

    integration = ID
    annotations = llm.ToolAnnotations(destructive=False, open_world=False)
    fields: dict[Any, Any] = {}

    def __init__(self) -> None:
        """Build the form."""
        self.parameters = vol.Schema(self.fields)

    async def async_call(self, hass: HomeAssistant, tool_input: llm.ToolInput, llm_context: llm.LLMContext) -> llm.ToolResult:
        """Check the form and do it."""
        args = self.parameters(tool_input.tool_args)
        user = llm_context.context and llm_context.context.user_id
        if not user:
            return llm.ToolResult(data={"error": "Nobody is signed in"}, error=True)
        try:
            return llm.ToolResult(data=await self.do(hass, Shared(await async_user_store(hass, user)), args, llm_context))
        except ValueError as err:
            return llm.ToolResult(data={"error": str(err)}, error=True)

    async def do(self, hass: HomeAssistant, shared: Shared, args: dict[str, Any], ctx: llm.LLMContext) -> dict[str, Any]:
        """Do the job."""
        raise NotImplementedError


def milliseconds() -> int:
    """Now, the way the screens count."""
    return int(dt_util.utcnow().timestamp() * 1000)


async def notice(hass: HomeAssistant, text: str, keep: bool) -> None:
    """Tell people something: on everyone's screens, and on phones with the Home Assistant app. `keep` also leaves a note."""
    for user in await hass.auth.async_get_users():
        if user.system_generated or not user.is_active:
            continue
        shared = Shared(await async_user_store(hass, user.id))
        await shared.save("message", {"id": uuid4().hex, "text": text, "from": "", "by": "home", "at": milliseconds()})
        if keep:
            await shared.save("notes", [{"id": uuid4().hex, "text": text, "from": "", "at": milliseconds()}, *shared.get("notes")][:20])
    phones = [e.entity_id for e in er.async_get(hass).entities.values() if e.domain == "notify" and e.platform == "mobile_app" and not e.disabled_by]
    if phones:
        await hass.services.async_call("notify", "send_message", {"entity_id": phones, "message": text, "title": "Home"}, blocking=False)


class Look(Tool):
    """Read everything."""

    name, title = "look_at_home_screen", "Look at the home screen"
    description = "Read the notes, alarms, running timers and speaker-only devices on the screens at home."
    annotations = llm.ToolAnnotations(read_only=True, destructive=False, idempotent=True, open_world=False)

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        now = milliseconds()
        return {
            "now": dt_util.now().strftime("%A %Y-%m-%d %H:%M"),
            "notes": [{"id": n["id"], "text": n["text"], "from": n.get("from") or ""} for n in shared.get("notes")],
            "alarms": [{"id": a["id"], "time": a["time"], "days": a["days"], "date": a.get("date"), "name": a["label"], "on": a["on"]} for a in shared.get("alarms")],
            "timers": [{"id": t["id"], "name": t["label"], "seconds_left": max(0, round((t["end"] - now) / 1000))} for t in shared.get("timers")],
            "speaker_only_devices": [{"name": b["name"], "last_asked_for": "on" if b.get("is") else "off"} for b in shared.get("buttons")],
        }


class AddNote(Tool):
    """Leave a note."""

    name, title = "add_note", "Leave a note"
    description = "Leave a note on every screen at home. It stays until someone marks it done."
    fields = {vol.Required("text"): vol.All(str, vol.Length(min=1, max=300)), vol.Optional("from", description="Who it's from"): vol.All(str, vol.Length(max=40))}

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        note = {"id": uuid4().hex, "text": args["text"], "from": args.get("from", ""), "at": milliseconds()}
        await shared.save("notes", [note, *shared.get("notes")][:20])
        return {"done": "Note left", "id": note["id"]}


class RemoveNote(Tool):
    """Take a note away."""

    name, title = "remove_note", "Remove a note"
    description = "Remove one note from the screens, by the id from look_at_home_screen."
    annotations = llm.ToolAnnotations(destructive=True, open_world=False)
    fields = {vol.Required("id"): str}

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        await drop(shared, "notes", args["id"])
        return {"done": "Note removed"}


class SetAlarm(Tool):
    """Set an alarm."""

    name, title = "set_alarm", "Set an alarm"
    description = "Set an alarm that rings on the screens at home. Leave days out for one that rings once, at the next such time."
    fields = {
        vol.Required("time", description="24-hour local time, such as 06:30"): vol.Match(r"^([01]\d|2[0-3]):[0-5]\d$"),
        vol.Optional("days", description="Repeat on these days"): [vol.In(DAYS)],
        vol.Optional("name"): vol.All(str, vol.Length(max=60)),
    }

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        now, days = dt_util.now(), [d for d in DAYS if d in args.get("days", [])]
        date = None if days else (now + timedelta(days=args["time"] <= now.strftime("%H:%M"))).strftime("%Y-%m-%d")
        alarm = {"id": uuid4().hex, "time": args["time"], "days": days, "date": date, "label": args.get("name") or "Alarm", "lights": "", "speaker": "", "on": True}
        await shared.save("alarms", sorted([*shared.get("alarms"), alarm], key=lambda a: a["time"]))
        return {"done": f"Alarm set for {args['time']} {date or 'on ' + ', '.join(days)}", "id": alarm["id"]}


class CancelAlarm(Tool):
    """Cancel an alarm."""

    name, title = "cancel_alarm", "Cancel an alarm"
    description = "Cancel one alarm, by the id from look_at_home_screen."
    annotations = llm.ToolAnnotations(destructive=True, open_world=False)
    fields = {vol.Required("id"): str}

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        gone = await drop(shared, "alarms", args["id"], check=lambda a: not (a.get("lights") or a.get("speaker")), why="That alarm also uses a light or a speaker, so delete it on the screen")
        return {"done": f"Cancelled the {gone['time']} alarm"}


class StartTimer(Tool):
    """Start a timer."""

    name, title = "start_timer", "Start a timer"
    description = "Start a timer that rings on the screens at home."
    fields = {vol.Required("minutes"): vol.All(vol.Coerce(float), vol.Range(min=0.1, max=1440)), vol.Optional("name"): vol.All(str, vol.Length(max=60))}

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        timer = {"id": uuid4().hex, "label": args.get("name") or "Timer", "end": milliseconds() + round(args["minutes"] * 60000), "by": "ai"}
        await shared.save("timers", sorted([*shared.get("timers"), timer], key=lambda t: t["end"]))
        return {"done": "Timer started", "id": timer["id"]}


class StopTimer(Tool):
    """Stop a timer."""

    name, title = "stop_timer", "Stop a timer"
    description = "Stop one timer, by the id from look_at_home_screen."
    annotations = llm.ToolAnnotations(destructive=True, open_world=False)
    fields = {vol.Required("id"): str}

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        gone = await drop(shared, "timers", args["id"])
        return {"done": f"Stopped {gone['label']}"}


class ShowMessage(Tool):
    """Show a message."""

    name, title = "show_message", "Show a message at home"
    description = "Show a message on every screen at home right now, and optionally say it on the speakers too."
    fields = {
        vol.Required("text"): vol.All(str, vol.Length(min=1, max=300)),
        vol.Optional("from", description="Who it's from"): vol.All(str, vol.Length(max=40)),
        vol.Optional("say_it", default=False): bool,
    }

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        await shared.save("message", {"id": uuid4().hex, "text": args["text"], "from": args.get("from", ""), "by": "ai", "at": milliseconds()})
        if not args["say_it"]:
            return {"done": "Shown on the screens"}
        if not hass.services.has_service("script", "hs_voice_everyone"):
            return {"done": "Shown on the screens. Not said aloud: 'Both speakers by voice' isn't set up on the Connections page."}
        await hass.services.async_call("script", "hs_voice_everyone", {"message": args["text"]}, blocking=True, context=ctx.context)
        return {"done": "Shown and said aloud"}


class SwitchSpoken(Tool):
    """Switch something only a speaker can."""

    name, title = "switch_speaker_only_device", "Switch a speaker-only device"
    description = "Turn on or off a device from speaker_only_devices. A smart speaker is asked to do it, so the result can't be checked."
    annotations = llm.ToolAnnotations(destructive=False)
    fields = {vol.Required("name"): str, vol.Required("on"): bool}

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        buttons, on = shared.get("buttons"), args["on"]
        b = next((x for x in buttons if x["name"].casefold() == args["name"].casefold()), None)
        if not b:
            raise ValueError("There's no speaker-only device with that name")
        words, device = b["on" if on else "off"], dr.async_get(hass).async_get(b["speaker"])
        alexa = device and any(i[0] == "alexa_devices" for i in device.identifiers)
        where, data = ("alexa_devices", {"device_id": b["speaker"], "text_command": words}) if alexa else ("google_assistant_sdk", {"command": words})
        if not hass.services.has_service(where, "send_text_command"):
            raise ValueError("The speaker that controls it isn't connected")
        await hass.services.async_call(where, "send_text_command", data, blocking=True, context=ctx.context)
        await shared.save("buttons", [{**x, "is": on} if x["id"] == b["id"] else x for x in buttons])
        return {"done": f"Asked the speaker: {words}"}


class Ask(Tool):
    """Hand the screen a sentence."""

    name, title = "ask_home_screen", "Ask the home screen in words"
    description = (
        "Give the home screen a sentence to carry out, as if someone at home had typed it. Use it for what the other tools can't do: saving routines "
        "('every day at 7 turn on the geyser', 'when everyone leaves start the vacuum', 'at sunset turn on the lamp'), 'turn on the plug for 20 minutes', "
        "the shopping list ('add milk to the shopping list'), scenes by name, and asking Alexa or Google ('ask Alexa to play jazz'). "
        "A screen that's open at home does it within half a minute. The answer isn't returned, so check with other tools."
    )
    annotations = llm.ToolAnnotations(destructive=False)
    fields = {vol.Required("sentence"): vol.All(str, vol.Length(min=2, max=300))}

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        if re.search(r"\b(un)?lock|\bgate|garage|\bdisarm|\bpin\b|\bkhol", args["sentence"], re.IGNORECASE):
            raise ValueError("Locks, gates and garage doors can't be changed from outside")
        timer = {"id": uuid4().hex, "label": args["sentence"], "end": milliseconds(), "by": "ai", "text": args["sentence"]}
        await shared.save("timers", sorted([*shared.get("timers"), timer], key=lambda t: t["end"]))
        return {"done": "Handed to the home screen"}


async def drop(shared: Shared, key: str, item: str, check=lambda _: True, why: str = "") -> dict[str, Any]:
    """Take one thing out of a list."""
    gone = next((x for x in shared.get(key) if x["id"] == item), None)
    if not gone:
        raise ValueError("There's nothing with that id")
    if not check(gone):
        raise ValueError(why)
    await shared.save(key, [x for x in shared.get(key) if x["id"] != item])
    return gone


class Check(Tool):
    """Find out what's wrong."""

    name, title = "check_home_screen", "Check how the home screen is doing"
    description = "For fixing problems: the version, the connections that don't work, devices that don't respond, and the latest errors."
    annotations = llm.ToolAnnotations(read_only=True, destructive=False, idempotent=True, open_world=False)

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        home = hass.data[ID]
        await hass.async_add_executor_job(home.read_notes)
        status = home.status()
        errors = hass.data["system_log"].records.to_list()[:12] if "system_log" in hass.data else []
        # Long strings of letters and numbers may be keys, so they're left out.
        clean = lambda text: re.sub(r"[\w.~+/=-]{28,}", "...", str(text))[:240]  # noqa: E731
        return {
            "release": status["release"], "gets_updates_by_itself": status["updates"], "waiting_for_restart": status["restart"],
            "home_assistant": HA_VERSION, "home_link": status["door"], "open_on_other_phones": status["app"],
            "connections_not_working": [{"name": e.domain, "state": e.state.value, "reason": clean(e.reason or "")} for e in hass.config_entries.async_entries() if not e.disabled_by and e.state.value not in ("loaded", "not_loaded")],
            "not_responding": [s.name for s in hass.states.async_all() if s.state == "unavailable"][:40],
            "errors": [{"from": e["name"], "level": e["level"], "said": clean(e["message"][0] if e["message"] else ""), "times": e["count"]} for e in errors],
        }


class Update(Tool):
    """Fetch a new version."""

    name, title = "update_home_screen", "Get the newest version now"
    description = "Ask the phone that runs the home to look for a new version of the home screen now. It normally looks every five minutes. Screens reload by themselves."

    async def do(self, hass, shared, args, ctx):  # noqa: D102
        home = hass.data[ID]
        await hass.async_add_executor_job(home.read_notes)
        if not home.status()["updates"]:
            raise ValueError("The updater isn't running here")
        await hass.async_add_executor_job(home.wanted.touch)
        return {"done": "Looking. Check again in a minute."}


TOOLS = [Check, Update, Look, AddNote, RemoveNote, SetAlarm, CancelAlarm, StartTimer, StopTimer, ShowMessage, SwitchSpoken, Ask]
