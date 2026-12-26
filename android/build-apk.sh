#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
RES_DIR="$ANDROID_DIR/app/src/main/res"
ASSETS_DIR="$ANDROID_DIR/app/src/main/assets"
MANIFEST="$ANDROID_DIR/app/src/main/AndroidManifest.xml"
JAVA_SRC="$ANDROID_DIR/app/src/main/java"
BUILD_DIR="$ANDROID_DIR/build"
APK_OUT_DIR="$BUILD_DIR/outputs/apk/release"

# 1. Resolve JAVA_HOME & javac
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "${JAVA_HOME:-}/bin/javac" ]; then
  if command -v javac >/dev/null 2>&1; then
    JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")"
  elif [ -d "/tmp/jdk17" ] && [ -x "/tmp/jdk17/bin/javac" ]; then
    JAVA_HOME="/tmp/jdk17"
  fi
fi

if [ -z "${JAVA_HOME:-}" ] || [ ! -x "${JAVA_HOME:-}/bin/javac" ]; then
  echo "Provisioning Temurin JDK 17 to /tmp/jdk17..."
  mkdir -p /tmp/jdk17
  curl -sSL "https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse" -o /tmp/jdk17.tar.gz
  tar -xzf /tmp/jdk17.tar.gz -C /tmp/jdk17 --strip-components=1
  rm -f /tmp/jdk17.tar.gz
  JAVA_HOME="/tmp/jdk17"
fi
export JAVA_HOME
export PATH="$JAVA_HOME/bin:$PATH"

# 2. Resolve Android SDK, Build-Tools, and android.jar
BUILD_TOOLS=""
PLATFORM_JAR=""

CANDIDATE_SDKS=(
  "${ANDROID_HOME:-}"
  "${ANDROID_SDK_ROOT:-}"
  "/usr/local/lib/android/sdk"
  "/opt/android-sdk"
  "$HOME/Android/Sdk"
  "/tmp/android-sdk"
)

for sdk in "${CANDIDATE_SDKS[@]}"; do
  [ -z "$sdk" ] && continue
  [ ! -d "$sdk" ] && continue

  if [ -d "$sdk/build-tools" ]; then
    for bt in $(ls -td "$sdk/build-tools/"* 2>/dev/null); do
      if [ -x "$bt/aapt2" ] && [ -x "$bt/zipalign" ] && [ -f "$bt/d8" ] && [ -f "$bt/apksigner" ]; then
        BUILD_TOOLS="$bt"
        break
      fi
    done
  fi

  if [ -f "$sdk/platforms/android-34/android.jar" ]; then
    PLATFORM_JAR="$sdk/platforms/android-34/android.jar"
  elif [ -d "$sdk/platforms" ]; then
    for pf in $(ls -td "$sdk/platforms/android-"* 2>/dev/null); do
      if [ -f "$pf/android.jar" ]; then
        PLATFORM_JAR="$pf/android.jar"
        break
      fi
    done
  fi

  if [ -n "$BUILD_TOOLS" ] && [ -n "$PLATFORM_JAR" ]; then
    ANDROID_HOME="$sdk"
    break
  fi
done

# If either tool is missing, provision Android SDK into a guaranteed writable directory
if [ -z "$BUILD_TOOLS" ] || [ -z "$PLATFORM_JAR" ]; then
  ANDROID_HOME="/tmp/android-sdk"
  echo "Provisioning Android SDK to $ANDROID_HOME..."
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  if [ ! -d "$ANDROID_HOME/cmdline-tools/latest" ]; then
    curl -sSL "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip" -o /tmp/cmdline-tools.zip
    unzip -q -o /tmp/cmdline-tools.zip -d "$ANDROID_HOME/cmdline-tools"
    mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
    rm -f /tmp/cmdline-tools.zip
  fi
  export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
  yes | sdkmanager --sdk_root="$ANDROID_HOME" --licenses >/dev/null 2>&1 || true
  sdkmanager --sdk_root="$ANDROID_HOME" "platforms;android-34" "build-tools;34.0.0"
  BUILD_TOOLS="$ANDROID_HOME/build-tools/34.0.0"
  PLATFORM_JAR="$ANDROID_HOME/platforms/android-34/android.jar"
fi

export ANDROID_HOME
export PATH="$BUILD_TOOLS:$PATH"

echo "Configured environment:"
echo "  JAVA_HOME: $JAVA_HOME"
echo "  ANDROID_HOME: $ANDROID_HOME"
echo "  BUILD_TOOLS: $BUILD_TOOLS"
echo "  PLATFORM_JAR: $PLATFORM_JAR"

