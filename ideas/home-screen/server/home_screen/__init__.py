"""What the home screen needs from the server: a link to the internet, the Alexa and Google Home apps, and tools for AI apps."""

import contextlib
import logging
from pathlib import Path
import re
import secrets
from typing import Any

import probatio as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import SOURCE_USER
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.helpers import config_validation as cv, entity_registry as er, llm
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType
from homeassistant.setup import async_setup_component

from .ai import HomeScreenTools, notice
from .door import Door

DOMAIN = "home_screen"
CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)
_LOGGER = logging.getLogger(__name__)

# What the Alexa and Google Home apps get. Locks, cameras and alarms stay out on purpose.
SHOWN = ["light", "switch", "fan", "climate", "cover", "scene", "media_player", "vacuum", "humidifier", "water_heater"]
# Speakers and their settings, which those apps already have, and doors that let people in.
NOT_FROM = {"alexa_devices", "google_assistant_sdk", "cast", "alexa_media"}
NOT_KIND = {"garage", "gate", "door"}


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Start with the choices made on the home screen."""
    home = hass.data[DOMAIN] = Home(hass, config)
    await home.load()
    llm.async_register_api(hass, HomeScreenTools(hass))
    for command in (ws_status, ws_door, ws_apps, ws_ai, ws_app, ws_update):
        websocket_api.async_register_command(hass, command)

    async def on_notice(call: ServiceCall) -> None:
        await notice(hass, call.data["text"], call.data["keep"])

    hass.services.async_register(DOMAIN, "notice", on_notice, vol.Schema({vol.Required("text"): cv.string, vol.Optional("keep", default=False): cv.boolean}))
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, home.stop)
    return True


class Home:
    """The door and the two apps."""

    def __init__(self, hass: HomeAssistant, config: ConfigType) -> None:
        """Nothing is on until it's set up."""
        self.hass, self.config = hass, config
        self.store: Store[dict[str, Any]] = Store(hass, 1, DOMAIN, private=True)
        self.data: dict[str, Any] = {}
        self.running: dict[str, Any] = {}
        self.door: Door | None = None
        # The updater on the phone and this part leave each other notes in these files.
        self.changed, self.wanted = Path(hass.config.path(".home_screen_restart")), Path(hass.config.path(".home_screen_update"))
        self.release, self.updates = "", False

    def read_notes(self, starting: bool = False) -> None:
        """Which version this is, and whether the phone's updater is there. Touches the disk."""
        if starting:
            self.changed.unlink(missing_ok=True)
        folder = Path(self.hass.config.path("www/home-screen"))
        self.updates = (folder / "updates.txt").exists()
        with contextlib.suppress(OSError):
            self.release = (folder / "release.txt").read_text()

    async def early_morning(self, _: Any) -> None:
        """New server parts start working at four in the morning, when nobody notices the restart."""
        if await self.hass.async_add_executor_job(self.changed.exists):
            await self.hass.services.async_call("homeassistant", "restart")

    async def load(self) -> None:
        """Read the choices and act on them."""
        await self.hass.async_add_executor_job(self.read_notes, True)
        async_track_time_change(self.hass, self.early_morning, hour=4, minute=7, second=0)
        self.data = {"address": "", "key": secrets.token_urlsafe(48), "google": "", "alexa": False, "app": False, "hidden": [], **(await self.store.async_load() or {})}
        self.open_door()
        await self.start_apps()

    async def stop(self, _: Any = None) -> None:
        """Close the line."""
        if self.door:
            await self.door.stop()
            self.door = None

    def open_door(self) -> None:
        """Connect to the door, if there is one."""
        if self.data["address"]:
            self.door = Door(self.hass, self.data["address"], self.data["key"], lambda: self.data["app"])
            self.door.start()

    async def set_door(self, address: str) -> None:
        """Use another door, or none."""
        await self.stop()
        was = self.data["address"]
        self.data["address"] = address
        await self.store.async_save(self.data)
        # Sign-in from outside needs Home Assistant to know this address.
        if address or self.hass.config.external_url == was:
            await self.hass.config.async_update(external_url=address or None)
        self.open_door()

    def hidden(self) -> set[str]:
        """Everything the two apps shouldn't get."""
        return {
            *self.data["hidden"],
            *(e.entity_id for e in er.async_get(self.hass).entities.values() if e.platform in NOT_FROM or (e.device_class or e.original_device_class) in NOT_KIND),
        }

    async def start_apps(self) -> None:
        """Turn on Home Assistant's own free links for Alexa and Google. Changes after that need a restart."""
        out = sorted(self.hidden())
        if self.data["alexa"] and "alexa" not in self.config and "alexa" not in self.running:
            self.running["alexa"] = (True, self.data["hidden"])
            await async_setup_component(self.hass, "alexa", {"alexa": {"smart_home": {"locale": "en-IN", "filter": {"include_domains": SHOWN, "exclude_entities": out}}}})
        if self.data["google"] and "google_assistant" not in self.config and "google_assistant" not in self.running:
            self.running["google_assistant"] = (self.data["google"], self.data["hidden"])
            await self.start_google(out)

    async def start_google(self, out: list[str]) -> None:
        """Open the Google link directly. Its usual setup only works with lines typed into configuration.yaml."""
        try:
            from homeassistant.components.google_assistant import GOOGLE_ASSISTANT_SCHEMA  # noqa: PLC0415
            from homeassistant.components.google_assistant.http import GoogleAssistantView, GoogleConfig  # noqa: PLC0415

            google = GoogleConfig(self.hass, GOOGLE_ASSISTANT_SCHEMA({"project_id": self.data["google"], "exposed_domains": SHOWN, "entity_config": {e: {"expose": False} for e in out}}))
            await google.async_initialize()
            self.hass.http.register_view(GoogleAssistantView(google))
        except Exception:
            # A new version of Home Assistant may move these. Everything else should still start.
            _LOGGER.exception("The Google Home link didn't start")
            self.running.pop("google_assistant")

    def restart(self) -> bool:
        """Whether something was changed that only starts working after a restart."""
        now = {"alexa": (self.data["alexa"], self.data["hidden"]), "google_assistant": (self.data["google"], self.data["hidden"])}
        return any(now[app] != ran for app, ran in self.running.items())

    @callback
    def status(self) -> dict[str, Any]:
        """What the Connections page shows. The key is never shown."""
        return {
            "address": self.data["address"], "door": self.door.state if self.door else "off",
            "google": self.data["google"], "google_on": "google_assistant" in self.running or "google_assistant" in self.config, "alexa": self.data["alexa"], "hidden": self.data["hidden"], "shown": SHOWN, "never": sorted(self.hidden() - set(self.data["hidden"])),
            "app": self.data["app"], "release": self.release, "updates": self.updates,
            "restart": self.restart() or self.changed.exists(), "ai": bool(self.hass.config_entries.async_loaded_entries("mcp_server")),
        }


