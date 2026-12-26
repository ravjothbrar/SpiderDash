#!/usr/bin/env python3
"""Shared rigging, decimation, anatomical skinning, A-pose unfolding, and GLB optimization framework.

Designed for two execution contexts:
1. Imported by character rigging scripts under `.venv/bin/python` (numpy/scipy/PIL/trimesh/pygltflib).
2. Self-invoked internally by `/usr/bin/blender --background --python tools/rigging/common.py -- ...`
   for Blender 4.0 weld/decimate, armature construction, dual-quaternion A-pose unfolding,
   animation baking (`animations.py`), and GLB export.

Sacred visual invariant:
Original embedded PBR textures (`baseColorTexture` sRGB, `normalTexture` linear,
`metallicRoughnessTexture` linear, `emissiveTexture` sRGB) and UV coordinates are
ALWAYS preserved from the source GLB. Albedo/emissive are Lanczos-resized to <=1024px
WebP q=92; normal/ORM are ALWAYS lossless PNG (or lossless WebP if needed for size).
"""

from __future__ import annotations

import io
import json
import math
import os
import struct
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

# Detect whether we are running inside Blender's bundled Python
IN_BLENDER = "bpy" in sys.modules or os.path.basename(sys.executable).startswith("blender")

RIGGING_DIR = Path(__file__).resolve().parent
REPO_ROOT = RIGGING_DIR.parent.parent
SOURCE_MODELS_DIR = REPO_ROOT / ".source-models" / "models"
PUBLIC_MODELS_DIR = REPO_ROOT / "public" / "models"
WORK_DIR = RIGGING_DIR / "work"
BLENDER_BIN = Path("/usr/bin/blender")
VENV_SITE_PACKAGES = REPO_ROOT / ".venv" / "lib" / "python3.12" / "site-packages"

HUMANOID_BONES: tuple[str, ...] = (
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
)

DEFAULT_BONE_PARENTS: dict[str, str | None] = {
    "Root": None,
    "Hips": "Root",
    "Spine": "Hips",
    "Spine1": "Spine",
    "Spine2": "Spine1",
    "Neck": "Spine2",
    "Head": "Neck",
    "LeftShoulder": "Spine2",
    "LeftUpperArm": "LeftShoulder",
    "LeftForeArm": "LeftUpperArm",
    "LeftHand": "LeftForeArm",
    "RightShoulder": "Spine2",
    "RightUpperArm": "RightShoulder",
    "RightForeArm": "RightUpperArm",
    "RightHand": "RightForeArm",
    "LeftUpLeg": "Hips",
    "LeftLeg": "LeftUpLeg",
    "LeftFoot": "LeftLeg",
    "LeftToeBase": "LeftFoot",
    "RightUpLeg": "Hips",
    "RightLeg": "RightUpLeg",
    "RightFoot": "RightLeg",
    "RightToeBase": "RightFoot",
    "GliderRoot": "Root",
    "SpotOrb": "Spine2",
    "PropWebBangle": "Spine2",
    "CoatBack_L": "Hips",
    "CoatBack_R": "Hips",
}
for _corner in ("UL", "UR", "LL", "LR"):
    DEFAULT_BONE_PARENTS[f"Waldo_{_corner}_0"] = "Spine2"
    DEFAULT_BONE_PARENTS[f"Waldo_{_corner}_1"] = f"Waldo_{_corner}_0"
    DEFAULT_BONE_PARENTS[f"Waldo_{_corner}_2"] = f"Waldo_{_corner}_1"
    DEFAULT_BONE_PARENTS[f"Tentacle_{_corner}_0"] = "Spine1"
    DEFAULT_BONE_PARENTS[f"Tentacle_{_corner}_1"] = f"Tentacle_{_corner}_0"
    DEFAULT_BONE_PARENTS[f"Tentacle_{_corner}_2"] = f"Tentacle_{_corner}_1"
    DEFAULT_BONE_PARENTS[f"Tentacle_{_corner}_3"] = f"Tentacle_{_corner}_2"

DEFAULT_BONE_REGIONS: dict[str, str] = {
    "Root": "torso",
    "Hips": "torso",
    "Spine": "torso",
    "Spine1": "torso",
    "Spine2": "torso",
    "Neck": "head",
    "Head": "head",
    "LeftShoulder": "torso",
    "LeftUpperArm": "left_arm",
    "LeftForeArm": "left_arm",
    "LeftHand": "left_arm",
    "RightShoulder": "torso",
    "RightUpperArm": "right_arm",
    "RightForeArm": "right_arm",
    "RightHand": "right_arm",
    "LeftUpLeg": "left_leg",
    "LeftLeg": "left_leg",
    "LeftFoot": "left_leg",
    "LeftToeBase": "left_leg",
    "RightUpLeg": "right_leg",
    "RightLeg": "right_leg",
    "RightFoot": "right_leg",
    "RightToeBase": "right_leg",
    "CoatBack_L": "coat_back_l",
    "CoatBack_R": "coat_back_r",
    "GliderRoot": "glider",
    "SpotOrb": "spot_orb",
    "PropWebBangle": "web_bangle",
}

REGION_ALLOWED_BONES: dict[str, tuple[str, ...]] = {
    "torso": ("Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder", "Neck"),
    "head": ("Neck", "Head", "Spine2"),
    "left_arm": ("LeftShoulder", "LeftUpperArm", "LeftForeArm", "LeftHand", "Spine2"),
    "right_arm": ("RightShoulder", "RightUpperArm", "RightForeArm", "RightHand", "Spine2"),
    "left_leg": ("Hips", "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"),
    "right_leg": ("Hips", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"),
    "coat_back_l": ("CoatBack_L", "Hips", "Spine"),
    "coat_back_r": ("CoatBack_R", "Hips", "Spine"),
}

VILLAIN_IDS = frozenset({"green_goblin", "the_spot", "doc_ock", "spiderman_2099"})

MAX_OUTPUT_BYTES = int(4.5 * 1024 * 1024)

if not IN_BLENDER:
    import numpy as np
    from PIL import Image
    from scipy.sparse import coo_matrix, diags
    from scipy.sparse.csgraph import connected_components
    from scipy.spatial import cKDTree

    DT = {
        5120: np.int8,
        5121: np.uint8,
        5122: np.int16,
        5123: np.uint16,
        5125: np.uint32,
        5126: np.float32,
    }
    NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


# ---------------------------------------------------------------------------
# Data contracts
# ---------------------------------------------------------------------------

@dataclass
class MeshPart:
    name: str
    positions: Any  # (V, 3) float32
    normals: Any    # (V, 3) float32
    uvs: Any        # (V, 2) float32
    tangents: Any   # (V, 4) float32 | None
    indices: Any    # (F, 3) uint32


@dataclass
class SourceGLB:
    path: Path
    gltf: dict[str, Any]
    bin_data: bytes
    parts: list[MeshPart]
    material: dict[str, Any]
    images: dict[str, Any]  # 'albedo'|'normal'|'orm'|'emissive' -> PIL.Image (RGB)

    @property
    def primary(self) -> MeshPart:
        return self.parts[0]


@dataclass
class RigSpec:
    char_id: str
    source_glb: Path
    output_glb: Path
    work_dir: Path | None = None
    prep_glb: Path | None = None
    target_tris: int = 17500
    part_tri_budgets: dict[str, int] | None = None
    head_center: tuple[float, float, float] | None = None
    head_radius: float = 0.14
    head_inflate_k: float = 3.0
    target_height: float = 1.80
    landmarks: dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]] | None = None
    bone_parents: dict[str, str | None] | None = None
    vert_regions_fn: Callable[[Any, Any, dict[str, tuple[Any, Any]]], Any] | None = None
    bone_regions: dict[str, str] | None = None
    rigid_part_bones: dict[str, str] | None = None
    chain_part_bones: dict[str, list[str]] | None = None
    smooth_iters: int = 8
    post_weights_fn: Callable[[Any, Any, list[str], Any, Any], Any] | None = None
    unfold_pose: dict[str, tuple[float, float, float]] | str | None = None
    realign_after_unfold: bool = True
    center_on_hips: bool = False
    anim_profile: dict[str, Any] = field(default_factory=dict)
    double_sided: bool = False
    max_tex_size: int = 1024
    albedo_max_tex_size: int | None = None
    albedo_webp_quality: int = 92
    use_lossless_webp_maps: bool = False
    skip_weld_parts: set[str] | None = None


# ---------------------------------------------------------------------------
# Pure venv GLB / geometry / UV / skinning helpers
# ---------------------------------------------------------------------------

def _unit(v: Any) -> Any:
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)


def _read_glb_chunks(path: Path) -> tuple[dict[str, Any], bytes]:
    raw = path.read_bytes()
    magic, version, _ = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"Invalid GLB: {path}")
    json_len, json_type = struct.unpack_from("<I4s", raw, 12)
    assert json_type == b"JSON"
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<I4s", raw, bin_off)
    assert bin_type == b"BIN\0"
    return gltf, raw[bin_off + 8 : bin_off + 8 + bin_len]


def _write_glb_chunks(path: Path, gltf: dict[str, Any], bin_bytes: bytes | bytearray) -> None:
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    b = bytearray(bin_bytes)
    b += b"\0" * (-len(b) % 4)
    total = 12 + 8 + len(js) + 8 + len(b)
    header = struct.pack("<4sII", b"glTF", 2, total)
    j_hdr = struct.pack("<I4s", len(js), b"JSON")
    b_hdr = struct.pack("<I4s", len(b), b"BIN\0")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header + j_hdr + js + b_hdr + bytes(b))


