#!/usr/bin/env python3
"""Generate friendly, cheerful SpiderDash PWA PNG icons and matching favicon.svg
featuring a bright comic-book Miles Morales mask."""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "icons"
FAVICON_SVG_PATH = ROOT_DIR / "public" / "favicon.svg"
SS = 4  # 4x supersampling for crisp comic ink anti-aliasing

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


def _sample_quad(p0: Pt, p1: Pt, p2: Pt, steps: int = 24) -> list[Pt]:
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


def _svg_poly_path(pts: list[Pt], cx: float, cy: float, r: float, side: float = 1.0, closed: bool = True) -> str:
    px = _to_px(pts, cx, cy, r, side=side)
    parts = [f"M{px[0][0]:.2f} {px[0][1]:.2f}"]
    for x, y in px[1:]:
        parts.append(f"L{x:.2f} {y:.2f}")
    if closed:
        parts.append("Z")
    return "".join(parts)


# Shared friendly geometry (normalized to radius 1.0, origin at mask center)
def _mask_outline_pts(scale_x: float = 1.0, scale_y: float = 1.0) -> list[Pt]:
    """Youthful, rounder, approachable Miles Morales mask contour."""
    right = _sample_cubic_chain(
        [
            # Soft rounded crown
            ((0.0, -0.94), (0.42, -0.94), (0.78, -0.68), (0.82, -0.25)),
            # Friendly slightly fuller cheeks
            ((0.82, -0.25), (0.85, 0.14), (0.76, 0.48), (0.55, 0.72)),
            # Soft rounded chin (not pinched or sharp)
            ((0.55, 0.72), (0.37, 0.92), (0.18, 0.98), (0.0, 0.98)),
        ],
        steps=28,
    )
    left = [(-x, y) for x, y in reversed(right[1:-1])]
    return [(x * scale_x, y * scale_y) for x, y in (right + left)]


def _web_geometry() -> tuple[list[list[Pt]], list[list[Pt]]]:
    """Clean, uncluttered radial spokes (10) and gentle scalloped rings (3)."""
    origin: Pt = (0.0, 0.06)
    up_center = _sample_quad(origin, (0.0, -0.46), (0.0, -1.04))
    down_center = _sample_quad(origin, (0.0, 0.56), (0.0, 1.08))
    right_specs: list[tuple[Pt, Pt]] = [
        ((0.20, -0.40), (0.44, -0.98)),
        ((0.40, -0.20), (0.90, -0.52)),
        ((0.48, 0.12), (0.96, 0.22)),
        ((0.30, 0.48), (0.58, 0.94)),
    ]

    spokes: list[list[Pt]] = [up_center]
    for ctrl, end in right_specs:
        spokes.append(_sample_quad(origin, ctrl, end))
    spokes.append(down_center)
    for ctrl, end in reversed(right_specs):
        spokes.append(_sample_quad(origin, (-ctrl[0], ctrl[1]), (-end[0], end[1])))

    rings: list[list[Pt]] = []
    count = len(spokes)
    for frac in (0.32, 0.59, 0.84):
        idx = int(round(frac * (len(up_center) - 1)))
        for k in range(count):
            p0 = spokes[k][idx]
            p1 = spokes[(k + 1) % count][idx]
            mx = 0.5 * (p0[0] + p1[0])
            my = 0.5 * (p0[1] + p1[1])
            # Gentle scalloped dip toward bridge
            pc = (mx * 0.88 + origin[0] * 0.12, my * 0.88 + origin[1] * 0.12)
            rings.append(_sample_quad(p0, pc, p1, steps=10))

    return spokes, rings


