#!/usr/bin/env bash
# Headless Linux build using the Android SDK directly. No Android Studio or system installation needed.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
cache="${GS_ANDROID_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/guystation-android}"
keydir="${GS_ANDROID_SIGNING:-${XDG_DATA_HOME:-$HOME/.local/share}/guystation-android}"
mkdir -p "$cache" "$keydir" build
cache=$(realpath "$cache")
keydir=$(realpath "$keydir")
work=$(mktemp -d "$PWD/build/intermediates-XXXXXX")
trap 'rm -rf -- "$work"' EXIT
main="$PWD/app/src/main"

if [[ -n "${JAVA_HOME:-}" ]]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
if ! javac --version 2>/dev/null | grep -Eq '^javac (1[7-9]|[2-9][0-9])(\.|$)'; then
    echo "Set JAVA_HOME to a JDK 17 installation to build GuyStation." >&2
    exit 1
fi
mkdir -p "$work/tests"
javac -encoding UTF-8 -d "$work/tests" "$main/java/net/guystation/"{SharedLink,StationUrl}.java test/SharedLinkTest.java
java -cp "$work/tests" net.guystation.SharedLinkTest

fetch() {
    local file="$cache/$1" url="$2" digest="$3"
    if [[ ! -f "$file" ]] || ! echo "$digest  $file" | sha256sum --check --status; then
        curl --fail --silent --show-error --location --proto '=https' --retry 3 "$url" -o "$file.part"
        echo "$digest  $file.part" | sha256sum --check
        mv "$file.part" "$file"
    fi
}
fetch platform.zip https://dl.google.com/android/repository/platform-35_r02.zip \
    0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0
fetch build-tools.zip https://dl.google.com/android/repository/build-tools_r35_linux.zip \
    bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88
fetch webrtc.aar https://repo.maven.apache.org/maven2/io/github/webrtc-sdk/android/150.7871.10/android-150.7871.10.aar \
    a7fce0bd117e52e7dcf5f89a8a706ff4b7c03fb54f496fb404a03f87b215e343
sdk="$work/tools/android-15"
platform="$work/platform/android-35/android.jar"
unzip -qo "$cache/platform.zip" android-35/android.jar -d "$work/platform"
unzip -qo "$cache/build-tools.zip" -d "$work/tools"
unzip -qo "$cache/webrtc.aar" -d "$work/webrtc"
mkdir -p "$work"/{classes,dex,generated}
cp -r "$main/res" "$main/assets" "$work/"
cp ../assets/icons/icon-512x512.png "$work/res/drawable/station_train.png"
cp ../assets/screen-mirror.js "$work/assets/"
"$sdk/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$sdk/aapt2" link -o "$work/unsigned.apk" -I "$platform" --manifest "$main/AndroidManifest.xml" \
    --java "$work/generated" -A "$work/assets" "$work/res.zip"
find "$main/java" "$work/generated" -name '*.java' -print0 | xargs -0 javac -encoding UTF-8 \
    -source 8 -target 8 -bootclasspath "$platform:$sdk/core-lambda-stubs.jar" -classpath "$work/webrtc/classes.jar" -d "$work/classes"
jar cf "$work/app.jar" -C "$work/classes" .
"$sdk/d8" --release --min-api 26 --lib "$platform" --output "$work/dex" "$work/app.jar" "$work/webrtc/classes.jar"
mv "$work/webrtc/jni" "$work/dex/lib"
(cd "$work/dex" && zip -q "$work/unsigned.apk" classes*.dex && zip -q -0 -r "$work/unsigned.apk" lib)
"$sdk/zipalign" -P 16 -f 4 "$work/unsigned.apk" "$work/aligned.apk"

# Keep the signing identity across upgrades, outside both the APK and repository.
if [[ ! -f "$keydir/guystation.p12" && ! -f "$keydir/password" ]]; then
    openssl rand -hex 32 > "$keydir/password"
    keytool -genkeypair -alias guystation -keyalg RSA -keysize 3072 -validity 10950 \
        -dname "CN=GuyStation" -storetype PKCS12 -keystore "$keydir/guystation.p12" \
        -storepass:file "$keydir/password" -keypass:file "$keydir/password"
fi
"$sdk/apksigner" sign --ks "$keydir/guystation.p12" --ks-key-alias guystation \
    --ks-pass "file:$keydir/password" --v4-signing-enabled false --out "$work/GuyStation.apk" "$work/aligned.apk"
"$sdk/apksigner" verify --verbose "$work/GuyStation.apk"
"$sdk/zipalign" -c -P 16 4 "$work/GuyStation.apk"
badging=$("$sdk/aapt2" dump badging "$work/GuyStation.apk")
grep -q "^package: name='net\.guystation' " <<< "$badging"
code=$(sed -n "s/^package: .*versionCode='\\([0-9]*\\)'.*/\\1/p" <<< "$badging")
version=$(sed -n "s/^package: .*versionName='\\([^']*\\)'.*/\\1/p" <<< "$badging")
[[ "$code" =~ ^[1-9][0-9]*$ && "$version" =~ ^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,47}$ ]]
digest=$(sha256sum "$work/GuyStation.apk")
printf '{"versionCode":%s,"versionName":"%s","size":%s,"sha256":"%s"}\n' \
    "$code" "$version" "$(stat -c %s "$work/GuyStation.apk")" "${digest%% *}" > "$work/GuyStation.json"
mv "$work/GuyStation.apk" build/GuyStation.apk
mv "$work/GuyStation.json" build/GuyStation.json
sha256sum build/GuyStation.apk
