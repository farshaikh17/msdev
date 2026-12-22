# Home screen

One system for the whole home, on a wall phone, a projector and any other browser. The home is drawn as a floor plan, and a room fills with light when its lights are on.

**Status:** version 2 works with a real Home Assistant (2026.2) running test devices and stand-in speakers. It has not been tried yet with a real Echo, Google speaker, phone or projector.

## What it does

| | |
| --- | --- |
| **Plan** | Your rooms, arranged to match your real home. Tap a room's lamp for its lights, or the room for everything in it. Scenes and "All off" sit below. |
| **Room** | Lights (brightness, colour), fans, AC, curtains, locks, plugs, music, vacuums, cameras, temperature and humidity |
| **Ask** | Type or say a command to the home, Alexa or Google, or tell everyone something on every screen and speaker |
| **Today** | Timers that ring on every screen, a shared shopping list, the week's calendar and weather |
| **Routines** | "Weekdays at 06:30, bedroom lights on". Save how the home looks now as a scene. Both keep working with every screen off. |
| **Resting** | A dim, slowly moving clock on black, or your photos. Shows open doors, timers and what's playing. |
| **Alarms** | The doorbell with its camera, and smoke, gas or water leaks, over everything else |

## Why it needs Home Assistant

Alexa and Google don't talk to each other. [Home Assistant](https://www.home-assistant.io/installation/) is free and talks to both. It needs one small computer that is always on, such as a Raspberry Pi or an old laptop.

## Install

**On an old laptop or a Raspberry Pi running Linux.** First get Docker, which runs Home Assistant:

```bash
curl -fsSL https://get.docker.com | sudo sh
```

Then this installs Home Assistant and the home screen:

```bash
curl -fsSL https://raw.githubusercontent.com/farshaikh17/msdev/claude/modest-franklin-satvh2/ideas/home-screen/install.sh | sudo sh
```

**If you already have a Home Assistant box**, open its Terminal & SSH app and run the second command without `sudo`. Restart Home Assistant once.

It prints the address to open on each screen. Create your account at the same address without the `/local/...` part first. Run the command again any time to update: resting screens pick up the new version within 15 minutes.

## Connect your home

In Home Assistant, go to Settings, Devices & services, Add integration:

1. **Alexa Devices** for the Echo. Your Amazon account needs two-step verification with an authenticator app.
2. **Google Assistant SDK** for the Xiaomi speaker. This takes longer, because Google asks you to create a free project first.
3. **Your lights, plugs, fans and AC**, by brand, each in a room.
4. If you like: **Google Calendar**, and pictures in the media folder's `photos` folder (`/opt/home-assistant/media/photos` with the install above).

**Anything Alexa controls but Home Assistant can't** still works. On the screen, open Setup and add it under "Things only a speaker controls". Pressing it sends the Echo the words you'd say. The screen can't see if someone switches it another way, so it shows what it last asked for.

## The phone

- Android settings, About device: tap Build number seven times. Then in Developer options turn on **Stay awake** (while charging).
- [Fully Kiosk Browser](https://www.fully-kiosk.com/) shows the page full screen and can start it when the phone starts.
- To talk instead of typing, use the microphone on the phone's keyboard. The screen's own Speak button only appears on a secure (https) address, because browsers insist on it.
- Browsers stay silent until the screen has been touched once, so tap it after a restart or timers will ring without sound.
- A phone that charges forever wears its battery and can make it swell. Turn on the phone's charge limit if it has one, remove the case, keep it out of the sun, and check now and then that the back is flat.

## The projector

If it runs Android, open the same address in its browser and use the remote's arrows, OK and Back. If it doesn't, connect a TV stick or cast the phone. In Setup turn on **Big screen** for larger writing and buttons for YouTube, Netflix, Prime Video and Hotstar.

## Good to know

- Sign in on every screen with the same account. The floor plan, timers and messages are shared through it. Saving routines and rooms needs an administrator's account.
- Anyone who can touch the screen can control the home, including locks. To remove a lost screen, delete its login in your Home Assistant profile under Security.
- Use it on your home Wi-Fi only. The address isn't encrypted, so don't open it to the internet.
- **All off** and saved scenes never touch plugs, in case one feeds the fridge or the router.
- Timers and alarms need at least one screen switched on. Keep real smoke and gas alarms as well: this is an extra, not a replacement.

## Try it and test it

`python3 -m http.server -d www`, then open `http://localhost:8000` and choose "Try a sample home".

- `npm test` checks how rooms, routines, scenes and alarms are worked out. Nothing needs installing.
- `npm run test:screen` walks through the whole sample home in a browser. It needs Playwright.

| File in `www/` | What it does |
| --- | --- |
| `model.js` | Works out rooms, speakers, layout, routines and alarms |
| `hub.js`, `home-assistant.js`, `sample.js` | The home: what's shared, the real connection, and the made-up one |
| `app.js` | Drawing, resting, remotes and alarms |
| `plan.js`, `room.js`, `today.js`, `ask.js`, `routines.js`, `setup.js` | One page each |
| `ui.js`, `style.css` | Shared pieces and the look |

The typeface is Atkinson Hyperlegible Next (`www/font-license.txt`).
