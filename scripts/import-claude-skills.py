"""Copy Claude user skills and enabled plugin skills into Phobos on Linux."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import tempfile

home = Path.home()
claude = home / ".claude"
catalog = Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share") / "dev.phobos.app/skills"


def sources(settings):
    for file in sorted((claude / "skills").glob("*/SKILL.md")):
        yield file.parent.name, file.parent, file.parent.name
    plugins = json.loads((claude / "plugins/installed_plugins.json").read_text())["plugins"]
    for key, entries in plugins.items():
        if settings["enabledPlugins"].get(key) is not True or len(entries) != 1 or entries[0]["scope"] != "user":
            continue
        name, market = key.split("@")
        path = Path(entries[0]["installPath"])
        if path.parent != claude / "plugins/cache" / market / name or path.resolve() != path:
            continue
        for file in sorted(path.glob("skills/*/SKILL.md")):
            if file.parent.resolve() != file.parent:
                raise ValueError(f"Linked plugin skill: {file.parent.name}")
            skill = file.parent.name
            yield f"{name}--{skill}", file.parent, f"{name}:{skill}"


def manifest(folder):
    result = {}
    total = 0
    for item in folder.rglob("*"):
        if item.is_symlink() or not (item.is_dir() or item.is_file()):
            raise ValueError(f"Unsupported entry in {folder.name}")
        if item.is_dir():
            continue
        total += item.stat().st_size
        if total > 64 * 1024 * 1024 or len(result) >= 4096:
            raise ValueError(f"Folder too large: {folder.name}")
        with item.open("rb") as stream:
            result[item.relative_to(folder)] = hashlib.file_digest(stream, "sha256").digest()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Install missing skills without overwriting existing copies")
    apply = parser.parse_args().apply
    settings = json.loads((claude / "settings.json").read_text())
    if not catalog.is_absolute() or catalog.is_symlink() or (catalog / ".disabled").is_symlink():
        raise ValueError("Invalid catalog")
    if apply:
        catalog.mkdir(mode=0o700, parents=True, exist_ok=True)
        (catalog / ".disabled").mkdir(mode=0o700, exist_ok=True)
    counts = dict(personal=0, plugin=0, disabled=0, installed=0, verified=0)
    for name, source, key in sources(settings):
        folder = source.resolve(strict=True)
        if not re.fullmatch("[a-z0-9][a-z0-9-]{0,62}[a-z0-9]|[a-z0-9]", name):
            raise ValueError(f"Invalid name: {name}")
        expected = manifest(folder)
        text = (folder / "SKILL.md").read_bytes()
        if len(text) > 65536 or not text.decode().strip() or b"\0" in text:
            raise ValueError(f"Invalid instructions: {name}")
        counts["plugin" if ":" in key else "personal"] += 1
        disabled = settings.get("skillOverrides", {}).get(key) == "off"
        counts["disabled"] += disabled
        dest = catalog / name
        if dest.is_symlink():
            raise ValueError(f"Linked destination: {name}")
        if not dest.exists() and apply:
            with tempfile.TemporaryDirectory(dir=catalog) as tmp:
                stage = Path(tmp) / name
                shutil.copytree(folder, stage, symlinks=True)
                if manifest(stage) != expected:
                    raise ValueError(f"Source changed: {name}")
                if disabled:
                    (catalog / ".disabled" / name).touch(mode=0o600)
                stage.rename(dest)
                counts["installed"] += 1
        if dest.exists():
            if manifest(dest) != expected:
                print(f"Preserving different local copy: {name}")
            else:
                counts["verified"] += 1
    print(counts)


if __name__ == "__main__":
    main()
