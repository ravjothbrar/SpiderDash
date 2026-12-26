#!/usr/bin/env python3
"""Standalone validator for rigged & animated SpiderDash character GLBs.

Usage:
    .venv/bin/python tools/rigging/audit_rigged.py public/models/*.glb
    .venv/bin/python tools/rigging/audit_rigged.py --pretty tools/rigging/work/miles_morales/miles_morales.glb

Checks:
- File size <= 4.5 MB
- Triangle count in 9,000-25,000 (warn outside 12,000-22,000)
- Required vertex attributes: POSITION, NORMAL, TEXCOORD_0, JOINTS_0, WEIGHTS_0 (+ TANGENT check)
- Zero NaN/inf, weight sums within [0.98, 1.02], zero dead zero-weight vertices
- All 23 HUMANOID_BONES present + expected EXTRA_BONES per character ID
- All 19 PLAYABLE_CLIPS present (+ 3 VILLAIN_BOSS_CLIPS for the 4 villains), each with non-trivial motion
- Material alphaMode is OPAQUE/undefined (never BLEND) and baseColor/normal/ORM textures present & decodable
- Mesh upright height in [1.5m, 2.3m] and min_y near 0
"""

from __future__ import annotations

import argparse
import io
import json
import struct
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

MAX_FILE_BYTES = int(4.5 * 1024 * 1024)
MIN_TRIS = 9000
MAX_TRIS = 25000
WARN_MIN_TRIS = 12000
WARN_MAX_TRIS = 22000
MIN_HEIGHT = 1.5
MAX_HEIGHT = 2.3
MIN_Y_TOL = 0.06
WARN_MIN_Y_TOL = 0.02

HUMANOID_BONES = [
    "Root",
    "Hips",
    "Spine",
    "Spine1",
    "Spine2",
    "Neck",
    "Head",
    "LeftShoulder",
    "LeftUpperArm",
    "LeftForeArm",
    "LeftHand",
    "RightShoulder",
    "RightUpperArm",
    "RightForeArm",
    "RightHand",
    "LeftUpLeg",
    "LeftLeg",
    "LeftFoot",
    "LeftToeBase",
    "RightUpLeg",
    "RightLeg",
    "RightFoot",
    "RightToeBase",
]

PLAYABLE_CLIPS = [
    "idle",
    "run",
    "dodge_left",
    "dodge_right",
    "air_dodge_left",
    "air_dodge_right",
    "jump",
    "flip",
    "fast_fall",
    "slide",
    "web_swing",
    "wall_crawl",
    "free_fall",
    "attack",
    "counter",
    "flurry",
    "stumble",
    "ko",
    "tag_in",
]

VILLAIN_BOSS_CLIPS = [
    "boss_hover",
    "boss_attack",
    "boss_stagger",
]

VILLAIN_IDS = {"green_goblin", "the_spot", "doc_ock", "spiderman_2099"}

HERO_IDS = {
    "classic_spiderman",
    "miles_morales",
    "spider-gwen",
    "spiderman_noir",
    "iron_spider",
    "indian_spiderman",
}

EXPECTED_ROSTER = sorted(HERO_IDS | VILLAIN_IDS)

EXPECTED_EXTRA_BONES: dict[str, list[str]] = {
    "green_goblin": ["GliderRoot"],
    "iron_spider": [f"Waldo_{c}_{i}" for c in ("UL", "UR", "LL", "LR") for i in range(3)],
    "doc_ock": [f"Tentacle_{c}_{i}" for c in ("UL", "UR", "LL", "LR") for i in range(4)],
    "the_spot": ["SpotOrb"],
    "indian_spiderman": ["PropWebBangle"],
    "spiderman_noir": ["CoatBack_L", "CoatBack_R"],
}

DT = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
NC = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}


def load_glb(path: Path) -> tuple[dict[str, Any], bytes, int]:
    """Read glTF JSON chunk, binary buffer chunk, and total byte length."""
    raw = path.read_bytes()
    if len(raw) < 20:
        raise ValueError("File too small to be a valid GLB")
    magic, version, total_len = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Invalid GLB header: magic={magic!r}, version={version}")
    json_len, json_type = struct.unpack_from("<I4s", raw, 12)
    if json_type != b"JSON":
        raise ValueError(f"Expected JSON chunk, got {json_type!r}")
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    bin_offset = 20 + json_len
    if bin_offset + 8 <= len(raw):
        bin_len, bin_type = struct.unpack_from("<I4s", raw, bin_offset)
        if bin_type != b"BIN\0":
            raise ValueError(f"Expected BIN chunk, got {bin_type!r}")
        bin_data = raw[bin_offset + 8 : bin_offset + 8 + bin_len]
    else:
        bin_data = b""
    return gltf, bin_data, len(raw)


