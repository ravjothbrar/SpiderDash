#!/usr/bin/env python3
"""Build `public/models/classic_spiderman.glb` from `public/models/miles_morales.glb`.

Preserves Miles Morales's exact rigged geometry (17,776 tris, 23 canonical humanoid
bones, normals, tangents, skin weights, and all 19 upgraded animation clips) and
paints a crisp, 100% OPAQUE comic-shaded Classic Spider-Man PBR texture directly
onto Miles's UV atlas via 2x supersampled (2048 -> 1024 LANCZOS) barycentric
triangle rasterization at exact WebGL texel centers (`u * res - 0.5`).

Reference fidelity (Spider-Man Unlimited Classic Suit):
- Mask: Classic red (#dc242a) with radiating scalloped black web lines from the
  nose bridge, bright sharp teardrop white eyes, smooth anti-aliased thick comic
  black eye rims derived directly from Miles's exact eye-lens UV mask.
- Front torso: Classic red upper chest/shoulders/traps + abs V-panel tapering to
  a sharp front pelvis point, classic red waist belt, bold black classic spider
  emblem on the chest, vibrant royal blue (#2148cc) ribs/obliques/pelvis sides.
- Back torso: Classic red collar/traps/belt with royal blue back & iconic bold
  classic red fat-spider emblem outlined cleanly in black ink.
- Arms & gloves: Red outer shoulder/upper-arm stripes flowing into full red
  webbed forearms & gloved hands; royal blue inner biceps & underarms.
- Legs & boots: Royal blue thighs/knees/upper calves transitioning cleanly below
  the knees into classic red webbed boots (flat crimson soles).
- Seamless UV border dilation via Euclidean nearest-neighbor fill BEFORE
  downsampling so zero dark seams appear at any mipmap level.

Usage:
    .venv/bin/python tools/rigging/build_classic_spiderman.py
"""

from __future__ import annotations

import argparse
import io
import json
import struct
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_SRC = REPO_ROOT / "public" / "models" / "miles_morales.glb"
DEFAULT_OUT = REPO_ROOT / "public" / "models" / "classic_spiderman.glb"
MAX_OUTPUT_BYTES = int(4.5 * 1024 * 1024)

# Comic palette (sRGB 0..255) matching reference images
RED_BASE = np.array([222.0, 38.0, 44.0], dtype=np.float32)
RED_HI = np.array([248.0, 88.0, 74.0], dtype=np.float32)
RED_SH = np.array([152.0, 18.0, 26.0], dtype=np.float32)

BLUE_BASE = np.array([34.0, 74.0, 208.0], dtype=np.float32)
BLUE_HI = np.array([96.0, 144.0, 255.0], dtype=np.float32)
BLUE_SH = np.array([18.0, 38.0, 112.0], dtype=np.float32)

INK_BLACK = np.array([15.0, 17.0, 24.0], dtype=np.float32)
EYE_WHITE = np.array([248.0, 250.0, 255.0], dtype=np.float32)
EYE_SHADE = np.array([212.0, 224.0, 246.0], dtype=np.float32)
BACK_SPIDER_RED = np.array([238.0, 42.0, 44.0], dtype=np.float32)

DT = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


# ---------------------------------------------------------------------------
# GLB I/O helpers
# ---------------------------------------------------------------------------

def load_glb(path: Path) -> tuple[dict[str, Any], bytes]:
    raw = path.read_bytes()
    magic, version, _ = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Invalid GLB header in {path}")
    jlen, jtype = struct.unpack_from("<I4s", raw, 12)
    if jtype != b"JSON":
        raise ValueError(f"Expected JSON chunk in {path}")
    gltf = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
    boff = 20 + jlen
    blen, btype = struct.unpack_from("<I4s", raw, boff)
    if btype != b"BIN\0":
        raise ValueError(f"Expected BIN chunk in {path}")
    return gltf, raw[boff + 8 : boff + 8 + blen]


def write_glb(path: Path, gltf: dict[str, Any], bin_data: bytes) -> None:
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    jpad = (-len(json_bytes)) % 4
    if jpad:
        json_bytes += b" " * jpad
    bpad = (-len(bin_data)) % 4
    if bpad:
        bin_data += b"\0" * bpad
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_data)
    out = bytearray()
    out += struct.pack("<4sII", b"glTF", 2, total)
    out += struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    out += struct.pack("<I4s", len(bin_data), b"BIN\0") + bin_data
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(bytes(out))


def read_accessor(gltf: dict[str, Any], bin_data: bytes, idx: int) -> np.ndarray:
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    dtype = DT[acc["componentType"]]
    ncomp = NC[acc["type"]]
    count = acc["count"]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride", 0)
    item_sz = np.dtype(dtype).itemsize
    if stride in (0, item_sz * ncomp):
        return np.frombuffer(bin_data, dtype=dtype, count=count * ncomp, offset=off).reshape(count, ncomp).copy()
    arr = np.empty((count, ncomp), dtype=dtype)
    for i in range(count):
        arr[i] = np.frombuffer(bin_data, dtype=dtype, count=ncomp, offset=off + i * stride)
    return arr


def decode_image_by_tex_index(gltf: dict[str, Any], bin_data: bytes, tex_idx: int) -> Image.Image:
    tex = gltf["textures"][tex_idx]
    ext = tex.get("extensions", {})
    if "EXT_texture_webp" in ext and "source" in ext["EXT_texture_webp"]:
        img_idx = int(ext["EXT_texture_webp"]["source"])
    else:
        img_idx = int(tex["source"])
    img_info = gltf["images"][img_idx]
    bv = gltf["bufferViews"][img_info["bufferView"]]
    off = bv.get("byteOffset", 0)
    raw = bin_data[off : off + bv["byteLength"]]
    return Image.open(io.BytesIO(raw)).convert("RGB")


def compute_joint_world_positions(gltf: dict[str, Any]) -> dict[str, np.ndarray]:
    nodes = gltf["nodes"]
    parents: dict[int, int] = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parents[c] = i

    def local_mat(n: dict[str, Any]) -> np.ndarray:
        t = np.array(n.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
        q = np.array(n.get("rotation", [0.0, 0.0, 0.0, 1.0]), dtype=np.float64)
        s = np.array(n.get("scale", [1.0, 1.0, 1.0]), dtype=np.float64)
        x, y, z, w = q / max(float(np.linalg.norm(q)), 1e-12)
        m = np.eye(4, dtype=np.float64)
        m[:3, :3] = np.array([
            [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w)],
            [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w)],
            [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y)],
        ]) * s
        m[:3, 3] = t
        return m

    out: dict[str, np.ndarray] = {}
    for j_idx in gltf["skins"][0]["joints"]:
        m = local_mat(nodes[j_idx])
        cur = j_idx
        while cur in parents:
            cur = parents[cur]
            m = local_mat(nodes[cur]) @ m
        out[nodes[j_idx]["name"]] = m[:3, 3].astype(np.float32)
    return out


