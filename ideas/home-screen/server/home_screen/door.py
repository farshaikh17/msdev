"""The home link: a line from this home to its address on the internet. The home calls out, so nothing is opened in the router."""

import asyncio
import base64
from collections import deque
from collections.abc import Callable, Coroutine
import json
import logging
import re
import time

import aiohttp

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

_LOGGER = logging.getLogger(__name__)

# The only addresses that work from outside, whatever the door sends.
OPEN = re.compile(
    r"/auth/(authorize|token|revoke|providers|login_flow(/[\w-]+)?)"
    r"|/\.well-known/oauth-(authorization-server|protected-resource)(/[\w./-]*)?"
    r"|/(frontend_latest|frontend_es5|static)/[\w./-]+"
    r"|/(manifest\.json|service_worker\.js|sw-modern\.js|sw-legacy\.js)"
    r"|/api/mcp(/[\w-]+)?|/api/google_assistant|/api/alexa/smart_home|/api/webhook/[0-9a-f]{64}"
)
# The home screen itself, for people's own phones and laptops. Only when that's switched on in Connections.
APP = re.compile(
    r"/"
    r"|/local/home-screen/(v\d+/)?[\w-]+\.(html|js|css|woff2|png|json|txt)"
    r"|/api/websocket"
    r"|/api/calendars/calendar\.\w+"
    r"|/api/config/(automation|script)/config/hs_\w+"
    r"|/api/config/config_entries/flow(/\w+)?"
    r"|/api/(camera_proxy/camera|media_player_proxy/media_player)\.\w+"
    r"|(?i:/media/local/photos/[\w .%()-]+\.(jpe?g|png|webp|gif|heic))"
)
START = "/local/home-screen/index.html"
BIGGEST = 12 * 1024 * 1024
SKIP = {"content-length", "content-encoding", "transfer-encoding", "connection", "server", "date", "keep-alive"}
TRIES, WITHIN = 10, 15 * 60  # wrong or right, this many sign-ins from outside in this many seconds


class Refused(Exception):
    """A request that isn't let in."""

    def __init__(self, status: int, text: str) -> None:
        """Keep what to answer."""
        super().__init__(text)
        self.status = status