@websocket_api.websocket_command({vol.Required("type"): "home_screen/status"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_status(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Say how things are."""
    await hass.async_add_executor_job(hass.data[DOMAIN].read_notes)
    connection.send_result(msg["id"], hass.data[DOMAIN].status())


@websocket_api.websocket_command({vol.Required("type"): "home_screen/door", vol.Required("address"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_door(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Connect to a door on the internet."""
    address = msg["address"].strip().rstrip("/").lower()
    if address and "://" not in address:
        address = f"https://{address}"
    if address and not re.fullmatch(r"https://[a-z0-9-]+(\.[a-z0-9-]+)+|http://(localhost|127\.0\.0\.1):\d+", address):
        connection.send_error(msg["id"], "bad_address", "that isn't a web address like https://home-link.example.workers.dev")
        return
    await hass.data[DOMAIN].set_door(address)
    connection.send_result(msg["id"], hass.data[DOMAIN].status())


@websocket_api.websocket_command({
    vol.Required("type"): "home_screen/apps",
    vol.Optional("google"): vol.Match(r"^([a-z][a-z0-9-]{4,60})?$", msg="that isn't a Google project ID, like my-home-2ab12"),
    vol.Optional("alexa"): bool,
    vol.Optional("hidden"): [str],
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_apps(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Choose what the Alexa and Google Home apps get."""
    home: Home = hass.data[DOMAIN]
    home.data = {**home.data, **{k: msg[k] for k in ("google", "alexa", "hidden") if k in msg}}
    await home.store.async_save(home.data)
    await home.start_apps()
    connection.send_result(msg["id"], home.status())


@websocket_api.websocket_command({vol.Required("type"): "home_screen/ai", vol.Required("on"): bool})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_ai(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Let AI apps in, with the home's devices and this screen's own tools."""
    entries = hass.config_entries.async_entries("mcp_server")
    if msg["on"] and not entries:
        flow = await hass.config_entries.flow.async_init("mcp_server", context={"source": SOURCE_USER})
        await hass.config_entries.flow.async_configure(flow["flow_id"], {})
        entry = hass.config_entries.async_entries("mcp_server")[0]
        # Only the devices shown to voice assistants and our tools, not Home Assistant's own settings.
        hass.config_entries.async_update_entry(entry, title="Home screen for AI apps", data={**entry.data, "all_llm_apis": False, "llm_hass_api": [llm.LLM_API_ASSIST, DOMAIN]})
        await hass.config_entries.async_reload(entry.entry_id)
    elif not msg["on"]:
        for entry in entries:
            await hass.config_entries.async_remove(entry.entry_id)
    connection.send_result(msg["id"], hass.data[DOMAIN].status())


@websocket_api.websocket_command({vol.Required("type"): "home_screen/app", vol.Required("on"): bool})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_app(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Open the home screen to people's own phones, or close it."""
    home: Home = hass.data[DOMAIN]
    home.data = {**home.data, "app": msg["on"]}
    await home.store.async_save(home.data)
    connection.send_result(msg["id"], home.status())
    if home.door and not msg["on"]:
        home.door.close_screens()


@websocket_api.websocket_command({vol.Required("type"): "home_screen/update"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_update(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Ask the updater on the phone to look for a new version now."""
    await hass.async_add_executor_job(hass.data[DOMAIN].wanted.touch)
    connection.send_result(msg["id"])
