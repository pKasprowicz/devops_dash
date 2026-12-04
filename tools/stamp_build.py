"""Stamp a deployment: build info into site/js/version.js, site/version.json for
the update check, and a per-commit ?v= on every script and the stylesheet.

GitHub Pages caches files for 10 minutes, so without the query a reload right
after a deployment could mix old and new modules. Run by the Pages workflow on
the checked-out copy only; never commit the result.

Usage: python tools/stamp_build.py <commit> [site-dir]
"""
import datetime
import json
import pathlib
import re
import sys

VERSION_RE = re.compile(r"^export const VERSION = '([^']+)';$", re.M)
BUILD_RE = re.compile(r"^export const BUILD = .*$", re.M)
# from './x.js'  and  import('./x.js')
IMPORT_RE = re.compile(r"""((?:from |import\()'\./[\w-]+\.js)'""")


def main():
    if len(sys.argv) < 2 or not re.fullmatch(r"[0-9a-f]{4,40}", sys.argv[1]):
        sys.exit("usage: stamp_build.py <commit sha> [site-dir]")
    commit = sys.argv[1]
    site = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "site")
    built = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    version_js = site / "js" / "version.js"
    text = version_js.read_text(encoding="utf-8")
    match = VERSION_RE.search(text)
    if not match:
        sys.exit(f"VERSION not found in {version_js}")
    version = match.group(1)
    text = BUILD_RE.sub(f"export const BUILD = {{ commit: '{commit}', built: '{built}' }};", text, count=1)
    version_js.write_text(text, encoding="utf-8")

    for js in (site / "js").glob("*.js"):
        source = js.read_text(encoding="utf-8")
        js.write_text(IMPORT_RE.sub(rf"\1?v={commit}'", source), encoding="utf-8")

    index = site / "index.html"
    html = index.read_text(encoding="utf-8")
    html = html.replace('src="js/app.js"', f'src="js/app.js?v={commit}"')
    html = html.replace('href="css/styles.css"', f'href="css/styles.css?v={commit}"')
    index.write_text(html, encoding="utf-8")

    info = {"version": version, "commit": commit, "built": built}
    (site / "version.json").write_text(json.dumps(info) + "\n", encoding="utf-8")
    print(json.dumps(info))


if __name__ == "__main__":
    main()
