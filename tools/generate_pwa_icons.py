#!/usr/bin/env python3
"""Generate crisp supersampled SpiderDash PWA PNG icons featuring a stylized Miles Morales mask."""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "icons"
SS = 4  # 4x supersampling for razor-sharp comic ink anti-aliasing

Pt = tuple[float, float]


def _quad_pt(p0: Pt, p1: Pt, p2: Pt, t: float) -> Pt:
    mt = 1.0 - t
    return (
        mt * mt * p0[0] + 2.0 * mt * t * p1[0] + t * t * p2[0],
        mt * mt * p0[1] + 2.0 * mt * t * p1[1] + t * t * p2[1],
    )


def _cubic_pt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: float) -> Pt:
    mt = 1.0 - t
    mt2 = mt * mt
    t2 = t * t
    return (
        mt2 * mt * p0[0] + 3.0 * mt2 * t * p1[0] + 3.0 * mt * t2 * p2[0] + t2 * t * p3[0],
        mt2 * mt * p0[1] + 3.0 * mt2 * t * p1[1] + 3.0 * mt * t2 * p2[1] + t2 * t * p3[1],
    )


def _sample_quad(p0: Pt, p1: Pt, p2: Pt, steps: int = 28) -> list[Pt]:
    return [_quad_pt(p0, p1, p2, i / steps) for i in range(steps + 1)]


def _sample_cubic_chain(segments: list[tuple[Pt, Pt, Pt, Pt]], steps: int = 28) -> list[Pt]:
    pts: list[Pt] = []
    for idx, (p0, p1, p2, p3) in enumerate(segments):
        start = 0 if idx == 0 else 1
        for i in range(start, steps + 1):
            pts.append(_cubic_pt(p0, p1, p2, p3, i / steps))
    return pts


def _to_px(pts: list[Pt], cx: float, cy: float, r: float, side: float = 1.0) -> list[Pt]:
    return [(cx + side * x * r, cy + y * r) for x, y in pts]


def _draw_backdrop(size: int, rounded_corners: bool) -> Image.Image:
    """Create a dramatic obsidian-to-crimson comic radial backdrop with rays and halftone."""
    cx = cy = size / 2.0
    max_r = math.hypot(cx, cy)

    # Rich dark obsidian outer fading to vibrant deep crimson glow behind the mask
    bg = Image.new("RGBA", (size, size), (10, 10, 18, 255))
    draw = ImageDraw.Draw(bg)
    steps = 64
    outer = (10, 10, 18)
    mid = (118, 12, 26)
    inner = (214, 24, 44)
    for i in range(steps, -1, -1):
        t = i / steps
        rad = max_r * t
        if t < 0.52:
            u = t / 0.52
            c = tuple(int(inner[k] + (mid[k] - inner[k]) * (u ** 1.15)) for k in range(3)) + (255,)
        else:
            u = (t - 0.52) / 0.48
            c = tuple(int(mid[k] + (outer[k] - mid[k]) * (u ** 1.05)) for k in range(3)) + (255,)
        draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=c)

    # Subtle Spider-Verse comic sunburst rays radiating behind mask
    rays = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rays)
    ray_count = 16
    for k in range(ray_count):
        a0 = (2.0 * math.pi * k) / ray_count - 0.08
        a1 = a0 + (math.pi / ray_count) * 0.62
        p1 = (cx + math.cos(a0) * max_r * 1.15, cy + math.sin(a0) * max_r * 1.15)
        p2 = (cx + math.cos(a1) * max_r * 1.15, cy + math.sin(a1) * max_r * 1.15)
        rdraw.polygon([(cx, cy), p1, p2], fill=(255, 58, 76, 28))
    bg = Image.alpha_composite(bg, rays)

    # Subtle Ben-Day halftone dots around the outer vignette
    halftone = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(halftone)
    spacing = size / 18.0
    rows = int(size / spacing) + 2
    for row in range(rows):
        y = row * spacing
        x_offset = (spacing * 0.5) if (row % 2 == 1) else 0.0
        for col in range(-1, rows):
            x = col * spacing + x_offset
            dist_norm = math.hypot(x - cx, y - cy) / (size * 0.5)
            if dist_norm < 0.42:
                continue
            strength = min(1.0, (dist_norm - 0.42) / 0.55)
            dot_r = spacing * (0.09 + 0.14 * strength)
            alpha = int(20 + 48 * strength)
            hdraw.ellipse((x - dot_r, y - dot_r, x + dot_r, y + dot_r), fill=(255, 36, 54, alpha))
    bg = Image.alpha_composite(bg, halftone)

    if rounded_corners:
        mask = Image.new("L", (size, size), 0)
        mdraw = ImageDraw.Draw(mask)
        radius = int(size * 0.21)
        mdraw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(bg, (0, 0), mask)
        return out
    return bg


