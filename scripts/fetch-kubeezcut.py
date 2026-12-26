#!/usr/bin/env python3
"""
Fetches and builds KubeezCut (https://github.com/KubeezMedia/KubeezCut) into
public/kubeezcut/ for embedding in Webintosh (web & offline Android APK).
Also extracts & optimizes the repo logo for fast loading.
"""
import os
import re
import shutil
import struct
import subprocess
import tempfile
import zlib

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUBLIC_OUT = os.path.join(ROOT, "public", "kubeezcut")
ICON_OUT = os.path.join(ROOT, "src", "assets", "icons", "apps", "kubeezcut.png")
REPO_URL = "https://github.com/KubeezMedia/KubeezCut.git"


def paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def read_png_rgba(path: str):
    with open(path, "rb") as f:
        if f.read(8) != b"\x89PNG\r\n\x1a\n":
            raise ValueError("Not a PNG file")
        idat = b""
        w = h = bd = ct = 0
        while True:
            hdr = f.read(8)
            if not hdr:
                break
            length, tag = struct.unpack("!I4s", hdr)
            data = f.read(length)
            f.read(4)
            if tag == b"IHDR":
                w, h, bd, ct = struct.unpack("!2I2B", data[:10])
            elif tag == b"IDAT":
                idat += data
            elif tag == b"IEND":
                break
    if bd != 8 or ct not in (2, 6):
        return None
    bpp = 4 if ct == 6 else 3
    stride = w * bpp
    raw = zlib.decompress(idat)
    out = bytearray(h * stride)
    pos = 0
    for y in range(h):
        flt = raw[pos]
        pos += 1
        row_start = y * stride
        for x in range(stride):
            val = raw[pos]
            pos += 1
            a = out[row_start + x - bpp] if x >= bpp else 0
            b = out[row_start - stride + x] if y > 0 else 0
            c = out[row_start - stride + x - bpp] if (y > 0 and x >= bpp) else 0
            if flt == 0:
                r = val
            elif flt == 1:
                r = (val + a) & 0xFF
            elif flt == 2:
                r = (val + b) & 0xFF
            elif flt == 3:
                r = (val + ((a + b) >> 1)) & 0xFF
            elif flt == 4:
                r = (val + paeth(a, b, c)) & 0xFF
            else:
                raise ValueError(f"Unknown PNG filter {flt}")
            out[row_start + x] = r
    if ct == 6:
        return w, h, out
    rgba = bytearray(w * h * 4)
    for i in range(w * h):
        rgba[i * 4 : i * 4 + 3] = out[i * 3 : i * 3 + 3]
        rgba[i * 4 + 3] = 255
    return w, h, rgba


def area_resample(src, sw: int, sh: int, tw: int, th: int):
    out = bytearray(tw * th * 4)
    sx_f = sw / float(tw)
    sy_f = sh / float(th)
    for ty in range(th):
        y0 = ty * sy_f
        y1 = (ty + 1) * sy_f
        iy0 = int(y0)
        iy1 = min(sh - 1, int(y1 - 1e-6))
        for tx in range(tw):
            x0 = tx * sx_f
            x1 = (tx + 1) * sx_f
            ix0 = int(x0)
            ix1 = min(sw - 1, int(x1 - 1e-6))
            ar = ag = ab = aa = total_w = 0.0
            for sy in range(iy0, iy1 + 1):
                wy = min(sy + 1.0, y1) - max(float(sy), y0)
                if wy <= 0:
                    continue
                row = sy * sw * 4
                for sx in range(ix0, ix1 + 1):
                    wx = min(sx + 1.0, x1) - max(float(sx), x0)
                    if wx <= 0:
                        continue
                    wt = wx * wy
                    p = row + sx * 4
                    a = src[p + 3] / 255.0
                    ar += src[p] * a * wt
                    ag += src[p + 1] * a * wt
                    ab += src[p + 2] * a * wt
                    aa += a * wt
                    total_w += wt
            dst = (ty * tw + tx) * 4
            if aa > 1e-6:
                out[dst] = min(255, int(round(ar / aa)))
                out[dst + 1] = min(255, int(round(ag / aa)))
                out[dst + 2] = min(255, int(round(ab / aa)))
                out[dst + 3] = min(255, int(round((aa / total_w) * 255.0)))
    return out


