"""Pack the GGNTU wallpaper into a zip that Lively Wallpaper can import.

Usage: python wallpapers/ggntu/pack.py  ->  output/ggntu-wallpaper.zip
"""
from pathlib import Path
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
FILES = ["LivelyInfo.json", "LivelyProperties.json", "index.html", "thumbnail.jpg", "preview.gif"]


def main() -> Path:
    out_dir = ROOT / "output"
    out_dir.mkdir(exist_ok=True)
    out = out_dir / "ggntu-wallpaper.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name in FILES:
            z.write(HERE / name, name)
        for js in sorted((HERE / "js").glob("*.js")):
            z.write(js, f"js/{js.name}")
    return out


if __name__ == "__main__":
    path = main()
    print(f"{path} ({path.stat().st_size // 1024} KB)")
