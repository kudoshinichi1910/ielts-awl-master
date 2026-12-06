"""Pure-Python static site builder for GitHub Pages deployment (std-lib only)."""
from __future__ import annotations

import shutil
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
SEED_FILE = BASE_DIR / "data" / "seed.json"
DIST_DIR = BASE_DIR / "dist"


def main() -> None:
    if not SEED_FILE.exists():
        raise FileNotFoundError(f"Missing sanitized seed file: {SEED_FILE}")

    if DIST_DIR.exists():
        shutil.rmtree(DIST_DIR)
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    # Copy frontend assets (index.html, css/, js/)
    for item in FRONTEND_DIR.iterdir():
        dest = DIST_DIR / item.name
        if item.is_dir():
            shutil.copytree(item, dest)
        else:
            shutil.copy2(item, dest)

    # Rewrite /static/ paths to relative ./ for GitHub Pages subpath compatibility
    index_path = DIST_DIR / "index.html"
    html = index_path.read_text(encoding="utf-8")
    html = html.replace('href="/static/', 'href="./')
    html = html.replace('src="/static/', 'src="./')
    index_path.write_text(html, encoding="utf-8")

    # Copy sanitized seed.json
    dist_data = DIST_DIR / "data"
    dist_data.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SEED_FILE, dist_data / "seed.json")

    # Disable Jekyll processing on GitHub Pages
    (DIST_DIR / ".nojekyll").write_text("", encoding="utf-8")

    print(f"Built static site into {DIST_DIR} cleanly.")


if __name__ == "__main__":
    main()
