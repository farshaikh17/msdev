#!/bin/sh
# Builds home.apk. Needs a JDK, and from Debian or Ubuntu: apt install aapt apksigner zipalign dalvik-exchange
#   ANDROID_JAR   an Android 14 framework jar (Android's SDK, or org.robolectric:android-all from Maven Central)
#   KEY, KEY_PASS the signing key. It is never in this repo: without the same key, phones refuse the new app as an update.
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
mkdir -p "$out/classes" "$out/dex"
aapt package -f -M AndroidManifest.xml -S res -I "$ANDROID_JAR" -F "$out/raw.apk"
javac -nowarn -Xlint:-options --release 8 -cp "$ANDROID_JAR" -d "$out/classes" src/home/screen/*.java 2>&1 | grep -v '^Picked\|^Note' || true
dalvik-exchange --dex --min-sdk-version=24 --output="$out/classes.dex" "$out/classes"
(cd "$out" && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 "$out/raw.apk" "$out/aligned.apk"
apksigner sign --ks "$KEY" --ks-pass "pass:$KEY_PASS" --min-sdk-version 24 --out home.apk "$out/aligned.apk"
rm -f home.apk.idsig
apksigner verify --min-sdk-version 24 home.apk && ls -l home.apk