def read_accessor(gltf: dict[str, Any], bin_data: bytes, accessor_idx: int) -> np.ndarray:
    """Decode a glTF accessor into a (count, num_components) numpy array."""
    acc = gltf["accessors"][accessor_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    dtype = DT[acc["componentType"]]
    ncomp = NC[acc["type"]]
    count = acc["count"]
    item_size = np.dtype(dtype).itemsize
    base_off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride", 0)
    if stride in (0, item_size * ncomp):
        arr = np.frombuffer(bin_data, dtype=dtype, count=count * ncomp, offset=base_off)
        return arr.reshape(count, ncomp).copy()
    out = np.empty((count, ncomp), dtype=dtype)
    for i in range(count):
        off = base_off + i * stride
        out[i] = np.frombuffer(bin_data, dtype=dtype, count=ncomp, offset=off)
    return out


def texture_image_index(gltf: dict[str, Any], tex_info: dict[str, Any] | None) -> int | None:
    """Resolve image index from a glTF textureInfo dict, including EXT_texture_webp."""
    if not tex_info:
        return None
    tex_idx = tex_info.get("index")
    if tex_idx is None:
        return None
    tex = gltf["textures"][tex_idx]
    ext = tex.get("extensions", {})
    if "EXT_texture_webp" in ext and "source" in ext["EXT_texture_webp"]:
        return int(ext["EXT_texture_webp"]["source"])
    if "source" in tex:
        return int(tex["source"])
    return None


def decode_embedded_image(gltf: dict[str, Any], bin_data: bytes, image_idx: int) -> tuple[str, tuple[int, int]]:
    """Decode an embedded glTF image and return (mimeType, (width, height))."""
    img_info = gltf["images"][image_idx]
    mime = img_info.get("mimeType", "unknown")
    bv = gltf["bufferViews"][img_info["bufferView"]]
    off = bv.get("byteOffset", 0)
    img_bytes = bin_data[off : off + bv["byteLength"]]
    with Image.open(io.BytesIO(img_bytes)) as im:
        return mime, im.size


def clip_motion_metrics(gltf: dict[str, Any], bin_data: bytes, anim: dict[str, Any]) -> tuple[float, float, int]:
    """Return (duration_sec, max_channel_range, num_channels) for an animation clip."""
    samplers = anim.get("samplers", [])
    channels = anim.get("channels", [])
    max_t = 0.0
    max_range = 0.0
    for ch in channels:
        samp = samplers[ch["sampler"]]
        t_arr = read_accessor(gltf, bin_data, samp["input"])
        if len(t_arr):
            max_t = max(max_t, float(t_arr.max()))
        v_arr = read_accessor(gltf, bin_data, samp["output"]).astype(np.float64)
        if len(v_arr) == 0 or not np.isfinite(v_arr).all():
            return max_t, float("nan"), len(channels)
        path_name = ch["target"]["path"]
        if path_name == "rotation":
            # Measure max quaternion angular distance from frame 0
            q0 = v_arr[0]
            q0_n = q0 / max(np.linalg.norm(q0), 1e-12)
            norms = np.maximum(np.linalg.norm(v_arr, axis=1, keepdims=True), 1e-12)
            dots = np.clip(np.abs((v_arr / norms) @ q0_n), 0.0, 1.0)
            max_ang_deg = float(np.degrees(2.0 * np.arccos(dots)).max())
            # Scale angular motion so >= 1.5 deg counts as non-trivial
            max_range = max(max_range, max_ang_deg)
        elif path_name == "translation":
            span = float(np.linalg.norm(v_arr - v_arr[0], axis=1).max())
            max_range = max(max_range, span * 100.0)
        elif path_name == "scale":
            span = float(np.abs(v_arr - v_arr[0]).max())
            max_range = max(max_range, span * 50.0)
    return max_t, max_range, len(channels)


def _quat_to_mat3(q: np.ndarray) -> np.ndarray:
    """Convert glTF [x, y, z, w] quaternion to 3x3 rotation matrix."""
    x, y, z, w = q / max(float(np.linalg.norm(q)), 1e-12)
    return np.array(
        [
            [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w)],
            [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w)],
            [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y)],
        ],
        dtype=np.float64,
    )


