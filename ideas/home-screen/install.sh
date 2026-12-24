#!/bin/sh
# Puts the home screen into Home Assistant. Run it again any time to update; every screen follows by itself.
#   On a computer with Docker, it also installs and starts Home Assistant if it isn't there yet.
#   On a Home Assistant box, run it in the "Terminal & SSH" app.
#   To use another folder: install.sh /path/to/homeassistant/config
set -eu
BRANCH="${HOME_SCREEN_BRANCH:-claude/modest-franklin-satvh2}"
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }

# The files: next to this script, or downloaded.
here=$(cd "$(dirname "$0")" 2>/dev/null && pwd || true)
if [ -f "$here/www/model.js" ]; then from="$here/www"
else
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  say "Downloading the home screen"
  curl -fsSL "https://codeload.github.com/farshaikh17/msdev/tar.gz/refs/heads/$BRANCH" -o "$tmp/all.tar.gz" || stop "The download didn't work. Check the internet connection and try again."
  tar -xzf "$tmp/all.tar.gz" -C "$tmp"
  from=$(find "$tmp" -type d -path '*/ideas/home-screen/www' | head -n 1)
  [ -n "$from" ] || stop "The download doesn't have the home screen in it."
fi

# Home Assistant's settings folder.
docker=""
if [ $# -gt 0 ]; then config=$1; [ -d "$config" ] || stop "There's no folder called $config."
elif [ -f /homeassistant/configuration.yaml ]; then config=/homeassistant
elif [ -f /config/configuration.yaml ]; then config=/config
else
  command -v docker >/dev/null || stop "This computer needs Docker first. Install it with: curl -fsSL https://get.docker.com | sudo sh"
  docker info >/dev/null 2>&1 || stop "Docker isn't answering. Start it, or run this again with sudo."
  docker=yes; config="${HOME_ASSISTANT_DIR:-/opt/home-assistant}/config"
fi
[ -d "$config/www" ] && restart="" || restart=yes

# Each version gets its own folder, then version.txt points to it, so a half-finished copy is never shown.
to="$config/www/home-screen"
version="v$(cd "$from" && find . -type f ! -name version.txt | LC_ALL=C sort | xargs cksum | cksum | cut -d' ' -f1)"
mkdir -p "$to/$version"
cp "$from"/* "$to/$version/"
cp "$from/index.html" "$to/index.html"
for f in app.json icon-180.png icon-192.png icon-512.png; do cp "$from/$f" "$to/$f"; done
cp "$from/../release.txt" "$to/release.txt"
old=$(cat "$to/version.txt" 2>/dev/null || true)
[ "$old" = "$version" ] && old=$(cat "$to/previous.txt" 2>/dev/null || true)
[ -z "$old" ] || printf '%s\n' "$old" > "$to/previous.txt"
printf '%s\n' "$version" > "$to/version.txt.new" && mv "$to/version.txt.new" "$to/version.txt"
# Keep the last version for screens still showing it, and remove older ones.
for d in "$to"/v[0-9]*; do case "$(basename "$d")" in "$version"|"$old") ;; *) rm -rf "$d" ;; esac; done

# The part that runs inside Home Assistant: the door for Alexa, Google and AI apps.
mkdir -p "$config/custom_components"
if ! diff -rq -x __pycache__ "$from/../server/home_screen" "$config/custom_components/home_screen" >/dev/null 2>&1; then
  rm -rf "$config/custom_components/home_screen"
  cp -r "$from/../server/home_screen" "$config/custom_components/home_screen"
  restart=yes
fi
if [ -f "$config/configuration.yaml" ]; then
  # On its own line at the end, so nothing you wrote changes.
  grep -q '^home_screen:' "$config/configuration.yaml" || { printf '\nhome_screen:\n' >> "$config/configuration.yaml"; restart=yes; }
elif [ "$docker" ]; then
  printf 'default_config:\n\nautomation: !include automations.yaml\nscript: !include scripts.yaml\nscene: !include scenes.yaml\n\nhome_screen:\n' > "$config/configuration.yaml"
  [ -f "$config/automations.yaml" ] || echo '[]' > "$config/automations.yaml"
  touch "$config/scripts.yaml" "$config/scenes.yaml"
fi

# The server restarts by itself early in the morning when this file is here, or when someone presses Restart now.
[ -z "$restart" ] || touch "$config/.home_screen_restart"

if [ "$docker" ]; then
  mkdir -p "$config/../media/photos"
  if docker container inspect homeassistant >/dev/null 2>&1; then
    docker start homeassistant >/dev/null
    [ -z "$restart" ] || docker restart homeassistant >/dev/null
  else
    say "Starting Home Assistant. The first time takes a few minutes."
    zone=$(cat /etc/timezone 2>/dev/null || readlink /etc/localtime 2>/dev/null | sed 's|.*/zoneinfo/||' || true)
    docker run -d --name homeassistant --restart=unless-stopped --network=host --privileged \
      -e TZ="${zone:-UTC}" -v "$config:/config" -v "$config/../media:/media" -v /run/dbus:/run/dbus:ro \
      ghcr.io/home-assistant/home-assistant:stable >/dev/null
  fi
elif [ "$restart" ]; then say "Restart Home Assistant once, so it notices the new parts."
fi
ip=$(hostname -I 2>/dev/null | cut -d' ' -f1 || true)
say "Done. On each screen, open:"
say "  http://${ip:-homeassistant.local}:8123/local/home-screen/index.html"