def _mask_outline_pts(scale_x: float = 1.0, scale_y: float = 1.0) -> list[Pt]:
    """Return closed normalized polygon points for Miles Morales' sleek mask contour."""
    right = _sample_cubic_chain(
        [
            ((0.0, -0.97), (0.35, -0.97), (0.71, -0.74), (0.76, -0.34)),
            ((0.76, -0.34), (0.785, 0.00), (0.725, 0.34), (0.555, 0.62)),
            ((0.555, 0.62), (0.40, 0.87), (0.19, 1.00), (0.0, 1.00)),
        ],
        steps=32,
    )
    left = [(-x, y) for x, y in reversed(right[1:-1])]
    return [(x * scale_x, y * scale_y) for x, y in (right + left)]


def _draw_miles_mask(canvas: Image.Image, cx: float, cy: float, r: float) -> None:
    """Composite a supersampled stylized Miles Morales Spider-Man mask onto canvas."""
    size = canvas.width
    crimson = (230, 30, 46, 255)
    crimson_hot = (255, 58, 72, 255)
    crimson_deep = (120, 10, 22, 255)
    obsidian_dark = (8, 9, 14, 255)
    ink = (5, 5, 9, 255)

    # 1. Soft crimson rim glow + crisp comic offset drop shadow behind silhouette
    glow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow_layer)
    outer_pts = _to_px(_mask_outline_pts(1.045, 1.035), cx, cy, r)
    gdraw.polygon(outer_pts, fill=(255, 32, 52, 130))
    glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(radius=max(2, int(r * 0.09))))
    canvas.alpha_composite(glow_layer)

    shadow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow_layer)
    sh = r * 0.055
    sdraw.polygon(_to_px(_mask_outline_pts(1.02, 1.02), cx + sh, cy + sh * 1.1, r), fill=(6, 6, 12, 215))
    canvas.alpha_composite(shadow_layer)

    # 2. Clipped matte obsidian mask base
    mask_poly = _to_px(_mask_outline_pts(), cx, cy, r)
    clip_mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(clip_mask).polygon(mask_poly, fill=255)

    mask_art = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # Smooth radial matte obsidian shading (subtle charcoal-indigo crown, deep black jaw)
    base_grad = Image.new("RGBA", (size, size), obsidian_dark)
    bdraw = ImageDraw.Draw(base_grad)
    g_cx, g_cy = cx - r * 0.14, cy - r * 0.28
    g_max = r * 1.45
    g_steps = 40
    top_col = (44, 48, 66)
    bot_col = (10, 11, 17)
    for i in range(g_steps, -1, -1):
        t = i / g_steps
        rad = g_max * t
        c = tuple(int(top_col[k] + (bot_col[k] - top_col[k]) * (t ** 1.15)) for k in range(3)) + (255,)
        bdraw.ellipse((g_cx - rad, g_cy - rad, g_cx + rad, g_cy + rad), fill=c)

    # Subtle cool Spider-Verse rim highlight on upper-left crown & warm crimson bounce on right jaw
    rim_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rmdraw = ImageDraw.Draw(rim_layer)
    rmdraw.polygon(mask_poly, outline=(120, 150, 220, 95), width=max(3, int(r * 0.085)))
    bounce_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bndraw = ImageDraw.Draw(bounce_layer)
    bndraw.polygon(
        _to_px(_mask_outline_pts(), cx - r * 0.015, cy - r * 0.01, r),
        outline=(255, 38, 56, 145),
        width=max(3, int(r * 0.065)),
    )
    rim_layer = rim_layer.filter(ImageFilter.GaussianBlur(radius=max(1, int(r * 0.035))))
    bounce_layer = bounce_layer.filter(ImageFilter.GaussianBlur(radius=max(1, int(r * 0.03))))
    base_grad.alpha_composite(rim_layer)
    base_grad.alpha_composite(bounce_layer)

    # Soft diagonal matte crown gloss underneath the web lines so webbing stays razor crisp
    sheen_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    shdraw = ImageDraw.Draw(sheen_layer)
    crown_hi = _sample_cubic_chain(
        [
            ((-0.46, -0.44), (-0.40, -0.76), (-0.16, -0.88), (0.04, -0.86)),
            ((0.04, -0.86), (-0.16, -0.76), (-0.28, -0.59), (-0.33, -0.36)),
        ],
        steps=18,
    )
    shdraw.polygon(_to_px(crown_hi, cx, cy, r), fill=(190, 210, 255, 38))
    sheen_layer = sheen_layer.filter(ImageFilter.GaussianBlur(radius=max(2, int(r * 0.04))))
    base_grad.alpha_composite(sheen_layer)

    # 3. Crisp vibrant crimson Spider-Verse web lines radiating from nose bridge
    web_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    wdraw = ImageDraw.Draw(web_layer)
    origin: Pt = (0.0, 0.05)

    # Spokes ordered clockwise around the nose bridge for clean scalloped webbing
    spokes_norm: list[list[Pt]] = []
    up_center = _sample_quad(origin, (0.0, -0.50), (0.0, -1.04))
    down_center = _sample_quad(origin, (0.0, 0.56), (0.0, 1.06))
    right_specs: list[tuple[Pt, Pt]] = [
        ((0.14, -0.45), (0.34, -1.02)),
        ((0.31, -0.34), (0.76, -0.78)),
        ((0.43, -0.17), (0.94, -0.30)),
        ((0.48, 0.04), (0.95, 0.14)),
        ((0.45, 0.30), (0.85, 0.56)),
        ((0.26, 0.46), (0.51, 0.90)),
    ]
    spokes_norm.append(up_center)
    for ctrl, end in right_specs:
        spokes_norm.append(_sample_quad(origin, ctrl, end))
    spokes_norm.append(down_center)
    for ctrl, end in reversed(right_specs):
        spokes_norm.append(_sample_quad(origin, (-ctrl[0], ctrl[1]), (-end[0], end[1])))

    spoke_w = max(2, int(r * 0.038))
    ring_w = max(2, int(r * 0.030))
    hi_w = max(1, int(r * 0.013))

    def _draw_web_pass(color: tuple[int, int, int, int], sw: int, rw: int) -> None:
        for spoke in spokes_norm:
            wdraw.line(_to_px(spoke, cx, cy, r), fill=color, width=sw, joint="curve")
        count = len(spokes_norm)
        for frac in (0.20, 0.38, 0.57, 0.78):
            idx = int(round(frac * (len(up_center) - 1)))
            for k in range(count):
                p0 = spokes_norm[k][idx]
                p1 = spokes_norm[(k + 1) % count][idx]
                mx = 0.5 * (p0[0] + p1[0])
                my = 0.5 * (p0[1] + p1[1])
                pc = (mx * 0.85 + origin[0] * 0.15, my * 0.85 + origin[1] * 0.15)
                arc = _sample_quad(p0, pc, p1, steps=14)
                wdraw.line(_to_px(arc, cx, cy, r), fill=color, width=rw, joint="curve")

    _draw_web_pass(crimson_deep, spoke_w + max(2, int(r * 0.018)), ring_w + max(2, int(r * 0.016)))
    _draw_web_pass(crimson, spoke_w, ring_w)
    _draw_web_pass(crimson_hot, hi_w, max(1, int(hi_w * 0.85)))

    base_grad.alpha_composite(web_layer)
    mask_art.paste(base_grad, (0, 0), clip_mask)
    canvas.alpha_composite(mask_art)

    # 4. Crisp outer mask ink + vibrant crimson perimeter outline
    ol_draw = ImageDraw.Draw(canvas)
    ol_draw.line(mask_poly + [mask_poly[0]], fill=crimson, width=max(2, int(r * 0.040)), joint="curve")
    ink_outer = _to_px(_mask_outline_pts(1.018, 1.012), cx, cy, r)
    ol_draw.line(ink_outer + [ink_outer[0]], fill=ink, width=max(2, int(r * 0.022)), joint="curve")

    # 5. Expressive Spider-Verse white eyes with sharp polygon ink + bold crimson outer lens frames
    ink_eye_r = _sample_cubic_chain(
        [
            ((0.068, 0.118), (0.292, 0.278), (0.556, 0.205), (0.680, -0.258)),
            ((0.680, -0.258), (0.470, -0.320), (0.205, -0.165), (0.068, 0.118)),
        ],
        steps=32,
    )
    outer_eye_r = _sample_cubic_chain(
        [
            ((0.088, 0.106), (0.296, 0.252), (0.542, 0.180), (0.654, -0.236)),
            ((0.654, -0.236), (0.460, -0.292), (0.214, -0.148), (0.088, 0.106)),
        ],
        steps=32,
    )
    inner_eye_r = _sample_cubic_chain(
        [
            ((0.158, 0.076), (0.318, 0.168), (0.502, 0.102), (0.576, -0.186)),
            ((0.576, -0.186), (0.422, -0.210), (0.244, -0.094), (0.158, 0.076)),
        ],
        steps=32,
    )
    lower_shade_r = _sample_cubic_chain(
        [
            ((0.182, 0.074), (0.325, 0.150), (0.484, 0.088), (0.554, -0.140)),
            ((0.554, -0.140), (0.440, 0.006), (0.312, 0.052), (0.182, 0.074)),
        ],
        steps=22,
    )
    spec_r = _sample_cubic_chain(
        [
            ((0.278, -0.092), (0.372, -0.140), (0.466, -0.158), (0.526, -0.160)),
            ((0.526, -0.160), (0.456, -0.122), (0.362, -0.094), (0.278, -0.092)),
        ],
        steps=16,
    )

    edraw = ImageDraw.Draw(canvas)
    for side in (-1.0, 1.0):
        ink_px = _to_px(ink_eye_r, cx, cy, r, side=side)
        outer_px = _to_px(outer_eye_r, cx, cy, r, side=side)
        inner_px = _to_px(inner_eye_r, cx, cy, r, side=side)
        shade_px = _to_px(lower_shade_r, cx, cy, r, side=side)
        spec_px = _to_px(spec_r, cx, cy, r, side=side)

        # Sharp polygon-based black ink frame + crimson Miles Morales rim (no beveled line tips!)
        edraw.polygon(ink_px, fill=ink)
        edraw.polygon(outer_px, fill=crimson)
        edraw.line(outer_px + [outer_px[0]], fill=crimson_hot, width=max(1, int(r * 0.011)), joint="curve")
        # Crisp bright white Spider-Verse lens
        edraw.polygon(inner_px, fill=(247, 251, 255, 255))
        edraw.polygon(shade_px, fill=(205, 226, 252, 185))
        edraw.polygon(spec_px, fill=(255, 255, 255, 255))
        # Subtle inner crimson bevel separating white lens from frame
        edraw.line(inner_px + [inner_px[0]], fill=(145, 14, 28, 195), width=max(1, int(r * 0.012)), joint="curve")