def write_png(path: str, w: int, h: int, rgba) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw.extend(rgba[y * w * 4 : (y + 1) * w * 4])
    ihdr = struct.pack("!2I5B", w, h, 8, 6, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
            + chunk(b"IEND", b"")
        )


def patch_repo(repo_dir: str) -> None:
    # 1. Hash history for sub-path iframe hosting (web & Android offline WebView)
    app_p = os.path.join(repo_dir, "src", "app.tsx")
    s = open(app_p, encoding="utf-8").read()
    s = s.replace(
        "import { RouterProvider, createRouter } from '@tanstack/react-router';",
        "import { RouterProvider, createHashHistory, createRouter } from '@tanstack/react-router';",
    )
    s = s.replace(
        "const router = createRouter({ routeTree });",
        "const hashHistory = createHashHistory();\nconst router = createRouter({ routeTree, history: hashHistory });",
    )
    open(app_p, "w", encoding="utf-8").write(s)

    # 2. Allow the editor inside Webintosh windows down to 560px wide
    mw_p = os.path.join(repo_dir, "src", "hooks", "use-media-min-width.ts")
    if os.path.isfile(mw_p):
        s = open(mw_p, encoding="utf-8").read()
        s = re.sub(r"const DESKTOP_MIN_PX = \d+;", "const DESKTOP_MIN_PX = 560;", s)
        open(mw_p, "w", encoding="utf-8").write(s)

    # 3. Open directly into /projects workspace instead of marketing landing page
    idx_route_p = os.path.join(repo_dir, "src", "routes", "index.tsx")
    if os.path.isfile(idx_route_p):
        s = open(idx_route_p, encoding="utf-8").read()
        s = s.replace("if (hasFlag) {", "if (true) {")
        open(idx_route_p, "w", encoding="utf-8").write(s)

    # 4. Relative asset URLs so everything works under /kubeezcut/
    logo_p = os.path.join(repo_dir, "src", "components", "brand", "kubeez-cut-logo.tsx")
    if os.path.isfile(logo_p):
        s = open(logo_p, encoding="utf-8").read()
        s = s.replace("'/brand/kubeezcut-logo.png'", "'./brand/kubeezcut-logo.png'")
        s = s.replace("'/brand/kubeez-logo.png'", "'./brand/kubeez-logo.png'")
        open(logo_p, "w", encoding="utf-8").write(s)

    bp_p = os.path.join(repo_dir, "src", "content", "blog-posts.ts")
    if os.path.isfile(bp_p):
        s = open(bp_p, encoding="utf-8").read()
        s = s.replace("'/assets/blog/", "'./assets/blog/")
        open(bp_p, "w", encoding="utf-8").write(s)

    html_p = os.path.join(repo_dir, "index.html")
    s = open(html_p, encoding="utf-8").read()
    s = s.replace('href="/brand/kubeezcut-logo.png"', 'href="./brand/kubeezcut-logo.png"')
    s = s.replace('content="/brand/kubeezcut-logo.png"', 'content="./brand/kubeezcut-logo.png"')
    s = s.replace("%SITE_URL%", "")
    s = re.sub(
        r'<link[^>]+href="https://fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*/?>\s*',
        "",
        s,
        flags=re.IGNORECASE,
    )
    open(html_p, "w", encoding="utf-8").write(s)

    # 5. Relative base path, esbuild minify, no sourcemaps, and remove seoPlugin
    #    so GitHub Actions builds cleanly and fast without hanging at prerender.
    vc_p = os.path.join(repo_dir, "vite.config.ts")
    s = open(vc_p, encoding="utf-8").read()
    s = re.sub(r"sourcemap\s*:\s*true", "sourcemap: false", s)
    s = re.sub(r"minify\s*:\s*['\"]terser['\"]", "minify: 'esbuild'", s)
    s = re.sub(
        r"^\s*import\s+(?:\{[^}]*\}|[^\n;]*)\s+from\s+['\"]\./src/content/(?:blog-posts|seo-prerender)['\"];?\s*\n",
        "",
        s,
        flags=re.MULTILINE,
    )
    s = re.sub(
        r"function\s+seoPlugin\s*\([^)]*\)\s*(?::\s*Plugin\s*)?\{[\s\S]*?\n\}",
        "function seoPlugin(_siteUrl: string): Plugin {\n  return { name: 'seo-site-url-noop' }\n}",
        s,
    )
    s = re.sub(r",\s*seoPlugin\([^()]*(?:\([^()]*\)[^()]*)*\)", "", s)
    if "minify:" not in s and "build: {" in s:
        s = s.replace("build: {", "build: {\n    minify: 'esbuild',", 1)
    if "base: './'" not in s:
        s = s.replace(
            "export default defineConfig(({ mode }) => ({",
            "export default defineConfig(({ mode }) => ({\n  base: './',",
        )
    open(vc_p, "w", encoding="utf-8").write(s)