def _read_accessor(gltf: dict[str, Any], bin_data: bytes, idx: int) -> Any:
    acc = gltf["accessors"][idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    dt = DT[acc["componentType"]]
    nc = NC[acc["type"]]
    cnt = acc["count"]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride", 0)
    esz = np.dtype(dt).itemsize
    if stride in (0, esz * nc):
        return np.frombuffer(bin_data, dtype=dt, count=cnt * nc, offset=off).reshape(cnt, nc).copy()
    out = np.empty((cnt, nc), dtype=dt)
    for i in range(cnt):
        out[i] = np.frombuffer(bin_data, dtype=dt, count=nc, offset=off + i * stride)
    return out


def _tex_image_idx(gltf: dict[str, Any], tex_info: dict[str, Any] | None) -> int | None:
    if not tex_info:
        return None
    tex = gltf["textures"][tex_info["index"]]
    ext = tex.get("extensions", {})
    if "EXT_texture_webp" in ext and "source" in ext["EXT_texture_webp"]:
        return int(ext["EXT_texture_webp"]["source"])
    if "source" in tex:
        return int(tex["source"])
    return None


def load_source_glb(path: Path | str) -> SourceGLB:
    """Load a static or multi-part GLB including exact PBR arrays and RGB textures."""
    p = Path(path)
    gltf, bin_data = _read_glb_chunks(p)
    parts: list[MeshPart] = []

    # Map mesh index -> node name for clean part naming
    mesh_node_name: dict[int, str] = {}
    for node in gltf.get("nodes", []):
        if "mesh" in node and node["mesh"] not in mesh_node_name:
            mesh_node_name[node["mesh"]] = node.get("name", f"Part_{node['mesh']}")

    for mi, mesh in enumerate(gltf.get("meshes", [])):
        base_name = mesh_node_name.get(mi, mesh.get("name", f"Part_{mi}"))
        prims = mesh.get("primitives", [])
        for pi, prim in enumerate(prims):
            attrs = prim["attributes"]
            pos = _read_accessor(gltf, bin_data, attrs["POSITION"]).astype(np.float32)
            nrm = (
                _read_accessor(gltf, bin_data, attrs["NORMAL"]).astype(np.float32)
                if "NORMAL" in attrs
                else np.zeros_like(pos)
            )
            uv = (
                _read_accessor(gltf, bin_data, attrs["TEXCOORD_0"]).astype(np.float32)
                if "TEXCOORD_0" in attrs
                else np.zeros((len(pos), 2), np.float32)
            )
            tan = (
                _read_accessor(gltf, bin_data, attrs["TANGENT"]).astype(np.float32)
                if "TANGENT" in attrs
                else None
            )
            idx = (
                _read_accessor(gltf, bin_data, prim["indices"]).reshape(-1, 3).astype(np.uint32)
                if "indices" in prim
                else np.arange(len(pos), dtype=np.uint32).reshape(-1, 3)
            )
            name = base_name if len(prims) == 1 else f"{base_name}_{pi}"
            parts.append(MeshPart(name=name, positions=pos, normals=nrm, uvs=uv, tangents=tan, indices=idx))

    mat = gltf.get("materials", [{}])[0]
    pbr = mat.get("pbrMetallicRoughness", {})
    slot_map = {
        "albedo": _tex_image_idx(gltf, pbr.get("baseColorTexture")),
        "orm": _tex_image_idx(gltf, pbr.get("metallicRoughnessTexture")),
        "normal": _tex_image_idx(gltf, mat.get("normalTexture")),
        "emissive": _tex_image_idx(gltf, mat.get("emissiveTexture")),
    }
    images: dict[str, Any] = {}
    for slot, img_idx in slot_map.items():
        if img_idx is None:
            continue
        im_meta = gltf["images"][img_idx]
        bv = gltf["bufferViews"][im_meta["bufferView"]]
        off = bv.get("byteOffset", 0)
        raw_img = bin_data[off : off + bv["byteLength"]]
        images[slot] = Image.open(io.BytesIO(raw_img)).convert("RGB").copy()

    return SourceGLB(path=p, gltf=gltf, bin_data=bin_data, parts=parts, material=mat, images=images)


def save_static_glb(
    path: Path | str,
    parts: list[MeshPart],
    images: dict[str, Any] | None = None,
    material: dict[str, Any] | None = None,
) -> Path:
    """Write one or more static MeshParts into a clean glTF 2.0 binary GLB."""
    out = Path(path)
    buf = bytearray()
    buffer_views: list[dict[str, Any]] = []
    accessors: list[dict[str, Any]] = []

    def add_bv(data: bytes, target: int | None = None) -> int:
        pad = (-len(buf)) % 4
        if pad:
            buf.extend(b"\0" * pad)
        off = len(buf)
        buf.extend(data)
        bv: dict[str, Any] = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        buffer_views.append(bv)
        return len(buffer_views) - 1

    def add_acc(arr: Any, comp_type: int, acc_type: str, target: int | None = None, minmax: bool = False) -> int:
        arr_c = np.ascontiguousarray(arr)
        bv_idx = add_bv(arr_c.tobytes(), target=target)
        acc: dict[str, Any] = {
            "bufferView": bv_idx,
            "componentType": comp_type,
            "count": len(arr_c),
            "type": acc_type,
        }
        if minmax and len(arr_c):
            acc["min"] = arr_c.min(axis=0).astype(float).tolist()
            acc["max"] = arr_c.max(axis=0).astype(float).tolist()
        accessors.append(acc)
        return len(accessors) - 1

    gltf_images: list[dict[str, Any]] = []
    gltf_textures: list[dict[str, Any]] = []
    gltf_samplers = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
    mat_out: dict[str, Any] = {"name": "CharacterPBR", "pbrMetallicRoughness": {"metallicFactor": 1.0, "roughnessFactor": 1.0}}
    if material:
        for k in ("name", "emissiveFactor", "doubleSided"):
            if k in material:
                mat_out[k] = material[k]
        pbr_src = material.get("pbrMetallicRoughness", {})
        for k in ("baseColorFactor", "metallicFactor", "roughnessFactor"):
            if k in pbr_src:
                mat_out["pbrMetallicRoughness"][k] = pbr_src[k]

    if images:
        for slot in ("emissive", "normal", "orm", "albedo"):
            if slot not in images:
                continue
            im = images[slot]
            bio = io.BytesIO()
            im.save(bio, "PNG")
            bv_idx = add_bv(bio.getvalue())
            img_idx = len(gltf_images)
            gltf_images.append({"bufferView": bv_idx, "mimeType": "image/png"})
            tex_idx = len(gltf_textures)
            gltf_textures.append({"sampler": 0, "source": img_idx})
            if slot == "albedo":
                mat_out["pbrMetallicRoughness"]["baseColorTexture"] = {"index": tex_idx}
            elif slot == "orm":
                mat_out["pbrMetallicRoughness"]["metallicRoughnessTexture"] = {"index": tex_idx}
            elif slot == "normal":
                mat_out["normalTexture"] = {"index": tex_idx}
            elif slot == "emissive":
                mat_out["emissiveTexture"] = {"index": tex_idx}
                mat_out.setdefault("emissiveFactor", [1.0, 1.0, 1.0])

    meshes: list[dict[str, Any]] = []
    nodes: list[dict[str, Any]] = []
    for part in parts:
        pos = np.asarray(part.positions, np.float32)
        nrm = np.asarray(part.normals, np.float32)
        uv = np.asarray(part.uvs, np.float32)
        idx = np.asarray(part.indices, np.uint32).reshape(-1, 3)
        attrs: dict[str, int] = {
            "POSITION": add_acc(pos, 5126, "VEC3", target=34962, minmax=True),
            "NORMAL": add_acc(nrm, 5126, "VEC3", target=34962),
            "TEXCOORD_0": add_acc(uv, 5126, "VEC2", target=34962),
        }
        if part.tangents is not None:
            attrs["TANGENT"] = add_acc(np.asarray(part.tangents, np.float32), 5126, "VEC4", target=34962)
        ind_acc = add_acc(idx.reshape(-1, 1), 5125, "SCALAR", target=34963)
        meshes.append({"name": part.name, "primitives": [{"attributes": attrs, "indices": ind_acc, "material": 0}]})
        nodes.append({"name": part.name, "mesh": len(meshes) - 1})

    gltf: dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "SpiderDash rig-framework"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": [mat_out],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(buf)}],
    }
    if gltf_images:
        gltf["samplers"] = gltf_samplers
        gltf["images"] = gltf_images
        gltf["textures"] = gltf_textures
    _write_glb_chunks(out, gltf, buf)
    return out