def render_icon(out_name: str, target_px: int, mask_scale: float, rounded: bool) -> None:
    hi = target_px * SS
    canvas = _draw_backdrop(hi, rounded_corners=rounded)
    cx = cy = hi / 2.0

    _draw_miles_mask(canvas, cx, cy, r=hi * mask_scale)

    if rounded:
        draw = ImageDraw.Draw(canvas)
        border_w = max(2, int(hi * 0.026))
        rad = int(hi * 0.21)
        draw.rounded_rectangle(
            (border_w // 2, border_w // 2, hi - 1 - border_w // 2, hi - 1 - border_w // 2),
            radius=rad,
            outline=(10, 10, 16, 255),
            width=border_w,
        )
        accent_w = max(1, int(hi * 0.009))
        inset = border_w + accent_w // 2
        draw.rounded_rectangle(
            (inset, inset, hi - 1 - inset, hi - 1 - inset),
            radius=max(1, rad - border_w // 2),
            outline=(230, 30, 46, 225),
            width=accent_w,
        )

    if not rounded:
        canvas = canvas.convert("RGB")  # solid opaque background for iOS / maskable icons

    final = canvas.resize((target_px, target_px), Image.Resampling.LANCZOS)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / out_name
    final.save(out_path, format="PNG", optimize=True)
    print(f"wrote {out_path.relative_to(OUT_DIR.parent.parent)} ({target_px}x{target_px}, {out_path.stat().st_size} bytes)")


def main() -> None:
    render_icon("icon-192.png", 192, mask_scale=0.382, rounded=True)
    render_icon("icon-512.png", 512, mask_scale=0.382, rounded=True)
    # Maskable safe zone: mask radius stays well inside inner 72–80% circle (<= 0.34 of width)
    render_icon("icon-maskable-192.png", 192, mask_scale=0.33, rounded=False)
    render_icon("icon-maskable-512.png", 512, mask_scale=0.33, rounded=False)
    # iOS Apple Touch Icon: full-bleed opaque square (iOS applies its own squircle mask)
    render_icon("apple-touch-icon.png", 180, mask_scale=0.37, rounded=False)


if __name__ == "__main__":
    main()
