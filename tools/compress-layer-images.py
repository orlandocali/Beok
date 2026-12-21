from array import array
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
LAYER_NAMES = (
    "almond",
    "beeswax",
    "bicarbonate",
    "coconut",
    "cornstarch",
    "cream",
    "jar",
    "lid",
)
SUFFIXES = ("", "-256")
QUALITY = 75
MIN_SSIM = 0.99
WINDOW_RADIUS = 5


def pixel_values(image):
    if hasattr(image, "get_flattened_data"):
        return list(image.get_flattened_data())
    return list(image.getdata())


def summed_area(values, width, height):
    stride = width + 1
    result = array("d", [0.0]) * (stride * (height + 1))
    for row in range(height):
        running = 0.0
        source = row * width
        destination = (row + 1) * stride
        above = row * stride
        for column in range(width):
            running += values[source + column]
            result[destination + column + 1] = result[above + column + 1] + running
    return result


def rectangle_sum(integral, stride, x0, y0, x1, y1):
    return (
        integral[y1 * stride + x1]
        - integral[y0 * stride + x1]
        - integral[y1 * stride + x0]
        + integral[y0 * stride + x0]
    )


def channel_ssim(first, second):
    width, height = first.size
    if first.size != second.size or min(width, height) <= WINDOW_RADIUS * 2 + 1:
        raise ValueError("SSIM inputs must match and be larger than the window")

    left = pixel_values(first)
    right = pixel_values(second)
    integrals = [
        summed_area(values, width, height)
        for values in (
            left,
            right,
            [value * value for value in left],
            [value * value for value in right],
            [a * b for a, b in zip(left, right)],
        )
    ]
    stride = width + 1
    c1 = (0.01 * 255) ** 2
    c2 = (0.03 * 255) ** 2
    window_size = (WINDOW_RADIUS * 2 + 1) ** 2
    total = 0.0
    count = 0

    for center_y in range(WINDOW_RADIUS, height - WINDOW_RADIUS):
        y0 = center_y - WINDOW_RADIUS
        y1 = center_y + WINDOW_RADIUS + 1
        for center_x in range(WINDOW_RADIUS, width - WINDOW_RADIUS):
            x0 = center_x - WINDOW_RADIUS
            x1 = center_x + WINDOW_RADIUS + 1
            sums = [
                rectangle_sum(integral, stride, x0, y0, x1, y1)
                for integral in integrals
            ]
            sum_left, sum_right, sum_left_sq, sum_right_sq, sum_product = sums
            mean_left = sum_left / window_size
            mean_right = sum_right / window_size
            variance_left = max(0.0, sum_left_sq / window_size - mean_left**2)
            variance_right = max(0.0, sum_right_sq / window_size - mean_right**2)
            covariance = sum_product / window_size - mean_left * mean_right
            total += (
                (2 * mean_left * mean_right + c1) * (2 * covariance + c2)
                / (
                    (mean_left**2 + mean_right**2 + c1)
                    * (variance_left + variance_right + c2)
                )
            )
            count += 1

    return total / count


def encode_candidate(original_bytes):
    with Image.open(BytesIO(original_bytes)) as opened:
        mode = "RGBA" if "A" in opened.getbands() else "RGB"
        original = opened.convert(mode)
    output = BytesIO()
    original.save(
        output,
        "WEBP",
        quality=QUALITY,
        alpha_quality=100,
        exact=True,
        method=6,
    )
    with Image.open(BytesIO(output.getvalue())) as encoded:
        candidate = encoded.convert(mode)
    channel_scores = [
        channel_ssim(left, right)
        for left, right in zip(original.split(), candidate.split())
    ]
    return output.getvalue(), original.size, sum(channel_scores) / len(channel_scores)


rows = []
for name in LAYER_NAMES:
    for suffix in SUFFIXES:
        path = ROOT / "assets" / "img" / "layers" / f"{name}{suffix}.webp"
        original_bytes = path.read_bytes()
        candidate, dimensions, score = encode_candidate(original_bytes)
        if score >= MIN_SSIM and len(candidate) < len(original_bytes):
            temporary = path.with_suffix(path.suffix + ".tmp")
            try:
                temporary.write_bytes(candidate)
                temporary.replace(path)
                status = "re-encoded"
                output_size = len(candidate)
            finally:
                if temporary.exists():
                    temporary.unlink()
        elif score < MIN_SSIM:
            status = "kept: SSIM below 0.99"
            output_size = len(original_bytes)
        else:
            status = "kept: no size reduction"
            output_size = len(original_bytes)
        rows.append((path.relative_to(ROOT).as_posix(), dimensions, len(original_bytes), output_size, score, status))

for relative_path, dimensions, before, after, score, status in rows:
    print(
        f"{relative_path}\t{dimensions[0]}x{dimensions[1]}\t"
        f"{before}->{after} bytes\tSSIM={score:.5f}\t{status}"
    )
print(
    f"Files={len(rows)}; bytes before={sum(row[2] for row in rows)}; "
    f"bytes after={sum(row[3] for row in rows)}; "
    f"re-encoded={sum(row[5] == 're-encoded' for row in rows)}."
)
