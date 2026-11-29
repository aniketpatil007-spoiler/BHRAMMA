import os
from PIL import Image, ImageDraw, ImageFont

def create_bhrama_icon(size):
    # Create RGBA canvas
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    pad = max(1, int(size * 0.06))
    r = size // 2
    
    # Outer circle with deep dark background
    draw.ellipse([pad, pad, size - pad, size - pad], fill=(15, 23, 42, 255), outline=(56, 189, 248, 220), width=max(1, int(size * 0.06)))

    # Inner glowing gradient simulation
    inner_pad = max(2, int(size * 0.14))
    draw.ellipse([inner_pad, inner_pad, size - inner_pad, size - inner_pad], fill=(30, 41, 59, 255))
    
    # Accent ring
    ring_pad = max(3, int(size * 0.22))
    draw.ellipse([ring_pad, ring_pad, size - ring_pad, size - ring_pad], outline=(99, 102, 241, 180), width=max(1, int(size * 0.04)))

    # Glowing center core
    core_pad = max(4, int(size * 0.32))
    draw.ellipse([core_pad, core_pad, size - core_pad, size - core_pad], fill=(14, 165, 233, 230))

    # Center dot
    dot_pad = max(5, int(size * 0.40))
    draw.ellipse([dot_pad, dot_pad, size - dot_pad, size - dot_pad], fill=(240, 253, 250, 255))

    return img

os.makedirs("chrome_extension/icons", exist_ok=True)
for s in [16, 32, 48, 128]:
    icon = create_bhrama_icon(s)
    path = f"chrome_extension/icons/icon{s}.png"
    icon.save(path, "PNG")
    print(f"Generated {path} ({s}x{s})")