def compute_tangents(positions: Any, normals: Any, uvs: Any, indices: Any) -> Any:
    """Compute orthogonalized MikkTSpace-style (N, 4) float32 tangents."""
    p = np.asarray(positions, np.float64)
    n = _unit(np.asarray(normals, np.float64))
    uv = np.asarray(uvs, np.float64)
    f = np.asarray(indices, np.int64).reshape(-1, 3)

    tri = p[f]
    uvt = uv[f]
    e1 = tri[:, 1] - tri[:, 0]
    e2 = tri[:, 2] - tri[:, 0]
    d1 = uvt[:, 1] - uvt[:, 0]
    d2 = uvt[:, 2] - uvt[:, 0]
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    area = np.linalg.norm(np.cross(e1, e2), axis=1, keepdims=True)
    sign = np.where(det >= 0.0, 1.0, -1.0)[:, None]
    t_raw = _unit((e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * sign) * area
    b_raw = _unit((e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * sign) * area

    acc_t = np.zeros_like(p)
    acc_b = np.zeros_like(p)
    for k in range(3):
        np.add.at(acc_t, f[:, k], t_raw)
        np.add.at(acc_b, f[:, k], b_raw)

    t = acc_t - n * (acc_t * n).sum(axis=1, keepdims=True)
    bad = np.linalg.norm(t, axis=1) < 1e-10
    if bad.any():
        alt_axis = np.where(np.abs(n[:, :1]) > 0.9, [[0.0, 1.0, 0.0]], [[1.0, 0.0, 0.0]])
        t[bad] = np.cross(n[bad], alt_axis[bad])
    t = _unit(t)
    w = np.where((np.cross(n, t) * acc_b).sum(axis=1) < 0.0, -1.0, 1.0)
    return np.c_[t, w].astype(np.float32)


def weld_vertices(positions: Any, indices: Any, tol: float = 1e-6) -> tuple[Any, Any, Any]:
    """Weld coincident vertices (e.g. UV seams) cleanly without high RAM usage."""
    p = np.asarray(positions, np.float64)
    f = np.asarray(indices, np.int64).reshape(-1, 3)
    if tol > 0:
        q = np.round(p / tol).astype(np.int64)
        _, first_idx, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
        welded_p = p[first_idx].astype(np.float32)
    else:
        welded_p, inv = np.unique(p.astype(np.float32), axis=0, return_inverse=True)
    return welded_p, inv.reshape(-1), inv.reshape(-1)[f]


def find_connected_components(positions: Any, indices: Any) -> tuple[Any, Any, list[int]]:
    """Return (face_labels, vert_labels, sorted_face_counts) after exact position welding."""
    u, inv, w = weld_vertices(positions, indices, tol=1e-6)
    e = np.vstack([w[:, [0, 1]], w[:, [1, 2]], w[:, [2, 0]]])
    adj = coo_matrix((np.ones(len(e), np.int8), (e[:, 0], e[:, 1])), shape=(len(u), len(u)))
    _, u_lab = connected_components(adj, directed=False)
    v_lab = u_lab[inv]
    f_lab = u_lab[w[:, 0]]
    counts = np.sort(np.bincount(f_lab))[::-1]
    counts = counts[counts > 0].tolist()
    return f_lab, v_lab, counts


def slice_stats(positions: Any, y_min: float | None = None, y_max: float | None = None, n_slices: int = 36) -> list[dict[str, float]]:
    """Compute horizontal Y-slice bounding statistics for anatomical joint detection."""
    p = np.asarray(positions, np.float64)
    lo = float(p[:, 1].min()) if y_min is None else y_min
    hi = float(p[:, 1].max()) if y_max is None else y_max
    edges = np.linspace(lo, hi, n_slices + 1)
    out: list[dict[str, float]] = []
    for i in range(n_slices):
        m = (p[:, 1] >= edges[i]) & (p[:, 1] < edges[i + 1])
        yc = 0.5 * (edges[i] + edges[i + 1])
        if not m.any():
            out.append({"y": yc, "count": 0, "x_min": 0.0, "x_max": 0.0, "width": 0.0, "z_min": 0.0, "z_max": 0.0, "depth": 0.0})
            continue
        q = p[m]
        out.append({
            "y": round(yc, 4),
            "count": int(m.sum()),
            "x_min": round(float(q[:, 0].min()), 4),
            "x_max": round(float(q[:, 0].max()), 4),
            "x_center": round(float(q[:, 0].mean()), 4),
            "width": round(float(np.ptp(q[:, 0])), 4),
            "z_min": round(float(q[:, 2].min()), 4),
            "z_max": round(float(q[:, 2].max()), 4),
            "z_center": round(float(q[:, 2].mean()), 4),
            "depth": round(float(np.ptp(q[:, 2])), 4),
        })
    return out


def cap_uv_from_border(uvs: Any, border_vert_indices: Any, target_xyz: Any = None, positions: Any = None) -> Any:
    """Pick a valid UV coordinate from border vertices (never blank/white) for seam caps."""
    uv_b = np.asarray(uvs, np.float64)[np.asarray(border_vert_indices, np.int64)]
    if len(uv_b) == 0:
        return np.array([0.5, 0.5], dtype=np.float32)
    if target_xyz is not None and positions is not None:
        pb = np.asarray(positions, np.float64)[np.asarray(border_vert_indices, np.int64)]
        nearest = int(np.argmin(np.linalg.norm(pb - np.asarray(target_xyz, np.float64), axis=1)))
        return uv_b[nearest].astype(np.float32)
    # Use the border vertex closest to median UV so it stays strictly inside the UV island!
    med = np.median(uv_b, axis=0)
    idx = int(np.argmin(np.linalg.norm(uv_b - med, axis=1)))
    return uv_b[idx].astype(np.float32)


def build_humanoid_joints(pts: dict[str, tuple[float, float, float]]) -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    """Convert concise landmark points dict into the 23 canonical (head, tail) bone segments.

    Required keys in `pts`:
      hips, spine, spine1, spine2, neck, head, head_top,
      l_clavicle, l_shoulder, l_elbow, l_wrist, l_hand_tip,
      r_clavicle, r_shoulder, r_elbow, r_wrist, r_hand_tip,
      l_hip, l_knee, l_ankle, l_toe, l_toe_tip,
      r_hip, r_knee, r_ankle, r_toe, r_toe_tip
    """
    t = lambda k: tuple(float(v) for v in pts[k])
    hips = t("hips")
    root_h = (hips[0], 0.0, hips[2])
    root_t = (hips[0], 0.12, hips[2])
    return {
        "Root": (root_h, root_t),
        "Hips": (hips, t("spine")),
        "Spine": (t("spine"), t("spine1")),
        "Spine1": (t("spine1"), t("spine2")),
        "Spine2": (t("spine2"), t("neck")),
        "Neck": (t("neck"), t("head")),
        "Head": (t("head"), t("head_top")),
        "LeftShoulder": (t("l_clavicle"), t("l_shoulder")),
        "LeftUpperArm": (t("l_shoulder"), t("l_elbow")),
        "LeftForeArm": (t("l_elbow"), t("l_wrist")),
        "LeftHand": (t("l_wrist"), t("l_hand_tip")),
        "RightShoulder": (t("r_clavicle"), t("r_shoulder")),
        "RightUpperArm": (t("r_shoulder"), t("r_elbow")),
        "RightForeArm": (t("r_elbow"), t("r_wrist")),
        "RightHand": (t("r_wrist"), t("r_hand_tip")),
        "LeftUpLeg": (t("l_hip"), t("l_knee")),
        "LeftLeg": (t("l_knee"), t("l_ankle")),
        "LeftFoot": (t("l_ankle"), t("l_toe")),
        "LeftToeBase": (t("l_toe"), t("l_toe_tip")),
        "RightUpLeg": (t("r_hip"), t("r_knee")),
        "RightLeg": (t("r_knee"), t("r_ankle")),
        "RightFoot": (t("r_ankle"), t("r_toe")),
        "RightToeBase": (t("r_toe"), t("r_toe_tip")),
    }


def detect_humanoid_landmarks(positions: Any) -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    """Automatically estimate 23 humanoid joints for an upright A-pose glTF Y-up character."""
    p = np.asarray(positions, np.float64)
    y_min = float(p[:, 1].min())
    y_max = float(p[:, 1].max())
    h = y_max - y_min
    ny = lambda frac: y_min + frac * h

    def band(f0: float, f1: float, x_mask: Any = None) -> Any:
        m = (p[:, 1] >= ny(f0)) & (p[:, 1] <= ny(f1))
        if x_mask is not None:
            m &= x_mask
        return p[m]

    cx = float(np.median(band(0.45, 0.72)[:, 0])) if len(band(0.45, 0.72)) else 0.0
    cz = float(np.median(band(0.45, 0.72)[:, 2])) if len(band(0.45, 0.72)) else 0.0

    # Find torso core width near upper chest/waist to distinguish arms from torso
    waist_band = band(0.55, 0.62)
    core_w = float(np.percentile(np.abs(waist_band[:, 0] - cx), 55)) if len(waist_band) else 0.08 * h
    arm_sep = max(core_w * 1.12, 0.085 * h)

    # Also detect leg span from ankle/calf region (never polluted by hanging hands!)
    calf_band = band(0.10, 0.24)
    leg_max_x = float(np.percentile(np.abs(calf_band[:, 0] - cx), 98)) if len(calf_band) else 0.11 * h
    leg_x_limit = max(leg_max_x * 1.25, 0.095 * h)
    # Better arm separation: mid-thigh/lower-torso outer boundary uses min of waist and narrow band
    chest_band = band(0.68, 0.75)
    if len(chest_band):
        # Histogram gap between torso and arm around y=0.60..0.72H finds exact inner armpit clearance
        arm_band = band(0.62, 0.72)
        abs_x = np.sort(np.abs(arm_band[:, 0] - cx))
        gap_sep = None
        for q_lo, q_hi in zip(abs_x[:-1], abs_x[1:]):
            if q_lo > 0.045 * h and q_hi < 0.15 * h and (q_hi - q_lo) > 0.012 * h:
                gap_sep = 0.5 * (q_lo + q_hi)
                break
        if gap_sep is not None:
            arm_sep = gap_sep

    def side_arm(sign: float) -> tuple[Any, Any, Any, Any]:
        sh_pts = band(0.79, 0.84, (p[:, 0] - cx) * sign > 0.05 * h)
        if len(sh_pts):
            sh_x = float(np.percentile(sh_pts[:, 0], 68 if sign > 0 else 32))
            sh_y = ny(0.81)
            sh_z = float(np.median(sh_pts[:, 2]))
        else:
            sh_x, sh_y, sh_z = cx + sign * 0.11 * h, ny(0.81), cz
        sh = np.array([sh_x, sh_y, sh_z])

        arm_mask = ((p[:, 0] - cx) * sign > arm_sep) & (p[:, 1] > ny(0.32)) & (p[:, 1] < ny(0.83))
        arm_pts = p[arm_mask]
        if len(arm_pts) > 20:
            dist = np.linalg.norm(arm_pts - sh, axis=1)
            tip_pts = arm_pts[dist >= np.percentile(dist, 92)]
            hand_tip = np.median(tip_pts, axis=0)
            wrist = sh + (hand_tip - sh) * 0.84
            mid = sh + (wrist - sh) * 0.50
            near_el = arm_pts[np.linalg.norm(arm_pts - mid, axis=1) < 0.055 * h]
            elbow = np.median(near_el, axis=0) if len(near_el) >= 5 else mid
        else:
            elbow = np.array([cx + sign * 0.16 * h, ny(0.66), cz])
            wrist = np.array([cx + sign * 0.20 * h, ny(0.51), cz + 0.02 * h])
            hand_tip = np.array([cx + sign * 0.22 * h, ny(0.44), cz + 0.03 * h])
        return sh, elbow, wrist, hand_tip

    def side_leg(sign: float) -> tuple[Any, Any, Any, Any, Any]:
        # Strictly exclude hanging arms/hands laterally using leg_x_limit and lower thigh band
        leg_mask = ((p[:, 0] - cx) * sign > 0.004 * h) & (np.abs(p[:, 0] - cx) < leg_x_limit)
        thigh = band(0.33, 0.42, leg_mask)
        if len(thigh) < 10:
            thigh = band(0.30, 0.46, leg_mask)
        knee_b = band(0.24, 0.30, leg_mask)
        ankle_b = band(0.04, 0.09, leg_mask)
        foot_b = band(0.0, 0.035, leg_mask)
        hip_x = float(np.median(thigh[:, 0])) if len(thigh) else cx + sign * 0.055 * h
        hip_z = float(np.median(thigh[:, 2])) if len(thigh) else cz
        hip = np.array([hip_x, ny(0.485), hip_z])
        knee = np.median(knee_b, axis=0) if len(knee_b) else np.array([hip_x, ny(0.27), hip_z])
        knee[1] = ny(0.27)
        ankle = np.median(ankle_b, axis=0) if len(ankle_b) else np.array([hip_x, ny(0.055), hip_z])
        ankle[1] = ny(0.055)
        if len(foot_b):
            z_front = float(np.percentile(foot_b[:, 2], 95))
            toe_x = float(np.median(foot_b[foot_b[:, 2] >= np.percentile(foot_b[:, 2], 70), 0]))
            toe = np.array([toe_x, ny(0.018), ankle[2] + 0.58 * (z_front - ankle[2])])
            toe_tip = np.array([toe_x, ny(0.014), z_front])
        else:
            toe = np.array([ankle[0], ny(0.018), ankle[2] + 0.07 * h])
            toe_tip = np.array([ankle[0], ny(0.014), ankle[2] + 0.12 * h])
        return hip, knee, ankle, toe, toe_tip

    l_sh, l_el, l_wr, l_ht = side_arm(1.0)
    r_sh, r_el, r_wr, r_ht = side_arm(-1.0)
    l_hip, l_kn, l_an, l_toe, l_tt = side_leg(1.0)
    r_hip, r_kn, r_an, r_toe, r_tt = side_leg(-1.0)

    head_b = band(0.88, 0.99)
    hx = float(np.median(head_b[:, 0])) if len(head_b) else cx
    hz = float(np.median(head_b[:, 2])) if len(head_b) else cz
    neck_b = band(0.83, 0.88)
    nz = float(np.median(neck_b[:, 2])) if len(neck_b) else hz

    pts = {
        "hips": (cx, ny(0.51), cz),
        "spine": (cx, ny(0.58), cz),
        "spine1": (cx, ny(0.67), cz),
        "spine2": (cx, ny(0.76), cz),
        "neck": (hx, ny(0.84), nz),
        "head": (hx, ny(0.88), hz),
        "head_top": (hx, ny(0.995), hz),
        "l_clavicle": (cx + 0.025 * h, ny(0.81), cz),
        "l_shoulder": tuple(l_sh),
        "l_elbow": tuple(l_el),
        "l_wrist": tuple(l_wr),
        "l_hand_tip": tuple(l_ht),
        "r_clavicle": (cx - 0.025 * h, ny(0.81), cz),
        "r_shoulder": tuple(r_sh),
        "r_elbow": tuple(r_el),
        "r_wrist": tuple(r_wr),
        "r_hand_tip": tuple(r_ht),
        "l_hip": tuple(l_hip),
        "l_knee": tuple(l_kn),
        "l_ankle": tuple(l_an),
        "l_toe": tuple(l_toe),
        "l_toe_tip": tuple(l_tt),
        "r_hip": tuple(r_hip),
        "r_knee": tuple(r_kn),
        "r_ankle": tuple(r_an),
        "r_toe": tuple(r_toe),
        "r_toe_tip": tuple(r_tt),
    }
    return build_humanoid_joints(pts)


# ---------------------------------------------------------------------------
# Anatomical region-gated smooth skinning (numpy / scipy)
# ---------------------------------------------------------------------------

def _point_to_segment_dist(pts: Any, a: Any, b: Any) -> Any:
    ab = b - a
    len_sq = float(np.dot(ab, ab))
    if len_sq < 1e-12:
        return np.linalg.norm(pts - a, axis=1)
    t = np.clip(((pts - a) @ ab) / len_sq, 0.0, 1.0)
    proj = a + t[:, None] * ab
    return np.linalg.norm(pts - proj, axis=1)


def _auto_classify_regions(positions: Any, faces: Any, bone_segments: dict[str, tuple[Any, Any]]) -> Any:
    """Assign each vertex to 'torso'|'head'|'left_arm'|'right_arm'|'left_leg'|'right_leg' with zero cross-limb bleed."""
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)
    regions = np.full(n, "torso", dtype=object)

    def b_head(name: str) -> Any:
        return np.asarray(bone_segments[name][0], np.float64)

    def b_tail(name: str) -> Any:
        return np.asarray(bone_segments[name][1], np.float64)

    hips = b_head("Hips")
    neck = b_head("Neck")
    l_sh = b_head("LeftUpperArm")
    r_sh = b_head("RightUpperArm")
    l_hip = b_head("LeftUpLeg")
    r_hip = b_head("RightUpLeg")
    height = max(float(p[:, 1].max() - p[:, 1].min()), 1e-4)
    crotch_y = min(l_hip[1], r_hip[1]) - 0.015 * height
    armpit_y = min(l_sh[1], r_sh[1]) - 0.08 * height

    def group_min_dist(bnames: tuple[str, ...]) -> Any:
        d = np.full(n, 1e9, np.float64)
        for bn in bnames:
            if bn in bone_segments:
                a, b = np.asarray(bone_segments[bn][0], np.float64), np.asarray(bone_segments[bn][1], np.float64)
                d = np.minimum(d, _point_to_segment_dist(p, a, b))
        return d

    d_torso = group_min_dist(("Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder"))
    d_head = group_min_dist(("Neck", "Head"))
    d_la = group_min_dist(("LeftUpperArm", "LeftForeArm", "LeftHand"))
    d_ra = group_min_dist(("RightUpperArm", "RightForeArm", "RightHand"))
    d_ll = group_min_dist(("LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"))
    d_rl = group_min_dist(("RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"))

    # Head above neck plane
    is_head = (p[:, 1] >= neck[1] - 0.01 * height) & (d_head < d_torso + 0.03 * height)
    regions[is_head] = "head"

    # Topological arm detection below armpit plane (guarantees zero hand<->thigh/waist bleed!)
    is_la = np.zeros(n, dtype=bool)
    is_ra = np.zeros(n, dtype=bool)
    found_la_comp = False
    found_ra_comp = False
    if len(f) > 0:
        _, inv, wf = weld_vertices(p, f, tol=1e-6)
        u_low = np.zeros(int(inv.max()) + 1, dtype=bool)
        u_y = np.zeros(int(inv.max()) + 1, dtype=np.float64)
        u_y[inv] = p[:, 1]
        u_low = u_y < armpit_y
        e_u = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])
        keep_e = u_low[e_u].all(axis=1)
        if keep_e.any():
            adj = coo_matrix((np.ones(int(keep_e.sum()), np.int8), (e_u[keep_e, 0], e_u[keep_e, 1])), shape=(len(u_low), len(u_low)))
            _, c_lab = connected_components(adj, directed=False)
            l_ht = b_tail("LeftHand")
            r_ht = b_tail("RightHand")
            l_seed_v = int(np.argmin(np.linalg.norm(p - l_ht, axis=1)))
            r_seed_v = int(np.argmin(np.linalg.norm(p - r_ht, axis=1)))
            l_comp = c_lab[inv[l_seed_v]]
            r_comp = c_lab[inv[r_seed_v]]
            body_seed_v = int(np.argmin(np.linalg.norm(p - np.array([hips[0], float(p[:, 1].min()) + 0.05 * height, hips[2]]), axis=1)))
            body_comp = c_lab[inv[body_seed_v]]
            if l_comp != body_comp and u_low[inv[l_seed_v]]:
                is_la |= c_lab[inv] == l_comp
                found_la_comp = True
            if r_comp != body_comp and u_low[inv[r_seed_v]]:
                is_ra |= c_lab[inv] == r_comp
                found_ra_comp = True

    # Upper arm / deltoid region strictly above armpit when topological component succeeded
    la_zone = (p[:, 1] >= armpit_y) if found_la_comp else np.ones(n, dtype=bool)
    ra_zone = (p[:, 1] >= armpit_y) if found_ra_comp else np.ones(n, dtype=bool)
    is_la |= la_zone & (~is_head) & (~is_ra) & (p[:, 0] > l_sh[0] - 0.03 * height) & (d_la < d_torso + 0.015 * height) & (d_la < d_ll)
    is_ra |= ra_zone & (~is_head) & (~is_la) & (p[:, 0] < r_sh[0] + 0.03 * height) & (d_ra < d_torso + 0.015 * height) & (d_ra < d_rl)
    if not found_la_comp:
        is_la |= (~is_head) & (~is_ra) & (p[:, 0] > hips[0] + 0.02 * height) & (d_la < 0.06 * height) & (d_la < d_torso * 0.85) & (d_la < d_ll)
    if not found_ra_comp:
        is_ra |= (~is_head) & (~is_la) & (p[:, 0] < hips[0] - 0.02 * height) & (d_ra < 0.06 * height) & (d_ra < d_torso * 0.85) & (d_ra < d_rl)

    regions[is_la] = "left_arm"
    regions[is_ra] = "right_arm"

    # Legs strictly below hip/crotch plane and NEVER touching arm regions
    leg_zone = (~is_head) & (~is_la) & (~is_ra) & (p[:, 1] < crotch_y + 0.055 * height)
    is_ll = leg_zone & (d_ll <= d_rl) & ((p[:, 1] < crotch_y) | (d_ll < d_torso))
    is_rl = leg_zone & (d_rl < d_ll) & ((p[:, 1] < crotch_y) | (d_rl < d_torso))
    regions[is_ll] = "left_leg"
    regions[is_rl] = "right_leg"

    return regions