def _friendly_eye_shapes() -> tuple[list[Pt], list[Pt], list[Pt], list[Pt], Pt]:
    """Big, wide, open, softly rounded 'smiling under the mask' Spider-Verse lenses.
    Returns (ink_outer, red_rim, white_lens, lower_tint, catchlight_center) for the right eye."""
    # Upper arch bows generously UP and OUT (zero angry downward frown slant!),
    # lower rim lifts gently like happy smiling cheeks, and corners are softly rounded.
    ink_outer = _sample_cubic_chain(
        [
            ((0.068, 0.025), (0.140, -0.255), (0.455, -0.345), (0.655, -0.175)),
            ((0.655, -0.175), (0.715, -0.095), (0.690, 0.055), (0.585, 0.155)),
            ((0.585, 0.155), (0.425, 0.295), (0.150, 0.220), (0.068, 0.025)),
        ],
        steps=16,
    )
    red_rim = _sample_cubic_chain(
        [
            ((0.095, 0.025), (0.158, -0.225), (0.448, -0.310), (0.628, -0.155)),
            ((0.628, -0.155), (0.680, -0.085), (0.658, 0.048), (0.562, 0.136)),
            ((0.562, 0.136), (0.415, 0.262), (0.170, 0.194), (0.095, 0.025)),
        ],
        steps=16,
    )
    white_lens = _sample_cubic_chain(
        [
            ((0.165, 0.022), (0.212, -0.148), (0.432, -0.215), (0.562, -0.105)),
            ((0.562, -0.105), (0.598, -0.055), (0.582, 0.036), (0.512, 0.098)),
            ((0.512, 0.098), (0.398, 0.188), (0.222, 0.138), (0.165, 0.022)),
        ],
        steps=16,
    )
    lower_tint = _sample_cubic_chain(
        [
            ((0.172, 0.038), (0.265, 0.125), (0.465, 0.115), (0.568, -0.022)),
            ((0.568, -0.022), (0.558, 0.052), (0.512, 0.098), (0.445, 0.142)),
            ((0.445, 0.142), (0.320, 0.180), (0.205, 0.125), (0.172, 0.038)),
        ],
        steps=12,
    )
    catchlight_center: Pt = (0.335, -0.078)
    return ink_outer, red_rim, white_lens, lower_tint, catchlight_center


def _draw_backdrop(size: int, rounded_corners: bool) -> Image.Image:
    """Create a cheerful daytime comic sky-blue radial backdrop with soft sunburst rays."""
    cx = cy = size / 2.0
    max_r = math.hypot(cx, cy)

    bg = Image.new("RGBA", (size, size), (29, 78, 216, 255))
    draw = ImageDraw.Draw(bg)
    steps = 64
    inner = (103, 213, 255)   # bright friendly sky cyan
    mid = (45, 126, 247)      # vibrant hero blue
    outer = (29, 78, 216)     # clean royal blue
    for i in range(steps, -1, -1):
        t = i / steps
        rad = max_r * t
        if t < 0.48:
            u = t / 0.48
            c = tuple(int(inner[k] + (mid[k] - inner[k]) * (u ** 1.08)) for k in range(3)) + (255,)
        else:
            u = (t - 0.48) / 0.52
            c = tuple(int(mid[k] + (outer[k] - mid[k]) * (u ** 1.05)) for k in range(3)) + (255,)
        draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=c)

    # Soft cheerful comic sunburst rays
    rays = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rays)
    ray_count = 12
    for k in range(ray_count):
        a0 = (2.0 * math.pi * k) / ray_count - 0.09
        a1 = a0 + (math.pi / ray_count) * 0.72
        p1 = (cx + math.cos(a0) * max_r * 1.15, cy + math.sin(a0) * max_r * 1.15)
        p2 = (cx + math.cos(a1) * max_r * 1.15, cy + math.sin(a1) * max_r * 1.15)
        rdraw.polygon([(cx, cy), p1, p2], fill=(255, 255, 255, 34))
    bg = Image.alpha_composite(bg, rays)

    # Gentle soft Ben-Day halftone dots around the outer frame
    halftone = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(halftone)
    spacing = size / 14.0
    rows = int(size / spacing) + 2
    for row in range(rows):
        y = row * spacing
        x_offset = (spacing * 0.5) if (row % 2 == 1) else 0.0
        for col in range(-1, rows):
            x = col * spacing + x_offset
            dist_norm = math.hypot(x - cx, y - cy) / (size * 0.5)
            if dist_norm < 0.52:
                continue
            strength = min(1.0, (dist_norm - 0.52) / 0.52)
            dot_r = spacing * (0.08 + 0.13 * strength)
            alpha = int(18 + 38 * strength)
            hdraw.ellipse((x - dot_r, y - dot_r, x + dot_r, y + dot_r), fill=(186, 230, 255, alpha))
    bg = Image.alpha_composite(bg, halftone)

    if rounded_corners:
        mask = Image.new("L", (size, size), 0)
        mdraw = ImageDraw.Draw(mask)
        radius = int(size * 0.22)
        mdraw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(bg, (0, 0), mask)
        return out
    return bg


