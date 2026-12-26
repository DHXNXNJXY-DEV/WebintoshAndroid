#!/usr/bin/env python3
"""
Bundles all offline web, font, and ONLYOFFICE assets into android/app/src/main/assets/web/
without modifying any file in the web version. Cleans stale hashed bundles on every run.
"""
import concurrent.futures
import os
import posixpath
import re
import shutil
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DIST_DIR = os.path.join(ROOT, "dist")
WEB_OUT = os.path.join(ROOT, "android", "app", "src", "main", "assets", "web")
OFFICE_CDN_BASE = "https://office-editor.ziziyi.com/v9.3.0.24-1/"
OFFICE_CDN_OUT = os.path.join(WEB_OUT, "office", "v9.3.0.24-1")
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"


def fetch_bytes(url: str) -> bytes:
    last_err = None
    for _ in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.read()
        except Exception as e:
            last_err = e
    assert last_err is not None
    raise last_err


def copy_dist() -> None:
    if not os.path.isdir(DIST_DIR):
        raise SystemExit(f"dist/ directory missing at {DIST_DIR}. Run npm run build first.")
    os.makedirs(WEB_OUT, exist_ok=True)

    # Remove stale hashed bundles in assets/ before syncing fresh dist/assets/
    dist_assets_dir = os.path.join(DIST_DIR, "assets")
    out_assets_dir = os.path.join(WEB_OUT, "assets")
    if os.path.isdir(out_assets_dir):
        keep_entries = set(os.listdir(dist_assets_dir)) if os.path.isdir(dist_assets_dir) else set()
        for entry in list(os.listdir(out_assets_dir)):
            if entry not in keep_entries and (
                re.match(r"^index-[A-Za-z0-9_-]+\.(?:js|css)$", entry)
                or entry.endswith(".map")
            ):
                stale_path = os.path.join(out_assets_dir, entry)
                if os.path.isdir(stale_path):
                    shutil.rmtree(stale_path)
                else:
                    os.remove(stale_path)

    embedded_apps = {"kubeezcut", "soundscaper", "minipaint"}
    for entry in os.listdir(DIST_DIR):
        src = os.path.join(DIST_DIR, entry)
        dst = os.path.join(WEB_OUT, entry)
        if os.path.isdir(src):
            if entry in embedded_apps:
                if os.path.isdir(dst):
                    shutil.rmtree(dst)
                shutil.copytree(src, dst)
            else:
                shutil.copytree(src, dst, dirs_exist_ok=True)
        else:
            shutil.copy2(src, dst)

    kc_idx = os.path.join(WEB_OUT, "kubeezcut", "index.html")
    if os.path.isfile(kc_idx):
        with open(kc_idx, "r", encoding="utf-8") as f:
            kc_html = f.read()
        kc_cleaned = re.sub(
            r'<link[^>]+href="https://fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*/?>\s*',
            "",
            kc_html,
            flags=re.IGNORECASE,
        )
        if kc_cleaned != kc_html:
            with open(kc_idx, "w", encoding="utf-8") as f:
                f.write(kc_cleaned)

    print(f"[1/4] Synced clean dist/ -> {WEB_OUT}")