def compute_region_gated_weights(
    positions: Any,
    faces: Any,
    bone_segments: dict[str, tuple[Any, Any]],
    *,
    vert_regions: Any = None,
    bone_regions: dict[str, str] | None = None,
    smooth_iters: int = 8,
    max_influences: int = 4,
    falloff_power: float = 4.0,
    post_weights_fn: Callable[[Any, Any, list[str], Any, Any], Any] | None = None,
) -> tuple[list[str], Any]:
    """Compute smooth, region-gated skinning weights (V, B) with zero cross-limb bleeding.

    Returns:
        (bone_names, dense_weights_array_VxB) normalized to sum=1.0, max_influences nonzeros per row.
    """
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)

    # Active deformable bones (exclude Root so mesh always rides Hips/extras cleanly)
    bone_names = [b for b in bone_segments.keys() if b != "Root"]
    b_idx = {b: i for i, b in enumerate(bone_names)}
    nb = len(bone_names)

    if vert_regions is None:
        vert_regions = _auto_classify_regions(p, f, bone_segments)
    else:
        vert_regions = np.asarray(vert_regions, dtype=object)

    b_reg_map = dict(DEFAULT_BONE_REGIONS)
    if bone_regions:
        b_reg_map.update(bone_regions)

    # Build region -> list of allowed bone indices
    reg_to_bones: dict[str, list[int]] = {}
    for reg, blist in REGION_ALLOWED_BONES.items():
        reg_to_bones[reg] = [b_idx[b] for b in blist if b in b_idx]
    for bname, reg in b_reg_map.items():
        if bname in b_idx:
            reg_to_bones.setdefault(reg, [])
            if b_idx[bname] not in reg_to_bones[reg]:
                reg_to_bones[reg].append(b_idx[bname])

    # Precompute distance matrix (V, B)
    dists = np.empty((n, nb), np.float64)
    for bi, bname in enumerate(bone_names):
        a = np.asarray(bone_segments[bname][0], np.float64)
        b = np.asarray(bone_segments[bname][1], np.float64)
        dists[:, bi] = _point_to_segment_dist(p, a, b)

    # Adaptive epsilon proportional to character height
    height = max(float(np.ptp(p[:, 1])), 1e-4)
    eps = max(0.015, 0.012 * height)
    raw_w = np.zeros((n, nb), np.float64)

    for reg in np.unique(vert_regions):
        mask = vert_regions == reg
        allowed = reg_to_bones.get(str(reg), [])
        if not allowed:
            if str(reg) in b_idx:
                raw_w[mask, b_idx[str(reg)]] = 1.0
                continue
            allowed = list(range(nb))
        if len(allowed) == 1:
            raw_w[mask, allowed[0]] = 1.0
            continue
        sub_d = dists[np.ix_(mask, allowed)]
        inv_d = 1.0 / np.maximum(sub_d + eps, eps) ** falloff_power
        row_sum = inv_d.sum(axis=1, keepdims=True)
        raw_w[np.ix_(mask, allowed)] = inv_d / np.maximum(row_sum, 1e-12)

    # Build adjacency graph restricted strictly to SAME-region edges + true anatomical joint seams
    if smooth_iters > 0 and len(f) > 0:
        e_raw = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]], f[:, [1, 0]], f[:, [2, 1]], f[:, [0, 2]]])
        r0 = vert_regions[e_raw[:, 0]]
        r1 = vert_regions[e_raw[:, 1]]
        same_reg = r0 == r1

        y_mid = 0.5 * (p[e_raw[:, 0], 1] + p[e_raw[:, 1], 1])
        sh_y = min(
            float(bone_segments["LeftUpperArm"][0][1]) if "LeftUpperArm" in bone_segments else 0.8 * height,
            float(bone_segments["RightUpperArm"][0][1]) if "RightUpperArm" in bone_segments else 0.8 * height,
        )
        neck_y = float(bone_segments["Neck"][0][1]) if "Neck" in bone_segments else 0.84 * height
        crotch_y = min(
            float(bone_segments["LeftUpLeg"][0][1]) if "LeftUpLeg" in bone_segments else 0.48 * height,
            float(bone_segments["RightUpLeg"][0][1]) if "RightUpLeg" in bone_segments else 0.48 * height,
        )
        in_shoulder_seam = y_mid >= (sh_y - 0.08 * height)
        in_neck_seam = y_mid >= (neck_y - 0.05 * height)
        in_hip_seam = y_mid >= (crotch_y - 0.04 * height)

        arm_seam = in_shoulder_seam & (
            ((r0 == "torso") & np.isin(r1, ["left_arm", "right_arm"]))
            | ((r1 == "torso") & np.isin(r0, ["left_arm", "right_arm"]))
        )
        neck_seam = in_neck_seam & (((r0 == "torso") & (r1 == "head")) | ((r1 == "torso") & (r0 == "head")))
        hip_seam = in_hip_seam & (
            ((r0 == "torso") & np.isin(r1, ["left_leg", "right_leg"]))
            | ((r1 == "torso") & np.isin(r0, ["left_leg", "right_leg"]))
        )
        seam_ok = same_reg | arm_seam | neck_seam | hip_seam
        e_keep = e_raw[seam_ok]
        if len(e_keep):
            adj = coo_matrix((np.ones(len(e_keep), np.float64), (e_keep[:, 0], e_keep[:, 1])), shape=(n, n)).tocsr()
            adj.data[:] = 1.0
            deg = np.asarray(adj.sum(axis=1)).ravel()
            inv_deg = np.where(deg > 0, 1.0 / np.maximum(deg, 1.0), 0.0)
            avg_op = diags(inv_deg) @ adj
            w = raw_w.copy()
            alpha = 0.50
            for _ in range(smooth_iters):
                has_nbr = deg > 0
                w_new = avg_op @ w
                w[has_nbr] = (1.0 - alpha) * w[has_nbr] + alpha * w_new[has_nbr]
            raw_w = w

    # Synchronize weights across exact UV-seam duplicates so seams never crack when bent
    u_pts, w_inv, _ = weld_vertices(p, f, tol=1e-6)
    n_u = len(u_pts)
    if n_u < n:
        w_sum_u = np.zeros((n_u, nb), np.float64)
        cnt_u = np.bincount(w_inv, minlength=n_u).astype(np.float64)
        np.add.at(w_sum_u, w_inv, raw_w)
        w_avg_u = w_sum_u / np.maximum(cnt_u[:, None], 1.0)
        raw_w = w_avg_u[w_inv]

    if post_weights_fn is not None:
        raw_w = np.asarray(post_weights_fn(p, f, bone_names, raw_w, vert_regions), np.float64)

    # Clamp to top max_influences per vertex and strictly renormalize to sum=1.0
    out_w = np.zeros_like(raw_w)
    if nb <= max_influences:
        out_w = raw_w
    else:
        top_idx = np.argpartition(raw_w, -max_influences, axis=1)[:, -max_influences:]
        rows = np.arange(n)[:, None]
        out_w[rows, top_idx] = raw_w[rows, top_idx]
    out_w[out_w < 1e-4] = 0.0
    sums = out_w.sum(axis=1, keepdims=True)
    dead = (sums[:, 0] < 1e-6)
    if dead.any():
        nearest_b = np.argmin(dists[dead], axis=1)
        out_w[dead, nearest_b] = 1.0
        sums = out_w.sum(axis=1, keepdims=True)
    out_w /= sums
    return bone_names, out_w.astype(np.float32)


