# Home screen

One screen for the whole home. It's drawn as a floor plan, and a room fills with light when its lights are on. Tap a room to control its lights, fans, AC, curtains and music. **Ask a speaker** sends a typed command to Alexa or Google. After a minute untouched it becomes a dim clock.

The same page runs on a wall phone, a projector (using the arrow keys on its remote) and any other browser. They all stay in step.

**Status:** version 1 works with a real Home Assistant (2026.2) running test devices. It has not been tried yet with a real Echo, Google speaker, phone or projector.

## Why it needs Home Assistant

Alexa and Google don't talk to each other. [Home Assistant](https://www.home-assistant.io/installation/) is free and talks to both, so this screen only has to talk to Home Assistant. It needs one small computer that is always on, such as a Raspberry Pi or an old laptop.

## Set up

1. **Install Home Assistant** and create your account.
2. **Connect the Echo:** Settings, Devices & services, Add integration, **Alexa Devices**. Your Amazon account needs two-step verification with an authenticator app.
3. **Connect Google:** add **Google Assistant SDK** the same way and follow its guide. It takes longer because Google asks you to create a free project first.
4. **Add your lights, plugs, fans and AC** using their own brands' integrations, and put each one in a room. A device without an integration won't appear in the floor plan, but you can still control it by asking Alexa from this screen.
5. **Copy the `www` folder** from here into Home Assistant's `config/www/` and rename it `home-screen`. If `config/www` didn't exist before, restart Home Assistant.
6. **Open** `http://homeassistant.local:8123/local/home-screen/index.html` on each screen and sign in once. If that address doesn't open, use the computer's number instead, such as `http://192.168.1.20:8123/...`.

Scenes made in Home Assistant (for example "Movie night") appear as buttons. To hide a device, turn off "Visible" in its Home Assistant settings.

After replacing these files, clear the browser's cache on each screen. Home Assistant tells browsers to keep files for a month.

## The phone

- Android settings, About device: tap Build number seven times. Then in Developer options turn on **Stay awake** (while charging).
- [Fully Kiosk Browser](https://www.fully-kiosk.com/) shows the page full screen and can start it when the phone starts.
- The resting screen is black, and the clock moves every minute, so it shouldn't burn into the display.
- A phone that charges forever wears its battery and can make it swell. Turn on the phone's charge limit if it has one, remove the case, keep it out of the sun, and check now and then that the back is flat.

## The projector

If it runs Android, open the same address in its browser and use the remote's arrows, OK and Back. If it doesn't, connect a TV stick or cast the phone.

## Good to know

- The sign-in is saved in each screen's browser. Anyone who can touch the screen can control the home. To remove a screen, delete it in your Home Assistant profile under Security.
- Use it on your home Wi-Fi only. The address isn't encrypted, so don't open it to the internet.
- **Lights, fans and AC off** never touches plugs, in case one feeds the fridge or the router.

## Try it and test it

`python3 -m http.server -d www`, then open `http://localhost:8000` and choose "Try a sample home".

`npm test` checks how rooms, speakers and updates are worked out. Nothing needs installing.

| File | What it does |
| --- | --- |
| `www/model.js` | Works out rooms, speakers and light from Home Assistant's lists |
| `www/home-assistant.js` | Sign-in and the live connection |
| `www/app.js`, `www/style.css` | What you see and touch |
| `www/sample.js` | The made-up home |

The typeface is Atkinson Hyperlegible Next (`www/font-license.txt`).