def bundle_google_fonts() -> None:
    fonts_dir = os.path.join(WEB_OUT, "fonts")
    os.makedirs(fonts_dir, exist_ok=True)
    local_css_path = os.path.join(fonts_dir, "google-fonts.css")
    if os.path.isfile(local_css_path) and len(os.listdir(fonts_dir)) > 10:
        print(f"[2/4] Reusing {len(os.listdir(fonts_dir)) - 1} cached offline font files -> {fonts_dir}")
    else:
        try:
            css_url = "https://fonts.googleapis.com/css2?family=Dancing+Script:wght@500;600;700&family=Klee+One:wght@400;600&display=swap"
            css_text = fetch_bytes(css_url).decode("utf-8")

            font_urls = sorted(set(re.findall(r"url\((https://fonts\.gstatic\.com/[^)]+)\)", css_text)))
            url_to_local = {}
            for idx, furl in enumerate(font_urls):
                ext = os.path.splitext(urllib.parse.urlparse(furl).path)[1] or ".woff2"
                fname = f"font_{idx:02d}{ext}"
                out_f = os.path.join(fonts_dir, fname)
                if not (os.path.isfile(out_f) and os.path.getsize(out_f) > 0):
                    data = fetch_bytes(furl)
                    with open(out_f, "wb") as f:
                        f.write(data)
                url_to_local[furl] = f"./{fname}"

            local_css = css_text
            for furl, rel in url_to_local.items():
                local_css = local_css.replace(furl, rel)

            with open(local_css_path, "w", encoding="utf-8") as f:
                f.write(local_css)
            print(f"[2/4] Bundled {len(url_to_local)} offline font files -> {fonts_dir}")
        except Exception as e:
            print(f"[2/4] Font bundling note ({e}); keeping existing font assets.")
            if not os.path.isfile(local_css_path):
                with open(local_css_path, "w", encoding="utf-8") as f:
                    f.write("/* offline fallback */\n")

    # Patch ONLY Android's copy of index.html for offline fonts and strict no-zoom viewport
    idx_path = os.path.join(WEB_OUT, "index.html")
    with open(idx_path, "r", encoding="utf-8") as f:
        html = f.read()

    html = re.sub(
        r'<meta\s+name="viewport"[^>]*>',
        '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=overlays-content" />',
        html,
        flags=re.IGNORECASE,
    )
    html = re.sub(
        r'<link[^>]+href="https://fonts\.googleapis\.com/css2[^"]*"[^>]*/?>',
        '<link href="/fonts/google-fonts.css" rel="stylesheet" />',
        html,
        flags=re.IGNORECASE | re.DOTALL,
    )
    html = re.sub(
        r'<link[^>]+href="https://(?:fonts\.googleapis|fonts\.gstatic|office-editor\.ziziyi)\.com[^"]*"[^>]*/?>\s*',
        "",
        html,
        flags=re.IGNORECASE,
    )
    with open(idx_path, "w", encoding="utf-8") as f:
        f.write(html)


def download_office_file(rel_path: str):
    rel_clean = rel_path.lstrip("/").split("#")[0].split("?")[0]
    rel_norm = posixpath.normpath(rel_clean)
    if rel_norm.startswith("..") or not rel_norm or rel_norm == ".":
        return rel_norm, 0, "invalid path"
    out_path = os.path.join(OFFICE_CDN_OUT, rel_norm)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    if os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
        return rel_norm, os.path.getsize(out_path), None
    try:
        data = fetch_bytes(OFFICE_CDN_BASE + rel_norm)
        with open(out_path, "wb") as f:
            f.write(data)
        return rel_norm, len(data), None
    except Exception as e:
        return rel_norm, 0, str(e)