def _draw_miles_mask(canvas: Image.Image, cx: float, cy: float, r: float) -> None:
    """Composite a friendly, upbeat comic-book Miles Morales mask onto canvas."""
    size = canvas.width
    cherry = (242, 46, 62, 255)
    cherry_hi = (255, 110, 118, 255)
    ink = (19, 23, 38, 255)
    white = (255, 255, 255, 255)

    # 1. Soft playful blue-navy drop shadow behind sticker
    shadow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow_layer)
    sh = r * 0.065
    sdraw.polygon(
        _to_px(_mask_outline_pts(1.10, 1.095), cx + sh * 0.35, cy + sh, r),
        fill=(14, 42, 128, 125),
    )
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=max(2, int(r * 0.055))))
    canvas.alpha_composite(shadow_layer)

    # 2. Crisp white comic sticker die-cut border so the mask pops cheerfully everywhere
    sticker_draw = ImageDraw.Draw(canvas)
    sticker_pts = _to_px(_mask_outline_pts(1.095, 1.088), cx, cy, r)
    sticker_draw.polygon(sticker_pts, fill=white)

    # 3. Soft charcoal-navy mask base clipped cleanly inside mask contour
    mask_poly = _to_px(_mask_outline_pts(), cx, cy, r)
    clip_mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(clip_mask).polygon(mask_poly, fill=255)

    base_grad = Image.new("RGBA", (size, size), (23, 28, 43, 255))
    bdraw = ImageDraw.Draw(base_grad)
    g_cx, g_cy = cx - r * 0.16, cy - r * 0.34
    g_max = r * 1.55
    g_steps = 40
    top_col = (56, 66, 96)    # friendly charcoal-indigo crown
    bot_col = (23, 28, 43)    # deep soft navy-slate jaw (not pitch-black void)
    for i in range(g_steps, -1, -1):
        t = i / g_steps
        rad = g_max * t
        c = tuple(int(top_col[k] + (bot_col[k] - top_col[k]) * (t ** 1.12)) for k in range(3)) + (255,)
        bdraw.ellipse((g_cx - rad, g_cy - rad, g_cx + rad, g_cy + rad), fill=c)

    # Soft glossy forehead arc highlight for a lively cartoon finish
    sheen_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    shdraw = ImageDraw.Draw(sheen_layer)
    crown_hi = _sample_cubic_chain(
        [
            ((-0.52, -0.38), (-0.45, -0.72), (-0.16, -0.86), (0.08, -0.83)),
            ((0.08, -0.83), (-0.14, -0.73), (-0.30, -0.55), (-0.35, -0.32)),
        ],
        steps=18,
    )
    shdraw.polygon(_to_px(crown_hi, cx, cy, r), fill=(186, 224, 255, 62))
    sheen_layer = sheen_layer.filter(ImageFilter.GaussianBlur(radius=max(2, int(r * 0.03))))
    base_grad.alpha_composite(sheen_layer)

    # 4. Clean, bold, tidy bright cherry-red webbing (no scary neon bleed)
    spokes, rings = _web_geometry()
    web_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    wdraw = ImageDraw.Draw(web_layer)
    spoke_w = max(3, int(round(r * 0.062)))
    ring_w = max(2, int(round(r * 0.050)))
    hi_w = max(1, int(round(r * 0.018)))

    for spoke in spokes:
        wdraw.line(_to_px(spoke, cx, cy, r), fill=cherry, width=spoke_w, joint="curve")
    for arc in rings:
        wdraw.line(_to_px(arc, cx, cy, r), fill=cherry, width=ring_w, joint="curve")
    for spoke in spokes:
        wdraw.line(_to_px(spoke, cx, cy, r), fill=cherry_hi, width=hi_w, joint="curve")
    for arc in rings:
        wdraw.line(_to_px(arc, cx, cy, r), fill=cherry_hi, width=max(1, int(hi_w * 0.85)), joint="curve")

    base_grad.alpha_composite(web_layer)
    mask_art = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mask_art.paste(base_grad, (0, 0), clip_mask)
    canvas.alpha_composite(mask_art)

    # 5. Neat dark comic ink contour wrapping the mask cleanly
    ol_draw = ImageDraw.Draw(canvas)
    ol_draw.line(mask_poly + [mask_poly[0]], fill=ink, width=max(3, int(round(r * 0.048))), joint="curve")

    # 6. Big, open, friendly smiling Spider-Verse white lenses with red rims & soft blue crescent
    ink_outer, red_rim, white_lens, lower_tint, _ = _friendly_eye_shapes()
    edraw = ImageDraw.Draw(canvas)
    for side in (-1.0, 1.0):
        edraw.polygon(_to_px(ink_outer, cx, cy, r, side=side), fill=ink)
        edraw.polygon(_to_px(red_rim, cx, cy, r, side=side), fill=cherry)
        edraw.polygon(_to_px(white_lens, cx, cy, r, side=side), fill=white)
        edraw.polygon(_to_px(lower_tint, cx, cy, r, side=side), fill=(224, 242, 254, 210))


