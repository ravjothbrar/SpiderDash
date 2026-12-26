#!/usr/bin/env python3
"""Rigging script for Doc Ock (playable villain/hero + boss).

Surgically separates all 4 steel tentacles with glowing claws into distinct
MeshParts (`Tentacle_UL`, `Tentacle_UR`, `Tentacle_LL`, `Tentacle_LR`) using:
  - `Tentacle_UL`: already disconnected in source GLB (11,967+ faces)
  - `Tentacle_LL` / `Tentacle_LR`: clean localized back-hub slice at z=-0.060
  - `Tentacle_UR`: clean ORM-metallic + emissive component isolation (excludes
    his glasses & front silver waist belt!)

Caps all open root sockets with `cap_uv_from_border`, skins each tentacle to
its exact 4-bone articulated chain (`Tentacle_{UL,UR,LL,LR}_{0..3}`, root
bones parented to **`Spine2`** per task spec!) via `compute_chain_weights`,
unfolds his crouch & keeps face/glasses/trench coat razor-sharp, and bakes all
22 clips (`archetype: 'doc_ock'`).
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

RIGGING_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RIGGING_DIR))

import common


CHAR_ID = "doc_ock"
SOURCE_GLB = common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb"
OUTPUT_GLB = common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb"
WORK_DIR = common.WORK_DIR / CHAR_ID

CORNERS = ("UL", "UR", "LL", "LR")


def _subset_part(part: common.MeshPart, face_mask: np.ndarray, name: str) -> common.MeshPart:
    faces = part.indices[face_mask]
    used_v = np.unique(faces.reshape(-1))
    remap = np.full(len(part.positions), -1, dtype=np.int64)
    remap[used_v] = np.arange(len(used_v), dtype=np.int64)
    return common.MeshPart(
        name=name,
        positions=part.positions[used_v].copy(),
        normals=part.normals[used_v].copy(),
        uvs=part.uvs[used_v].copy(),
        tangents=part.tangents[used_v].copy() if part.tangents is not None else None,
        indices=remap[faces].astype(np.uint32),
    )


def _cap_open_loops(part: common.MeshPart, target_normal: tuple[float, float, float] = (0.0, 0.0, -1.0)) -> common.MeshPart:
    """Close small open socket rings left after tentacle separation with border-matched UVs."""
    p = part.positions.astype(np.float64)
    n = part.normals.astype(np.float64)
    uv = part.uvs.astype(np.float64)
    f = part.indices.astype(np.int64)

    _, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    edge_count: dict[tuple[int, int], int] = defaultdict(int)
    for tri_w in wf:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            wa, wb = int(tri_w[a]), int(tri_w[b])
            key = (wa, wb) if wa < wb else (wb, wa)
            edge_count[key] += 1

    adj: dict[int, list[int]] = defaultdict(list)
    b_edges: list[tuple[int, int]] = []
    for tri_w in wf:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            wa, wb = int(tri_w[a]), int(tri_w[b])
            key = (wa, wb) if wa < wb else (wb, wa)
            if edge_count[key] == 1:
                b_edges.append((wa, wb))
                adj[wa].append(wb)
                adj[wb].append(wa)

    if not b_edges:
        return part

    w_to_orig: dict[int, int] = {}
    for ov, wv in enumerate(inv):
        wi = int(wv)
        if wi not in w_to_orig:
            w_to_orig[wi] = ov

    visited: set[int] = set()
    comps: list[set[int]] = []
    comp_map: dict[int, int] = {}
    for wa in adj:
        if wa in visited:
            continue
        stk = [wa]
        comp: set[int] = set()
        while stk:
            cur = stk.pop()
            if cur in visited:
                continue
            visited.add(cur)
            comp.add(cur)
            for nb in adj[cur]:
                if nb not in visited:
                    stk.append(nb)
        if 3 <= len(comp) <= 220:
            cid = len(comps)
            comps.append(comp)
            for v in comp:
                comp_map[v] = cid

    comp_edges: list[list[tuple[int, int]]] = [[] for _ in comps]
    for wa, wb in b_edges:
        if wa in comp_map and comp_map.get(wb) == comp_map[wa]:
            comp_edges[comp_map[wa]].append((wa, wb))

    new_p, new_n, new_uv, new_f = [], [], [], []
    base_v = len(p)
    tn = np.asarray(target_normal, np.float64)
    tn /= max(float(np.linalg.norm(tn)), 1e-9)

    for comp, edges in zip(comps, comp_edges):
        ovs = np.array([w_to_orig[v] for v in comp], dtype=np.int64)
        pts_c = p[ovs]
        if float(np.linalg.norm(pts_c.max(axis=0) - pts_c.min(axis=0))) > 0.14:
            continue
        ctr = pts_c.mean(axis=0)
        cap_uv = common.cap_uv_from_border(uv, ovs, target_xyz=ctr, positions=p)
        c_idx = base_v + len(new_p)
        new_p.append(ctr)
        new_n.append(tn)
        new_uv.append(cap_uv.astype(np.float64))
        for wa, wb in edges:
            new_f.append((w_to_orig[wb], w_to_orig[wa], c_idx))

    if not new_f:
        return part
    return common.MeshPart(
        name=part.name,
        positions=np.vstack([p, np.asarray(new_p, np.float64)]).astype(np.float32),
        normals=np.vstack([n, np.asarray(new_n, np.float64)]).astype(np.float32),
        uvs=np.vstack([uv, np.asarray(new_uv, np.float64)]).astype(np.float32),
        tangents=None,
        indices=np.vstack([f, np.asarray(new_f, np.int64)]).astype(np.uint32),
    )


def _trace_tentacle_chain(pts: np.ndarray, root_anchor: np.ndarray) -> list[tuple[tuple[float, float, float], tuple[float, float, float]]]:
    """Trace an ordered 4-bone centerline along a curved tentacle from socket root to glowing claw."""
    p = np.asarray(pts, np.float64)
    # Build coarse geodesic ordering from the vertex closest to root_anchor using farthest-arc sampling
    from scipy.spatial import cKDTree
    # Downsample cloud evenly for fast stable curve ordering
    step = max(1, len(p) // 600)
    sub = p[::step]
    tree = cKDTree(sub)
    # Build kNN graph with distance weights
    dists, nbrs = tree.query(sub, k=10)
    n_s = len(sub)
    rows = np.repeat(np.arange(n_s), 10)
    cols = nbrs.reshape(-1)
    ws = dists.reshape(-1)
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import shortest_path
    g = coo_matrix((ws, (rows, cols)), shape=(n_s, n_s)).tocsr()
    seed = int(np.argmin(np.linalg.norm(sub - root_anchor, axis=1)))
    gd = shortest_path(g, directed=False, indices=seed)
    finite = np.isfinite(gd)
    max_d = float(gd[finite].max())

    # Average centroid in 5 geodesic arc-length bins -> 5 exact joints -> 4 smooth bone segments!
    edges = np.linspace(0.0, max_d, 5)
    knots: list[np.ndarray] = [root_anchor.copy()]
    for b in range(1, 5):
        lo = edges[b] - 0.10 * max_d
        hi = edges[b] + 0.08 * max_d
        if b == 4:
            hi = max_d + 1e-6
            lo = 0.86 * max_d
        m = finite & (gd >= lo) & (gd <= hi)
        if m.any():
            knots.append(sub[m].mean(axis=0))
        else:
            knots.append(knots[-1] + np.array([0.0, 0.0, -0.05]))
    return [(tuple(knots[i].tolist()), tuple(knots[i + 1].tolist())) for i in range(4)]


def prepare_parts() -> tuple[Path, dict[str, list[tuple[tuple[float, float, float], tuple[float, float, float]]]]]:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    src = common.load_source_glb(SOURCE_GLB)
    p, f = src.primary.positions, src.primary.indices
    fc = p[f].mean(axis=1)

    # 1. Cut localized back harness hub to split Tentacle_LL and Tentacle_LR cleanly from DocBody
    in_hub = (np.abs(fc[:, 0]) < 0.085) & (fc[:, 1] > 0.48) & (fc[:, 1] < 0.68) & (np.abs(fc[:, 2] - (-0.060)) < 0.015)
    f_keep = f[~in_hub]
    fl, _vl, _counts = common.find_connected_components(p, f_keep)
    uniq, cnts = np.unique(fl, return_counts=True)
    order = np.argsort(cnts)[::-1]
    assert len(order) >= 4 and cnts[order[3]] > 8000, f"Hub split failed: {cnts[order[:6]]}"

    body_lab = uniq[order[0]]
    big_labs = [uniq[order[i]] for i in range(1, 4)]

    # Classify the 3 already-split tentacles (UL, LL, LR) by centroid (X>0 Left, Y high Upper)
    tent_parts: dict[str, common.MeshPart] = {}
    for lab in big_labs:
        fm = fl == lab
        uv = np.unique(f_keep[fm].reshape(-1))
        ctr = p[uv].mean(axis=0)
        if ctr[1] > 0.56:
            cname = "UL" if ctr[0] > 0 else "UR"
        else:
            cname = "LL" if ctr[0] > 0 else "LR"
        tmp = common.MeshPart("tmp", p, src.primary.normals, src.primary.uvs, src.primary.tangents, f_keep)
        tent_parts[cname] = _cap_open_loops(_subset_part(tmp, fm, f"Tentacle_{cname}"), (0.0, 0.0, 1.0))

    # 2. Separate Tentacle_UR cleanly from body_lab via ORM metallic + emissive claw check!
    #    (Excludes glasses lenses near front head & waist belt near front torso!)
    body_faces = f_keep[fl == body_lab]
    orm = np.asarray(src.images["orm"], dtype=np.float32)
    emi = np.asarray(src.images["emissive"], dtype=np.float32)
    ho, wo, _ = orm.shape
    he, we, _ = emi.shape
    u_c = np.mod(src.primary.uvs[:, 0], 1.0)
    v_c = np.mod(src.primary.uvs[:, 1], 1.0)
    metal = orm[np.clip((v_c * (ho - 1)).astype(int), 0, ho - 1), np.clip((u_c * (wo - 1)).astype(int), 0, wo - 1), 2]
    glow = emi[np.clip((v_c * (he - 1)).astype(int), 0, he - 1), np.clip((u_c * (we - 1)).astype(int), 0, we - 1), 0]

    bf_c = p[body_faces].mean(axis=1)
    bf_met = metal[body_faces].mean(axis=1)
    bf_glow = glow[body_faces].max(axis=1)
    is_steel = ((bf_met > 130) | (bf_glow > 40)) & ~(
        (bf_c[:, 2] > 0.06) & (bf_c[:, 1] < 0.65) & (np.abs(bf_c[:, 0]) < 0.14)
    )
    # Grab the largest steel connected component in body_faces (= Tentacle_UR!)
    fl_s, _, _ = common.find_connected_components(p, body_faces[is_steel])
    us, cs = np.unique(fl_s, return_counts=True)
    ur_steel_lab = us[np.argmax(cs)]
    steel_indices = np.where(is_steel)[0]
    ur_mask_in_bf = np.zeros(len(body_faces), dtype=bool)
    ur_mask_in_bf[steel_indices[fl_s == ur_steel_lab]] = True

    tmp_b = common.MeshPart("tmp_b", p, src.primary.normals, src.primary.uvs, src.primary.tangents, body_faces)
    tent_parts["UR"] = _cap_open_loops(_subset_part(tmp_b, ur_mask_in_bf, "Tentacle_UR"), (0.0, 0.0, 1.0))

    # Remaining body faces (keep largest connected component = DocBody; discard tiny stray hub specks)
    rem_faces = body_faces[~ur_mask_in_bf]
    fl_r, _, _ = common.find_connected_components(p, rem_faces)
    ur, cr = np.unique(fl_r, return_counts=True)
    doc_lab = ur[np.argmax(cr)]
    tmp_r = common.MeshPart("tmp_r", p, src.primary.normals, src.primary.uvs, src.primary.tangents, rem_faces)
    body_part = _cap_open_loops(_subset_part(tmp_r, fl_r == doc_lab, "DocBody"), (0.0, 0.0, -1.0))

    assert set(tent_parts.keys()) == set(CORNERS), f"Missing tentacles! got {sorted(tent_parts.keys())}"
    print(
        f"[doc_ock] separated 5 clean parts: DocBody={len(body_part.indices)} "
        + " ".join(f"{c}={len(tent_parts[c].indices)}" for c in CORNERS)
    )

    # Compute exact 4-bone centerline chain for each tentacle anchored at back harness hub!
    hub_anchors = {
        "UL": np.array([0.020, 0.590, -0.068], dtype=np.float64),
        "UR": np.array([-0.025, 0.590, -0.058], dtype=np.float64),
        "LL": np.array([0.020, 0.545, -0.072], dtype=np.float64),
        "LR": np.array([-0.025, 0.545, -0.072], dtype=np.float64),
    }
    tent_chains: dict[str, list[tuple[tuple[float, float, float], tuple[float, float, float]]]] = {}
    for c in CORNERS:
        tent_chains[c] = _trace_tentacle_chain(tent_parts[c].positions, hub_anchors[c])

    prep_glb = WORK_DIR / f"{CHAR_ID}_prep.glb"
    parts = [body_part] + [tent_parts[c] for c in CORNERS]
    common.save_static_glb(prep_glb, parts, images=src.images, material=src.material)
    return prep_glb, tent_chains


def build_landmarks(
    tent_chains: dict[str, list[tuple[tuple[float, float, float], tuple[float, float, float]]]]
) -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    # Exact glTF Y-up coordinates for Doc Ock (slightly crouched, head shifted +X/+Z!)
    pts = {
        "hips": (0.015, 0.515, 0.110),
        "spine": (0.022, 0.585, 0.095),
        "spine1": (0.032, 0.655, 0.100),
        "spine2": (0.045, 0.720, 0.115),
        "neck": (0.060, 0.770, 0.145),
        "head": (0.068, 0.805, 0.172),
        "head_top": (0.072, 0.892, 0.180),
        # Left arm (+X, exact topological comp 2 at z in [-0.046, 0.053]!)
        "l_clavicle": (0.082, 0.730, 0.115),
        "l_shoulder": (0.142, 0.710, 0.095),
        "l_elbow": (0.192, 0.590, 0.045),
        "l_wrist": (0.215, 0.515, 0.012),
        "l_hand_tip": (0.242, 0.462, -0.008),
        # Right arm (-X, exact topological comp 1 at z in [0.102, 0.202]!)
        "r_clavicle": (-0.008, 0.730, 0.108),
        "r_shoulder": (-0.072, 0.712, 0.105),
        "r_elbow": (-0.142, 0.590, 0.132),
        "r_wrist": (-0.168, 0.505, 0.148),
        "r_hand_tip": (-0.188, 0.425, 0.158),
        # Left leg (+X, exact trouser-ring centroids measured from topological comp1!)
        "l_hip": (0.095, 0.485, 0.110),
        "l_knee": (0.132, 0.265, 0.100),
        "l_ankle": (0.118, 0.070, 0.030),
        "l_toe": (0.143, 0.018, 0.088),
        "l_toe_tip": (0.155, 0.014, 0.132),
        # Right leg (-X, exact trouser-ring centroids measured from topological comp2 in front of coat!)
        "r_hip": (-0.075, 0.485, 0.155),
        "r_knee": (-0.080, 0.265, 0.200),
        "r_ankle": (-0.135, 0.070, 0.167),
        "r_toe": (-0.131, 0.018, 0.215),
        "r_toe_tip": (-0.130, 0.014, 0.268),
    }
    lm = common.build_humanoid_joints(pts)
    for c in CORNERS:
        for i, seg in enumerate(tent_chains[c]):
            lm[f"Tentacle_{c}_{i}"] = seg
    return lm


def classify_regions(positions: np.ndarray, faces: np.ndarray, bone_segments: dict) -> np.ndarray:
    """Topological isolation of BOTH arms (y<0.58) AND BOTH trouser legs from coat skirt (y<0.33)."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)
    regions = np.full(n, "torso", dtype=object)

    # 1. Head, hair, and dark glasses strictly on head
    head_m = (p[:, 1] >= 0.770) & (p[:, 0] > -0.015) & (p[:, 0] < 0.155) & (p[:, 2] > 0.08)
    regions[head_m] = "head"

    # 2. Verified topological arm isolation below y=0.58 (both hands & cuffs 100% separate from trench coat!)
    _, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    u_y = np.zeros(int(inv.max()) + 1, dtype=np.float64)
    u_y[inv] = p[:, 1]
    u_low = u_y < 0.58
    e_u = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])
    keep_e = u_low[e_u].all(axis=1)
    adj = coo_matrix((np.ones(int(keep_e.sum()), np.int8), (e_u[keep_e, 0], e_u[keep_e, 1])), shape=(len(u_low), len(u_low)))
    _, c_lab = connected_components(adj, directed=False)

    l_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftHand"][1], np.float64), axis=1)))
    r_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightHand"][1], np.float64), axis=1)))
    body_seed = int(np.argmin(np.linalg.norm(p - np.array([0.118, 0.070, 0.030]), axis=1)))
    l_comp = c_lab[inv[l_seed]]
    r_comp = c_lab[inv[r_seed]]
    body_comp = c_lab[inv[body_seed]]
    assert l_comp != body_comp and r_comp != body_comp and l_comp != r_comp, (
        f"Doc Ock arm comps failed split! body={body_comp} l={l_comp} r={r_comp}"
    )

    is_la = c_lab[inv] == l_comp
    is_ra = c_lab[inv] == r_comp

    # Upper sleeves above y=0.58 strictly by proximity to upper-arm segments (shoulder -> elbow)
    d_lua = common._point_to_segment_dist(p, np.asarray(bone_segments["LeftUpperArm"][0]), np.asarray(bone_segments["LeftForeArm"][0]))
    d_rua = common._point_to_segment_dist(p, np.asarray(bone_segments["RightUpperArm"][0]), np.asarray(bone_segments["RightForeArm"][0]))
    is_la |= (~head_m) & (p[:, 1] >= 0.58) & (p[:, 1] < 0.74) & (d_lua < 0.088) & (p[:, 0] > 0.115)
    is_ra |= (~head_m) & (p[:, 1] >= 0.58) & (p[:, 1] < 0.74) & (d_rua < 0.088) & (p[:, 0] < -0.050)
    regions[is_la] = "left_arm"
    regions[is_ra] = "right_arm"

    # 3. Verified topological trouser-leg vs trench-coat-skirt split below y=0.33:
    #    comp0 (5285+ verts) = ENTIRE trench coat skirt -> stays 100% on torso/Hips!
    #    comp1 (2287+ verts) = left trouser + boot -> 100% left_leg!
    #    comp2 (2006+ verts) = right trouser + boot -> 100% right_leg!
    u_leg_cut = u_y < 0.33
    keep_leg_e = u_leg_cut[e_u].all(axis=1)
    adj_leg = coo_matrix(
        (np.ones(int(keep_leg_e.sum()), np.int8), (e_u[keep_leg_e, 0], e_u[keep_leg_e, 1])),
        shape=(len(u_low), len(u_low)),
    )
    _, leg_lab = connected_components(adj_leg, directed=False)

    ll_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftFoot"][0], np.float64), axis=1)))
    rl_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightFoot"][0], np.float64), axis=1)))
    coat_seed = int(np.argmin(np.linalg.norm(p - np.array([-0.12, 0.12, -0.10]), axis=1)))
    ll_comp = leg_lab[inv[ll_seed]]
    rl_comp = leg_lab[inv[rl_seed]]
    coat_comp = leg_lab[inv[coat_seed]]
    assert ll_comp != coat_comp and rl_comp != coat_comp and ll_comp != rl_comp, (
        f"Doc Ock leg/coat split failed! coat={coat_comp} ll={ll_comp} rl={rl_comp}"
    )

    is_ll_low = (p[:, 1] < 0.33) & (leg_lab[inv] == ll_comp)
    is_rl_low = (p[:, 1] < 0.33) & (leg_lab[inv] == rl_comp)
    # Exclude any arm vertices just in case
    regions[is_ll_low & (~head_m) & (~is_la) & (~is_ra)] = "left_leg"
    regions[is_rl_low & (~head_m) & (~is_la) & (~is_ra)] = "right_leg"

    # Upper thighs (y in [0.33, 0.48]): tight radius strictly along front trouser shafts so coat flaps stay on Hips!
    d_ll = common._point_to_segment_dist(p, np.asarray(bone_segments["LeftUpLeg"][0]), np.asarray(bone_segments["LeftLeg"][0]))
    d_rl = common._point_to_segment_dist(p, np.asarray(bone_segments["RightUpLeg"][0]), np.asarray(bone_segments["RightLeg"][0]))
    upper_leg_base = (~head_m) & (~is_la) & (~is_ra) & (p[:, 1] >= 0.33) & (p[:, 1] < 0.48)
    upper_ll = upper_leg_base & (d_ll < 0.068) & (p[:, 2] > 0.045) & (p[:, 0] > -0.01) & (d_ll <= d_rl)
    upper_rl = upper_leg_base & (d_rl < 0.068) & (p[:, 2] > 0.110) & (p[:, 0] < 0.01) & (d_rl < d_ll)
    regions[upper_ll] = "left_leg"
    regions[upper_rl] = "right_leg"
    return regions


