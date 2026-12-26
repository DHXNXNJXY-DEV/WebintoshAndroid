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

python3 - "$RES_DIR" "$ROOT_DIR/public/assets/aistudio/Apple_ixANenuRty_lowResPng-1b6c364d19_fb0d5e80.png" << 'PYEOF'
import os, sys, struct, zlib, math

res_dir = sys.argv[1]
src_png = sys.argv[2]

def load_png_rgba(path):
    with open(path, "rb") as f:
        f.read(8)
        palette = []
        transparency = []
        idat = b""
        w, h = 0, 0
        while True:
            hdr = f.read(8)
            if not hdr: break
            chunk_len, tag = struct.unpack("!I4s", hdr)
            data = f.read(chunk_len)
            f.read(4)
            if tag == b"IHDR":
                w, h = struct.unpack("!2I", data[:8])
            elif tag == b"PLTE":
                for i in range(0, len(data), 3):
                    palette.append((data[i], data[i+1], data[i+2]))
            elif tag == b"tRNS":
                transparency = list(data)
            elif tag == b"IDAT":
                idat += data
            elif tag == b"IEND":
                break
    raw = zlib.decompress(idat)
    stride = 1 + w
    rgba = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            idx = raw[y * stride + 1 + x]
            r, g, b = palette[idx]
            a = transparency[idx] if idx < len(transparency) else 255
            pos = (y * w + x) * 4
            rgba[pos] = r
            rgba[pos+1] = g
            rgba[pos+2] = b
            rgba[pos+3] = a
    return w, h, rgba

src_w, src_h, src_rgba = load_png_rgba(src_png)

def resample_rgba(target_w, target_h, round_mask=False):
    out = bytearray(target_w * target_h * 4)
    cx = (target_w - 1) / 2.0
    cy = (target_h - 1) / 2.0
    radius = min(target_w, target_h) / 2.0

    scale_x = src_w / float(target_w)
    scale_y = src_h / float(target_h)

    for ty in range(target_h):
        sy = ty * scale_y
        sy0 = int(math.floor(sy))
        sy1 = min(sy0 + 1, src_h - 1)
        fy = sy - sy0
        for tx in range(target_w):
            sx = tx * scale_x
            sx0 = int(math.floor(sx))
            sx1 = min(sx0 + 1, src_w - 1)
            fx = sx - sx0

            p00 = (sy0 * src_w + sx0) * 4
            p10 = (sy0 * src_w + sx1) * 4
            p01 = (sy1 * src_w + sx0) * 4
            p11 = (sy1 * src_w + sx1) * 4

            w00 = (1.0 - fx) * (1.0 - fy)
            w10 = fx * (1.0 - fy)
            w01 = (1.0 - fx) * fy
            w11 = fx * fy

            r = int(src_rgba[p00]*w00 + src_rgba[p10]*w10 + src_rgba[p01]*w01 + src_rgba[p11]*w11)
            g = int(src_rgba[p00+1]*w00 + src_rgba[p10+1]*w10 + src_rgba[p01+1]*w01 + src_rgba[p11+1]*w11)
            b = int(src_rgba[p00+2]*w00 + src_rgba[p10+2]*w10 + src_rgba[p01+2]*w01 + src_rgba[p11+2]*w11)
            a = int(src_rgba[p00+3]*w00 + src_rgba[p10+3]*w10 + src_rgba[p01+3]*w01 + src_rgba[p11+3]*w11)

            if round_mask:
                dist = math.hypot(tx - cx, ty - cy)
                if dist > radius:
                    a = 0
                elif dist > radius - 1.0:
                    a = int(a * (radius - dist))

            pos = (ty * target_w + tx) * 4
            out[pos] = max(0, min(255, r))
            out[pos+1] = max(0, min(255, g))
            out[pos+2] = max(0, min(255, b))
            out[pos+3] = max(0, min(255, a))
    return out

def encode_png(width, height, rgba_data):
    def png_chunk(tag, data):
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    for y in range(height):
        raw.append(0)
        start = y * width * 4
        raw.extend(rgba_data[start:start + width * 4])

    compressed = zlib.compress(bytes(raw), 9)
    ihdr = struct.pack("!2I5B", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", compressed) + png_chunk(b"IEND", b"")

sizes = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

for folder, px in sizes.items():
    out_folder = os.path.join(res_dir, folder)
    os.makedirs(out_folder, exist_ok=True)
    std_data = encode_png(px, px, resample_rgba(px, px, round_mask=False))
    rnd_data = encode_png(px, px, resample_rgba(px, px, round_mask=True))
    with open(os.path.join(out_folder, "ic_launcher.png"), "wb") as f:
        f.write(std_data)
    with open(os.path.join(out_folder, "ic_launcher_round.png"), "wb") as f:
        f.write(rnd_data)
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

echo "[6/6] Signing APK (v1 + v2 + v3 schemes)..."
KEYSTORE="$ANDROID_DIR/release-debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android123 \
    -alias webintosh \
    -keypass android123 \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Webintosh, OU=Webintosh Apps, O=Webintosh, C=US" >/dev/null 2>&1
fi

FINAL_APK="$APK_OUT_DIR/Webintosh.apk"
ROOT_ANDROID_APK="$ANDROID_DIR/Webintosh.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android123 \
  --ks-key-alias webintosh \
  --key-pass pass:android123 \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --v4-signing-enabled false \
  --out "$FINAL_APK" \
  "$BUILD_DIR/app-aligned.apk"

cp -f "$FINAL_APK" "$ROOT_ANDROID_APK"
"$BUILD_TOOLS/apksigner" verify --verbose "$FINAL_APK" | head -n 10
ls -lh "$FINAL_APK" "$ROOT_ANDROID_APK"