def _check_flip_final_orientation(
    gltf: dict[str, Any],
    bin_data: bytes,
    anim: dict[str, Any],
    tol_deg: float = 1.0,
) -> tuple[dict[str, dict[str, float]], list[str]]:
    """Verify flip clip ends with Root/Hips/GliderRoot yaw and roll within ±tol_deg of 0°."""
    nodes = gltf.get("nodes", [])
    samplers = anim.get("samplers", [])
    report: dict[str, dict[str, float]] = {}
    errs: list[str] = []
    target_names = ("Root", "Hips", "GliderRoot")
    for ch in anim.get("channels", []):
        if ch.get("target", {}).get("path") != "rotation":
            continue
        node_idx = ch["target"]["node"]
        node = nodes[node_idx]
        name = node.get("name", "")
        if name not in target_names:
            continue
        samp = samplers[ch["sampler"]]
        v_arr = read_accessor(gltf, bin_data, samp["output"]).astype(np.float64)
        if len(v_arr) == 0 or not np.isfinite(v_arr).all():
            errs.append(f"flip_nan_end:{name}")
            continue
        q_rest = np.array(node.get("rotation", [0.0, 0.0, 0.0, 1.0]), dtype=np.float64)
        q_end = v_arr[-1]
        r_delta = _quat_to_mat3(q_end) @ _quat_to_mat3(q_rest).T
        fwd = r_delta @ np.array([0.0, 0.0, 1.0])
        up = r_delta @ np.array([0.0, 1.0, 0.0])
        yaw = float(np.degrees(np.arctan2(fwd[0], fwd[2])))
        pitch = float(np.degrees(np.arctan2(-fwd[1], np.hypot(fwd[0], fwd[2]))))
        roll = float(np.degrees(np.arctan2(-up[0], up[1])))
        report[name] = {"yaw": round(yaw, 3), "pitch": round(pitch, 3), "roll": round(roll, 3)}
        if abs(yaw) > tol_deg or abs(roll) > tol_deg:
            errs.append(f"flip_end_orientation:{name}(yaw={yaw:.2f},pitch={pitch:.2f},roll={roll:.2f})")
    return report, errs