# Synchronize web assets if dist is present
if [ -d "$ROOT_DIR/dist" ] && [ -f "$ROOT_DIR/android/scripts/bundle_offline_assets.py" ]; then
  python3 "$ROOT_DIR/android/scripts/bundle_offline_assets.py"
fi

echo "[1/6] Generating Android launcher icons via Pure Python PNG generator..."
mkdir -p "$BUILD_DIR/gen" "$BUILD_DIR/obj" "$BUILD_DIR/compiled_res" "$BUILD_DIR/dex" "$APK_OUT_DIR"

python3 - "$RES_DIR" << 'PYEOF'
import os, sys, struct, zlib

res_dir = sys.argv[1]
sizes = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

def make_png(width, height, color_func):
    def png_chunk(tag, data):
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            r, g, b, a = color_func(x, y)
            raw.extend(struct.pack("4B", r, g, b, a))
            
    compressed = zlib.compress(bytes(raw), 9)
    ihdr = struct.pack("!2I5B", width, height, 8, 6, 0, 0, 0)
    
    return b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", compressed) + png_chunk(b"IEND", b"")

for folder, px in sizes.items():
    out_folder = os.path.join(res_dir, folder)
    os.makedirs(out_folder, exist_ok=True)
    
    def finder_color(x, y):
        # macOS Finder blue color scheme
        return (25, 118, 210, 255)
        
    png_data = make_png(px, px, finder_color)
    with open(os.path.join(out_folder, "ic_launcher.png"), "wb") as f:
        f.write(png_data)
    with open(os.path.join(out_folder, "ic_launcher_round.png"), "wb") as f:
        f.write(png_data)
PYEOF

echo "[2/6] Compiling Android resources with aapt2..."
"$BUILD_TOOLS/aapt2" compile --dir "$RES_DIR" -o "$BUILD_DIR/compiled_res/res.zip"

echo "[3/6] Linking resources + offline assets into unsigned APK..."
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/app-base.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$MANIFEST" \
  -A "$ASSETS_DIR" \
  --java "$BUILD_DIR/gen" \
  --auto-add-overlay \
  "$BUILD_DIR/compiled_res/res.zip"

echo "[4/6] Compiling Java sources -> classes.dex..."
find "$JAVA_SRC" "$BUILD_DIR/gen" -name "*.java" > "$BUILD_DIR/sources.txt"
"$JAVA_HOME/bin/javac" \
  --release 11 \
  -cp "$PLATFORM_JAR" \
  -d "$BUILD_DIR/obj" \
  @"$BUILD_DIR/sources.txt"

find "$BUILD_DIR/obj" -name "*.class" > "$BUILD_DIR/classes.txt"
"$BUILD_TOOLS/d8" \
  --release \
  --min-api 24 \
  --lib "$PLATFORM_JAR" \
  --output "$BUILD_DIR/dex" \
  $(cat "$BUILD_DIR/classes.txt")

echo "[5/6] Packaging classes.dex & aligning APK..."
cp "$BUILD_DIR/app-base.apk" "$BUILD_DIR/app-unaligned.apk"
python3 - "$BUILD_DIR/app-unaligned.apk" "$BUILD_DIR/dex" << 'PYEOF'
import sys, zipfile, os
apk_path = sys.argv[1]
dex_dir = sys.argv[2]
with zipfile.ZipFile(apk_path, "a", zipfile.ZIP_DEFLATED) as zf:
    for fn in os.listdir(dex_dir):
        if fn.endswith(".dex"):
            fp = os.path.join(dex_dir, fn)
            zf.write(fp, fn)
PYEOF

"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD_DIR/app-unaligned.apk" "$BUILD_DIR/app-aligned.apk"

echo "[6/6] Signing APK..."
KEYSTORE="$ANDROID_DIR/release-debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android123 \
    -alias webintosh \
    -keypass android123 \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=macOS Catalina, OU=Webintosh, O=Webintosh, L=Cupertino, ST=CA, C=US" >/dev/null 2>&1
fi

FINAL_APK="$APK_OUT_DIR/Webintosh.apk"
ROOT_ANDROID_APK="$ANDROID_DIR/Webintosh.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android123 \
  --ks-key-alias webintosh \
  --key-pass pass:android123 \
  --out "$FINAL_APK" \
  "$BUILD_DIR/app-aligned.apk"

cp -f "$FINAL_APK" "$ROOT_ANDROID_APK"
"$BUILD_TOOLS/apksigner" verify --verbose "$FINAL_APK" | head -n 10
ls -lh "$FINAL_APK" "$ROOT_ANDROID_APK"