def compute_chain_weights(positions: Any, chain_bones: list[str], bone_segments: dict[str, tuple[Any, Any]], falloff_power: float = 5.0) -> tuple[list[str], Any]:
    """Compute smooth articulated weights strictly along a single extra bone chain (waldo/tentacle)."""
    p = np.asarray(positions, np.float64)
    n = len(p)
    nb = len(chain_bones)
    dists = np.empty((n, nb), np.float64)
    for i, bn in enumerate(chain_bones):
        a = np.asarray(bone_segments[bn][0], np.float64)
        b = np.asarray(bone_segments[bn][1], np.float64)
        dists[:, i] = _point_to_segment_dist(p, a, b)
    eps = 0.012
    inv_d = 1.0 / np.maximum(dists + eps, eps) ** falloff_power
    w = inv_d / np.maximum(inv_d.sum(axis=1, keepdims=True), 1e-12)
    return list(chain_bones), w.astype(np.float32)


# ---------------------------------------------------------------------------
# Post-export GLB texture & PBR optimizer (pygltflib / binary GLB)
# ---------------------------------------------------------------------------

def _encode_image_bytes(pil_img: Any, fmt: str, quality: int = 92, lossless: bool = False) -> tuple[bytes, str]:
    bio = io.BytesIO()
    if fmt == "WEBP":
        pil_img.save(bio, "WEBP", quality=quality, lossless=lossless, method=4)
        return bio.getvalue(), "image/webp"
    pil_img.save(bio, "PNG", optimize=True)
    return bio.getvalue(), "image/png"


def _resize_max(pil_img: Any, max_size: int) -> Any:
    w, h = pil_img.size
    if max(w, h) <= max_size:
        return pil_img
    scale = max_size / float(max(w, h))
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    return pil_img.resize((nw, nh), Image.LANCZOS)