def render_icon(out_name: str, target_px: int, mask_scale: float, rounded: bool) -> None:
    hi = target_px * SS
    canvas = _draw_backdrop(hi, rounded_corners=rounded)
    cx = cy = hi / 2.0

    _draw_miles_mask(canvas, cx, cy + hi * 0.01, r=hi * mask_scale)

    if rounded:
        border_w = max(2, int(round(hi * 0.032)))
        rad = int(hi * 0.22)
        draw = ImageDraw.Draw(canvas)
        # Draw outer cherry-red border and crisp white inner trim flush with rounded silhouette
        draw.rounded_rectangle(
            (0, 0, hi - 1, hi - 1),
            radius=rad,
            outline=(242, 46, 62, 255),
            width=border_w,
        )
        inner_w = max(1, int(round(hi * 0.018)))
        inset = border_w
        draw.rounded_rectangle(
            (inset, inset, hi - 1 - inset, hi - 1 - inset),
            radius=max(1, rad - border_w),
            outline=(255, 255, 255, 245),
            width=inner_w,
        )
        # Re-clip outer corners cleanly so zero background pixels peek outside the red frame
        clip_alpha = Image.new("L", (hi, hi), 0)
        ImageDraw.Draw(clip_alpha).rounded_rectangle((0, 0, hi - 1, hi - 1), radius=rad, fill=255)
        clipped = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
        clipped.paste(canvas, (0, 0), clip_alpha)
        canvas = clipped

    if not rounded:
        canvas = canvas.convert("RGB")  # solid opaque background for iOS / maskable icons

    final = canvas.resize((target_px, target_px), Image.Resampling.LANCZOS)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / out_name
    final.save(out_path, format="PNG", optimize=True)
    print(f"wrote {out_path.relative_to(ROOT_DIR)} ({target_px}x{target_px}, {out_path.stat().st_size} bytes)")


def _svg_poly_path_compact(pts: list[Pt], cx: float, cy: float, r: float, side: float = 1.0, closed: bool = True, stride: int = 1) -> str:
    sampled = pts[::stride]
    if closed is False and sampled[-1] != pts[-1]:
        sampled = sampled + [pts[-1]]
    px = _to_px(sampled, cx, cy, r, side=side)
    parts = [f"M{px[0][0]:.1f} {px[0][1]:.1f}"]
    for x, y in px[1:]:
        parts.append(f"L{x:.1f} {y:.1f}")
    if closed:
        parts.append("Z")
    return "".join(parts)