class Door:
    """Keeps the line open and lets requests in."""

    def __init__(self, hass: HomeAssistant, address: str, key: str, app: Callable[[], bool]) -> None:
        """Get ready; start() connects."""
        self.hass, self.address, self.key = hass, address, key
        self.app = app  # whether the home screen may be opened from outside
        self.state = "connecting"
        self._tries: deque[float] = deque()
        self._work: set[asyncio.Task] = set()
        self._screens: dict[str, asyncio.Queue[dict | None]] = {}
        self._task: asyncio.Task | None = None

    def start(self) -> None:
        """Connect, and keep connecting."""
        self._task = self.hass.async_create_background_task(self._run(), "home_screen door")

    async def stop(self) -> None:
        """Hang up."""
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)

    async def _run(self) -> None:
        wait = 2
        while True:
            try:
                async with async_get_clientsession(self.hass).ws_connect(
                    f"{self.address}/line".replace("http", "ws", 1),
                    headers={"Authorization": f"Bearer {self.key}"},
                    heartbeat=30, max_msg_size=4 * 1024 * 1024, timeout=aiohttp.ClientWSTimeout(ws_close=5),
                ) as line:
                    self.state, wait = "connected", 2
                    try:
                        async for m in line:
                            if m.type is aiohttp.WSMsgType.TEXT:
                                self._hear(line, json.loads(m.data))
                    finally:
                        self.close_screens()
                self.state = "connecting"
            except aiohttp.WSServerHandshakeError as err:
                self.state = "taken" if err.status == 403 else "wrong address"
                wait = 60
            except (aiohttp.ClientError, TimeoutError, OSError, ValueError) as err:
                self.state = "no answer"
                _LOGGER.debug("The door doesn't answer: %s", err)
            await asyncio.sleep(wait)
            wait = min(wait * 2, 60)

    def _do(self, job: Coroutine) -> None:
        task = self.hass.async_create_background_task(job, "home_screen request")
        self._work.add(task)
        task.add_done_callback(self._work.discard)

    def _hear(self, line: aiohttp.ClientWebSocketResponse, message: dict) -> None:
        """A request, or something about a screen that's open somewhere."""
        if not (screen := message.get("ws")):
            self._do(self._answer(line, message))
        elif message.get("open"):
            self._screens[screen] = asyncio.Queue()
            self._do(self._screen(line, screen, self._screens[screen]))
        elif waiting := self._screens.get(screen):
            waiting.put_nowait(None if message.get("close") else message)

    def close_screens(self) -> None:
        """Hang up every screen outside, for when the link closes or this is switched off."""
        for waiting in self._screens.values():
            waiting.put_nowait(None)

    async def _screen(self, line: aiohttp.ClientWebSocketResponse, screen: str, waiting: asyncio.Queue) -> None:
        """Carry one screen's messages to Home Assistant and back."""
        back: asyncio.Task | None = None
        try:
            if not self.app():
                return
            async with async_get_clientsession(self.hass).ws_connect(
                f"http://127.0.0.1:{self.hass.config.api.port}/api/websocket", max_msg_size=BIGGEST
            ) as home:

                async def carry() -> None:
                    async for m in home:
                        if m.type is aiohttp.WSMsgType.TEXT:
                            await line.send_str(json.dumps({"ws": screen, "text": m.data}))
                    waiting.put_nowait(None)

                back = self.hass.async_create_background_task(carry(), "home_screen screen")
                signed_in = False
                while m := await waiting.get():
                    if "bytes" in m:
                        await home.send_bytes(base64.b64decode(m["bytes"]))
                        continue
                    if not signed_in:
                        self._check_token(str(json.loads(m["text"]).get("access_token", "")))
                        signed_in = True
                    await home.send_str(m["text"])
        except (aiohttp.ClientError, Refused, ValueError, AttributeError, OSError) as err:
            _LOGGER.debug("A screen outside was hung up: %s", err)
        finally:
            if back:
                back.cancel()
            self._screens.pop(screen, None)
            if not line.closed:
                await line.send_str(json.dumps({"ws": screen, "close": True}))

    async def _answer(self, line: aiohttp.ClientWebSocketResponse, request: dict) -> None:
        try:
            status, headers, body = await self._pass(request)
        except Refused as err:
            status, headers, body = err.status, {"content-type": "text/plain"}, str(err).encode()
        except (aiohttp.ClientError, TimeoutError) as err:
            _LOGGER.warning("A request from outside failed: %s", err)
            status, headers, body = 502, {"content-type": "text/plain"}, b"The home couldn't answer"
        if not line.closed:
            await line.send_str(json.dumps({"id": request["id"], "status": status, "headers": headers, "body": base64.b64encode(body).decode()}))

    async def _pass(self, request: dict) -> tuple[int, dict, bytes]:
        path, method = request["path"], request["method"]
        bare = path.partition("?")[0]
        photo = bare.startswith("/media/")  # signed by Home Assistant, and names may have spaces
        if ".." in bare or ("%" in bare and (not photo or re.search(r"%(2f|5c|2e|00|25)", bare, re.I))):
            raise Refused(404, "Not here")
        if not OPEN.fullmatch(bare):
            if not APP.fullmatch(bare) or bare == "/api/websocket":
                raise Refused(404, "Not here")
            if not self.app():
                raise Refused(200 if bare == "/" else 404, "This is a home's private link. There's nothing to see here.")
            if bare == "/":
                return 302, {"location": START, "cache-control": "no-store"}, b""
        if bare.startswith("/api/webhook/"):
            self._check_phone(bare.rpartition("/")[2])
        headers = {k.lower(): v for k, v in request["headers"].items()}
        body = base64.b64decode(request["body"])
        self._check_sign_in(method, bare, body)
        if token := headers.get("authorization", "").removeprefix("Bearer "):
            self._check_token(token)
        # Home Assistant recognises its outside address by the host and port.
        host = self.address.partition("://")[2]
        headers["host"] = host if ":" in host else f"{host}:443"
        headers["accept-encoding"] = "identity"
        async with async_get_clientsession(self.hass).request(
            method, f"http://127.0.0.1:{self.hass.config.api.port}{path}", headers=headers, data=body or None,
            allow_redirects=False, timeout=aiohttp.ClientTimeout(total=55),
        ) as r:
            if (r.content_length or 0) > BIGGEST:
                raise Refused(413, "Too big to send")
            answer = await r.read()
            if bare == "/auth/token" and r.status == 200:
                self._check_token(json.loads(answer).get("access_token", ""))
            return r.status, {k: v for k, v in r.headers.items() if k.lower() not in SKIP}, answer

    def _check_sign_in(self, method: str, path: str, body: bytes) -> None:
        """Only names and passwords from outside, and only a few tries, so nobody can keep guessing."""
        if method != "POST" or not path.startswith("/auth/login_flow"):
            return
        if path == "/auth/login_flow":
            try:
                handler = json.loads(body)["handler"]
            except (ValueError, KeyError, TypeError):
                handler = None
            if handler != ["homeassistant", None]:
                raise Refused(403, "Sign in with your name and password")
            return
        now = time.monotonic()
        while self._tries and now - self._tries[0] > WITHIN:
            self._tries.popleft()
        if len(self._tries) >= TRIES:
            raise Refused(429, "Too many tries. Wait fifteen minutes.")
        self._tries.append(now)

    def _check_phone(self, webhook: str) -> None:
        """Only the Home Assistant app on people's phones. Requests from here look local, so other webhooks stay shut."""
        if not any(e.data.get("webhook_id") == webhook for e in self.hass.config_entries.async_loaded_entries("mobile_app")):
            raise Refused(404, "Not here")

    def _check_token(self, token: str) -> None:
        """People who may only sign in at home can't use the link."""
        login = self.hass.auth.async_validate_access_token(token)
        if login and login.user.local_only:
            raise Refused(403, "This account only works at home")
