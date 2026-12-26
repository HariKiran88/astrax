"""Packs the character code into a Claude Skill, so Claude reads only the files a task needs."""

from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PARTS = ["face", "crown", "feather", "hairBack", "torso", "garland", "uttariya", "dhoti", "legs", "arm", "fist", "flute", "chakra", "krishna"]


def between(text: str, start: str, end: str) -> str:
    begin = text.index(start)
    return text[begin:text.index(end, begin)]


def main() -> Path:
    puppet = (ROOT / "examples" / "puppet-reference.js").read_text(encoding="utf-8")
    rig = (ROOT / "frontend" / "public" / "runtime" / "human-rig.js").read_text(encoding="utf-8")
    files = {
        "SKILL.md": (ROOT / "shared" / "claude-skill.md").read_text(encoding="utf-8"),
        "using-characters.md": (ROOT / "shared" / "human-rig-prompt.txt").read_text(encoding="utf-8"),
        "parts/helpers.js": between(puppet, "const C = {", "let ctx") + between(puppet, "/* ---------- drawing helpers", "/* ---------- puppet"),
        "rig/looks.js": between(rig, "/* ---------- body shapes", "let ctx;"),
        "rig/poses.js": between(rig, "/* ---------- faces:", "/* ---------- hand-held props"),
        "rig/body.js": between(rig, "/* ---------- hand-held props", "/* ---------- head ----------"),
        "rig/head.js": between(rig, "/* ---------- head ----------", "/* ---------- chakra"),
    }
    for name in PARTS:
        files[f"parts/{name}.js"] = re.search(rf"(?:^//[^\n]*\n)?^function {name}\(.*?^\}}", puppet, re.M | re.S).group(0) + "\n"

    target = ROOT / "frontend" / "public" / "astrax-characters-skill.zip"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, text in files.items():
            archive.writestr(f"astrax-characters/{name}", text)
            print(f"{len(text):>6}  {name}")
    print(target)
    return target


if __name__ == "__main__":
    main()
