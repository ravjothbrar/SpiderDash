#!/usr/bin/env python3
"""Generate crisp supersampled SpiderDash PWA PNG icons (any, maskable, apple-touch)."""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "icons"
SS = 4  # 4x supersampling for razor-sharp comic ink anti-aliasing


def _draw_radial_bg(size: int, rounded_corners: bool) -> Image.Image:
    """Create a vibrant crimson comic radial gradient background."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cx = cy = size / 2.0
    max_r = math.hypot(cx, cy)

    # Smooth radial gradient via concentric ellipses on full RGB canvas
    bg = Image.new("RGBA", (size, size), (128, 12, 24, 255))
    draw = ImageDraw.Draw(bg)
    steps = 48
    outer = (128, 12, 24)
    inner = (232, 34, 48)
    for i in range(steps, -1, -1):
        t = i / steps
        r = max_r * t
        c = tuple(int(inner[k] + (outer[k] - inner[k]) * (t ** 1.25)) for k in range(3)) + (255,)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=c)

    # Subtle comic sunburst rays alternating slightly lighter crimson
    rays = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rays)
    ray_count = 12
    for k in range(ray_count):
        a0 = (2.0 * math.pi * k) / ray_count - 0.14
        a1 = a0 + (math.pi / ray_count) * 0.72
        p1 = (cx + math.cos(a0) * max_r * 1.15, cy + math.sin(a0) * max_r * 1.15)
        p2 = (cx + math.cos(a1) * max_r * 1.15, cy + math.sin(a1) * max_r * 1.15)
        rdraw.polygon([(cx, cy), p1, p2], fill=(255, 220, 60, 22))
    bg = Image.alpha_composite(bg, rays)

    if rounded_corners:
        mask = Image.new("L", (size, size), 0)
        mdraw = ImageDraw.Draw(mask)
        radius = int(size * 0.21)
        mdraw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
        img.paste(bg, (0, 0), mask)
        return img
    return bg


def _draw_web(draw: ImageDraw.ImageDraw, cx: float, cy: float, radius: float, line_w: int) -> None:
    """Draw crisp white spider-web spokes and scalloped concentric rings."""
    spokes = 10
    web_white = (255, 255, 255, 215)
    for k in range(spokes):
        angle = (2.0 * math.pi * k) / spokes - math.pi / 2.0
        ex = cx + math.cos(angle) * radius * 1.48
        ey = cy + math.sin(angle) * radius * 1.48
        draw.line([(cx, cy), (ex, ey)], fill=web_white, width=max(1, int(line_w * 0.9)))

    for frac in (0.34, 0.56, 0.78, 1.02, 1.28):
        rr = radius * frac
        for k in range(spokes):
            a0 = (2.0 * math.pi * k) / spokes - math.pi / 2.0
            a1 = (2.0 * math.pi * (k + 1)) / spokes - math.pi / 2.0
            am = 0.5 * (a0 + a1)
            p0 = (cx + math.cos(a0) * rr, cy + math.sin(a0) * rr)
            p1 = (cx + math.cos(a1) * rr, cy + math.sin(a1) * rr)
            pc = (cx + math.cos(am) * rr * 0.88, cy + math.sin(am) * rr * 0.88)
            pts = []
            for s in range(9):
                t = s / 8.0
                mt = 1.0 - t
                x = mt * mt * p0[0] + 2 * mt * t * pc[0] + t * t * p1[0]
                y = mt * mt * p0[1] + 2 * mt * t * pc[1] + t * t * p1[1]
                pts.append((x, y))
            draw.line(pts, fill=web_white, width=max(1, int(line_w * 0.75)), joint="curve")


def _draw_spider_emblem(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    """Draw a bold comic badge with black ink outline and stylized SpiderDash emblem."""
    ink = (15, 17, 26, 255)
    yellow = (255, 217, 38, 255)
    crimson = (217, 30, 42, 255)

    # Hard comic drop shadow
    sh = r * 0.08
    draw.ellipse((cx - r + sh, cy - r + sh, cx + r + sh, cy + r + sh), fill=ink)
    # Outer black ink border + bright yellow comic ring
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=ink)
    ri = r * 0.90
    draw.ellipse((cx - ri, cy - ri, cx + ri, cy + ri), fill=yellow)
    # Inner ink border + deep red core circle
    rk = r * 0.80
    draw.ellipse((cx - rk, cy - rk, cx + rk, cy + rk), fill=ink)
    rc = r * 0.72
    draw.ellipse((cx - rc, cy - rc, cx + rc, cy + rc), fill=crimson)

    # Stylized dynamic spider silhouette inside the emblem
    sw = max(2, int(r * 0.095))
    # Legs (4 per side, sharp Spider-Verse angles)
    leg_specs = [
        # Upper pair curving high
        [(0.12, -0.10), (0.34, -0.26), (0.48, -0.56)],
        [(0.16, -0.02), (0.45, -0.14), (0.58, -0.34)],
        # Lower pair sweeping long
        [(0.16, 0.08), (0.46, 0.16), (0.56, 0.44)],
        [(0.11, 0.18), (0.31, 0.36), (0.37, 0.62)],
    ]
    for side in (-1.0, 1.0):
        for pts in leg_specs:
            world_pts = [(cx + side * px * r, cy + py * r) for px, py in pts]
            draw.line(world_pts, fill=ink, width=sw, joint="curve")
            for wp in world_pts[1:]:
                cap = sw * 0.48
                draw.ellipse((wp[0] - cap, wp[1] - cap, wp[0] + cap, wp[1] + cap), fill=ink)

    # Abdomen (diamond-oval) + cephalothorax (head)
    abd = [
        (cx, cy - 0.06 * r),
        (cx + 0.16 * r, cy + 0.15 * r),
        (cx, cy + 0.44 * r),
        (cx - 0.16 * r, cy + 0.15 * r),
    ]
    draw.polygon(abd, fill=ink)
    head_rx, head_ry = 0.13 * r, 0.15 * r
    head_cy = cy - 0.15 * r
    draw.ellipse((cx - head_rx, head_cy - head_ry, cx + head_rx, head_cy + head_ry), fill=ink)

    # Crisp expressive Spider-Man white eyes on the head
    eye_white = (255, 255, 255, 255)
    for side in (-1.0, 1.0):
        eye = [
            (cx + side * 0.022 * r, head_cy + 0.015 * r),
            (cx + side * 0.095 * r, head_cy - 0.055 * r),
            (cx + side * 0.088 * r, head_cy + 0.035 * r),
        ]
        draw.polygon(eye, fill=eye_white)


def render_icon(out_name: str, target_px: int, emblem_scale: float, rounded: bool) -> None:
    hi = target_px * SS
    canvas = _draw_radial_bg(hi, rounded_corners=rounded)
    draw = ImageDraw.Draw(canvas)
    cx = cy = hi / 2.0
    _draw_web(draw, cx, cy, radius=hi * 0.46, line_w=max(2, int(hi * 0.014)))

    if rounded:
        # Subtle crisp inner ink frame matching comic cards
        border_w = max(2, int(hi * 0.028))
        draw.rounded_rectangle(
            (border_w // 2, border_w // 2, hi - 1 - border_w // 2, hi - 1 - border_w // 2),
            radius=int(hi * 0.21),
            outline=(15, 17, 26, 255),
            width=border_w,
        )

    _draw_spider_emblem(draw, cx, cy, r=hi * emblem_scale)

    if not rounded:
        canvas = canvas.convert("RGB")  # guarantee solid opaque background (iOS/maskable)

    final = canvas.resize((target_px, target_px), Image.Resampling.LANCZOS)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / out_name
    final.save(out_path, format="PNG", optimize=True)
    print(f"wrote {out_path.relative_to(OUT_DIR.parent.parent)} ({target_px}x{target_px}, {out_path.stat().st_size} bytes)")


def main() -> None:
    render_icon("icon-192.png", 192, emblem_scale=0.355, rounded=True)
    render_icon("icon-512.png", 512, emblem_scale=0.355, rounded=True)
    # Maskable safe zone: inner 72–76% diameter (radius <= 0.34) so adaptive crops never clip
    render_icon("icon-maskable-192.png", 192, emblem_scale=0.315, rounded=False)
    render_icon("icon-maskable-512.png", 512, emblem_scale=0.315, rounded=False)
    # iOS Apple Touch Icon: full-bleed opaque square (iOS applies its own squircle mask)
    render_icon("apple-touch-icon.png", 180, emblem_scale=0.34, rounded=False)


if __name__ == "__main__":
    main()
