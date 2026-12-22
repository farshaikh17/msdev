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
if [ -f "$here/install.sh" ]; then sh "$here/install.sh" "$base/config" >/dev/null
else curl -fsSL "https://raw.githubusercontent.com/farshaikh17/msdev/$BRANCH/ideas/home-screen/install.sh" -o "$base/install.sh" || stop "The download stopped. Check the Wi-Fi and run this again."
  HOME_SCREEN_BRANCH="$BRANCH" sh "$base/install.sh" "$base/config" >/dev/null
fi

say "4 of 4. Making it start by itself"
cat > "$PREFIX/bin/home" <<EOF2
#!/data/data/com.termux/files/usr/bin/sh
# Your home's server. Type: home start, home stop, home restart, home status, home log or home update
BASE="$base"; IMAGE="$IMAGE"; BRANCH="$BRANCH"
EOF2
cat >> "$PREFIX/bin/home" <<'EOF2'
PIDS="$BASE/running"
up() { curl -s -o /dev/null -m 5 http://127.0.0.1:8123/manifest.json; }
alive() { [ -f "$PIDS" ] && kill -0 "$(cat "$PIDS")" 2>/dev/null; }
address() { python3 -c 'import socket; s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("192.0.2.1", 9)); print(s.getsockname()[0])' 2>/dev/null; }
serve() {
  echo $$ > "$PIDS"
  child=""
  trap 'rm -f "$PIDS"; [ -z "$child" ] || kill "$child" 2>/dev/null; wait; exit 0' TERM INT
  while :; do
    # Other screens in the home need this phone's address, and it can change.
    ip=$(address); [ -z "$ip" ] || echo "http://$ip:8123" > "$BASE/config/www/home-screen/address.txt"
    proot-distro login homeassistant --bind "$BASE/config:/config" --bind "$BASE/media:/media" \
      --env "TZ=$(getprop persist.sys.timezone 2>/dev/null || echo UTC)" -- python3 -m homeassistant --config /config > "$BASE/last.log" 2>&1 &
    child=$!; wait "$child"
    # Home Assistant leaves when asked to restart; Android may also stop it. Either way, start again.
    sleep 5
  done
}
case "${1:-status}" in
  serve) serve ;;
  start) termux-wake-lock 2>/dev/null || true
    if alive; then echo "Already running"; else nohup "$0" serve >/dev/null 2>&1 & echo "Starting. It takes a minute or two."; fi ;;
  stop) if alive; then kill "$(cat "$PIDS")"; proot-distro kill homeassistant >/dev/null 2>&1 || true; echo "Stopped"; else echo "It wasn't running"; fi ;;
  status) if up; then echo "Running. On this phone: http://localhost:8123/local/home-screen/index.html"; echo "On other screens:       http://$(address):8123/local/home-screen/index.html"
    elif alive; then echo "Starting. If this lasts more than ten minutes, type: home log"; else echo "Not running. Type: home start"; fi ;;
  log) tail -n 40 "$BASE/last.log" ;;
  restart) "$0" stop; sleep 5; "$0" start ;;
  update) "$0" stop
    proot-distro remove homeassistant && proot-distro clear-cache >/dev/null 2>&1
    curl -fsSL "https://raw.githubusercontent.com/farshaikh17/msdev/$BRANCH/ideas/home-screen/phone.sh" -o "$BASE/phone.sh" && exec sh "$BASE/phone.sh" ;;
  *) echo "Type: home start, home stop, home restart, home status, home log or home update" ;;
esac
EOF2
chmod +x "$PREFIX/bin/home"
# After a restart of the phone (with the Termux:Boot app), and whenever Termux is opened.
mkdir -p "$HOME/.termux/boot"
printf '#!/data/data/com.termux/files/usr/bin/sh\nhome start\n' > "$HOME/.termux/boot/home"; chmod +x "$HOME/.termux/boot/home"
grep -qs '^home start' "$HOME/.bashrc" || echo 'home start; home status' >> "$HOME/.bashrc"

# A second run brings new parts, which the server only picks up when it starts.
if [ "$(home status | cut -c1-3)" = Not ]; then home start; else home restart; fi
printf 'Waiting for it to answer'
n=0; while ! curl -s -o /dev/null -m 5 http://127.0.0.1:8123/manifest.json; do
  n=$((n + 1)); [ $n -lt 180 ] || stop "It hasn't answered after 15 minutes. Type: home log"
  printf .; sleep 5
done
say "Done. Your home's server is running on this phone."
echo "Now open http://localhost:8123 on this phone and create your account."
echo "Then open the home screen: http://localhost:8123/local/home-screen/index.html"