def _compact_normal_orm_to_budget(glb_path: Path, source_glb: Path, max_bytes: int = int(4.40 * 1024 * 1024)) -> dict:
    """Keep 1024px WebP q=92 albedo & emissive untouched; downscale normal/ORM losslessly only if >4.4 MB."""
    import io

    if glb_path.stat().st_size <= max_bytes:
        return {"bytes": glb_path.stat().st_size, "size_mb": round(glb_path.stat().st_size / (1024 * 1024), 3)}

    src = common.load_source_glb(source_glb)
    for map_sz in (768, 640, 512):
        g, b = common._read_glb_chunks(glb_path)
        buf = bytearray(b)
        mat = g["materials"][0]
        slot_targets = {
            "normal": common._tex_image_idx(g, mat.get("normalTexture")),
            "orm": common._tex_image_idx(g, mat.get("pbrMetallicRoughness", {}).get("metallicRoughnessTexture")),
        }
        replace_bytes: dict[int, tuple[bytes, str]] = {}
        for slot, img_idx in slot_targets.items():
            if img_idx is None or slot not in src.images:
                continue
            im_s = common._resize_max(src.images[slot], map_sz)
            bio = io.BytesIO()
            im_s.save(bio, "WEBP", lossless=True, method=6)
            replace_bytes[img_idx] = (bio.getvalue(), "image/webp")

        bv_to_img = {im["bufferView"]: i for i, im in enumerate(g.get("images", [])) if "bufferView" in im}
        new_buf = bytearray()
        for bi, bv in enumerate(g["bufferViews"]):
            if bi in bv_to_img and bv_to_img[bi] in replace_bytes:
                chunk, mime = replace_bytes[bv_to_img[bi]]
                g["images"][bv_to_img[bi]]["mimeType"] = mime
            else:
                off = bv.get("byteOffset", 0)
                chunk = bytes(buf[off : off + bv["byteLength"]])
            pad = (-len(new_buf)) % 4
            if pad:
                new_buf.extend(b"\0" * pad)
            bv["byteOffset"] = len(new_buf)
            bv["byteLength"] = len(chunk)
            new_buf.extend(chunk)
        g["buffers"] = [{"byteLength": len(new_buf)}]
        common._write_glb_chunks(glb_path, g, new_buf)
        sz = glb_path.stat().st_size
        print(f"[doc_ock] normal/orm lossless WebP {map_sz}px -> {sz / (1024 * 1024):.3f} MB")
        if sz <= max_bytes:
            break
    return {"bytes": glb_path.stat().st_size, "size_mb": round(glb_path.stat().st_size / (1024 * 1024), 3)}