def write_favicon_svg() -> None:
    """Emit a crisp, lightweight 64x64 SVG favicon matching the PNG icons."""
    cx = 32.0
    cy = 32.6
    r = 22.8  # Bold, readable even at 16x16 browser tab size!

    mask_path = _svg_poly_path_compact(_mask_outline_pts(), cx, cy, r, stride=3)
    sticker_path = _svg_poly_path_compact(_mask_outline_pts(1.105, 1.095), cx, cy, r, stride=3)
    shadow_path = _svg_poly_path_compact(_mask_outline_pts(1.105, 1.095), cx + 0.5, cy + 1.4, r, stride=4)

    spokes, rings = _web_geometry()
    web_parts: list[str] = []
    for spoke in spokes:
        web_parts.append(_svg_poly_path_compact(spoke, cx, cy, r, closed=False, stride=4))
    for arc in rings:
        web_parts.append(_svg_poly_path_compact(arc, cx, cy, r, closed=False, stride=2))
    web_d = " ".join(web_parts)

    ink_outer, red_rim, white_lens, lower_tint, _ = _friendly_eye_shapes()
    eye_svg_parts: list[str] = []
    for side in (-1.0, 1.0):
        eye_svg_parts.append(
            f'<path d="{_svg_poly_path_compact(ink_outer, cx, cy, r, side=side, stride=2)}" fill="#131726"/>'
            f'<path d="{_svg_poly_path_compact(red_rim, cx, cy, r, side=side, stride=2)}" fill="#f22e3e"/>'
            f'<path d="{_svg_poly_path_compact(white_lens, cx, cy, r, side=side, stride=2)}" fill="#ffffff"/>'
            f'<path d="{_svg_poly_path_compact(lower_tint, cx, cy, r, side=side, stride=2)}" fill="#e0f2fe" opacity="0.82"/>'
        )

    ray_parts: list[str] = []
    for k in range(12):
        a0 = (2.0 * math.pi * k) / 12 - 0.09
        a1 = a0 + (math.pi / 12) * 0.72
        x1, y1 = 32.0 + math.cos(a0) * 52.0, 32.0 + math.sin(a0) * 52.0
        x2, y2 = 32.0 + math.cos(a1) * 52.0, 32.0 + math.sin(a1) * 52.0
        ray_parts.append(f'<polygon points="32,32 {x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f}"/>')

    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">\n'
        '  <defs>\n'
        '    <radialGradient id="sky" cx="50%" cy="44%" r="64%">\n'
        '      <stop offset="0%" stop-color="#67d5ff"/>\n'
        '      <stop offset="52%" stop-color="#2d7ef7"/>\n'
        '      <stop offset="100%" stop-color="#1d4ed8"/>\n'
        '    </radialGradient>\n'
        '    <radialGradient id="mask" cx="38%" cy="28%" r="76%">\n'
        '      <stop offset="0%" stop-color="#3c4666"/>\n'
        '      <stop offset="65%" stop-color="#20263a"/>\n'
        '      <stop offset="100%" stop-color="#171c2b"/>\n'
        '    </radialGradient>\n'
        '    <clipPath id="frame"><rect width="64" height="64" rx="14"/></clipPath>\n'
        f'    <clipPath id="mclip"><path d="{mask_path}"/></clipPath>\n'
        '  </defs>\n'
        '  <g clip-path="url(#frame)">\n'
        '    <rect width="64" height="64" fill="url(#sky)"/>\n'
        f'    <g fill="#ffffff" opacity="0.14">{"".join(ray_parts)}</g>\n'
        f'    <path d="{shadow_path}" fill="#0e2a80" opacity="0.38"/>\n'
        f'    <path d="{sticker_path}" fill="#ffffff"/>\n'
        f'    <path d="{mask_path}" fill="url(#mask)"/>\n'
        '    <g clip-path="url(#mclip)">\n'
        f'      <path d="{web_d}" fill="none" stroke="#f22e3e" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>\n'
        '      <ellipse cx="23" cy="18" rx="7.5" ry="3.2" transform="rotate(-24 23 18)" fill="#bae6fd" opacity="0.24"/>\n'
        '    </g>\n'
        f'    <path d="{mask_path}" fill="none" stroke="#131726" stroke-width="1.35" stroke-linejoin="round"/>\n'
        f'    {"".join(eye_svg_parts)}\n'
        '    <rect x="2.1" y="2.1" width="59.8" height="59.8" rx="12" fill="none" stroke="#ffffff" stroke-width="1.3" opacity="0.95"/>\n'
        '    <rect x="1.05" y="1.05" width="61.9" height="61.9" rx="13" fill="none" stroke="#f22e3e" stroke-width="2.1"/>\n'
        '  </g>\n'
        '</svg>\n'
    )

    FAVICON_SVG_PATH.parent.mkdir(parents=True, exist_ok=True)
    FAVICON_SVG_PATH.write_text(svg, encoding="utf-8")
    print(f"wrote {FAVICON_SVG_PATH.relative_to(ROOT_DIR)} ({len(svg)} bytes)")


def main() -> None:
    write_favicon_svg()
    render_icon("icon-192.png", 192, mask_scale=0.365, rounded=True)
    render_icon("icon-512.png", 512, mask_scale=0.365, rounded=True)
    # Maskable safe zone: mask + sticker stays cleanly inside inner 72-80% circle
    render_icon("icon-maskable-192.png", 192, mask_scale=0.312, rounded=False)
    render_icon("icon-maskable-512.png", 512, mask_scale=0.312, rounded=False)
    # iOS Apple Touch Icon: full-bleed opaque square (iOS applies its own squircle mask)
    render_icon("apple-touch-icon.png", 180, mask_scale=0.355, rounded=False)


if __name__ == "__main__":
    main()
