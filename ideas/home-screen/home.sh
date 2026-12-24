# Your home's server. Type: home start, home stop, home restart, home status, home log, home update or home upgrade
# (phone.sh puts this in place, with BASE set above. It replaces itself when a new version comes.)
SITE="$BASE/config/www/home-screen" PIDS="$BASE/running"
up() { curl -s -o /dev/null -m 5 http://127.0.0.1:8123/manifest.json; }
alive() { [ -f "$PIDS" ] && kill -0 "$(cat "$PIDS")" 2>/dev/null; }
address() { python3 -c 'import socket; s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("192.0.2.1", 9)); print(s.getsockname()[0])' 2>/dev/null; }

# Look for a new version, and put it in place. Screens follow by themselves within a minute.
fetch() {
  branch=$(cat "$BASE/branch")
  note=$(curl -fsS -m 30 "https://raw.githubusercontent.com/farshaikh17/msdev/$branch/ideas/home-screen/release.txt") || return 1
  [ -n "$note" ] && [ "$note" != "$(cat "$SITE/release.txt" 2>/dev/null)" ] || return 0
  rm -rf "$BASE/new"; mkdir -p "$BASE/new"
  curl -fsSL -m 600 "https://codeload.github.com/farshaikh17/msdev/tar.gz/refs/heads/$branch" | tar -xz -C "$BASE/new" --strip-components=1 || return 1
  new="$BASE/new/ideas/home-screen"
  # Half a download, or one that doesn't match, is left alone.
  [ "$note" = "$(cat "$new/release.txt" 2>/dev/null)" ] && [ -s "$new/www/app.js" ] && sh -n "$new/install.sh" && sh -n "$new/home.sh" || return 1
  sh "$new/install.sh" "$BASE/config" >/dev/null || return 1
  { printf '#!/data/data/com.termux/files/usr/bin/sh\nBASE="%s"\n' "$BASE"; cat "$new/home.sh"; } > "$0.new" && chmod +x "$0.new" && mv "$0.new" "$0"
  to=$(sed -n 's/^from: *//p' "$new/release.txt"); [ -z "$to" ] || printf '%s\n' "$to" > "$BASE/branch"
  rm -rf "$BASE/new"
}
# Every five minutes, or at once when someone presses Look for an update.
watch() {
  n=0
  while :; do
    if [ -f "$BASE/config/.home_screen_update" ]; then rm -f "$BASE/config/.home_screen_update"; n=0; fi
    [ $n -gt 0 ] || { "$0" update >"$BASE/update.log" 2>&1 || true; }
    n=$(((n + 1) % 60)); sleep 5
  done
}
serve() {
  echo $$ > "$PIDS"
  child=""; touch "$SITE/updates.txt"
  "$0" watch & watcher=$!
  trap 'rm -f "$PIDS"; kill "$watcher" $child 2>/dev/null; wait; exit 0' TERM INT
  while :; do
    # Other screens in the home need this phone's address, and it can change.
    ip=$(address); [ -z "$ip" ] || echo "http://$ip:8123" > "$SITE/address.txt"
    proot-distro login homeassistant --bind "$BASE/config:/config" --bind "$BASE/media:/media" \
      --env "TZ=$(getprop persist.sys.timezone 2>/dev/null || echo UTC)" -- python3 -m homeassistant --config /config > "$BASE/last.log" 2>&1 &
    child=$!; wait "$child"
    # Home Assistant leaves when asked to restart; Android may also stop it. Either way, start again.
    sleep 5
  done
}
case "${1:-status}" in
  serve) serve ;;
  watch) watch ;;
  start) termux-wake-lock 2>/dev/null || true
    if alive; then echo "Already running"; else nohup "$0" serve >/dev/null 2>&1 & echo "Starting. It takes a minute or two."; fi ;;
  stop) if alive; then kill "$(cat "$PIDS")"; proot-distro kill homeassistant >/dev/null 2>&1 || true; echo "Stopped"; else echo "It wasn't running"; fi ;;
  status) if up; then echo "Running. On this phone: http://localhost:8123/local/home-screen/index.html"; echo "On other screens:       http://$(address):8123/local/home-screen/index.html"
    elif alive; then echo "Starting. If this lasts more than ten minutes, type: home log"; else echo "Not running. Type: home start"; fi ;;
  log) tail -n 40 "$BASE/last.log" ;;
  restart) "$0" stop; sleep 5; "$0" start ;;
  update) if fetch; then echo "Up to date"; else echo "That didn't work. Check the Wi-Fi and try again."; fi ;;
  # The home screen updates by itself. This one replaces Home Assistant underneath it, about 1 GB.
  upgrade) "$0" stop
    proot-distro remove homeassistant && proot-distro clear-cache >/dev/null 2>&1
    curl -fsSL "https://raw.githubusercontent.com/farshaikh17/msdev/$(cat "$BASE/branch")/ideas/home-screen/phone.sh" -o "$BASE/phone.sh" && HOME_SCREEN_BRANCH="$(cat "$BASE/branch")" exec sh "$BASE/phone.sh" ;;
  *) echo "Type: home start, home stop, home restart, home status, home log, home update or home upgrade" ;;
esac
exit