def bundle_office_cdn() -> None:
    os.makedirs(OFFICE_CDN_OUT, exist_ok=True)

    core_files = [
        "web-apps/vendor/requirejs/require.js",
        "web-apps/vendor/jquery/jquery.min.js",
        "web-apps/vendor/socketio/socket.io.min.js",
        "web-apps/vendor/xregexp/xregexp-all-min.js",
        "sdkjs/common/AllFonts.js",
        "sdkjs/common/libfont/engine/fonts.js",
        "sdkjs/common/libfont/engine/fonts.wasm",
        "sdkjs/common/libfont/engine/fonts_ie.js",
        "sdkjs/common/Charts/ChartStyles.js",
        "sdkjs/common/Images/cursors/svg.json",
        "sdkjs/common/Images/fonts_thumbnail.png",
        "sdkjs/common/Images/fonts_thumbnail@2x.png",
        "themes.json",
    ]

    for app, sdk, extra in [
        ("documenteditor", "word", []),
        ("spreadsheeteditor", "cell", ["sdkjs/cell/css/main.css"]),
        ("presentationeditor", "slide", []),
    ]:
        core_files.extend([
            f"web-apps/apps/{app}/main/resources/css/app.css",
            f"web-apps/apps/{app}/main/app.js",
            f"web-apps/apps/{app}/main/code.js",
            f"web-apps/apps/{app}/main/locale/en.json",
            f"web-apps/apps/{app}/main/resources/img/favicon.ico",
            f"sdkjs/{sdk}/sdk-all-min.js",
            f"sdkjs/{sdk}/sdk-all.js",
            *extra,
        ])

    for fid in ["000", "001", "002", "003", "004", "005", "006", "007", "008", "009", "010", "068", "073", "076"]:
        core_files.append(f"fonts/{fid}")

    missing_core = [
        rel for rel in core_files
        if not (os.path.isfile(os.path.join(OFFICE_CDN_OUT, rel)) and os.path.getsize(os.path.join(OFFICE_CDN_OUT, rel)) > 0)
    ]
    if not missing_core:
        print(f"[3/4] Reusing all {len(core_files)} cached core ONLYOFFICE runtime bundles")
    else:
        print(f"[3/4] Downloading {len(missing_core)} core ONLYOFFICE runtime bundles...")
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            for rel, _size, err in ex.map(download_office_file, missing_core):
                if err:
                    print(f"  WARN core {rel}: {err}")

    css_paths = [
        "web-apps/apps/documenteditor/main/resources/css/app.css",
        "web-apps/apps/spreadsheeteditor/main/resources/css/app.css",
        "web-apps/apps/presentationeditor/main/resources/css/app.css",
        "sdkjs/cell/css/main.css",
    ]
    extra_urls = set()
    for css_rel in css_paths:
        local_css = os.path.join(OFFICE_CDN_OUT, css_rel)
        if not os.path.isfile(local_css):
            continue
        css_dir = posixpath.dirname(css_rel)
        with open(local_css, "r", encoding="utf-8", errors="ignore") as f:
            txt = f.read()
        for raw_u in re.findall(r"url\([\"']?([^\"')]+)", txt):
            if raw_u.startswith("data:") or raw_u.startswith("http"):
                continue
            clean_u = raw_u.split("#")[0].split("?")[0]
            if not clean_u:
                continue
            resolved = posixpath.normpath(posixpath.join(css_dir, clean_u))
            if not resolved.startswith(".."):
                extra_urls.add(resolved)

    svg_json_path = os.path.join(OFFICE_CDN_OUT, "sdkjs/common/Images/cursors/svg.json")
    if os.path.isfile(svg_json_path):
        with open(svg_json_path, "r", encoding="utf-8", errors="ignore") as f:
            svg_txt = f.read()
        for m in re.findall(r'["\']([^"\']+\.(?:svg|png|cur))["\']', svg_txt):
            resolved = posixpath.normpath(posixpath.join("sdkjs/common/Images/cursors", m))
            if not resolved.startswith(".."):
                extra_urls.add(resolved)

    missing_extra = sorted(
        rel for rel in extra_urls
        if not (os.path.isfile(os.path.join(OFFICE_CDN_OUT, rel)) and os.path.getsize(os.path.join(OFFICE_CDN_OUT, rel)) > 0)
    )
    if not missing_extra:
        print(f"[4/4] Reusing all {len(extra_urls)} cached ONLYOFFICE UI/icon/cursor assets")
    else:
        print(f"[4/4] Downloading {len(missing_extra)} ONLYOFFICE UI/icon/cursor assets...")
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            errs = 0
            for _rel, _size, err in ex.map(download_office_file, missing_extra):
                if err:
                    errs += 1
            if errs:
                print(f"  Completed with {errs} optional asset misses (non-fatal)")


if __name__ == "__main__":
    copy_dist()
    bundle_google_fonts()
    bundle_office_cdn()
    total = sum(
        os.path.getsize(os.path.join(dp, fn))
        for dp, _, fns in os.walk(WEB_OUT)
        for fn in fns
    )
    print(f"Offline Android asset bundle ready: {total / 1024 / 1024:.2f} MB in {WEB_OUT}")