# ---------------------------------------------------------------------------
# Signed distance & geometry primitives (vectorized NumPy)
# ---------------------------------------------------------------------------

def smoothstep(edge0: float | np.ndarray, edge1: float | np.ndarray, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / np.maximum(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def polyline_sdf(px: np.ndarray, py: np.ndarray, pts: list[tuple[float, float]], widths: list[float]) -> np.ndarray:
    """Minimum distance minus radius along a tapered polyline (<= 0 inside)."""
    sdf = np.full_like(px, 1e9, dtype=np.float32)
    for i in range(len(pts) - 1):
        ax, ay = pts[i]
        bx, by = pts[i + 1]
        wa, wb = widths[i], widths[i + 1]
        pax, pay = px - ax, py - ay
        bax, bay = bx - ax, by - ay
        denom = max(bax * bax + bay * bay, 1e-12)
        h = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
        d = np.hypot(pax - bax * h, pay - bay * h)
        r = wa + (wb - wa) * h
        sdf = np.minimum(sdf, d - r)
    return sdf


def project_to_segment(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    ab = (b - a).astype(np.float32)
    denom = max(float(np.dot(ab, ab)), 1e-12)
    t = np.sum((p - a) * ab, axis=-1) / denom
    t_clamped = np.clip(t, 0.0, 1.0)
    closest = a + t_clamped[..., None] * ab
    off = p - closest
    dist = np.linalg.norm(off, axis=-1)
    return t, off, dist


def _normalize_v(v: np.ndarray) -> np.ndarray:
    return v / max(float(np.linalg.norm(v)), 1e-8)


def orthonormal_basis_along(seg_dir: np.ndarray, ref_fwd: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    t = _normalize_v(seg_dir)
    u = ref_fwd - np.dot(ref_fwd, t) * t
    if np.linalg.norm(u) < 1e-4:
        u = np.array([0.0, 0.0, 1.0], dtype=np.float32)
        u = u - np.dot(u, t) * t
    u = _normalize_v(u)
    v = _normalize_v(np.cross(t, u))
    return t, u, v


# ---------------------------------------------------------------------------
# Classic Spider emblems (SDFs in local meters around emblem center)
# ---------------------------------------------------------------------------

def front_chest_spider_sdf(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Sleek bold classic black Spider-Man chest emblem (matching image_8.png).

    Scaled heroically (~0.155m tall, ~0.140m span) for crisp readability at game distance.
    """
    ax = np.abs(x) / 1.22
    ay = y / 1.22
    abd_w = np.maximum(0.0145 * (1.0 - 2.0 * np.clip(ay + 0.018, -0.025, 0.025)), 0.005)
    abd = (np.hypot(ax / abd_w, (ay + 0.022) / 0.032) - 1.0) * 0.0135
    head = (np.hypot(ax / 0.0098, (ay - 0.018) / 0.015) - 1.0) * 0.010
    body = np.minimum(abd, head)
    pinc = polyline_sdf(ax, ay, [(0.0035, 0.027), (0.0062, 0.037)], [0.0024, 0.0009])
    body = np.minimum(body, pinc)

    legs = np.full_like(ax, 1e9, dtype=np.float32)
    leg_defs = [
        ([(0.0075, 0.020), (0.023, 0.031), (0.028, 0.060)], [0.0034, 0.0028, 0.0012]),
        ([(0.009, 0.014), (0.036, 0.024), (0.047, 0.053)], [0.0034, 0.0028, 0.0012]),
        ([(0.009, 0.006), (0.039, 0.003), (0.046, -0.033), (0.034, -0.060)], [0.0032, 0.0027, 0.0022, 0.0011]),
        ([(0.008, 0.000), (0.028, -0.011), (0.030, -0.043), (0.019, -0.062)], [0.0032, 0.0026, 0.0021, 0.0011]),
    ]
    for pts, w in leg_defs:
        legs = np.minimum(legs, polyline_sdf(ax, ay, pts, w))
    return np.minimum(body, legs) * 1.22


def back_fat_spider_sdf(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Iconic classic Ditko/Romita fat red back-spider ("tick" spider) from image_9.png.

    Tighter rounded-oval fat body with 8 crisp, sharper bent legs projecting cleanly outward.
    """
    ax = np.abs(x)
    # Slightly diamond-oval plump torso (distinct waist taper between upper shoulders and bottom)
    ny_abd = (y + 0.008) / 0.044
    w_abd = 0.030 * (1.0 - 0.14 * (ny_abd ** 2) - 0.12 * np.clip(-ny_abd, 0.0, 1.0))
    abd = (np.hypot(ax / np.maximum(w_abd, 0.010), ny_abd) - 1.0) * 0.028
    head = (np.hypot(ax / 0.024, (y - 0.026) / 0.022) - 1.0) * 0.021
    # Soft union keeps shoulders broad and unmistakable without swallowing legs
    k = 0.008
    h = np.clip(0.5 + 0.5 * (head - abd) / k, 0.0, 1.0)
    body = head * (1.0 - h) + abd * h - k * h * (1.0 - h)

    # 4 pairs of crisp classic outward-angled bent legs (sharper tips matching image_9.png!)
    legs = np.full_like(ax, 1e9, dtype=np.float32)
    leg_defs = [
        # Inner upper pair rising straight up-out
        ([(0.015, 0.034), (0.027, 0.056), (0.022, 0.073)], [0.0064, 0.0050, 0.0022]),
        # Outer upper pair flaring sharply wide then hooking up
        ([(0.022, 0.024), (0.049, 0.036), (0.056, 0.058)], [0.0062, 0.0048, 0.0020]),
        # Outer lower pair flaring wide then hooking sharply down
        ([(0.024, 0.000), (0.052, -0.014), (0.048, -0.046)], [0.0062, 0.0048, 0.0020]),
        # Inner lower pair bending downward beside abdomen
        ([(0.019, -0.022), (0.039, -0.044), (0.033, -0.068)], [0.0062, 0.0048, 0.0020]),
    ]
    for pts, w in leg_defs:
        legs = np.minimum(legs, polyline_sdf(ax, y, pts, w))
    return np.minimum(body, legs)


# ---------------------------------------------------------------------------
# Barycentric UV rasterizer at exact WebGL texel centers (`uv * res - 0.5`)
# ---------------------------------------------------------------------------

def rasterize_uv_attributes(
    res: int,
    uv: np.ndarray,
    idx: np.ndarray,
    pos: np.ndarray,
    nrm: np.ndarray,
    bone_groups: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Rasterize 3D (pos, nrm, bone_groups) into res x res UV maps using exact barycentrics.

    Uses exact WebGL texel-center coordinates: pixel (col, row) corresponds to
    UV = ((col + 0.5) / res, (row + 0.5) / res), i.e., triangle vertex in pixel
    space is `uv * res - 0.5`.
    """
    covered = np.zeros((res, res), dtype=bool)
    pos_map = np.zeros((res, res, 3), dtype=np.float32)
    nrm_map = np.zeros((res, res, 3), dtype=np.float32)
    grp_map = np.zeros((res, res, bone_groups.shape[1]), dtype=np.float32)

    px = uv[:, 0].astype(np.float32) * res - 0.5
    py = uv[:, 1].astype(np.float32) * res - 0.5

    for tri in idx:
        i0, i1, i2 = int(tri[0]), int(tri[1]), int(tri[2])
        x0, y0 = float(px[i0]), float(py[i0])
        x1, y1 = float(px[i1]), float(py[i1])
        x2, y2 = float(px[i2]), float(py[i2])

        min_x = max(0, int(np.floor(min(x0, x1, x2))) - 1)
        max_x = min(res - 1, int(np.ceil(max(x0, x1, x2))) + 1)
        min_y = max(0, int(np.floor(min(y0, y1, y2))) - 1)
        max_y = min(res - 1, int(np.ceil(max(y0, y1, y2))) + 1)
        if min_x > max_x or min_y > max_y:
            continue

        denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(denom) < 1e-8:
            continue
        inv_d = 1.0 / denom

        xs = np.arange(min_x, max_x + 1, dtype=np.float32)[None, :]
        ys = np.arange(min_y, max_y + 1, dtype=np.float32)[:, None]
        b0 = ((y1 - y2) * (xs - x2) + (x2 - x1) * (ys - y2)) * inv_d
        b1 = ((y2 - y0) * (xs - x2) + (x0 - x2) * (ys - y2)) * inv_d
        b2 = 1.0 - b0 - b1

        eps = -0.05
        inside = (b0 >= eps) & (b1 >= eps) & (b2 >= eps)
        if not np.any(inside):
            continue

        sub_cov = covered[min_y : max_y + 1, min_x : max_x + 1]
        strict = (b0 >= 0.0) & (b1 >= 0.0) & (b2 >= 0.0)
        write = inside & ((~sub_cov) | strict)
        if not np.any(write):
            continue

        w0 = np.clip(b0, 0.0, 1.0)
        w1 = np.clip(b1, 0.0, 1.0)
        w2 = np.clip(b2, 0.0, 1.0)
        wsum = np.maximum(w0 + w1 + w2, 1e-6)
        w0, w1, w2 = w0 / wsum, w1 / wsum, w2 / wsum

        sub_p = pos_map[min_y : max_y + 1, min_x : max_x + 1]
        sub_n = nrm_map[min_y : max_y + 1, min_x : max_x + 1]
        sub_g = grp_map[min_y : max_y + 1, min_x : max_x + 1]

        sub_p[write] = (w0[..., None] * pos[i0] + w1[..., None] * pos[i1] + w2[..., None] * pos[i2])[write]
        sub_n[write] = (w0[..., None] * nrm[i0] + w1[..., None] * nrm[i1] + w2[..., None] * nrm[i2])[write]
        sub_g[write] = (w0[..., None] * bone_groups[i0] + w1[..., None] * bone_groups[i1] + w2[..., None] * bone_groups[i2])[write]
        sub_cov[write] = True

    return covered, pos_map, nrm_map, grp_map


def dilate_rgb(img: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """Fill every uncovered UV gutter texel with nearest valid texel (zero seam artifacts)."""
    if np.all(valid):
        return img
    _, indices = ndimage.distance_transform_edt(~valid, return_indices=True)
    return img[indices[0], indices[1]]


def scalloped_web_grid(
    s_spoke: np.ndarray,
    r_ring: np.ndarray,
    n_spokes: float,
    ring_spacing: float,
    spoke_half_w: float | np.ndarray,
    ring_half_w: float | np.ndarray,
    sag_amp: float,
    period_2pi: bool = True,
) -> np.ndarray:
    """Return [0, 1] crisp comic black web-line intensity from spoke angle & ring coordinate."""
    u = (s_spoke / (2.0 * np.pi)) * n_spokes if period_2pi else s_spoke * n_spokes
    u_frac = np.abs(u - np.round(u))  # 0 on spoke, 0.5 mid-gap
    spoke_line = 1.0 - smoothstep(spoke_half_w * 0.62, spoke_half_w * 1.18, u_frac)

    scallop = sag_amp * (1.0 - np.cos(2.0 * np.pi * u_frac)) * 0.5
    r_adj = (r_ring + scallop) / max(ring_spacing, 1e-5)
    r_frac = np.abs(r_adj - np.round(r_adj))
    ring_line = 1.0 - smoothstep(ring_half_w * 0.62, ring_half_w * 1.18, r_frac)
    return np.maximum(spoke_line, ring_line)


# ---------------------------------------------------------------------------
# Main texture synthesis (2x supersampled internal -> crisp 1024x1024 output)
# ---------------------------------------------------------------------------

def paint_classic_spiderman(
    gltf: dict[str, Any],
    bin_data: bytes,
    out_res: int = 1024,
    supersample: int = 2,
) -> tuple[Image.Image, Image.Image, Image.Image, Image.Image, dict[str, Any]]:
    res = out_res * supersample
    prim = gltf["meshes"][0]["primitives"][0]
    pos = read_accessor(gltf, bin_data, prim["attributes"]["POSITION"]).astype(np.float32)
    nrm = read_accessor(gltf, bin_data, prim["attributes"]["NORMAL"]).astype(np.float32)
    uv = read_accessor(gltf, bin_data, prim["attributes"]["TEXCOORD_0"]).astype(np.float32)
    jnt = read_accessor(gltf, bin_data, prim["attributes"]["JOINTS_0"]).astype(np.int32)
    wgt = read_accessor(gltf, bin_data, prim["attributes"]["WEIGHTS_0"]).astype(np.float32)
    idx = read_accessor(gltf, bin_data, prim["indices"]).reshape(-1, 3)

    # Read source Miles PBR textures for razor-sharp eye detection + gentle fabric normal
    mat0 = gltf["materials"][0]
    pbr = mat0["pbrMetallicRoughness"]
    src_alb = np.asarray(
        decode_image_by_tex_index(gltf, bin_data, pbr["baseColorTexture"]["index"]).resize((res, res), Image.LANCZOS),
        dtype=np.float32,
    )
    src_orm = np.asarray(
        decode_image_by_tex_index(gltf, bin_data, pbr["metallicRoughnessTexture"]["index"]).resize((res, res), Image.LANCZOS),
        dtype=np.float32,
    )
    src_nrm_im = decode_image_by_tex_index(gltf, bin_data, mat0["normalTexture"]["index"]).resize((out_res, out_res), Image.LANCZOS)
    src_nrm_out = np.asarray(src_nrm_im, dtype=np.float32)

    joints = compute_joint_world_positions(gltf)
    joint_names = [gltf["nodes"][ji]["name"] for ji in gltf["skins"][0]["joints"]]
    g_map = {
        "Hips": 0, "Spine": 0, "Spine1": 0, "Spine2": 0, "LeftShoulder": 0, "RightShoulder": 0,
        "Neck": 1, "Head": 1,
        "LeftUpperArm": 2,
        "RightUpperArm": 3,
        "LeftForeArm": 4, "LeftHand": 4,
        "RightForeArm": 5, "RightHand": 5,
        "LeftUpLeg": 6, "LeftLeg": 6, "LeftFoot": 6, "LeftToeBase": 6,
        "RightUpLeg": 7, "RightLeg": 7, "RightFoot": 7, "RightToeBase": 7,
    }
    bone_groups = np.zeros((len(pos), 8), dtype=np.float32)
    for k in range(4):
        jk = jnt[:, k]
        wk = wgt[:, k]
        for b_idx, b_name in enumerate(joint_names):
            grp = g_map.get(b_name, 0)
            m = jk == b_idx
            if np.any(m):
                bone_groups[m, grp] += wk[m]

    # Rasterize 3D attributes at supersampled resolution
    covered, pos_map, nrm_map, grp_map = rasterize_uv_attributes(res, uv, idx, pos, nrm, bone_groups)

    nlen = np.maximum(np.linalg.norm(nrm_map, axis=-1, keepdims=True), 1e-6)
    nrm_u = nrm_map / nlen
    x, y, z = pos_map[..., 0], pos_map[..., 1], pos_map[..., 2]
    nx, ny, nz = nrm_u[..., 0], nrm_u[..., 1], nrm_u[..., 2]

    w_torso = grp_map[..., 0]
    w_head = grp_map[..., 1]
    w_l_uparm = grp_map[..., 2]
    w_r_uparm = grp_map[..., 3]
    w_l_fore = grp_map[..., 4]
    w_r_fore = grp_map[..., 5]
    w_l_leg = grp_map[..., 6]
    w_r_leg = grp_map[..., 7]
    w_l_arm = w_l_uparm + w_l_fore
    w_r_arm = w_r_uparm + w_r_fore

    # Spine centerline helper for clean symmetric torso paneling
    sp_pts = [joints["Hips"], joints["Spine"], joints["Spine1"], joints["Spine2"], joints["Neck"]]
    sp_y = np.array([float(pt[1]) for pt in sp_pts], dtype=np.float32)
    sp_x = np.array([float(pt[0]) for pt in sp_pts], dtype=np.float32)
    sp_z = np.array([float(pt[2]) for pt in sp_pts], dtype=np.float32)
    cx = np.interp(y, sp_y, sp_x).astype(np.float32)
    cz = np.interp(y, sp_y, sp_z).astype(np.float32)
    tx = x - cx
    tz = z - cz

    # Smooth normalized region weights for seam-free blending across shoulders/armpits/hips!
    w_head_eff = np.clip(np.maximum(w_head, smoothstep(1.485, 1.525, y)), 0.0, 1.0)
    w_l_arm_eff = w_l_arm * (1.0 - w_head_eff)
    w_r_arm_eff = w_r_arm * (1.0 - w_head_eff)
    w_l_leg_eff = w_l_leg * (1.0 - w_head_eff)
    w_r_leg_eff = w_r_leg * (1.0 - w_head_eff)
    w_torso_eff = np.clip(1.0 - w_head_eff - w_l_arm_eff - w_r_arm_eff - w_l_leg_eff - w_r_leg_eff, 0.0, 1.0)

    is_head = w_head_eff > 0.50
    is_torso = (w_torso_eff >= np.maximum(np.maximum(w_l_arm_eff, w_r_arm_eff), np.maximum(w_l_leg_eff, w_r_leg_eff))) & (~is_head)
    is_l_arm = (w_l_arm_eff > 0.35) & (~is_head)
    is_r_arm = (w_r_arm_eff > 0.35) & (~is_head)
    is_l_leg = (w_l_leg_eff > 0.35) & (~is_head)
    is_r_leg = (w_r_leg_eff > 0.35) & (~is_head)

    # ------------------------------------------------------------------
    # 1. Head & Smooth Anti-Aliased Teardrop Eye Detection
    # ------------------------------------------------------------------
    src_r, src_g, src_b = src_alb[..., 0], src_alb[..., 1], src_alb[..., 2]
    src_ao_raw = np.clip(src_orm[..., 0] / 255.0, 0.40, 1.0)
    # Softly smooth AO slightly in UV? No, preserve seam isolation; just lift floor cleanly
    src_ao = 0.62 + 0.38 * smoothstep(0.45, 0.96, src_ao_raw)
    src_rough = src_orm[..., 1]

    # Soft eye-white matte so curved eye lens borders anti-alias cleanly
    eye_rough_soft = 1.0 - smoothstep(50.0, 74.0, src_rough)
    eye_luma_soft = smoothstep(140.0, 200.0, np.minimum(np.minimum(src_r, src_g), src_b))
    eye_white_alpha = np.where(covered & (y > 1.54) & (tz > 0.02), eye_rough_soft * eye_luma_soft, 0.0).astype(np.float32)
    eye_white_bin = eye_white_alpha > 0.50

    eye_red_rim_raw = (
        covered
        & (y > 1.55)
        & (tz > 0.03)
        & (src_r > 95.0)
        & ((src_r - src_g) > 42.0)
        & ((src_r - src_b) > 42.0)
    )

    head_mask_pts = pos[bone_groups[:, 1] > 0.6]
    head_center = head_mask_pts.mean(axis=0).astype(np.float32) if len(head_mask_pts) else joints["Head"] + np.array([0.0, 0.08, 0.03], dtype=np.float32)

    if np.any(eye_white_bin):
        ew_pts = pos_map[eye_white_bin]
        nose_origin = np.array([
            float(np.median(ew_pts[:, 0])),
            float(np.median(ew_pts[:, 1])) - 0.015,
            float(np.max(ew_pts[:, 2])) + 0.012,
        ], dtype=np.float32)
        eye_min = ew_pts.min(axis=0) - np.array([0.022, 0.022, 0.025], dtype=np.float32)
        eye_max = ew_pts.max(axis=0) + np.array([0.022, 0.022, 0.025], dtype=np.float32)
        in_eye_box = (
            covered
            & (x >= eye_min[0]) & (x <= eye_max[0])
            & (y >= eye_min[1]) & (y <= eye_max[1])
            & (z >= eye_min[2]) & (z <= eye_max[2])
        )
        ew_sub = ew_pts[:: max(1, len(ew_pts) // 9000)]
        tree = cKDTree(ew_sub)
        dists, _ = tree.query(pos_map[in_eye_box], k=1)
        # Smooth anti-aliased thick comic black rim (~0.0110m outer frame!)
        rim_aa = 1.0 - smoothstep(0.0092, 0.0120, dists)
        eye_rim_alpha = np.zeros((res, res), dtype=np.float32)
        eye_rim_alpha[in_eye_box] = rim_aa.astype(np.float32)
        eye_rim_alpha = np.where(eye_red_rim_raw & in_eye_box, 1.0, eye_rim_alpha)
        eye_rim_alpha = np.clip(eye_rim_alpha * (1.0 - eye_white_alpha), 0.0, 1.0)
    else:
        nose_origin = np.array([float(head_center[0]), float(head_center[1]) - 0.01, float(head_center[2]) + 0.11], dtype=np.float32)
        eye_rim_alpha = np.zeros((res, res), dtype=np.float32)

    # ------------------------------------------------------------------
    # 2. Continuous Smoothly Blended Red Mask (0.0 = Royal Blue, 1.0 = Classic Red)
    # ------------------------------------------------------------------
    front_bias = smoothstep(-0.025, 0.045, tz + 0.03 * nz)

    # Front chest/pec red yoke -> smooth curve into upper armpit/deltoid
    pec_bottom = 1.312 + 0.090 * smoothstep(0.088, 0.168, np.abs(tx))
    front_pec = smoothstep(pec_bottom - 0.010, pec_bottom + 0.010, y)

    # Front classic abs V-panel tapering smoothly straight down to sharp front pelvis point!
    abs_hw = np.interp(
        y,
        [0.865, 0.960, 1.045, 1.150, 1.260, 1.335],
        [0.000, 0.046, 0.072, 0.076, 0.088, 0.106],
    ).astype(np.float32)
    front_abs = (1.0 - smoothstep(abs_hw - 0.005, abs_hw + 0.005, np.abs(tx))) * smoothstep(0.865, 0.878, y)

    # Classic red waist belt curving smoothly from straight back (y=1.002..1.056) into sharp front V-dip
    belt_dip = 0.098 * front_bias * (1.0 - smoothstep(0.0, 0.118, np.abs(tx)))
    belt_lo = 1.002 - belt_dip
    belt_hi = 1.056 - 0.62 * belt_dip
    belt_mask = smoothstep(belt_lo - 0.004, belt_lo + 0.004, y) * (1.0 - smoothstep(belt_hi - 0.004, belt_hi + 0.004, y))

    # Back red upper traps/collar yoke (raised cleanly to give back fat-spider plenty of royal blue room!)
    back_yoke_lo = 1.448 - 0.082 * smoothstep(0.060, 0.160, np.abs(tx))
    back_yoke = smoothstep(back_yoke_lo - 0.007, back_yoke_lo + 0.007, y)
    shoulder_bridge = smoothstep(1.425, 1.452, y) * (0.30 + 0.70 * smoothstep(0.055, 0.135, np.abs(tx)))

    torso_front_red = np.maximum(np.maximum(front_pec, front_abs), belt_mask)
    torso_back_red = np.maximum(np.maximum(back_yoke, belt_mask), shoulder_bridge)
    torso_red = front_bias * torso_front_red + (1.0 - front_bias) * torso_back_red

    # Arms & Gloves (weighted cleanly without hard argmax zig-zags at armpits!)
    arm_l_red = np.zeros((res, res), dtype=np.float32)
    arm_r_red = np.zeros((res, res), dtype=np.float32)
    arm_web_u = np.zeros((res, res), dtype=np.float32)
    arm_web_r = np.zeros((res, res), dtype=np.float32)
    arm_is_glove = np.zeros((res, res), dtype=bool)
    arm_in_stripe = np.zeros((res, res), dtype=bool)

    for side_sign, arm_mask, prefix, is_left in ((1.0, is_l_arm, "Left", True), (-1.0, is_r_arm, "Right", False)):
        sh_p = joints[f"{prefix}UpperArm"]
        el_p = joints[f"{prefix}ForeArm"]
        wr_p = joints[f"{prefix}Hand"]
        t_ua, _uf, _vl = orthonormal_basis_along(el_p - sh_p, np.array([0.0, 0.0, 1.0], dtype=np.float32))
        out_dir = np.array([side_sign, 0.25, 0.0], dtype=np.float32)
        out_dir = _normalize_v(out_dir - np.dot(out_dir, t_ua) * t_ua)
        lat_perp = _normalize_v(np.cross(t_ua, out_dir))

        tu, off_u, _ = project_to_segment(pos_map, sh_p, el_p)
        tf, off_f, _ = project_to_segment(pos_map, el_p, wr_p)

        comp_out = np.sum(off_u * out_dir, axis=-1)
        comp_perp = np.sum(off_u * lat_perp, axis=-1)
        ang_u = np.arctan2(comp_perp, comp_out)

        stripe_half_ang = np.interp(tu, [-0.15, 0.16, 0.55, 0.90, 1.05], [2.45, 1.88, 1.48, 1.38, 1.72]).astype(np.float32)
        ua_red = 1.0 - smoothstep(stripe_half_ang - 0.10, stripe_half_ang + 0.10, np.abs(ang_u))

        tf_cut = 0.055 - 0.032 * np.cos(ang_u)
        is_fore_or_hand = (tu > 0.90) & (tf > tf_cut - 0.025)
        glove_red = smoothstep(tf_cut - 0.020, tf_cut + 0.020, tf) * (tu > 0.85)
        w_hand = w_l_fore if is_left else w_r_fore
        glove_red = np.where((w_hand > 0.65) & (y < el_p[1] + 0.015), 1.0, glove_red)

        a_red = np.maximum(ua_red, glove_red)
        if is_left:
            arm_l_red = a_red
        else:
            arm_r_red = a_red

        t_fa, u_fa, v_fa = orthonormal_basis_along(wr_p - el_p, out_dir)
        ang_f = np.arctan2(np.sum(off_f * v_fa, axis=-1), np.sum(off_f * u_fa, axis=-1))
        arm_web_u = np.where(arm_mask, np.where(is_fore_or_hand, ang_f, ang_u), arm_web_u)
        arm_web_r = np.where(arm_mask, np.where(is_fore_or_hand, tf, tu), arm_web_r)
        arm_is_glove |= arm_mask & is_fore_or_hand
        arm_in_stripe |= arm_mask & (~is_fore_or_hand) & (a_red > 0.5)

    # Legs & Classic Red Webbed Boots (raised heroically matching image_8.png & image_9.png!)
    leg_l_red = np.zeros((res, res), dtype=np.float32)
    leg_r_red = np.zeros((res, res), dtype=np.float32)
    leg_web_u = np.zeros((res, res), dtype=np.float32)
    leg_web_r = np.zeros((res, res), dtype=np.float32)
    is_boot_sole = np.zeros((res, res), dtype=bool)
    is_leg_boot = np.zeros((res, res), dtype=bool)

    for leg_mask, prefix, is_left in ((is_l_leg, "Left", True), (is_r_leg, "Right", False)):
        kn_p = joints[f"{prefix}Leg"]
        an_p = joints[f"{prefix}Foot"]
        toe_p = joints[f"{prefix}ToeBase"]

        foot_fwd = toe_p - an_p
        foot_fwd[1] = 0.0
        foot_fwd = _normalize_v(foot_fwd)
        _t_sh, u_sh, v_sh = orthonormal_basis_along(an_p - kn_p, foot_fwd)
        ts, off_s, _ = project_to_segment(pos_map, kn_p, an_p)
        ang_s = np.arctan2(np.sum(off_s * v_sh, axis=-1), np.sum(off_s * u_sh, axis=-1))

        # Taller classic boot top (~34% down from knee in front crest, ~42% in back calf!)
        front_cos = np.cos(ang_s)
        boot_cut_t = 0.36 - 0.082 * np.clip(front_cos, -1.0, 1.0)
        below_knee = y < (kn_p[1] - 0.02)
        boot_red = smoothstep(boot_cut_t - 0.020, boot_cut_t + 0.020, ts) * below_knee
        boot_red = np.where(y < an_p[1] + 0.06, 1.0, boot_red)
        if is_left:
            leg_l_red = boot_red
        else:
            leg_r_red = boot_red

        foot_len = np.sum((pos_map - an_p) * foot_fwd, axis=-1)
        shin_coord = np.where(y > an_p[1] + 0.02, ts, 1.0 + np.clip(foot_len, 0.0, 0.25) / 0.22)
        leg_web_u = np.where(leg_mask, ang_s, leg_web_u)
        leg_web_r = np.where(leg_mask, shin_coord, leg_web_r)
        is_leg_boot |= leg_mask & (boot_red > 0.5)
        is_boot_sole |= leg_mask & (y < 0.013) & (ny < -0.45)

    # Combine smoothly across bone weights (eliminates armpit/hip boundary zig-zags!)
    is_red_f = np.clip(
        w_head_eff * 1.0
        + w_torso_eff * torso_red
        + w_l_arm_eff * arm_l_red
        + w_r_arm_eff * arm_r_red
        + w_l_leg_eff * leg_l_red
        + w_r_leg_eff * leg_r_red,
        0.0,
        1.0,
    )

    # ------------------------------------------------------------------
    # 3. Vibrant Comic Muscle Shading (no ghostly Miles AO artifacts!)
    # ------------------------------------------------------------------
    light_dir = _normalize_v(np.array([0.28, 0.72, 0.64], dtype=np.float32))
    ndotl = nx * light_dir[0] + ny * light_dir[1] + nz * light_dir[2]
    rim_up = np.clip(0.55 * ny + 0.45 * np.abs(nz), 0.0, 1.0)
    tone = np.clip((0.50 + 0.34 * ndotl + 0.22 * rim_up) * src_ao, 0.0, 1.0)

    sh_mix = 1.0 - smoothstep(0.22, 0.50, tone)
    hi_mix = smoothstep(0.66, 0.92, tone)

    red_rgb = (
        RED_BASE[None, None, :] * (1.0 - sh_mix[..., None] - hi_mix[..., None])
        + RED_SH[None, None, :] * sh_mix[..., None]
        + RED_HI[None, None, :] * hi_mix[..., None]
    )
    blue_rgb = (
        BLUE_BASE[None, None, :] * (1.0 - sh_mix[..., None] - hi_mix[..., None])
        + BLUE_SH[None, None, :] * sh_mix[..., None]
        + BLUE_HI[None, None, :] * hi_mix[..., None]
    )
    rgb = blue_rgb * (1.0 - is_red_f[..., None]) + red_rgb * is_red_f[..., None]

    # Very subtle crease accent only in genuinely deep valleys (prevents Miles-web ghosting!)
    crease_ink = (1.0 - smoothstep(0.32, 0.48, src_ao_raw)) * 0.16
    rgb = rgb * (1.0 - crease_ink[..., None]) + INK_BLACK[None, None, :] * crease_ink[..., None]

    # ------------------------------------------------------------------
    # 4. Bold, Silky-Smooth Black Comic Web Lines (unified per anatomical zone!)
    # ------------------------------------------------------------------
    # 4a. Head mask web radiating cleanly from nose bridge
    hv = pos_map - nose_origin[None, None, :]
    h_len = np.maximum(np.linalg.norm(hv, axis=-1), 1e-5)
    hx, hy, hz = hv[..., 0] / h_len, hv[..., 1] / h_len, hv[..., 2] / h_len
    h_ang = np.arctan2(hx, hy)
    h_rad = np.arccos(np.clip(hz, -1.0, 1.0))
    head_web = scalloped_web_grid(
        h_ang,
        h_rad,
        n_spokes=16.0,
        ring_spacing=0.31,
        spoke_half_w=0.064 / np.maximum(np.sin(h_rad), 0.25),
        ring_half_w=0.060,
        sag_amp=0.052,
        period_2pi=True,
    )
    head_web = np.where(h_rad < 0.14, 0.0, head_web)

    # 4b. Unified front torso web (ONE continuous smooth grid across chest & abs — zero mid-torso seam!)
    ch_dx = tx
    ch_dy = y - 1.340
    # Radial spokes gracefully stretch into downward classic vertical abs lines!
    ch_ang = np.arctan2(ch_dx, np.where(ch_dy < 0.0, ch_dy * 0.55 - 0.06, ch_dy))
    ch_rad = np.hypot(ch_dx * np.where(ch_dy < 0.0, 1.08, 1.0), ch_dy * np.where(ch_dy < 0.0, 0.85, 1.0))
    torso_unified_web = scalloped_web_grid(
        ch_ang,
        ch_rad,
        n_spokes=16.0,
        ring_spacing=0.046,
        spoke_half_w=0.068 / np.maximum(ch_rad / 0.10, 0.45),
        ring_half_w=0.062,
        sag_amp=0.0085,
        period_2pi=True,
    )
    # Waist belt wrap grid cleanly around hips/back
    belt_wrap_ang = np.arctan2(tx, tz)
    belt_grid = scalloped_web_grid(
        belt_wrap_ang,
        y - 1.002,
        n_spokes=22.0,
        ring_spacing=0.032,
        spoke_half_w=0.070,
        ring_half_w=0.072,
        sag_amp=0.004,
        period_2pi=True,
    )
    torso_web = np.where(belt_mask > 0.55, belt_grid, torso_unified_web)
    # Suppress web cleanly on upper back collar seam edge transitions
    torso_web = np.where((tz < -0.02) & (belt_mask <= 0.55), scalloped_web_grid(
        tx,
        y - 1.448,
        n_spokes=1.0 / 0.040,
        ring_spacing=0.040,
        spoke_half_w=0.068,
        ring_half_w=0.064,
        sag_amp=0.005,
        period_2pi=False,
    ), torso_web)

    # 4c. Arms & gloves web grid
    arm_web = scalloped_web_grid(
        arm_web_u,
        arm_web_r,
        n_spokes=10.0,
        ring_spacing=0.165,
        spoke_half_w=0.074,
        ring_half_w=0.068,
        sag_amp=0.022,
        period_2pi=True,
    )

    # 4d. Boots web grid (flat crimson soles left clean!)
    boot_web = scalloped_web_grid(
        leg_web_u,
        leg_web_r,
        n_spokes=10.0,
        ring_spacing=0.175,
        spoke_half_w=0.076,
        ring_half_w=0.068,
        sag_amp=0.024,
        period_2pi=True,
    )

    # Combine web cleanly using bone-weight regions, masked to red suit zones
    web_ink = np.zeros((res, res), dtype=np.float32)
    web_ink = np.where(is_head, head_web, web_ink)
    web_ink = np.where(is_torso & (is_red_f > 0.52), np.maximum(web_ink, torso_web), web_ink)
    web_ink = np.where((arm_is_glove | arm_in_stripe) & (~is_head) & (is_red_f > 0.52), np.maximum(web_ink, arm_web), web_ink)
    web_ink = np.where(is_leg_boot & (~is_boot_sole) & (~is_head) & (is_red_f > 0.52), np.maximum(web_ink, boot_web), web_ink)
    # Suppress tiny neck/collar collision speckles right along y=1.48..1.52
    neck_band = smoothstep(1.465, 1.500, y) * (1.0 - smoothstep(1.505, 1.545, y))
    web_ink = np.where(neck_band > 0.25, web_ink * (1.0 - 0.65 * neck_band), web_ink)

    web_ink = np.clip(web_ink, 0.0, 1.0)
    rgb = rgb * (1.0 - web_ink[..., None]) + INK_BLACK[None, None, :] * web_ink[..., None]

    # ------------------------------------------------------------------
    # 5. Crisp Black Comic Suit Panel Boundary Seams (red <-> blue edges!)
    # ------------------------------------------------------------------
    seam_line = 1.0 - smoothstep(0.08, 0.24, np.abs(is_red_f - 0.5))
    seam_line = np.where(is_head, 0.0, seam_line)
    rgb = rgb * (1.0 - seam_line[..., None]) + INK_BLACK[None, None, :] * seam_line[..., None]

    # ------------------------------------------------------------------
    # 6. Chest Sleek Black Spider Emblem & Back Fat Red Spider Emblem
    # ------------------------------------------------------------------
    front_chest_mask = (w_torso_eff > 0.45) & (tz > 0.03) & (nz > 0.20) & (y > 1.22) & (y < 1.44) & (np.abs(tx) < 0.11)
    f_sdf = front_chest_spider_sdf(tx, y - 1.335)
    chest_spider_alpha = np.where(front_chest_mask, 1.0 - smoothstep(-0.0010, 0.0010, f_sdf), 0.0)
    rgb = rgb * (1.0 - chest_spider_alpha[..., None]) + INK_BLACK[None, None, :] * chest_spider_alpha[..., None]

    back_chest_mask = (w_torso_eff > 0.45) & (tz < -0.02) & (nz < -0.25) & (y > 1.24) & (y < 1.44) & (np.abs(tx) < 0.10)
    b_sdf = back_fat_spider_sdf(tx, y - 1.340)
    back_spider_fill = np.where(back_chest_mask, 1.0 - smoothstep(-0.0010, 0.0010, b_sdf), 0.0)
    back_spider_outline = np.where(back_chest_mask, (1.0 - smoothstep(0.0008, 0.0036, np.abs(b_sdf))) * (b_sdf > -0.0006), 0.0)
    rgb = rgb * (1.0 - back_spider_outline[..., None]) + INK_BLACK[None, None, :] * back_spider_outline[..., None]
    rgb = rgb * (1.0 - back_spider_fill[..., None]) + BACK_SPIDER_RED[None, None, :] * back_spider_fill[..., None]

    # ------------------------------------------------------------------
    # 7. Crisp White Teardrop Eyes + Smooth Anti-Aliased Comic Black Rims
    # ------------------------------------------------------------------
    rgb = rgb * (1.0 - eye_rim_alpha[..., None]) + INK_BLACK[None, None, :] * eye_rim_alpha[..., None]
    if np.any(eye_white_bin):
        ew_y = y[eye_white_bin]
        ey_min, ey_max = float(ew_y.min()), float(ew_y.max())
        ey_t = np.clip((y - ey_min) / max(ey_max - ey_min, 1e-4), 0.0, 1.0)
        eye_col = EYE_SHADE[None, None, :] * (1.0 - ey_t[..., None]) + EYE_WHITE[None, None, :] * ey_t[..., None]
        rgb = rgb * (1.0 - eye_white_alpha[..., None]) + eye_col * eye_white_alpha[..., None]

    # Dilate valid UV islands at 2048x2048 BEFORE downsampling -> zero dark seams!
    rgb_u8 = np.clip(np.round(rgb), 0, 255).astype(np.uint8)
    rgb_dilated = dilate_rgb(rgb_u8, covered)
    albedo_im = Image.fromarray(rgb_dilated, mode="RGB")
    if supersample > 1:
        albedo_im = albedo_im.resize((out_res, out_res), Image.LANCZOS)

    # ------------------------------------------------------------------
    # 8. Tuned Comic PBR Maps (ORM, subtle flat-blended normal, pure black emissive)
    # ------------------------------------------------------------------
    ink_total = np.clip(np.maximum(np.maximum(web_ink, seam_line), chest_spider_alpha), 0.0, 1.0)
    orm_r = np.clip(np.round(255.0 * (0.78 + 0.22 * smoothstep(0.45, 0.96, src_ao_raw))), 0, 255).astype(np.uint8)
    orm_g = np.full((res, res), 160.0, dtype=np.float32)  # ~0.63 semi-matte comic suit
    orm_g = orm_g * (1.0 - ink_total) + 204.0 * ink_total  # crisp matte comic black ink
    orm_g = orm_g * (1.0 - eye_rim_alpha) + 198.0 * eye_rim_alpha
    orm_g = orm_g * (1.0 - eye_white_alpha) + 46.0 * eye_white_alpha  # bright comic lens sheen
    orm_g_u8 = np.clip(np.round(orm_g), 0, 255).astype(np.uint8)
    orm_b = np.zeros((res, res), dtype=np.uint8)
    orm_dilated = dilate_rgb(np.stack([orm_r, orm_g_u8, orm_b], axis=-1), covered)
    orm_im = Image.fromarray(orm_dilated, mode="RGB")
    if supersample > 1:
        orm_im = orm_im.resize((out_res, out_res), Image.LANCZOS)

    # Blend normal 78% toward flat tangent normal (128,128,255) so old Miles web bumps vanish!
    flat_n = np.array([128.0, 128.0, 255.0], dtype=np.float32)
    nrm_blend = np.clip(np.round(flat_n[None, None, :] * 0.78 + src_nrm_out * 0.22), 0, 255).astype(np.uint8)
    nrm_im = Image.fromarray(nrm_blend, mode="RGB")

    emissive_im = Image.fromarray(np.zeros((out_res, out_res, 3), dtype=np.uint8), mode="RGB")

    stats = {
        "render_res": res,
        "output_res": out_res,
        "covered_frac": round(float(covered.mean()), 4),
        "eye_white_px": int(eye_white_bin.sum()),
        "eye_rim_px": int((eye_rim_alpha > 0.5).sum()),
        "chest_spider_px": int((chest_spider_alpha > 0.5).sum()),
        "back_spider_px": int((back_spider_fill > 0.5).sum()),
        "red_px_frac": round(float((is_red_f[covered] > 0.5).mean()), 4),
        "nose_origin": [round(float(v), 4) for v in nose_origin],
    }
    return albedo_im, nrm_im, orm_im, emissive_im, stats


# ---------------------------------------------------------------------------
# Repack GLB keeping skeleton, geometry, tangents, weights & 19 clips intact
# ---------------------------------------------------------------------------

def _encode_image(im: Image.Image, fmt: str, quality: int = 92, lossless: bool = False) -> tuple[bytes, str]:
    buf = io.BytesIO()
    if fmt == "WEBP":
        im.save(buf, format="WEBP", quality=quality, lossless=lossless, method=6)
        return buf.getvalue(), "image/webp"
    im.save(buf, format="PNG", optimize=True)
    return buf.getvalue(), "image/png"


def repack_classic_glb(
    src_glb: Path,
    out_glb: Path,
    out_res: int = 1024,
    supersample: int = 2,
    save_debug_dir: Path | None = None,
) -> dict[str, Any]:
    gltf, bin_data = load_glb(src_glb)
    albedo_im, normal_im, orm_im, emissive_im, stats = paint_classic_spiderman(
        gltf, bin_data, out_res=out_res, supersample=supersample
    )

    if save_debug_dir is not None:
        save_debug_dir.mkdir(parents=True, exist_ok=True)
        albedo_im.save(save_debug_dir / "classic_albedo.png")
        orm_im.save(save_debug_dir / "classic_orm.png")
        normal_im.save(save_debug_dir / "classic_normal.png")

    def build_variant(alb_q: int, maps_webp_lossless: bool) -> tuple[dict[str, Any], bytes]:
        g_copy = json.loads(json.dumps(gltf))
        b_copy = bytearray()

        old_img_bvs = {im["bufferView"] for im in g_copy.get("images", []) if "bufferView" in im}
        bv_remap: dict[int, int] = {}
        new_bvs: list[dict[str, Any]] = []
        for old_i, bv in enumerate(g_copy["bufferViews"]):
            if old_i in old_img_bvs:
                continue
            off = bv.get("byteOffset", 0)
            chunk = bytes(bin_data[off : off + bv["byteLength"]])
            pad = (-len(b_copy)) % 4
            if pad:
                b_copy.extend(b"\0" * pad)
            new_off = len(b_copy)
            b_copy.extend(chunk)
            nbv = dict(bv)
            nbv["byteOffset"] = new_off
            nbv["byteLength"] = len(chunk)
            bv_remap[old_i] = len(new_bvs)
            new_bvs.append(nbv)
        for acc in g_copy.get("accessors", []):
            acc["bufferView"] = bv_remap[acc["bufferView"]]

        new_images: list[dict[str, Any]] = []
        new_textures: list[dict[str, Any]] = []
        used_webp = False

        def add_tex(im: Image.Image, fmt: str, q: int = 92, lossless: bool = False) -> int:
            nonlocal used_webp
            data, mime = _encode_image(im, fmt, quality=q, lossless=lossless)
            pad = (-len(b_copy)) % 4
            if pad:
                b_copy.extend(b"\0" * pad)
            off = len(b_copy)
            b_copy.extend(data)
            bv_idx = len(new_bvs)
            new_bvs.append({"buffer": 0, "byteOffset": off, "byteLength": len(data)})
            img_idx = len(new_images)
            new_images.append({"bufferView": bv_idx, "mimeType": mime})
            tex_obj: dict[str, Any] = {"sampler": 0, "source": img_idx}
            if mime == "image/webp":
                used_webp = True
                tex_obj["extensions"] = {"EXT_texture_webp": {"source": img_idx}}
            new_textures.append(tex_obj)
            return len(new_textures) - 1

        maps_fmt = "WEBP" if maps_webp_lossless else "PNG"
        t_emissive = add_tex(emissive_im, "WEBP", q=90, lossless=False)
        t_normal = add_tex(normal_im, maps_fmt, lossless=True)
        t_orm = add_tex(orm_im, maps_fmt, lossless=True)
        t_albedo = add_tex(albedo_im, "WEBP", q=alb_q, lossless=False)

        g_copy["materials"] = [
            {
                "name": "ClassicSpiderManPBR",
                "alphaMode": "OPAQUE",
                "doubleSided": False,
                "pbrMetallicRoughness": {
                    "metallicFactor": 1.0,
                    "roughnessFactor": 1.0,
                    "baseColorTexture": {"index": t_albedo},
                    "metallicRoughnessTexture": {"index": t_orm},
                },
                "normalTexture": {"index": t_normal, "scale": 0.55},
                "emissiveTexture": {"index": t_emissive},
                "emissiveFactor": [0.0, 0.0, 0.0],
            }
        ]
        g_copy["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
        g_copy["images"] = new_images
        g_copy["textures"] = new_textures
        g_copy["bufferViews"] = new_bvs
        g_copy["buffers"] = [{"byteLength": len(b_copy)}]
        for mesh in g_copy.get("meshes", []):
            for prim in mesh.get("primitives", []):
                prim["material"] = 0

        exts = list(g_copy.get("extensionsUsed", []))
        if used_webp and "EXT_texture_webp" not in exts:
            exts.append("EXT_texture_webp")
        if exts:
            g_copy["extensionsUsed"] = exts
        return g_copy, bytes(b_copy)

    chosen = None
    for q, ll_webp in ((94, False), (94, True), (90, True), (86, True)):
        g_try, b_try = build_variant(q, ll_webp)
        js_len = len(json.dumps(g_try, separators=(",", ":")).encode("utf-8"))
        chosen = (g_try, b_try, q, ll_webp)
        if 28 + js_len + len(b_try) <= MAX_OUTPUT_BYTES:
            break

    assert chosen is not None
    g_out, b_out, used_q, used_ll = chosen
    write_glb(out_glb, g_out, b_out)
    sz = out_glb.stat().st_size
    return {
        "output": str(out_glb),
        "bytes": sz,
        "size_mb": round(sz / (1024 * 1024), 3),
        "tex_res": out_res,
        "supersample": supersample,
        "albedo_webp_q": used_q,
        "maps_lossless_webp": used_ll,
        "stats": stats,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build classic_spiderman.glb from miles_morales.glb")
    parser.add_argument("--src", type=Path, default=DEFAULT_SRC)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--res", type=int, default=1024)
    parser.add_argument("--supersample", type=int, default=2)
    parser.add_argument("--debug-dir", type=Path, default=None)
    args = parser.parse_args()

    res = repack_classic_glb(
        args.src,
        args.out,
        out_res=args.res,
        supersample=args.supersample,
        save_debug_dir=args.debug_dir,
    )
    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
