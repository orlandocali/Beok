from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
IMAGE_DIR = ROOT / "assets" / "img"
SOURCES = (
    ("main.png", "hero-desktop", (1280, 1920, 2560, 3200)),
    ("main_mobile.png", "hero-mobile", (640, 900, 1200)),
)

for source_name, prefix, requested_widths in SOURCES:
    source = IMAGE_DIR / source_name
    with Image.open(source) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        print(f"{source_name}: {image.width}x{image.height}")
        widths = {width for width in requested_widths if width <= image.width}
        if image.width < max(requested_widths):
            widths.add(image.width)
        widths = sorted(widths)
        for existing in IMAGE_DIR.glob(f"{prefix}-*.webp"):
            if existing.stem.removeprefix(prefix + "-").isdigit():
                existing.unlink()
        for width in widths:
            height = round(image.height * width / image.width)
            resized = image if width == image.width else image.resize((width, height), Image.Resampling.LANCZOS)
            target = IMAGE_DIR / f"{prefix}-{width}.webp"
            resized.save(target, "WEBP", quality=72 if prefix == "hero-mobile" else 78, method=6)
            print(f"{target.name}: {width}x{height}, {target.stat().st_size} bytes")
