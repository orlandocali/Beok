from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
QUALITY = 82
VARIANTS = {
    "assets/img/ingredient-cards/almendra-card.webp": (320, 512, 528, 640),
    "assets/img/ingredient-cards/coco-card.webp": (320,),
    "assets/img/ingredient-cards/cera-abeja-card.webp": (320, 512, 528, 640),
    "assets/img/ingredient-cards/bicarbonato-card.webp": (320, 512, 528, 640),
    "assets/img/ingredient-cards/fecula-maiz-card.webp": (320, 512, 528, 640),
    "assets/img/presentacion.jpg": (420, 640),
}
OUTPUT_NAMES = {
    "assets/img/presentacion.jpg": "assets/img/beok-jar-box.webp",
}

for relative_path, widths in VARIANTS.items():
    source = ROOT / relative_path
    output_base = ROOT / OUTPUT_NAMES.get(relative_path, relative_path)
    quality = QUALITY
    with Image.open(source) as image:
        mode = "RGBA" if "A" in image.getbands() else "RGB"
        image = image.convert(mode)
        if output_base != source:
            image.save(output_base, "WEBP", quality=QUALITY, method=6)
            print(
                f"{output_base.relative_to(ROOT)}\t{image.width}x{image.height}\t"
                f"{source.stat().st_size} -> {output_base.stat().st_size} bytes\tq={QUALITY}"
            )
        for width in widths:
            if width >= image.width:
                continue
            height = round(image.height * width / image.width)
            resized = image.resize((width, height), Image.Resampling.LANCZOS)
            output = output_base.with_name(f"{output_base.stem}-{width}.webp")
            resized.save(output, "WEBP", quality=quality, alpha_quality=100, method=6)
            print(
                f"{output.relative_to(ROOT)}\t{width}x{height}\t"
                f"{source.stat().st_size} -> {output.stat().st_size} bytes\tq={quality}"
            )