def strip_external_fonts(html_path: str) -> None:
    if not os.path.isfile(html_path):
        return
    s = open(html_path, encoding="utf-8").read()
    cleaned = re.sub(
        r'<link[^>]+href="https://fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*/?>\s*',
        "",
        s,
        flags=re.IGNORECASE,
    )
    if cleaned != s:
        open(html_path, "w", encoding="utf-8").write(cleaned)


def optimize_logo(src_png: str, dst_png: str, size: int) -> None:
    if not os.path.isfile(src_png):
        return
    parsed = read_png_rgba(src_png)
    if parsed is None:
        return
    w, h, rgba = parsed
    resampled = area_resample(rgba, w, h, size, size)
    write_png(dst_png, size, size, resampled)


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="kubeezcut_build_") as tmp:
        repo_dir = os.path.join(tmp, "repo")
        print(f"[KubeezCut] Cloning {REPO_URL}...")
        subprocess.run(
            ["git", "clone", "--depth", "1", REPO_URL, repo_dir],
            check=True,
        )

        patch_repo(repo_dir)

        print("[KubeezCut] Installing dependencies...")
        subprocess.run(
            ["npm", "ci", "--legacy-peer-deps", "--ignore-scripts"],
            cwd=repo_dir,
            check=True,
        )

        print("[KubeezCut] Building production bundle...")
        env = os.environ.copy()
        env.setdefault("NODE_OPTIONS", "--max-old-space-size=3072")
        subprocess.run(["npm", "run", "build"], cwd=repo_dir, env=env, check=True)

        dist_dir = os.path.join(repo_dir, "dist")
        if os.path.isdir(PUBLIC_OUT):
            shutil.rmtree(PUBLIC_OUT)
        shutil.copytree(dist_dir, PUBLIC_OUT)
        strip_external_fonts(os.path.join(PUBLIC_OUT, "index.html"))

        # Optimize logo from the repo for instant loading
        repo_logo = os.path.join(repo_dir, "public", "brand", "kubeezcut-logo.png")
        optimize_logo(repo_logo, os.path.join(PUBLIC_OUT, "brand", "kubeezcut-logo.png"), 192)
        optimize_logo(repo_logo, ICON_OUT, 128)

        total_mb = sum(
            os.path.getsize(os.path.join(dp, fn))
            for dp, _, fns in os.walk(PUBLIC_OUT)
            for fn in fns
        ) / (1024 * 1024)
        print(f"[KubeezCut] Ready in {PUBLIC_OUT} ({total_mb:.2f} MB)")


if __name__ == "__main__":
    main()