def audit_file(
    path: Path,
    *,
    char_id_override: str | None = None,
    skip_extra_bones: bool = False,
    skip_boss_clips: bool = False,
    allow_static_clips: bool = False,
) -> dict[str, Any]:
    """Audit a single rigged GLB and return a structured result dict."""
    cid = char_id_override or path.stem
    errors: list[str] = []
    warnings: list[str] = []

    gltf, bin_data, file_bytes = load_glb(path)
    file_mb = file_bytes / (1024 * 1024)
    if file_bytes > MAX_FILE_BYTES:
        errors.append(f"file_size:{file_mb:.2f}MB>{MAX_FILE_BYTES / (1024 * 1024):.2f}MB")

    meshes = gltf.get("meshes", [])
    if not meshes:
        errors.append("no_meshes")
        return {"id": cid, "path": str(path), "ok": False, "errors": errors, "warnings": warnings}

    total_verts = 0
    total_tris = 0
    total_degen = 0
    zero_weight_verts = 0
    bad_weight_sums = 0
    missing_attrs: set[str] = set()
    nan_attrs: set[str] = set()
    tangent_ok = True
    all_positions: list[np.ndarray] = []

    required_attrs = ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0")
    for mesh in meshes:
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            for req in required_attrs:
                if req not in attrs:
                    missing_attrs.add(req)
            if "TANGENT" not in attrs:
                tangent_ok = False
                warnings.append("missing_tangent")
            else:
                tan = read_accessor(gltf, bin_data, attrs["TANGENT"])
                if not np.isfinite(tan).all():
                    nan_attrs.add("TANGENT")
                    tangent_ok = False
                else:
                    norms = np.linalg.norm(tan[:, :3], axis=1)
                    if norms.size and float(np.abs(norms - 1.0).max()) > 0.05:
                        warnings.append(f"tangent_norm_drift:{float(np.abs(norms - 1.0).max()):.3f}")

            for attr_name in ("POSITION", "NORMAL", "TEXCOORD_0", "WEIGHTS_0"):
                if attr_name in attrs:
                    arr = read_accessor(gltf, bin_data, attrs[attr_name])
                    if not np.isfinite(arr).all():
                        nan_attrs.add(attr_name)

            pos = read_accessor(gltf, bin_data, attrs["POSITION"])
            total_verts += len(pos)
            all_positions.append(pos)

            if "indices" in prim:
                idx = read_accessor(gltf, bin_data, prim["indices"]).reshape(-1, 3)
            else:
                idx = np.arange(len(pos), dtype=np.int64).reshape(-1, 3)
            total_tris += len(idx)

            degen_idx = ((idx[:, 0] == idx[:, 1]) | (idx[:, 1] == idx[:, 2]) | (idx[:, 0] == idx[:, 2])).sum()
            tri_p = pos[idx].astype(np.float64)
            areas = 0.5 * np.linalg.norm(np.cross(tri_p[:, 1] - tri_p[:, 0], tri_p[:, 2] - tri_p[:, 0]), axis=1)
            total_degen += int(degen_idx + (areas < 1e-12).sum())

            if "WEIGHTS_0" in attrs:
                w = read_accessor(gltf, bin_data, attrs["WEIGHTS_0"]).astype(np.float64)
                # Handle normalized uint8/uint16 weights if present
                w_acc = gltf["accessors"][attrs["WEIGHTS_0"]]
                if w_acc["componentType"] == 5121:
                    w = w / 255.0
                elif w_acc["componentType"] == 5123:
                    w = w / 65535.0
                wsum = w.sum(axis=1)
                zero_weight_verts += int((wsum < 0.01).sum())
                bad_weight_sums += int(((wsum < 0.98) | (wsum > 1.02)).sum())

    if missing_attrs:
        errors.append(f"missing_attrs:{sorted(missing_attrs)}")
    if nan_attrs:
        errors.append(f"nan_or_inf:{sorted(nan_attrs)}")
    if zero_weight_verts > 0:
        errors.append(f"zero_weight_verts:{zero_weight_verts}")
    if bad_weight_sums > 0:
        errors.append(f"bad_weight_sums:{bad_weight_sums}")
    if total_degen > 0:
        warnings.append(f"degenerate_tris:{total_degen}")

    if not (MIN_TRIS <= total_tris <= MAX_TRIS):
        errors.append(f"tris_out_of_range:{total_tris}")
    elif not (WARN_MIN_TRIS <= total_tris <= WARN_MAX_TRIS):
        warnings.append(f"tris_outside_target:{total_tris}")

    pts = np.vstack(all_positions) if all_positions else np.zeros((0, 3), np.float32)
    min_xyz = pts.min(axis=0) if len(pts) else np.zeros(3)
    max_xyz = pts.max(axis=0) if len(pts) else np.zeros(3)
    height = float(max_xyz[1] - min_xyz[1])
    min_y = float(min_xyz[1])
    if not (MIN_HEIGHT <= height <= MAX_HEIGHT):
        errors.append(f"height_out_of_range:{height:.3f}m")
    if abs(min_y) > MIN_Y_TOL:
        errors.append(f"min_y_off_ground:{min_y:.4f}m")
    elif abs(min_y) > WARN_MIN_Y_TOL:
        warnings.append(f"min_y_drift:{min_y:.4f}m")

    # Skeleton / nodes
    nodes = gltf.get("nodes", [])
    node_names = {n.get("name", "") for n in nodes}
    skins = gltf.get("skins", [])
    joint_names: set[str] = set()
    if skins:
        for sk in skins:
            for j in sk.get("joints", []):
                joint_names.add(nodes[j].get("name", ""))
    else:
        errors.append("no_skins")

    missing_humanoid = [b for b in HUMANOID_BONES if b not in joint_names and b not in node_names]
    if missing_humanoid:
        errors.append(f"missing_humanoid_bones:{missing_humanoid}")

    missing_extras: list[str] = []
    if not skip_extra_bones and cid in EXPECTED_EXTRA_BONES:
        missing_extras = [b for b in EXPECTED_EXTRA_BONES[cid] if b not in joint_names and b not in node_names]
        if missing_extras:
            errors.append(f"missing_extra_bones:{missing_extras}")

    # Animations
    anims = gltf.get("animations", [])
    anim_map: dict[str, dict[str, Any]] = {}
    for a in anims:
        name = a.get("name", "")
        anim_map[name] = a
    expected_clips = list(PLAYABLE_CLIPS)
    if cid in VILLAIN_IDS and not skip_boss_clips:
        expected_clips.extend(VILLAIN_BOSS_CLIPS)
    missing_clips = [c for c in expected_clips if c not in anim_map]
    if missing_clips:
        errors.append(f"missing_clips:{missing_clips}")

    static_clips: list[str] = []
    clip_durations: dict[str, float] = {}
    for cname in expected_clips:
        if cname not in anim_map:
            continue
        dur, motion, nch = clip_motion_metrics(gltf, bin_data, anim_map[cname])
        clip_durations[cname] = round(dur, 3)
        if np.isnan(motion):
            errors.append(f"clip_nan:{cname}")
        elif nch == 0 or dur < 0.05 or motion < 0.5:
            static_clips.append(f"{cname}(dur={dur:.2f},mot={motion:.2f})")
    if static_clips and not allow_static_clips:
        errors.append(f"static_clips:{static_clips}")

    flip_end: dict[str, dict[str, float]] = {}
    if "flip" in anim_map:
        flip_end, flip_errs = _check_flip_final_orientation(gltf, bin_data, anim_map["flip"], tol_deg=1.0)
        errors.extend(flip_errs)

    # Materials & Textures
    materials = gltf.get("materials", [])
    mat_reports: list[dict[str, Any]] = []
    if not materials:
        errors.append("no_materials")
    for mi, mat in enumerate(materials):
        alpha_mode = mat.get("alphaMode", "OPAQUE")
        if alpha_mode != "OPAQUE":
            errors.append(f"material_{mi}_alphaMode:{alpha_mode}")
        pbr = mat.get("pbrMetallicRoughness", {})
        slots = {
            "baseColor": texture_image_index(gltf, pbr.get("baseColorTexture")),
            "normal": texture_image_index(gltf, mat.get("normalTexture")),
            "orm": texture_image_index(gltf, pbr.get("metallicRoughnessTexture")),
            "emissive": texture_image_index(gltf, mat.get("emissiveTexture")),
        }
        for req_slot in ("baseColor", "normal", "orm"):
            if slots[req_slot] is None:
                errors.append(f"material_{mi}_missing_{req_slot}")
        tex_info_out: dict[str, Any] = {}
        for slot_name, img_idx in slots.items():
            if img_idx is None:
                continue
            try:
                mime, (w, h) = decode_embedded_image(gltf, bin_data, img_idx)
                tex_info_out[slot_name] = {"mime": mime, "size": [w, h]}
                if w > 1024 or h > 1024:
                    warnings.append(f"{slot_name}_gt_1024:{w}x{h}")
            except Exception as exc:
                errors.append(f"material_{mi}_bad_{slot_name}_image:{exc}")
        mat_reports.append({
            "name": mat.get("name", f"mat_{mi}"),
            "alphaMode": alpha_mode,
            "doubleSided": bool(mat.get("doubleSided", False)),
            "textures": tex_info_out,
        })

    return {
        "id": cid,
        "path": str(path),
        "ok": len(errors) == 0,
        "size_mb": round(file_mb, 3),
        "verts": total_verts,
        "tris": total_tris,
        "degenerate_tris": total_degen,
        "height_m": round(height, 3),
        "min_y_m": round(min_y, 4),
        "bbox_min": [round(float(v), 3) for v in min_xyz],
        "bbox_max": [round(float(v), 3) for v in max_xyz],
        "tangents": tangent_ok,
        "zero_weight_verts": zero_weight_verts,
        "bad_weight_sums": bad_weight_sums,
        "joints_count": len(joint_names),
        "clips_count": len(anim_map),
        "clip_durations": clip_durations,
        "flip_end_deg": flip_end,
        "materials": mat_reports,
        "errors": errors,
        "warnings": warnings,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate rigged SpiderDash GLBs.")
    parser.add_argument("glbs", nargs="+", help="GLB file path(s) to validate")
    parser.add_argument("--char-id", default=None, help="Override character ID (when auditing single file)")
    parser.add_argument("--pretty", action="store_true", help="Pretty-print JSON output")
    parser.add_argument("--skip-extra-bones", action="store_true", help="Skip character-specific extra bone checks")
    parser.add_argument("--skip-boss-clips", action="store_true", help="Skip villain boss clip checks")
    args = parser.parse_args(argv)

    all_ok = True
    for raw_path in args.glbs:
        p = Path(raw_path)
        if not p.exists():
            print(json.dumps({"id": p.stem, "path": str(p), "ok": False, "errors": ["file_not_found"]}))
            all_ok = False
            continue
        res = audit_file(
            p,
            char_id_override=args.char_id if len(args.glbs) == 1 else None,
            skip_extra_bones=args.skip_extra_bones,
            skip_boss_clips=args.skip_boss_clips,
        )
        prefix = "PASS" if res["ok"] else "FAIL"
        if args.pretty:
            print(f"=== {prefix} {res['id']} ===")
            print(json.dumps(res, indent=2))
        else:
            print(f"{prefix} {json.dumps(res)}")
        if not res["ok"]:
            all_ok = False
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
