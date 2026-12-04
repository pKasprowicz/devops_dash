"""Cut a release: bump the version, date the changelog, commit and tag.

Usage: python tools/release.py <major|minor|patch|X.Y.Z>

- Sets VERSION in site/js/version.js.
- Renames "## Unreleased" in CHANGELOG.md to "## X.Y.Z - <today>" and opens a
  new empty "## Unreleased" section above it.
- Commits both files as "chore: release vX.Y.Z" and creates the annotated tag
  vX.Y.Z. Nothing is pushed; push with: git push --follow-tags
"""
import datetime
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
VERSION_JS = ROOT / "site" / "js" / "version.js"
CHANGELOG = ROOT / "CHANGELOG.md"
VERSION_RE = re.compile(r"^(export const VERSION = ')(\d+)\.(\d+)\.(\d+)(';)$", re.M)
UNRELEASED_RE = re.compile(r"^## Unreleased[ \t]*\n(.*?)(?=^## |\Z)", re.M | re.S)


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    arg = sys.argv[1]

    if git("status", "--porcelain"):
        sys.exit("The working tree has uncommitted changes. Commit or stash them first.")

    source = VERSION_JS.read_text(encoding="utf-8")
    match = VERSION_RE.search(source)
    if not match:
        sys.exit(f"VERSION not found in {VERSION_JS}")
    current = tuple(int(match.group(i)) for i in (2, 3, 4))

    bumps = {
        "major": (current[0] + 1, 0, 0),
        "minor": (current[0], current[1] + 1, 0),
        "patch": (current[0], current[1], current[2] + 1),
    }
    if arg in bumps:
        new = bumps[arg]
    elif re.fullmatch(r"\d+\.\d+\.\d+", arg):
        new = tuple(int(p) for p in arg.split("."))
    else:
        sys.exit(f"Unknown version {arg!r}. Use major, minor, patch or X.Y.Z.")
    if new <= current:
        sys.exit(f"{'.'.join(map(str, new))} is not newer than the current {'.'.join(map(str, current))}.")
    version = ".".join(map(str, new))
    tag = f"v{version}"
    if git("tag", "--list", tag):
        sys.exit(f"Tag {tag} already exists.")

    changelog = CHANGELOG.read_text(encoding="utf-8")
    unreleased = UNRELEASED_RE.search(changelog)
    if not unreleased:
        sys.exit('CHANGELOG.md has no "## Unreleased" section.')
    notes = unreleased.group(1).strip()
    if not notes:
        sys.exit('The "## Unreleased" section of CHANGELOG.md is empty. Describe the changes first.')
    today = datetime.date.today().isoformat()
    changelog = (changelog[:unreleased.start()]
                 + f"## Unreleased\n\n## {version} - {today}\n\n{notes}\n\n"
                 + changelog[unreleased.end():])

    VERSION_JS.write_text(VERSION_RE.sub(rf"\g<1>{version}\g<5>", source, count=1), encoding="utf-8")
    CHANGELOG.write_text(changelog, encoding="utf-8")
    git("add", str(VERSION_JS), str(CHANGELOG))
    git("commit", "-m", f"chore: release {tag}")
    git("tag", "-a", tag, "-m", f"{tag}\n\n{notes}")
    print(f"Released {tag}. Push it with:\n  git push --follow-tags")


if __name__ == "__main__":
    main()