def optimize_glb(
    rigged_glb: Path | str,
    source_glb: Path | str,
    output_glb: Path | str,
    *,
    max_tex_size: int = 1024,
    albedo_max_tex_size: int | None = None,
    albedo_webp_quality: int = 92,
    double_sided: bool = False,
    use_lossless_webp_maps: bool = False,
) -> dict[str, Any]:
    """Restore original Lanczos-resized PBR textures, enforce OPAQUE, verify tangents & weights, cap <=4.5 MB."""
    rig_p = Path(rigged_glb)
    src_p = Path(source_glb)
    out_p = Path(output_glb)
    alb_target_sz = int(albedo_max_tex_size) if albedo_max_tex_size else int(max_tex_size)

    gltf, bin_data = _read_glb_chunks(rig_p)
    src = load_source_glb(src_p)
    bin_buf = bytearray(bin_data)

    # 1. Verify / repair TANGENT, JOINTS_0, WEIGHTS_0 directly in binary chunk if needed
    def replace_bv_bytes(bv_idx: int, data: bytes) -> None:
        pad = (-len(bin_buf)) % 4
        if pad:
            bin_buf.extend(b"\0" * pad)
        off = len(bin_buf)
        bin_buf.extend(data)
        gltf["bufferViews"][bv_idx]["byteOffset"] = off
        gltf["bufferViews"][bv_idx]["byteLength"] = len(data)
        gltf["bufferViews"][bv_idx].pop("byteStride", None)

    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim["attributes"]
            pos = _read_accessor(gltf, bytes(bin_buf), attrs["POSITION"])
            nrm = _read_accessor(gltf, bytes(bin_buf), attrs["NORMAL"])
            uv = _read_accessor(gltf, bytes(bin_buf), attrs["TEXCOORD_0"])
            idx = _read_accessor(gltf, bytes(bin_buf), prim["indices"]).reshape(-1, 3)

            # Ensure valid unit normals
            n_norms = np.linalg.norm(nrm, axis=1)
            if not np.isfinite(nrm).all() or (n_norms < 0.5).any():
                nrm_fix = _unit(np.where(np.isfinite(nrm), nrm, [0.0, 1.0, 0.0]))
                acc = gltf["accessors"][attrs["NORMAL"]]
                acc["byteOffset"] = 0
                replace_bv_bytes(acc["bufferView"], np.ascontiguousarray(nrm_fix, np.float32).tobytes())
                nrm = nrm_fix

            # Ensure valid TANGENT attribute
            need_tan = "TANGENT" not in attrs
            if not need_tan:
                t_arr = _read_accessor(gltf, bytes(bin_buf), attrs["TANGENT"])
                tn = np.linalg.norm(t_arr[:, :3], axis=1)
                if not np.isfinite(t_arr).all() or (tn.size and float(np.abs(tn - 1.0).max()) > 0.03):
                    need_tan = True
            if need_tan:
                tan = compute_tangents(pos, nrm, uv, idx)
                tan_bytes = np.ascontiguousarray(tan, np.float32).tobytes()
                if "TANGENT" in attrs:
                    acc = gltf["accessors"][attrs["TANGENT"]]
                    acc["byteOffset"] = 0
                    acc.pop("min", None)
                    acc.pop("max", None)
                    replace_bv_bytes(acc["bufferView"], tan_bytes)
                else:
                    pad = (-len(bin_buf)) % 4
                    if pad:
                        bin_buf.extend(b"\0" * pad)
                    bv_off = len(bin_buf)
                    bin_buf.extend(tan_bytes)
                    gltf["bufferViews"].append({"buffer": 0, "byteOffset": bv_off, "byteLength": len(tan_bytes), "target": 34962})
                    gltf["accessors"].append({"bufferView": len(gltf["bufferViews"]) - 1, "componentType": 5126, "count": len(tan), "type": "VEC4"})
                    attrs["TANGENT"] = len(gltf["accessors"]) - 1

            # Normalize WEIGHTS_0 strictly to sum=1.0 and eliminate zero-weight verts
            if "WEIGHTS_0" in attrs:
                w_acc = gltf["accessors"][attrs["WEIGHTS_0"]]
                w_raw = _read_accessor(gltf, bytes(bin_buf), attrs["WEIGHTS_0"]).astype(np.float64)
                if w_acc["componentType"] == 5121:
                    w_raw /= 255.0
                elif w_acc["componentType"] == 5123:
                    w_raw /= 65535.0
                w_raw = np.where(np.isfinite(w_raw) & (w_raw >= 0.0), w_raw, 0.0)
                sums = w_raw.sum(axis=1, keepdims=True)
                bad = sums[:, 0] < 1e-6
                if bad.any():
                    w_raw[bad, 0] = 1.0
                    sums = w_raw.sum(axis=1, keepdims=True)
                w_norm = (w_raw / sums).astype(np.float32)
                w_acc["componentType"] = 5126
                w_acc["byteOffset"] = 0
                w_acc.pop("normalized", None)
                replace_bv_bytes(w_acc["bufferView"], np.ascontiguousarray(w_norm).tobytes())

    # 2. Rebuild images & textures directly from ORIGINAL source GLB (sacred visual invariant!)
    def build_with_encoding(alb_sz: int, nrm_sz: int, orm_sz: int, webp_q: int, maps_lossless_webp: bool) -> tuple[dict[str, Any], bytes]:
        g_copy = json.loads(json.dumps(gltf))
        b_copy = bytearray()

        # Compact existing bufferViews EXCEPT old images
        old_img_bvs = {im["bufferView"] for im in g_copy.get("images", []) if "bufferView" in im}
        bv_remap: dict[int, int] = {}
        new_bvs: list[dict[str, Any]] = []
        for old_i, bv in enumerate(g_copy["bufferViews"]):
            if old_i in old_img_bvs:
                continue
            off = bv.get("byteOffset", 0)
            chunk = bytes(bin_buf[off : off + bv["byteLength"]])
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

        def add_tex(slot: str, img_fmt: str, sz: int, q: int = 92, lossless: bool = False) -> int | None:
            nonlocal used_webp
            if slot not in src.images:
                return None
            im_resized = _resize_max(src.images[slot], sz)
            data, mime = _encode_image_bytes(im_resized, img_fmt, quality=q, lossless=lossless)
            pad = (-len(b_copy)) % 4
            if pad:
                b_copy.extend(b"\0" * pad)
            off = len(b_copy)
            b_copy.extend(data)
            bv_idx = len(new_bvs)
            new_bvs.append({"buffer": 0, "byteOffset": off, "byteLength": len(data)})
            img_idx = len(new_images)
            new_images.append({"bufferView": bv_idx, "mimeType": mime})
            tex_obj: dict[str, Any] = {"sampler": 0}
            if mime == "image/webp":
                used_webp = True
                tex_obj["extensions"] = {"EXT_texture_webp": {"source": img_idx}}
                tex_obj["source"] = img_idx
            else:
                tex_obj["source"] = img_idx
            new_textures.append(tex_obj)
            return len(new_textures) - 1

        maps_fmt = "WEBP" if maps_lossless_webp else "PNG"
        t_emissive = add_tex("emissive", "WEBP", max_tex_size, q=webp_q, lossless=False)
        t_normal = add_tex("normal", maps_fmt, nrm_sz, lossless=True)
        t_orm = add_tex("orm", maps_fmt, orm_sz, lossless=True)
        t_albedo = add_tex("albedo", "WEBP", alb_sz, q=webp_q, lossless=False)

        # Preserve exact source PBR factors while enforcing OPAQUE and clean doubleSided flag
        src_pbr = src.material.get("pbrMetallicRoughness", {})
        mat_out: dict[str, Any] = {
            "name": src.material.get("name", "CharacterPBR"),
            "alphaMode": "OPAQUE",
            "doubleSided": bool(double_sided),
            "pbrMetallicRoughness": {
                "metallicFactor": float(src_pbr.get("metallicFactor", 1.0)),
                "roughnessFactor": float(src_pbr.get("roughnessFactor", 1.0)),
            },
        }
        if "baseColorFactor" in src_pbr:
            mat_out["pbrMetallicRoughness"]["baseColorFactor"] = src_pbr["baseColorFactor"]
        if t_albedo is not None:
            mat_out["pbrMetallicRoughness"]["baseColorTexture"] = {"index": t_albedo}
        if t_orm is not None:
            mat_out["pbrMetallicRoughness"]["metallicRoughnessTexture"] = {"index": t_orm}
        if t_normal is not None:
            n_info: dict[str, Any] = {"index": t_normal}
            if "scale" in src.material.get("normalTexture", {}):
                n_info["scale"] = src.material["normalTexture"]["scale"]
            mat_out["normalTexture"] = n_info
        if t_emissive is not None:
            mat_out["emissiveTexture"] = {"index": t_emissive}
            mat_out["emissiveFactor"] = src.material.get("emissiveFactor", [1.0, 1.0, 1.0])

        g_copy["materials"] = [mat_out]
        g_copy["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
        g_copy["images"] = new_images
        g_copy["textures"] = new_textures
        g_copy["bufferViews"] = new_bvs
        g_copy["buffers"] = [{"byteLength": len(b_copy)}]

        # Ensure every primitive points to material 0
        for mesh in g_copy.get("meshes", []):
            for prim in mesh.get("primitives", []):
                prim["material"] = 0

        exts_used = list(g_copy.get("extensionsUsed", []))
        if used_webp and "EXT_texture_webp" not in exts_used:
            exts_used.append("EXT_texture_webp")
        if exts_used:
            g_copy["extensionsUsed"] = exts_used

        return g_copy, bytes(b_copy)

    # First pass: requested encoding (default WebP q=92 albedo/emissive + lossless PNG normal/ORM)
    attempts: list[tuple[int, int, int, int, bool]] = [
        (alb_target_sz, max_tex_size, max_tex_size, albedo_webp_quality, use_lossless_webp_maps),
        (alb_target_sz, max_tex_size, max_tex_size, albedo_webp_quality, True),
    ]
    if alb_target_sz > max_tex_size:
        attempts.extend([
            (alb_target_sz, max_tex_size, max_tex_size, 88, True),
            # Preserve razor-sharp 1024px normal lines before shrinking normal (ORM varies much more smoothly)
            (alb_target_sz, max_tex_size, 640, albedo_webp_quality, True),
            (alb_target_sz, max_tex_size, 512, albedo_webp_quality, True),
            (alb_target_sz, 832, 832, albedo_webp_quality, True),
            (alb_target_sz, 768, 768, albedo_webp_quality, True),
            (alb_target_sz, 768, 768, 88, True),
            (max_tex_size, max_tex_size, max_tex_size, albedo_webp_quality, True),
        ])
    attempts.extend([
        (max_tex_size, max_tex_size, max_tex_size, 88, True),
        (max_tex_size, max_tex_size, max_tex_size, 84, True),
    ])
    chosen_g = None
    chosen_b = None
    chosen_desc = None
    for alb_sz, nrm_sz, orm_sz, q, ll_webp in attempts:
        g_try, b_try = build_with_encoding(alb_sz, nrm_sz, orm_sz, q, ll_webp)
        # Estimate total GLB size
        js_len = len(json.dumps(g_try, separators=(",", ":")).encode("utf-8"))
        est_bytes = 28 + js_len + len(b_try)
        chosen_g, chosen_b = g_try, b_try
        chosen_desc = {
            "albedo_px": alb_sz,
            "normal_px": nrm_sz,
            "orm_px": orm_sz,
            "webp_q": q,
            "lossless_webp_maps": ll_webp,
        }
        if est_bytes <= MAX_OUTPUT_BYTES:
            break

    assert chosen_g is not None and chosen_b is not None
    _write_glb_chunks(out_p, chosen_g, chosen_b)
    return {
        "output": str(out_p),
        "bytes": out_p.stat().st_size,
        "size_mb": round(out_p.stat().st_size / (1024 * 1024), 3),
        "encoding": chosen_desc,
    }


# ---------------------------------------------------------------------------
# End-to-end Orchestrator (.venv/bin/python -> Blender -> .venv -> Blender -> .venv)
# ---------------------------------------------------------------------------

def _run_blender(mode: str, spec_json: Path) -> None:
    env = os.environ.copy()
    existing_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = str(VENV_SITE_PACKAGES) + (os.pathsep + existing_pp if existing_pp else "")
    cmd = [
        str(BLENDER_BIN),
        "--background",
        "--python-exit-code",
        "1",
        "--python",
        str(Path(__file__).resolve()),
        "--",
        "--mode",
        mode,
        "--spec",
        str(spec_json),
    ]
    res = subprocess.run(cmd, env=env, text=True, capture_output=True)
    if res.returncode != 0:
        sys.stderr.write(f"Blender {mode} failed (exit {res.returncode})\n--- STDOUT ---\n{res.stdout}\n--- STDERR ---\n{res.stderr}\n")
        raise RuntimeError(f"Blender {mode} stage failed for {spec_json}")


def run_rig_pipeline(spec: RigSpec) -> dict[str, Any]:
    """Run the full 4-stage rigging pipeline cleanly for one character."""
    work = Path(spec.work_dir) if spec.work_dir else (WORK_DIR / spec.char_id)
    work.mkdir(parents=True, exist_ok=True)
    input_glb = Path(spec.prep_glb) if spec.prep_glb else Path(spec.source_glb)
    decimated_glb = work / f"{spec.char_id}_decimated.glb"
    raw_rigged_glb = work / f"{spec.char_id}_raw_rigged.glb"

    # Infer head sphere for detail-preserving decimation if not provided
    head_center = spec.head_center
    head_radius = spec.head_radius
    if head_center is None:
        src_peek = load_source_glb(input_glb)
        all_p = np.vstack([pt.positions for pt in src_peek.parts])
        y_min, y_max = float(all_p[:, 1].min()), float(all_p[:, 1].max())
        h = y_max - y_min
        top = all_p[all_p[:, 1] >= y_min + 0.85 * h]
        head_center = (float(np.median(top[:, 0])), y_min + 0.92 * h, float(np.median(top[:, 2])))
        head_radius = 0.135 * h

    # Stage 1: Blender weld + head-weighted UV-delimited decimation
    dec_cfg = {
        "input_glb": str(input_glb),
        "output_glb": str(decimated_glb),
        "target_tris": spec.target_tris,
        "part_tri_budgets": spec.part_tri_budgets or {},
        "head_center": list(head_center),
        "head_radius": float(head_radius),
        "head_inflate_k": float(spec.head_inflate_k),
        "skip_weld_parts": sorted(spec.skip_weld_parts or ()),
    }
    dec_json = work / "decimate_spec.json"
    dec_json.write_text(json.dumps(dec_cfg, indent=2))
    _run_blender("decimate", dec_json)

    # Stage 2: .venv computes exact landmarks + region-gated smooth skinning weights
    dec = load_source_glb(decimated_glb)
    rigid_map = spec.rigid_part_bones or {}
    chain_map = spec.chain_part_bones or {}

    if spec.landmarks is not None:
        bone_segments = {
            bn: (np.asarray(seg[0], np.float64), np.asarray(seg[1], np.float64))
            for bn, seg in spec.landmarks.items()
        }
    else:
        body_part = next((pt for pt in dec.parts if pt.name not in rigid_map and pt.name not in chain_map), dec.parts[0])
        auto_lm = detect_humanoid_landmarks(body_part.positions)
        bone_segments = {
            bn: (np.asarray(seg[0], np.float64), np.asarray(seg[1], np.float64))
            for bn, seg in auto_lm.items()
        }

    parents = dict(DEFAULT_BONE_PARENTS)
    if spec.bone_parents:
        parents.update(spec.bone_parents)

    all_bone_names = [b for b in bone_segments.keys() if b != "Root"]
    bone_idx_map = {b: i for i, b in enumerate(all_bone_names)}

    part_weights_payload: dict[str, Any] = {}
    for part in dec.parts:
        v_pos = part.positions
        v_idx = part.indices
        if part.name in rigid_map:
            target_b = rigid_map[part.name]
            entries = [[[bone_idx_map[target_b], 1.0]] for _ in range(len(v_pos))]
        elif part.name in chain_map:
            c_bones = chain_map[part.name]
            c_names, c_w = compute_chain_weights(v_pos, c_bones, bone_segments)
            entries = []
            for row in c_w:
                nz = [(bone_idx_map[c_names[j]], round(float(row[j]), 5)) for j in range(len(c_names)) if row[j] > 1e-4]
                entries.append(nz)
        else:
            v_regs = spec.vert_regions_fn(v_pos, v_idx, bone_segments) if spec.vert_regions_fn else None
            b_names, w_mat = compute_region_gated_weights(
                v_pos,
                v_idx,
                bone_segments,
                vert_regions=v_regs,
                bone_regions=spec.bone_regions,
                smooth_iters=spec.smooth_iters,
                post_weights_fn=spec.post_weights_fn,
            )
            entries = []
            for row in w_mat:
                nz = [(bone_idx_map[b_names[j]], round(float(row[j]), 5)) for j in range(len(b_names)) if row[j] > 1e-4]
                entries.append(nz)

        # Quantized position keys match vertices cleanly across Blender glTF UV-seam splits
        q_keys = np.round(np.asarray(v_pos, np.float64) * 1e5).astype(np.int64).tolist()
        part_weights_payload[part.name] = {"pos_q": q_keys, "weights": entries}

    anim_prof = dict(spec.anim_profile)
    if spec.char_id in VILLAIN_IDS:
        anim_prof.setdefault("include_boss_clips", True)

    rig_cfg = {
        "char_id": spec.char_id,
        "decimated_glb": str(decimated_glb),
        "output_glb": str(raw_rigged_glb),
        "bone_names_ordered": list(bone_segments.keys()),
        "deform_bone_names": all_bone_names,
        "bone_segments": {bn: [seg[0].tolist(), seg[1].tolist()] for bn, seg in bone_segments.items()},
        "bone_parents": {bn: parents.get(bn) for bn in bone_segments.keys()},
        "part_weights": part_weights_payload,
        "unfold_pose": spec.unfold_pose,
        "realign_after_unfold": bool(spec.realign_after_unfold),
        "center_on_hips": bool(spec.center_on_hips),
        "target_height": float(spec.target_height),
        "anim_profile": anim_prof,
    }
    rig_json = work / "rig_spec.json"
    rig_json.write_text(json.dumps(rig_cfg))
    _run_blender("rig", rig_json)

    # Stage 4: Restore crisp original PBR textures, OPAQUE, tangents, weights, <=4.5 MB
    opt_res = optimize_glb(
        raw_rigged_glb,
        spec.source_glb,
        spec.output_glb,
        max_tex_size=spec.max_tex_size,
        albedo_max_tex_size=spec.albedo_max_tex_size,
        albedo_webp_quality=spec.albedo_webp_quality,
        double_sided=spec.double_sided,
        use_lossless_webp_maps=spec.use_lossless_webp_maps,
    )
    return opt_res


# ---------------------------------------------------------------------------
# Blender 4.0 internal entry points (executed inside Blender Python)
# ---------------------------------------------------------------------------

def _bl_gltf_to_bl(pt: list[float] | tuple[float, float, float]) -> Any:
    from mathutils import Vector
    # glTF (x=Left, y=Up, z=Forward) -> Blender (x=Left, y=-Forward, z=Up)
    return Vector((float(pt[0]), -float(pt[2]), float(pt[1])))


def _bl_bl_to_gltf(pt: Any) -> tuple[float, float, float]:
    return (float(pt.x), float(pt.z), -float(pt.y))


def _bl_decimate(cfg: dict[str, Any]) -> None:
    import bmesh
    import bpy
    from mathutils import Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=cfg["input_glb"])

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {cfg['input_glb']}")

    total_orig_tris = sum(len(o.data.polygons) for o in meshes)
    target_total = int(cfg["target_tris"])
    budgets = cfg.get("part_tri_budgets", {})
    skip_weld = set(cfg.get("skip_weld_parts", []))
    head_c = _bl_gltf_to_bl(cfg["head_center"])
    head_r = float(cfg["head_radius"])
    k = float(cfg["head_inflate_k"])

    # Determine per-object target triangle budget
    remaining_budget = target_total - sum(int(v) for nm, v in budgets.items() if any(o.name == nm for o in meshes))
    unbudgeted_orig = sum(len(o.data.polygons) for o in meshes if o.name not in budgets)

    for ob in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        # Clear any parent transforms so geometry stays in exact world space
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        me = ob.data
        bm = bmesh.new()
        bm.from_mesh(me)
        if ob.name not in skip_weld:
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        me.update()

        cur_tris = len(me.polygons)
        if ob.name in budgets:
            part_target = int(budgets[ob.name])
        else:
            part_target = max(120, int(round(remaining_budget * (cur_tris / max(unbudgeted_orig, 1)))))

        if cur_tris > part_target and part_target > 0:
            # Lock head vertices completely untouched when head_inflate_k >= 10.0; otherwise inflate softly
            use_head = k > 1.01 and any((v.co - head_c).length < head_r for v in me.vertices)
            lock_head = use_head and k >= 10.0
            if lock_head:
                vg = ob.vertex_groups.new(name="_DecimateAllow")
                for v in me.vertices:
                    d = (v.co - head_c).length
                    if d >= head_r:
                        vg.add([v.index], 1.0, "REPLACE")
                mod = ob.modifiers.new("Dec", "DECIMATE")
                mod.ratio = max(0.02, min(1.0, part_target / float(cur_tris)))
                mod.delimit = {"UV"}
                mod.vertex_group = vg.name
                mod.use_collapse_triangulate = True
                bpy.ops.object.modifier_apply(modifier="Dec")
                me = ob.data
                vg_rm = ob.vertex_groups.get("_DecimateAllow")
                if vg_rm is not None:
                    ob.vertex_groups.remove(vg_rm)
            else:
                if use_head:
                    for v in me.vertices:
                        d = v.co - head_c
                        r = d.length
                        if r > 1e-8:
                            nr = r * k if r < head_r else r + (k - 1.0) * head_r
                            v.co = head_c + d * (nr / r)
                    me.update()

                mod = ob.modifiers.new("Dec", "DECIMATE")
                mod.ratio = max(0.02, min(1.0, part_target / float(cur_tris)))
                mod.delimit = {"UV"}
                mod.use_collapse_triangulate = True
                bpy.ops.object.modifier_apply(modifier="Dec")
                me = ob.data

                if use_head:
                    rk = head_r * k
                    for v in me.vertices:
                        d = v.co - head_c
                        r = d.length
                        if r > 1e-8:
                            nr = r / k if r < rk else r - (k - 1.0) * head_r
                            v.co = head_c + d * (nr / r)
                    me.update()

        # Remove zero-area degenerate slivers left after collapse
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        tiny = [fa for fa in bm.faces if fa.calc_area() < 1e-10]
        if tiny:
            bmesh.ops.delete(bm, geom=tiny, context="FACES_ONLY")
        bm.to_mesh(me)
        bm.free()
        me.update()

    # Export decimated mesh(es) keeping object names intact (textures stripped; restored in Stage 4)
    bpy.ops.export_scene.gltf(
        filepath=cfg["output_glb"],
        export_format="GLB",
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="NONE" if hasattr(bpy.ops.export_scene.gltf, "__name__") else "AUTO",
    )


