# Home screen

One system for the whole home that lives on an old Android phone. The phone is the server and the screen: it hangs by the door, and you can say or type anything to it. A small window on a laptop and a projector show the same home.

**Status:** version 4, with a new look, works with the newest real Home Assistant (2026.12), installed by the phone script inside a stand-in for the phone, with stand-in speakers and test devices. It has not been tried yet on a real phone, a Smart Life account, an Echo, a Google speaker or a projector.

## What it does

| | |
| --- | --- |
| **The clock** | What the screen shows most of the time: a large clock on black, lit in the colour of the lamps that are on, and a dim red at night. Swipe sideways for a clock with your day, your home with its lit rooms, or your photos. Touch it and the home opens. |
| **Home** | Your plugs, lights, vacuum and the rest as tiles. A touch switches one, holding it opens everything it can do. Beside them: what matters now, such as a timer, music, the weather or an open door. |
| **Talk** | Say or type anything, several things at once: "turn off the lights, wake me at 6:30 and play some jazz". It does what it can itself, then asks Home Assistant, an AI helper, Google or Alexa. Everyday Hindi works for switching things. |
| **Rooms** | Your rooms, arranged to match your real home and glowing where the lights are on. Swipe sideways to get here, and on to Today and House. |
| **Leaving, Coming home, Good night** | What's still on, open doors, rain, notes and your next appointment, with one button to deal with it |
| **Today** | Alarms, timers, a shared shopping list, notes for everyone, the week's calendar and weather |
| **House** | Who's home, cameras, rooms, power, low batteries, things not responding, and what happened lately |
| **Room** | Lights, fans, AC, curtains, locks, plugs, music, vacuums, cameras, and a remote for an Android TV projector |
| **Ideas** | What each thing you own could do by itself, one switch each: a vacuum that cleans while you're out, a plug that turns itself off, a light that wakes you slowly. It also notices what you do at the same time most days and offers to take over. |
| **A page for each thing** | What's plugged in, what it costs to run, its ideas, its name and room, and what it did lately |
| **Routines** | "Weekdays at 06:30, bedroom lights on", and saved scenes. They run in the server, even with every screen off. |
| **From anywhere** | Claude and other AI apps can control the home, and your things show up in the Google Home and Alexa apps, with no subscription |
| **Setup** | What's connected and what isn't, a PIN for guests, which speaker does what, and the laptop window |
| **Over everything** | Alarms, timers, messages, the doorbell with its camera, and smoke, gas or water leaks |

## Who does what you ask

1. **This screen:** switching things, brightness, temperature, alarms, timers, reminders, lists, notes, messages, "in ten minutes", "every day at 7", and questions about your home, weather and calendar.
2. **Home Assistant**, then **the AI helper** if you connect one.
3. **Google or Alexa** for the rest. Music goes to Alexa. You can also name one: "ask Alexa to...", "Hey Google, ...".

## Install on the phone

You need an Android phone with 64-bit Android, 3 GB of memory or more and 6 GB free. It isn't rooted or changed.

