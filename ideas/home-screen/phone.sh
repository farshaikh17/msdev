#!/bin/sh
# Turns an Android phone into the home's server and its screen, inside the Termux app. No root needed.
# Run it again any time: it carries on where it stopped, keeps your settings and updates the home screen.
set -eu
BRANCH="${HOME_SCREEN_BRANCH:-claude/modest-franklin-satvh2}"
IMAGE="${HOME_SCREEN_IMAGE:-homeassistant/home-assistant:stable}"
say() { printf '\n%s\n' "$*"; }
stop() { printf '\n%s\n' "$*" >&2; exit 1; }

case "${PREFIX:-}" in *com.termux*) ;; *) stop "This is for the Termux app on Android. On a computer, use install.sh instead." ;; esac
case "$(uname -m)" in aarch64|x86_64) ;; *) stop "This phone is 32-bit, and Home Assistant needs a 64-bit one." ;; esac
free=$(df -Pk "$HOME" | awk 'NR==2 {print int($4 / 1048576)}')
[ -d "$HOME/home/config/.storage" ] || [ "$free" -ge 6 ] || stop "The phone has $free GB free and this needs 6 GB. Make some space and run it again."
[ "$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)" -ge 2800 ] || say "This phone has little memory, so it may be slow."

termux-wake-lock 2>/dev/null || true
say "1 of 4. Getting the tools"
pkg upgrade -y -o Dpkg::Options::=--force-confold && pkg install -y proot-distro curl || stop "The tools didn't install. Run termux-change-repo, pick another mirror, then run this again."

say "2 of 4. Getting Home Assistant. This is the long part: about 1 GB to download. Keep Termux open."
has() { proot-distro login homeassistant -- python3 -m homeassistant --version >/dev/null 2>&1; }
if ! has; then
  # A copy that stopped halfway is removed first. Your settings live elsewhere.
  proot-distro remove homeassistant >/dev/null 2>&1 || true
  proot-distro install "$IMAGE" --name homeassistant || stop "The download stopped. Check the Wi-Fi and run this again."
  has || stop "Home Assistant doesn't start on this phone. Please send the last few lines above."
fi

say "3 of 4. Setting up the home screen"
base="$HOME/home"; mkdir -p "$base/config/www" "$base/media/photos"
# Phones don't let apps search the network, so the parts that need it are left out.
[ -f "$base/config/configuration.yaml" ] || cat > "$base/config/configuration.yaml" <<'YAML'
# Made by the home screen's installer. These are Home Assistant's usual parts, without the ones a phone can't run.
homeassistant:
  media_dirs:
    local: /media
frontend:
config:
assist_pipeline:
cloud:
conversation:
energy:
history:
logbook:
media_source:
mobile_app:
my:
stream:
sun:
webhook:
automation: !include automations.yaml
script: !include scripts.yaml
scene: !include scenes.yaml
YAML
[ -f "$base/config/automations.yaml" ] || echo '[]' > "$base/config/automations.yaml"
touch "$base/config/scripts.yaml" "$base/config/scenes.yaml"
here=$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)
if [ ! -f "$here/home.sh" ]; then
  rm -rf "$base/new"; mkdir -p "$base/new"
  curl -fsSL "https://codeload.github.com/farshaikh17/msdev/tar.gz/refs/heads/$BRANCH" | tar -xz -C "$base/new" --strip-components=1 || stop "The download stopped. Check the Wi-Fi and run this again."
  here="$base/new/ideas/home-screen"
fi
printf '%s\n' "$BRANCH" > "$base/branch"
sh "$here/install.sh" "$base/config" >/dev/null

say "4 of 4. Making it start by itself"
{ printf '#!/data/data/com.termux/files/usr/bin/sh\nBASE="%s"\n' "$base"; cat "$here/home.sh"; } > "$PREFIX/bin/home.new"
mv "$PREFIX/bin/home.new" "$PREFIX/bin/home"
cp "$here/app/home.apk" "$base/home.apk"
rm -rf "$base/new"
chmod +x "$PREFIX/bin/home"
# After a restart of the phone (with the Termux:Boot app), and whenever Termux is opened.
mkdir -p "$HOME/.termux/boot"
printf '#!/data/data/com.termux/files/usr/bin/sh\nhome start\n' > "$HOME/.termux/boot/home"; chmod +x "$HOME/.termux/boot/home"
# So the Home app can wake the server when it opens.
mkdir -p "$HOME/.termux"; grep -qs '^allow-external-apps' "$HOME/.termux/termux.properties" || echo 'allow-external-apps = true' >> "$HOME/.termux/termux.properties"
grep -qs '^home start' "$HOME/.bashrc" || echo 'home start; home status' >> "$HOME/.bashrc"

# A second run brings new parts, which the server only picks up when it starts.
if [ "$(home status | cut -c1-3)" = Not ]; then home start; else home restart; fi
printf 'Waiting for it to answer'
n=0; while ! curl -s -o /dev/null -m 5 http://127.0.0.1:8123/manifest.json; do
  n=$((n + 1)); [ $n -lt 180 ] || stop "It hasn't answered after 15 minutes. Type: home log"
  printf .; sleep 5
done
say "Done. Your home's server is running on this phone."
echo "Now install the Home app: allow Termux to install apps if Android asks. Open it, and create your account there."
echo "If nothing opened, type: termux-open ~/${base#"$HOME"/}/home.apk"
termux-open "$base/home.apk" 2>/dev/null || true