def main() -> None:
    prep_glb, tent_chains = prepare_parts()
    landmarks = build_landmarks(tent_chains)

    # Explicitly parent all 4 tentacle root bones to Spine2 (exact contract from brief!)
    bone_parents = {f"Tentacle_{c}_0": "Spine2" for c in CORNERS}
    chain_part_bones = {f"Tentacle_{c}": [f"Tentacle_{c}_{i}" for i in range(4)] for c in CORNERS}

    # Mild crouch unfold: straighten spine/neck forward lean slightly & lift arms gently into clean stance
    unfold = {
        "Spine": (-8.0, 0.0, 0.0),
        "Spine1": (-6.0, 0.0, 0.0),
        "LeftUpperArm": (6.0, 0.0, 12.0),
        "RightUpperArm": (6.0, 0.0, -10.0),
    }

    spec = common.RigSpec(
        char_id=CHAR_ID,
        source_glb=SOURCE_GLB,
        prep_glb=prep_glb,
        output_glb=OUTPUT_GLB,
        work_dir=WORK_DIR,
        target_tris=19000,
        part_tri_budgets={
            "DocBody": 10200,
            "Tentacle_UL": 2200,
            "Tentacle_UR": 2200,
            "Tentacle_LL": 2200,
            "Tentacle_LR": 2200,
        },
        head_center=(0.070, 0.815, 0.178),
        head_radius=0.105,
        head_inflate_k=3.2,
        target_height=1.84,
        landmarks=landmarks,
        bone_parents=bone_parents,
        vert_regions_fn=classify_regions,
        chain_part_bones=chain_part_bones,
        smooth_iters=8,
        unfold_pose=unfold,
        realign_after_unfold=True,
        double_sided=True,
        max_tex_size=1024,
        albedo_webp_quality=92,
        anim_profile={
            "archetype": "doc_ock",
            "include_boss_clips": True,
        },
    )
    res = common.run_rig_pipeline(spec)
    res.update(_compact_normal_orm_to_budget(OUTPUT_GLB, SOURCE_GLB))
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