def _bl_rig_and_animate(cfg: dict[str, Any]) -> None:
    import bpy
    from mathutils import Matrix, Quaternion, Vector

    sys.path.insert(0, str(RIGGING_DIR))
    import animations

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=cfg["decimated_glb"])

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {cfg['decimated_glb']}")

    deform_names: list[str] = cfg["deform_bone_names"]
    bone_names_ordered: list[str] = cfg["bone_names_ordered"]
    bone_segments: dict[str, Any] = cfg["bone_segments"]
    bone_parents: dict[str, str | None] = cfg["bone_parents"]
    part_weights: dict[str, Any] = cfg["part_weights"]

    # 1. Assign vertex group weights on each part object before joining
    for ob in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        # Match weight payload by object name (fallback to first entry for single-part meshes)
        pw = part_weights.get(ob.name)
        if pw is None and len(part_weights) == 1:
            pw = next(iter(part_weights.values()))
        if pw is None:
            raise RuntimeError(f"Missing weight entry for mesh object '{ob.name}'; available: {list(part_weights.keys())}")

        # Build fast spatial lookup table (rounded glTF coords -> weight list)
        pos_q_list = pw["pos_q"]
        w_list = pw["weights"]
        lut: dict[tuple[int, int, int], list[list[float]]] = {}
        for pq, w_ent in zip(pos_q_list, w_list):
            lut[(int(pq[0]), int(pq[1]), int(pq[2]))] = w_ent

        vgroups = {bn: ob.vertex_groups.new(name=bn) for bn in deform_names}
        missing = 0
        for vi, v in enumerate(ob.data.vertices):
            gx, gy, gz = _bl_bl_to_gltf(v.co)
            key = (int(round(gx * 1e5)), int(round(gy * 1e5)), int(round(gz * 1e5)))
            w_ent = lut.get(key)
            if w_ent is None:
                # Fallback linear nearest key search (only triggers if float rounding differed by 1 unit)
                best_d = 1e30
                best_w = None
                for kq, ww in lut.items():
                    dd = (kq[0] - key[0]) ** 2 + (kq[1] - key[1]) ** 2 + (kq[2] - key[2]) ** 2
                    if dd < best_d:
                        best_d = dd
                        best_w = ww
                w_ent = best_w or [[0, 1.0]]
                missing += 1
            for b_i, w_val in w_ent:
                if w_val > 1e-4:
                    vgroups[deform_names[int(b_i)]].add([vi], float(w_val), "REPLACE")
        if missing > 0:
            print(f"[rig] {ob.name}: {missing} vertices matched by nearest quantized fallback")

    # 2. Join all mesh parts into a single clean Character mesh (keeps UVs, normals, vertex groups!)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in meshes:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    char_obj = bpy.context.view_layer.objects.active
    char_obj.name = "Character"
    char_obj.data.name = "CharacterMesh"

    # 3. Create Armature in character's current pose
    arm_data = bpy.data.armatures.new("ArmatureData")
    arm_obj = bpy.data.objects.new("Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    edit_bones = {}
    for bn in bone_names_ordered:
        seg = bone_segments[bn]
        eb = arm_data.edit_bones.new(bn)
        eb.head = _bl_gltf_to_bl(seg[0])
        eb.tail = _bl_gltf_to_bl(seg[1])
        if (eb.tail - eb.head).length < 1e-4:
            eb.tail = eb.head + Vector((0.0, 0.0, 0.05))
        eb.use_connect = False
        eb.use_deform = (bn != "Root")
        edit_bones[bn] = eb

    for bn in bone_names_ordered:
        p_name = bone_parents.get(bn)
        if p_name and p_name in edit_bones:
            edit_bones[bn].parent = edit_bones[p_name]

    bpy.ops.object.mode_set(mode="OBJECT")

    # Parent mesh to armature with dual-quaternion Armature modifier
    char_obj.parent = arm_obj
    arm_mod = char_obj.modifiers.new("Armature", "ARMATURE")
    arm_mod.object = arm_obj
    arm_mod.use_deform_preserve_volume = True

    # 4. Optional A-pose unfolding (rotates bones cleanly via dual-quaternion skinning & bakes new rest pose!)
    unfold = cfg.get("unfold_pose")
    if unfold:
        c_mat = Matrix(((1.0, 0.0, 0.0), (0.0, 0.0, -1.0), (0.0, 1.0, 0.0)))
        c_mat_t = c_mat.transposed()

        def apply_gltf_delta(bname: str, rx_deg: float, ry_deg: float, rz_deg: float) -> None:
            pb = arm_obj.pose.bones.get(bname)
            if pb is None:
                return
            rm = pb.bone.matrix_local.to_3x3().normalized()
            r_gltf = (
                Matrix.Rotation(math.radians(ry_deg), 3, "Y")
                @ Matrix.Rotation(math.radians(rx_deg), 3, "X")
                @ Matrix.Rotation(math.radians(rz_deg), 3, "Z")
            )
            r_bl = c_mat @ r_gltf @ c_mat_t
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (rm.inverted() @ r_bl @ rm).to_quaternion()

        def align_bone_to_dir(bname: str, target_gltf_dir: tuple[float, float, float]) -> None:
            pb = arm_obj.pose.bones.get(bname)
            if pb is None:
                return
            cur_bl = (pb.bone.tail_local - pb.bone.head_local).normalized()
            tgt_bl = _bl_gltf_to_bl(target_gltf_dir).normalized()
            q_world = cur_bl.rotation_difference(tgt_bl)
            rm = pb.bone.matrix_local.to_3x3().normalized()
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (rm.inverted() @ q_world.to_matrix() @ rm).to_quaternion()

        bpy.ops.object.select_all(action="DESELECT")
        arm_obj.select_set(True)
        bpy.context.view_layer.objects.active = arm_obj

        if unfold == "auto":
            # Align upper arms to ~45 deg down from horizontal & straight legs down -Y
            align_bone_to_dir("LeftUpperArm", (0.707, -0.707, 0.0))
            align_bone_to_dir("RightUpperArm", (-0.707, -0.707, 0.0))
            align_bone_to_dir("LeftForeArm", (0.707, -0.707, 0.0))
            align_bone_to_dir("RightForeArm", (-0.707, -0.707, 0.0))
            align_bone_to_dir("LeftUpLeg", (0.04, -1.0, 0.0))
            align_bone_to_dir("RightUpLeg", (-0.04, -1.0, 0.0))
            align_bone_to_dir("LeftLeg", (0.0, -1.0, 0.0))
            align_bone_to_dir("RightLeg", (0.0, -1.0, 0.0))
        elif isinstance(unfold, dict):
            for bname, angles in unfold.items():
                apply_gltf_delta(bname, float(angles[0]), float(angles[1]), float(angles[2]))

        bpy.context.view_layer.update()

        # Record new world-space bone heads/tails before applying pose
        new_segs = {pb.name: (pb.head.copy(), pb.tail.copy()) for pb in arm_obj.pose.bones}

        # Apply Armature modifier on mesh (dual-quaternion skinning preserves limb volume!)
        bpy.ops.object.select_all(action="DESELECT")
        char_obj.select_set(True)
        bpy.context.view_layer.objects.active = char_obj
        bpy.ops.object.modifier_apply(modifier="Armature")

        # Update rest bones to exact unfolded heads/tails
        bpy.ops.object.select_all(action="DESELECT")
        arm_obj.select_set(True)
        bpy.context.view_layer.objects.active = arm_obj
        bpy.ops.object.mode_set(mode="EDIT")
        for bn, (nh, nt) in new_segs.items():
            eb = arm_data.edit_bones[bn]
            eb.head = nh
            eb.tail = nt
        bpy.ops.object.mode_set(mode="OBJECT")
        for pb in arm_obj.pose.bones:
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.location = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

        # Re-attach dual-quaternion Armature modifier
        arm_mod = char_obj.modifiers.new("Armature", "ARMATURE")
        arm_mod.object = arm_obj
        arm_mod.use_deform_preserve_volume = True

    # 5. Normalize upright scale (~1.80m tall, min_y=0, centered x=0, z=0) cleanly in data coordinates
    if cfg.get("realign_after_unfold", True):
        xs = [v.co.x for v in char_obj.data.vertices]
        ys = [v.co.y for v in char_obj.data.vertices]  # Blender -forward..+back
        zs = [v.co.z for v in char_obj.data.vertices]  # Blender height (glTF Y)
        cur_h = max(zs) - min(zs)
        if cur_h > 1e-4:
            target_h = float(cfg["target_height"])
            s = target_h / cur_h
            if cfg.get("center_on_hips", False) and "Hips" in arm_data.bones:
                h_co = arm_data.bones["Hips"].head_local
                cx = float(h_co.x)
                cy = float(h_co.y)
            else:
                cx = 0.5 * (min(xs) + max(xs))
                cy = 0.5 * (min(ys) + max(ys))
            z_min = min(zs)
            shift = Vector((-cx, -cy, -z_min))

            for v in char_obj.data.vertices:
                v.co = (v.co + shift) * s
            char_obj.data.update()

            bpy.ops.object.select_all(action="DESELECT")
            arm_obj.select_set(True)
            bpy.context.view_layer.objects.active = arm_obj
            bpy.ops.object.mode_set(mode="EDIT")
            for eb in arm_data.edit_bones:
                eb.head = (eb.head + shift) * s
                eb.tail = (eb.tail + shift) * s
            if "Root" in arm_data.edit_bones:
                arm_data.edit_bones["Root"].head = Vector((0.0, 0.0, 0.0))
                arm_data.edit_bones["Root"].tail = Vector((0.0, 0.0, 0.12))
            bpy.ops.object.mode_set(mode="OBJECT")

    # 6. Synthesize all 19 PLAYABLE_CLIPS (+ 3 VILLAIN_BOSS_CLIPS for villains)
    created = animations.build_all_animations(arm_obj, cfg.get("anim_profile", {}))
    print(f"[rig] {cfg['char_id']}: created {len(created)} actions -> {cfg['output_glb']}")

    # 7. Export rigged+animated GLB (textures replaced cleanly in Stage 4)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=cfg["output_glb"],
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_skins=True,
        export_all_influences=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_frame_step=1,
        export_nla_strips=False,
        export_optimize_animation_size=False,
    )


def _blender_main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    mode = None
    spec_path = None
    i = 0
    while i < len(argv):
        if argv[i] == "--mode":
            mode = argv[i + 1]
            i += 2
        elif argv[i] == "--spec":
            spec_path = argv[i + 1]
            i += 2
        else:
            i += 1
    if not mode or not spec_path:
        raise ValueError("Usage: blender --background --python common.py -- --mode decimate|rig --spec <json>")
    cfg = json.loads(Path(spec_path).read_text())
    if mode == "decimate":
        _bl_decimate(cfg)
    elif mode == "rig":
        _bl_rig_and_animate(cfg)
    else:
        raise ValueError(f"Unknown mode: {mode}")


if __name__ == "__main__" and IN_BLENDER:
    _blender_main()