1. Install **[Termux](https://f-droid.org/packages/com.termux/)** from F-Droid. The Play Store's Termux is a different version.
2. In Android's settings, for Termux: Battery, **Unrestricted**. On a OnePlus also allow **auto-launch**. On Android 14 or newer, tap Build number seven times in About device, then in Developer options turn on **Disable child process restrictions**, or Android may stop the server.
3. Open Termux, type this and press Enter. It downloads about 1 GB, so use Wi-Fi and keep Termux open.

```bash
curl -fsSL https://raw.githubusercontent.com/farshaikh17/msdev/claude/modest-franklin-satvh2/ideas/home-screen/phone.sh -o phone.sh && sh phone.sh
```

4. When it says Done, it opens the **Home app** for you to install. Android asks whether Termux may install apps: say yes. (The app is also [here](https://raw.githubusercontent.com/farshaikh17/msdev/claude/modest-franklin-satvh2/ideas/home-screen/app/home.apk).) Open it and allow **Run commands in Termux**, which lets it start the server.
5. Create your account and set your home's location, then press **Back to the home screen** and sign in.
6. In **Setup, This screen**, press **Make this the phone's main app** and pick Home. From now on the phone opens it by itself, full screen, always on, and turns with the phone.

If the script stops halfway, run the same line again: it carries on. In Termux, `home status` shows the address for other screens and `home log` shows what went wrong. Your settings stay in Termux's `home` folder, and uninstalling Termux deletes them.

In your router, reserve this phone's address, so other screens can always find it.

## It updates itself

The phone looks for a new version every five minutes and puts it in place. Screens change over by themselves while they're resting, and if a new version doesn't start, they go back to the one before. New server parts begin working after a restart, at four in the morning or when you press **Restart now** in Setup. The Home app only shows what the server gives it, so it doesn't need reinstalling.

Whoever can change this repo's branch can change what runs in your home. Keep two-step sign-in on for the GitHub account.

`home upgrade` in Termux replaces Home Assistant itself, about 1 GB. Once or twice a year is enough.

For whoever makes the changes: raise `version` in `release.txt`, or phones won't fetch it. `from` names the branch to follow after that.

## Leave the Smart Life app behind

1. In **Setup, Connections, Smart Life**, follow the three steps. You type in a User Code from the Smart Life app, then scan a code with it. It's free.
2. Say which room each thing is in. They are on the first page straight away.
3. Keep the Smart Life account, and the app for the day you buy something new: a new device joins the Wi-Fi through it, then shows up here by itself.

These devices are switched through Tuya's servers, as in the Smart Life app, so they need the internet.

## On everyone's phones, tablets and laptops

**Connections, Your other phones and laptops** shows a code to scan.

- **On the home Wi-Fi** it works straight away.
- **Anywhere:** connect the home link below, then switch on **Open it from anywhere**. This also gives the secure address that speaking and a full-screen app on an iPhone need.

Everyone signs in with the same name and password, so lists, notes and alarms are shared. On an iPhone or iPad: Share, then Add to Home Screen. Away from home, cameras show a new picture every few seconds instead of video.

**Android 12 or 13** has no switch for child processes. If Termux says "signal 9", connect the phone to a computer once with adb and run `adb shell settings put global settings_enable_monitor_phantom_procs false`.

## A wake word, if you want one

**[Kiosk Satellite](https://github.com/jxlarrea/kiosk-satellite)** (free for personal use) can take the Home app's place. It also wakes when someone walks up, and listens for a wake word.

1. Give it the address `http://127.0.0.1:8123` and sign in.
2. Settings, Home Assistant, Custom Pages: add `/local/home-screen/index.html` and make it the default.
3. Turn on Voice Satellite and pick a wake word. Then in our Setup, Connections, choose **Wake word**, and enter `127.0.0.1` and port `6053`.
4. The wake word needs something that understands speech: the AI helper, or another speech service in Home Assistant. Then press **Both speakers by voice** in Connections, so it can use Alexa and Google.

Without it, press the coloured microphone and speak.

## Start small

One light, a few plugs and a robot vacuum are enough. Connect them in **Setup, Connections**, then:

1. **Name the plugs.** Tap a room, then the plug's name. Say what's in it: **It's a lamp** makes it one of your lights everywhere, and **It must stay on** protects a fridge or the Wi-Fi router.
2. **Open Setup, Ideas** and turn on what you like. Each one is a normal Home Assistant automation, so it works with every screen off.
3. **Say it:** "start the vacuum", "vacuum the bedroom", "turn on the geyser for 20 minutes", "when everyone leaves, start the vacuum", "at sunset turn on the lamp", "how much electricity did we use today?"
4. **Connect your phones** (Connections, Who's home). Then the home knows when everyone's out, and can send alerts to your phones.

Anything you add later, such as a motion sensor, a door sensor or an infrared remote for the AC, brings its own ideas with it.

Good to know: "vacuum the bedroom" needs a vacuum that shares its rooms with Home Assistant. Costs need a plug that measures power. Habits need about four days to show. Don't rely on "Turns itself off" for safety with a geyser or an iron: after a restart it starts counting again.

## Connect your home

Everything is in **Setup, Connections**, with the steps for each. In a sensible order:

1. **Alexa.** Your Amazon account needs two-step verification with an authenticator app.
2. **Your lights, plugs and AC**, by brand. Many Indian brands use the Smart Life account.
3. **Things only Alexa or Google can switch.** In Setup, paste a list like `Bedroom: tube light, fan, AC`. Pressing one sends the speaker the words you'd say. The screen can't see it switched another way, so it shows what it last asked for.
4. **Google speaker.** The longest: Google asks for a free project first.
5. **AI helper**, **Google Calendar**, **projector** and everyone's phones, if you like.

## From anywhere, free

Google Home, Alexa and AI apps such as Claude can reach your home through the **home link**, a private address on the internet. It isn't a device and there's nothing to buy. It replaces the paid Home Assistant Link.

**How it works.** The phone keeps a line open to a tiny relay on Cloudflare's free plan. Requests come back down that line, so nothing is opened in your router and you don't need a domain name. The link keeps nothing but a fingerprint of your phone's key.

**What's open.** Only the sign-in page, the AI address, the Google and Alexa links, and the reports from the Home Assistant app on your own phones. This app too, once you switch that on: someone signed in there can do everything the screen by the door can. The rest of the home answers "Not here". Whoever comes in signs in with your home's name and password, and ten tries in fifteen minutes is the limit. So choose a long password, and turn on two-step sign-in in your Home Assistant profile under Security.

### 1. Make the link

On a computer with [Node.js](https://nodejs.org) and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account:

```bash
git clone -b claude/modest-franklin-satvh2 https://github.com/farshaikh17/msdev && cd msdev/ideas/home-screen/relay && npm install && npx wrangler deploy --name home-link-$RANDOM$RANDOM
```

It ends with an address such as `https://home-link-12345.your-name.workers.dev`. On the home screen open **Setup, Connections, Home link**, paste it and press **Connect**. The first phone to connect owns the link, so do this straight away.

### 2. Choose who comes in

Each has its steps and the lines to copy in **Connections**:

| | What you do | Cost |
| --- | --- | --- |
| **Claude, ChatGPT, Codex and other AI apps** | Press **Let AI apps in**, then paste the MCP address into the app and sign in | Free. The app's own plan may limit custom connectors. |
| **Google Home app** | Make a free project with Google and copy in four lines | Free |
| **Alexa app** | Make a private skill, and run one line in Amazon's CloudShell | Free, but the AWS account asks for a card |

**What AI apps can do:** switch and read the devices your voice assistants may use, and read and add notes, alarms, timers and messages. They can check what isn't working and fetch a new version, so Claude can help when something breaks. They can also make routines from a sentence, such as "every day at 11 start the vacuum". They can also use Alexa and Google once **Both speakers by voice** is set up. To give them less or more, open Settings, System, AI in Home Assistant.

**Locks, cameras, gates and garage doors** are never sent to the Google Home and Alexa apps, and AI apps don't get locks or cameras unless you allow it in Home Assistant. In **What both apps see** you can leave out anything else, such as a lamp Alexa already has.

It also works the other way: with **Other AI tools** in Connections, the home's AI helper can use any app that has an MCP address.

## On the laptop

Open the address from `home status`. In Setup, **On this laptop** gives one line to paste. It makes a small window with its own icon, where speaking works too. **Open as a small window** keeps it on top of other windows, in Chrome or Edge.

## On the projector

If it runs Android, open the same address in its browser and use the remote's arrows, OK and Back. If it doesn't, connect a TV stick or cast the phone. In Setup turn on **Big screen**.

## Good to know

- **What a phone can't do as a server:** Bluetooth, USB sticks such as Zigbee, and finding devices by itself. Things are added by account or by address.
- On an old phone, update **Android System WebView** and **Chrome** in the Play Store first. They draw this screen.
- Whatever listens hears your words: the phone's browser sends speech to its maker, and Google or Alexa get what's passed on.
- A phone that charges forever wears its battery and can make it swell. Turn on its charge limit, remove the case, keep it out of the sun, and check now and then that the back is flat.
- Browsers stay silent until the screen has been touched once, so tap it after a restart or alarms will ring without sound.
- Alarms and timers need at least one screen on. An alarm's light and speaker don't. Keep real smoke and gas alarms: this is an extra, not a replacement.
- The PIN keeps guests and children out of Setup and locks. It won't stop a determined person. To remove a lost screen, delete its login in your Home Assistant profile under Security.
- The address on your home Wi-Fi isn't encrypted, so never forward it in your router. The home link above is the safe way in.
- **All off**, Leaving and saved scenes never touch plugs, in case one feeds the fridge or the router.
- Sign in on every screen with the same account. The plan, alarms, timers and notes are shared through it.

## On a computer instead

A Raspberry Pi or an old Linux laptop with [Docker](https://get.docker.com) can be the server too:

```bash
curl -fsSL https://raw.githubusercontent.com/farshaikh17/msdev/claude/modest-franklin-satvh2/ideas/home-screen/install.sh | sudo sh
```

On a Home Assistant box, run it without `sudo` in the Terminal & SSH app and restart Home Assistant once.

## Try it and test it

`python3 -m http.server -d www`, then open `http://localhost:8000` and choose "Try a sample home".

- `npm test` checks how sentences are understood, how rooms, routines and alarms are worked out, ideas and habits, and what the home link lets in. It needs Python too.
- `npm run test:screen` walks through the whole sample home in a browser. It needs Playwright.

| File in `www/` | What it does |
| --- | --- |
| `model.js` | Works out rooms, speakers, layout, routines and alarms |
| `words.js` | Turns a sentence into jobs, and answers questions about the home |
| `hub.js`, `home-assistant.js`, `sample.js` | The home: what's shared, the real connection, and the made-up one |
| `app.js`, `morph.js` | Drawing and moving between pages, resting, remotes, alarms and the PIN |
| `home.js`, `tiles.js`, `rest.js` | The first page, its tiles, and the clock faces |
| `smartlife.js` | Brings things across from Smart Life |
| `ideas.js`, `thing.js` | What each thing could do by itself, habits, and the page for one thing |
| `talk.js` | Does the jobs, or passes them on |
| `plan.js`, `room.js`, `today.js`, `moments.js`, `house.js`, `connect.js`, `routines.js`, `setup.js` | One page each |
| `ui.js`, `style.css` | Shared pieces and the look |

| Elsewhere | |
| --- | --- |
| `phone.sh`, `install.sh` | Put everything on the phone, or on a computer |
| `home.sh` | The `home` command: runs the server and fetches updates |
| `app/` | The Android app, and how it's built. Its signing key isn't here: without it, a changed app must be removed and installed again. |
| `server/home_screen/` | The part inside Home Assistant: the home link, the Google and Alexa apps, and the tools for AI apps |
| `relay/` | The home link, on Cloudflare |
| `alexa/link.sh` | Makes the small relay Amazon asks for |

The typeface is Google Sans Flex (`www/font-license.txt`). Icons are from [Lucide](https://lucide.dev) (ISC licence), and the codes to scan come from [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT licence).
