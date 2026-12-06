#!/usr/bin/env python3
"""Bundle Kinetone into a deployable progressive web app.

Produces:
  index.html            self-contained app (inline CSS + JS, no network needed)
  manifest.webmanifest  install metadata
  sw.js                 offline app shell, version-stamped per build
  icons/                generated icon set

The app still works if you copy index.html on its own — the PWA extras are
progressive enhancement, never a requirement.
"""
import hashlib
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
PUBLIC = ROOT / "public"
SCRIPTS = ["audio.js", "visuals.js", "loop.js", "device.js", "app.js"]


def build() -> Path:
    html = (SRC / "index.html").read_text(encoding="utf-8")
    css = (SRC / "styles.css").read_text(encoding="utf-8")
    js = "\n\n".join(
        f"/* ---- {name} ---- */\n" + (SRC / name).read_text(encoding="utf-8")
        for name in SCRIPTS
    )
    html = html.replace("<!--STYLES-->", "<style>\n" + css + "\n</style>")
    html = html.replace("<!--SCRIPTS-->", "<script>\n" + js + "\n</script>")
    out = ROOT / "index.html"
    out.write_text(html, encoding="utf-8")

    # icons (regenerate only when missing so builds stay fast)
    if not (PUBLIC / "icons" / "icon-512.png").exists():
        import make_icons
        make_icons.main()

    # PWA shell files
    for item in PUBLIC.iterdir():
        target = ROOT / item.name
        if item.is_dir():
            shutil.copytree(item, target, dirs_exist_ok=True)
        else:
            shutil.copy2(item, target)

    # stamp the service worker so every rebuild busts the old cache
    digest = hashlib.sha256(out.read_bytes() + (ROOT / "manifest.webmanifest").read_bytes()).hexdigest()[:10]
    sw = ROOT / "sw.js"
    sw.write_text(sw.read_text(encoding="utf-8").replace("__BUILD__", digest), encoding="utf-8")

    print(f"built index.html ({len(html) / 1024:.1f} KB) + PWA shell, cache version {digest}")
    return out


if __name__ == "__main__":
    build()
