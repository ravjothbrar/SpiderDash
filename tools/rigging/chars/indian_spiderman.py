#!/usr/bin/env python3
"""Rigging & prop-separation pipeline for Spider-Man India (Pavitr Prabhakar).

Separates the fused white web line + gold spool-shaped bangle into its own
`PropWebBangle` MeshPart (bound 1.0 to `PropWebBangle` parented to `Spine2`,
visible ONLY in `idle` via `prop_web_bangle_visible_in_idle_only=True`), caps
the tiny fist openings cleanly using border-sampled glove UVs, computes clean
landmarks & geodesic-assisted region-gated skinning, unfolds cleanly to an
upright A-pose facing +Z, and exports `public/models/indian_spiderman.glb`.

Usage:
    .venv/bin/python tools/rigging/chars/indian_spiderman.py
"""

from __future__ import annotations

import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial.transform import Rotation as Rot

RIGGING_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RIGGING_DIR))
import common  # noqa: E402

CHAR_ID = "indian_spiderman"
SOURCE_GLB = common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb"
OUTPUT_GLB = common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb"
WORK_DIR = common.WORK_DIR / CHAR_ID

# Exact flat UV swatches created by `.source-models/pipeline/chars/indian_spiderman/pose.py`
PROP_SWATCHES: dict[str, tuple[tuple[float, float], tuple[int, int, int]]] = {
    "web": ((0.0511, 0.5305), (244, 244, 248)),
    "gold": ((0.6436, 0.1895), (226, 160, 42)),
    "purple": ((0.5018, 0.1648), (88, 28, 92)),
    "red": ((0.4065, 0.9383), (196, 40, 44)),
}


def _unit(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-12)


def _compact_mesh(
    positions: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    faces: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    used = np.unique(faces.reshape(-1))
    remap = np.full(len(positions), -1, dtype=np.int64)
    remap[used] = np.arange(len(used), dtype=np.int64)
    return (
        positions[used].astype(np.float32),
        normals[used].astype(np.float32),
        uvs[used].astype(np.float32),
        remap[faces].astype(np.uint32),
    )


def _boundary_directed_edges(
    positions: np.ndarray,
    faces: np.ndarray,
) -> list[tuple[int, int]]:
    """Find directed half-edges (u, v) whose opposite half-edge (v, u) is missing after welding."""
    _, inv, wf = common.weld_vertices(positions, faces, tol=1e-6)
    # Build mapping from welded edge -> list of original directed edges
    undir_counts: Counter[tuple[int, int]] = Counter()
    edge_samples: dict[tuple[int, int], tuple[int, int]] = {}
    for tri in faces:
        for a, b in ((int(tri[0]), int(tri[1])), (int(tri[1]), int(tri[2])), (int(tri[2]), int(tri[0]))):
            wa, wb = int(inv[a]), int(inv[b])
            if wa == wb:
                continue
            key = (min(wa, wb), max(wa, wb))
            undir_counts[key] += 1
            edge_samples[key] = (a, b)
    out: list[tuple[int, int]] = []
    for key, cnt in undir_counts.items():
        if cnt == 1:
            # Flip winding to close the hole outward: opposite of existing half-edge (a, b) is (b, a)
            a, b = edge_samples[key]
            out.append((b, a))
    return out


def _cap_holes_from_border(
    positions: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    faces: np.ndarray,
    *,
    fixed_uv: tuple[float, float] | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, int]:
    """Seal every boundary hole loop with a centroid fan using border-sampled UVs."""
    _, inv, _ = common.weld_vertices(positions, faces, tol=1e-6)
    half_edges = _boundary_directed_edges(positions, faces)
    if not half_edges:
        return positions, normals, uvs, faces, 0

    # Group boundary edges by welded connectivity (handles T-junctions/multi-loop safely)
    adj: dict[int, set[int]] = defaultdict(set)
    edge_by_welded: list[tuple[int, int, int, int]] = []
    for b, a in half_edges:
        wb, wa = int(inv[b]), int(inv[a])
        adj[wb].add(wa)
        adj[wa].add(wb)
        edge_by_welded.append((wb, wa, b, a))

    visited: set[int] = set()
    new_pos: list[np.ndarray] = []
    new_nrm: list[np.ndarray] = []
    new_uv: list[np.ndarray] = []
    new_faces: list[list[int]] = []
    next_vi = len(positions)
    caps_added = 0

    for start_w in list(adj.keys()):
        if start_w in visited:
            continue
        stack = [start_w]
        comp_w: set[int] = set()
        while stack:
            u = stack.pop()
            if u in visited:
                continue
            visited.add(u)
            comp_w.add(u)
            for nb in adj[u]:
                if nb not in visited:
                    stack.append(nb)

        comp_edges = [(b, a) for wb, wa, b, a in edge_by_welded if wb in comp_w]
        if len(comp_edges) < 3:
            continue
        border_vis = np.unique([v for e in comp_edges for v in e])
        center = positions[border_vis].mean(axis=0).astype(np.float32)

        # Estimate outward cap normal from triangle fan orientation
        n_acc = np.zeros(3, dtype=np.float64)
        for b, a in comp_edges:
            n_acc += np.cross(positions[a] - positions[b], center - positions[b])
        n_norm = float(np.linalg.norm(n_acc))
        cap_n = (n_acc / n_norm).astype(np.float32) if n_norm > 1e-10 else np.array([0.0, 1.0, 0.0], np.float32)

        if fixed_uv is not None:
            cap_uv = np.array(fixed_uv, dtype=np.float32)
        else:
            cap_uv = common.cap_uv_from_border(uvs, border_vis, target_xyz=center, positions=positions)

        c_idx = next_vi
        next_vi += 1
        new_pos.append(center)
        new_nrm.append(cap_n)
        new_uv.append(cap_uv)

        # Also create matching UV ring vertices along cap so UV seams never stretch!
        for b, a in comp_edges:
            uv_a = np.array(fixed_uv, np.float32) if fixed_uv is not None else uvs[a]
            uv_b = np.array(fixed_uv, np.float32) if fixed_uv is not None else uvs[b]
            ia = next_vi
            ib = next_vi + 1
            next_vi += 2
            new_pos.append(positions[b])
            new_pos.append(positions[a])
            new_nrm.append(cap_n)
            new_nrm.append(cap_n)
            new_uv.append(uv_b)
            new_uv.append(uv_a)
            new_faces.append([ia, ib, c_idx])
        caps_added += 1

    if not new_faces:
        return positions, normals, uvs, faces, 0

    pos_out = np.vstack([positions, np.asarray(new_pos, np.float32)])
    nrm_out = np.vstack([normals, np.asarray(new_nrm, np.float32)])
    uv_out = np.vstack([uvs, np.asarray(new_uv, np.float32)])
    f_out = np.vstack([faces, np.asarray(new_faces, np.uint32)])
    return pos_out, nrm_out, uv_out, f_out, caps_added


def separate_web_bangle(src: common.SourceGLB) -> tuple[list[common.MeshPart], dict[str, Any]]:
    """Extract the fused white web line + gold spool bangle cleanly from Pavitr's fists."""
    part = src.primary
    p = part.positions.astype(np.float32)
    n = part.normals.astype(np.float32)
    uv = part.uvs.astype(np.float32)
    f = part.indices.astype(np.uint32)

    alb = np.asarray(src.images["albedo"])
    h_img, w_img, _ = alb.shape
    px = np.clip((uv[:, 0] * w_img).astype(int), 0, w_img - 1)
    py = np.clip((uv[:, 1] * h_img).astype(int), 0, h_img - 1)
    rgb = alb[py, px].astype(np.float64)

    prop_v = np.zeros(len(p), dtype=bool)
    swatch_counts: dict[str, int] = {}
    for sname, (uv_c, col_c) in PROP_SWATCHES.items():
        m = (
            (np.linalg.norm(uv - np.asarray(uv_c, np.float64), axis=1) < 0.0035)
            & (np.linalg.norm(rgb - np.asarray(col_c, np.float64), axis=1) < 12.0)
        )
        prop_v |= m
        swatch_counts[sname] = int(m.sum())

    # Include faces where all 3 vertices sit on the exact prop swatches
    prop_f_mask = prop_v[f].all(axis=1)
    # Also restrict to connected components of size >= 20 in front of torso (web tip + main rod/bangle)
    prop_idx = np.nonzero(prop_f_mask)[0]
    flab, _, _ = common.find_connected_components(p, f[prop_idx])
    keep_prop_f = np.zeros(len(f), dtype=bool)
    comp_sizes = []
    for ci in np.unique(flab):
        cm = flab == ci
        fp = p[f[prop_idx[cm]]].reshape(-1, 3)
        if int(cm.sum()) >= 20 and float(fp[:, 2].mean()) > 0.14:
            keep_prop_f[prop_idx[cm]] = True
            comp_sizes.append(int(cm.sum()))

    # Measure bangle centroid & axis from gold vertices in separated prop
    body_p, body_n, body_uv, body_f = _compact_mesh(p, n, uv, f[~keep_prop_f])
    prop_p, prop_n, prop_uv, prop_f = _compact_mesh(p, n, uv, f[keep_prop_f])

    # Cap tiny fist openings cleanly using border-sampled glove UV
    body_p, body_n, body_uv, body_f, body_caps = _cap_holes_from_border(body_p, body_n, body_uv, body_f)
    # Cap tiny open ends of the web rod with white web swatch UV
    prop_p, prop_n, prop_uv, prop_f, prop_caps = _cap_holes_from_border(
        prop_p,
        prop_n,
        prop_uv,
        prop_f,
        fixed_uv=PROP_SWATCHES["web"][0],
    )

    body_tan = common.compute_tangents(body_p, body_n, body_uv, body_f)
    prop_tan = common.compute_tangents(prop_p, prop_n, prop_uv, prop_f)

    # Locate bangle center & web endpoints for PropWebBangle bone placement
    prop_uv_gold = np.linalg.norm(prop_uv - np.asarray(PROP_SWATCHES["gold"][0]), axis=1) < 0.0035
    bangle_center = prop_p[prop_uv_gold].mean(axis=0) if prop_uv_gold.any() else prop_p.mean(axis=0)
    r_end = prop_p[int(np.argmin(prop_p[:, 0]))]
    l_end = prop_p[int(np.argmax(prop_p[:, 0]))]

    parts = [
        common.MeshPart("Character", body_p, body_n, body_uv, body_tan, body_f),
        common.MeshPart("PropWebBangle", prop_p, prop_n, prop_uv, prop_tan, prop_f),
    ]
    meta = {
        "swatch_verts": swatch_counts,
        "prop_faces": int(keep_prop_f.sum()),
        "prop_components": sorted(comp_sizes, reverse=True),
        "body_faces": int(len(body_f)),
        "body_caps": body_caps,
        "prop_caps": prop_caps,
        "bangle_center": bangle_center.tolist(),
        "r_end": r_end.tolist(),
        "l_end": l_end.tolist(),
    }
    return parts, meta


def _shortest_arc(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ua, ub = _unit(a.astype(np.float64)), _unit(b.astype(np.float64))
    dot = float(np.clip(ua @ ub, -1.0, 1.0))
    if dot > 0.999999:
        return np.eye(3)
    if dot < -0.999999:
        axis = np.cross(ua, np.array([0.0, 0.0, 1.0]))
        if np.linalg.norm(axis) < 1e-6:
            axis = np.cross(ua, np.array([1.0, 0.0, 0.0]))
        return Rot.from_rotvec(_unit(axis) * math.pi).as_matrix()
    axis = np.cross(ua, ub)
    ang = math.atan2(float(np.linalg.norm(axis)), dot)
    return Rot.from_rotvec(_unit(axis) * ang).as_matrix()


def _mat_to_gltf_euler_deg(mat: np.ndarray) -> tuple[float, float, float]:
    """Convert 3x3 matrix to (rx, ry, rz) degrees matching common.py: Ry(ry) @ Rx(rx) @ Rz(rz)."""
    ry, rx, rz = Rot.from_matrix(mat).as_euler("YXZ", degrees=True)
    return (round(float(rx), 3), round(float(ry), 3), round(float(rz), 3))


def _compute_unfold_pose(
    segments: dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]],
    parents: dict[str, str | None],
    target_dirs: dict[str, tuple[float, float, float]],
    *,
    explicit_world_mats: dict[str, np.ndarray] | None = None,
) -> dict[str, tuple[float, float, float]]:
    """Compute exact per-bone local (rx, ry, rz) glTF deltas in topological parent order."""
    world_mats: dict[str, np.ndarray] = {}
    out: dict[str, tuple[float, float, float]] = {}

    order = [
        "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
        "LeftShoulder", "LeftUpperArm", "LeftForeArm", "LeftHand",
        "RightShoulder", "RightUpperArm", "RightForeArm", "RightHand",
        "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
        "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
    ]
    explicit = explicit_world_mats or {}
    for bn in order:
        if bn not in segments:
            continue
        p_name = parents.get(bn)
        w_parent = world_mats.get(p_name, np.eye(3)) if p_name else np.eye(3)
        if bn in explicit:
            w_cur = explicit[bn]
        elif bn in target_dirs:
            h, t = np.asarray(segments[bn][0]), np.asarray(segments[bn][1])
            d_cur = w_parent @ (t - h)
            r_need = _shortest_arc(d_cur, np.asarray(target_dirs[bn], np.float64))
            w_cur = r_need @ w_parent
        else:
            w_cur = w_parent
        r_local = w_parent.T @ w_cur
        world_mats[bn] = w_cur
        eul = _mat_to_gltf_euler_deg(r_local)
        if max(abs(x) for x in eul) > 0.05:
            out[bn] = eul
    return out


def compute_landmarks(
    body_p: np.ndarray,
    prop_meta: dict[str, Any],
) -> tuple[dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]], dict[str, tuple[float, float, float]]]:
    """Measure exact anatomical landmarks on Pavitr's separated body mesh."""
    def mean_in(mask: np.ndarray, fallback: tuple[float, float, float]) -> tuple[float, float, float]:
        q = body_p[mask]
        if len(q) == 0:
            return fallback
        m = q.mean(axis=0)
        return (float(m[0]), float(m[1]), float(m[2]))

    # Measure arm joints from |X| bands strictly isolated from torso
    def arm_pt(side: float, x0: float, x1: float, y_lo: float, y_hi: float) -> tuple[float, float, float]:
        m = (body_p[:, 0] * side >= x0) & (body_p[:, 0] * side <= x1) & (body_p[:, 1] >= y_lo) & (body_p[:, 1] <= y_hi)
        q = body_p[m]
        c = q.mean(axis=0)
        return (float(c[0]), float(c[1]), float(c[2]))

    # Notice source pose.py torso is at cx~0.0, cz~0.013 with right foot forward (+0.06m), left arm lower, right arm raised
    l_sh = arm_pt(1.0, 0.145, 0.185, 0.78, 0.92)
    l_el = arm_pt(1.0, 0.225, 0.255, 0.68, 0.80)
    l_wr = arm_pt(1.0, 0.320, 0.352, 0.56, 0.67)
    l_ht = arm_pt(1.0, 0.365, 0.415, 0.53, 0.64)

    r_sh = arm_pt(-1.0, 0.145, 0.185, 0.78, 0.92)
    r_el = arm_pt(-1.0, 0.225, 0.260, 0.72, 0.85)
    r_wr = arm_pt(-1.0, 0.320, 0.350, 0.84, 0.95)
    r_ht = arm_pt(-1.0, 0.365, 0.415, 0.88, 0.96)

    # Legs (strictly inside |x| < 0.13 so hands/arms are excluded!)
    l_hip = mean_in((body_p[:, 0] > 0.02) & (body_p[:, 0] < 0.12) & (body_p[:, 1] > 0.50) & (body_p[:, 1] < 0.56), (0.065, 0.54, 0.005))
    r_hip = mean_in((body_p[:, 0] < -0.02) & (body_p[:, 0] > -0.12) & (body_p[:, 1] > 0.50) & (body_p[:, 1] < 0.56), (-0.065, 0.54, 0.015))
    l_knee = mean_in((body_p[:, 0] > 0.01) & (body_p[:, 0] < 0.115) & (body_p[:, 1] > 0.28) & (body_p[:, 1] < 0.33), (0.072, 0.31, -0.025))
    r_knee = mean_in((body_p[:, 0] < -0.01) & (body_p[:, 0] > -0.115) & (body_p[:, 1] > 0.28) & (body_p[:, 1] < 0.33), (-0.072, 0.31, 0.014))
    l_ankle = mean_in((body_p[:, 0] > 0.02) & (body_p[:, 0] < 0.11) & (body_p[:, 1] > 0.06) & (body_p[:, 1] < 0.095), (0.062, 0.078, -0.041))
    r_ankle = mean_in((body_p[:, 0] < -0.02) & (body_p[:, 0] > -0.11) & (body_p[:, 1] > 0.06) & (body_p[:, 1] < 0.095), (-0.080, 0.077, 0.042))

    # Foot toes (front-most sole band)
    l_sole = body_p[(body_p[:, 0] > 0.02) & (body_p[:, 1] < 0.03)]
    r_sole = body_p[(body_p[:, 0] < -0.02) & (body_p[:, 1] < 0.03)]
    l_zmax = float(np.percentile(l_sole[:, 2], 97))
    r_zmax = float(np.percentile(r_sole[:, 2], 97))
    l_toe = (l_ankle[0], 0.018, l_ankle[2] + 0.62 * (l_zmax - l_ankle[2]))
    l_toe_tip = (l_ankle[0], 0.012, l_zmax)
    r_toe = (r_ankle[0], 0.018, r_ankle[2] + 0.62 * (r_zmax - r_ankle[2]))
    r_toe_tip = (r_ankle[0], 0.012, r_zmax)

    # Torso & head centerline (use mask core below hair tuft so hair asymmetry doesn't shift head X)
    waist = mean_in((np.abs(body_p[:, 0]) < 0.11) & (body_p[:, 1] > 0.62) & (body_p[:, 1] < 0.66), (0.0, 0.64, 0.020))
    spine1 = mean_in((np.abs(body_p[:, 0]) < 0.115) & (body_p[:, 1] > 0.72) & (body_p[:, 1] < 0.77), (0.0, 0.745, 0.015))
    chest = mean_in((np.abs(body_p[:, 0]) < 0.125) & (body_p[:, 1] > 0.83) & (body_p[:, 1] < 0.88), (0.0, 0.855, 0.012))
    neck = mean_in((np.abs(body_p[:, 0]) < 0.08) & (body_p[:, 1] > 0.945) & (body_p[:, 1] < 0.985), (0.012, 0.965, 0.005))
    # Head mask is roughly centered around x=0.025 (slightly turned right in source)
    head_base = (neck[0] + 0.01, 1.00, neck[2] + 0.015)
    head_top = (head_base[0], 1.155, head_base[2] + 0.01)

    pts = {
        "hips": (0.5 * (l_hip[0] + r_hip[0]), 0.56, 0.5 * (l_hip[2] + r_hip[2])),
        "spine": waist,
        "spine1": spine1,
        "spine2": chest,
        "neck": neck,
        "head": head_base,
        "head_top": head_top,
        "l_clavicle": (0.036, 0.86, chest[2]),
        "l_shoulder": (0.138, 0.845, l_sh[2]),
        "l_elbow": l_el,
        "l_wrist": l_wr,
        "l_hand_tip": l_ht,
        "r_clavicle": (-0.036, 0.86, chest[2]),
        "r_shoulder": (-0.138, 0.845, r_sh[2]),
        "r_elbow": r_el,
        "r_wrist": r_wr,
        "r_hand_tip": r_ht,
        "l_hip": l_hip,
        "l_knee": l_knee,
        "l_ankle": l_ankle,
        "l_toe": l_toe,
        "l_toe_tip": l_toe_tip,
        "r_hip": r_hip,
        "r_knee": r_knee,
        "r_ankle": r_ankle,
        "r_toe": r_toe,
        "r_toe_tip": r_toe_tip,
    }
    segs = common.build_humanoid_joints(pts)

    # PropWebBangle bone pivoted at the gold bangle center so scale=0.0001 collapses neatly inside torso
    bc = np.asarray(prop_meta["bangle_center"], dtype=np.float64)
    segs["PropWebBangle"] = (
        (float(bc[0]), float(bc[1]), float(bc[2])),
        (float(bc[0]), float(bc[1]) + 0.08, float(bc[2])),
    )

    # Compute exact unfold rotations (neutral upright A-pose facing +Z)
    # Note: source pose.py rotated CHEST by (2, 10, -2.5) and HEAD by (3, -16, 4)
    unfold = _compute_unfold_pose(
        segs,
        common.DEFAULT_BONE_PARENTS,
        target_dirs={
            "LeftUpperArm": (0.72, -0.69, 0.0),
            "LeftForeArm": (0.72, -0.69, 0.0),
            "LeftHand": (0.72, -0.69, 0.0),
            "RightUpperArm": (-0.72, -0.69, 0.0),
            "RightForeArm": (-0.72, -0.69, 0.0),
            "RightHand": (-0.72, -0.69, 0.0),
            "LeftUpLeg": (0.015, -1.0, 0.0),
            "LeftLeg": (0.0, -1.0, 0.0),
            "LeftFoot": (0.0, -0.35, 0.94),
            "RightUpLeg": (-0.015, -1.0, 0.0),
            "RightLeg": (0.0, -1.0, 0.0),
            "RightFoot": (0.0, -0.35, 0.94),
        },
        explicit_world_mats={
            "Spine2": Rot.from_euler("YXZ", [-8.0, -2.0, 2.0], degrees=True).as_matrix(),
            "Head": Rot.from_euler("YXZ", [8.0, -2.0, -2.0], degrees=True).as_matrix(),
        },
    )
    return segs, unfold


def make_indian_regions(
    positions: np.ndarray,
    faces: np.ndarray,
    bone_segments: dict[str, tuple[np.ndarray, np.ndarray]],
) -> np.ndarray:
    """Geodesic-assisted anatomical region labels keeping curly hair on Head & hands clear of dhoti."""
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)

    # Build welded geodesic adjacency graph
    up, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    e = np.unique(np.sort(np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]]), axis=1), axis=0)
    a, b = e.T
    el = np.linalg.norm(up[a] - up[b], axis=1)
    graph = coo_matrix((np.r_[el, el], (np.r_[a, b], np.r_[b, a])), shape=(len(up), len(up))).tocsr()

    def nearest_u(xyz: np.ndarray) -> int:
        return int(np.argmin(np.linalg.norm(up - xyz, axis=1)))

    # Compute geodesic distance to hands, feet, head top
    l_ht = nearest_u(np.asarray(bone_segments["LeftHand"][1]))
    r_ht = nearest_u(np.asarray(bone_segments["RightHand"][1]))
    l_sh = np.asarray(bone_segments["LeftUpperArm"][0])
    r_sh = np.asarray(bone_segments["RightUpperArm"][0])
    neck = np.asarray(bone_segments["Neck"][0])
    l_hip = np.asarray(bone_segments["LeftUpLeg"][0])
    r_hip = np.asarray(bone_segments["RightUpLeg"][0])

    d_la_u = dijkstra(graph, indices=l_ht)
    d_ra_u = dijkstra(graph, indices=r_ht)
    d_la = d_la_u[inv]
    d_ra = d_ra_u[inv]

    # Geodesic distance from shoulder gives exact arm length cutoff
    l_arm_len = float(d_la_u[nearest_u(l_sh)])
    r_arm_len = float(d_ra_u[nearest_u(r_sh)])

    regions = np.full(n, "torso", dtype=object)

    # Head & all curly hair strictly above neck plane (hair drops slightly behind/around neck to y~0.94)
    is_head = (p[:, 1] >= neck[1] - 0.015) & (np.abs(p[:, 0] - neck[0]) < 0.145)
    regions[is_head] = "head"

    # Arms isolated strictly by geodesic distance from hands + shoulder X plane
    is_la = (~is_head) & (d_la < l_arm_len + 0.03) & (p[:, 0] > l_sh[0] - 0.025)
    is_ra = (~is_head) & (~is_la) & (d_ra < r_arm_len + 0.03) & (p[:, 0] < r_sh[0] + 0.025)
    regions[is_la] = "left_arm"
    regions[is_ra] = "right_arm"

    # Legs below hip/crotch plane using EXACT topological separation below y=0.45
    # (prevents thigh triangles from tearing against the front hanging dhoti sash!)
    crotch_y = min(l_hip[1], r_hip[1]) - 0.01
    cx = 0.5 * (l_hip[0] + r_hip[0])

    # Identify exact disconnected leg vs front-sash components below y=0.455
    low_u = up[:, 1] < 0.455
    e_raw = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])
    ke = low_u[e_raw].all(axis=1)
    adj_low = coo_matrix((np.ones(int(ke.sum()), np.int8), (e_raw[ke, 0], e_raw[ke, 1])), shape=(len(up), len(up)))
    _, low_lab = connected_components(adj_low, directed=False)

    l_foot_seed = low_lab[nearest_u(np.asarray(bone_segments["LeftFoot"][0]))]
    r_foot_seed = low_lab[nearest_u(np.asarray(bone_segments["RightFoot"][0]))]

    is_ll_low = low_u[inv] & (low_lab[inv] == l_foot_seed)
    is_rl_low = low_u[inv] & (low_lab[inv] == r_foot_seed)
    is_sash_low = low_u[inv] & (~is_ll_low) & (~is_rl_low) & (np.abs(p[:, 0] - cx) < 0.08)

    # Upper dhoti/hip skirt band [0.455 .. crotch_y+0.042]: split cleanly left/right
    # except strictly anterior sash bridge (z > 0.078 & centered)
    is_upper_leg = (~is_head) & (~is_la) & (~is_ra) & (~low_u[inv]) & (p[:, 1] < crotch_y + 0.042)
    is_sash_up = is_upper_leg & (np.abs(p[:, 0] - cx) < 0.040) & (p[:, 2] > 0.080)

    regions[(is_ll_low | (is_upper_leg & (~is_sash_up) & (p[:, 0] >= cx))) & (~is_la) & (~is_ra) & (~is_head)] = "left_leg"
    regions[(is_rl_low | (is_upper_leg & (~is_sash_up) & (p[:, 0] < cx))) & (~is_la) & (~is_ra) & (~is_head)] = "right_leg"
    # Note: is_sash_low and is_sash_up stay "torso" so the front cloth flap hangs cleanly from Hips!
    _ = is_sash_low

    return regions


def align_prop_to_idle_hands(output_glb: Path, prep_glb: Path, prop_meta: dict[str, Any]) -> dict[str, Any] | None:
    """Measure Pavitr's real idle-frame-0 world skinned hand centers and PropWebBangle endpoints."""
    import os
    import subprocess

    eval_script = WORK_DIR / "eval_idle_hands.py"
    eval_out = WORK_DIR / "idle_hands.json"
    eval_script.write_text(f"""
import bpy, json
from mathutils import Matrix, Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath={str(output_glb)!r})
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
me = [o for o in bpy.data.objects if o.type == 'MESH'][0]
act = next(a for a in bpy.data.actions if a.name.startswith('idle'))
arm.animation_data_create()
arm.animation_data.action = act
bpy.context.scene.frame_set(0)
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
ev = me.evaluated_get(deps)
em = ev.to_mesh()
C = Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))
C_inv = C.inverted()
def g(v): return [float(v.x), float(v.z), float(-v.y)]
def m_gltf(m):
    M = C @ m @ C_inv
    return [list(r) for r in M]
out = {{}}
for bn in ('LeftHand', 'RightHand', 'PropWebBangle'):
    vg = me.vertex_groups[bn].index
    pts = [ev.matrix_world @ v.co for v in em.vertices if any(grp.group == vg and grp.weight > 0.5 for grp in v.groups)]
    if pts:
        # Use bl->gltf coords
        gpts = [g(q) for q in pts]
        mean = [sum(q[i] for q in gpts)/len(gpts) for i in range(3)]
        r_end = min(gpts, key=lambda q: q[0])
        l_end = max(gpts, key=lambda q: q[0])
        out[bn] = {{'mean': mean, 'r_end': r_end, 'l_end': l_end}}
sp2_pb = arm.pose.bones['Spine2']
out['Spine2_pose_mat'] = m_gltf(arm.matrix_world @ sp2_pb.matrix)
out['Spine2_rest_mat'] = m_gltf(arm.matrix_world @ sp2_pb.bone.matrix_local)
open({str(eval_out)!r}, 'w').write(json.dumps(out, indent=2))
""")
    env = os.environ.copy()
    existing_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = str(common.VENV_SITE_PACKAGES) + (os.pathsep + existing_pp if existing_pp else "")
    res = subprocess.run(
        [str(common.BLENDER_BIN), "--background", "--python", str(eval_script)],
        env=env,
        text=True,
        capture_output=True,
    )
    if res.returncode != 0 or not eval_out.exists():
        print("[indian_spiderman] WARN: could not evaluate idle hands:", res.stderr[-500:])
        return None

    info = json.loads(eval_out.read_text())
    r_hand = np.asarray(info["RightHand"]["mean"], np.float64)
    l_hand = np.asarray(info["LeftHand"]["mean"], np.float64)
    pb_r = np.asarray(info["PropWebBangle"]["r_end"], np.float64)
    pb_l = np.asarray(info["PropWebBangle"]["l_end"], np.float64)
    print(
        "[indian_spiderman] idle hands R:", r_hand.round(3), "L:", l_hand.round(3),
        "| prop r_end:", pb_r.round(3), "l_end:", pb_l.round(3),
        "| span:", round(float(np.linalg.norm(l_hand - r_hand)), 3),
    )
    return info


def build() -> dict[str, Any]:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    src = common.load_source_glb(SOURCE_GLB)
    parts, prop_meta = separate_web_bangle(src)
    print(f"[{CHAR_ID}] separated prop: {json.dumps(prop_meta, indent=2)}")

    prep_glb = WORK_DIR / "prep.glb"
    common.save_static_glb(prep_glb, parts, images=src.images, material=src.material)

    body_part = parts[0]
    segs, unfold = compute_landmarks(body_part.positions, prop_meta)
    print(f"[{CHAR_ID}] unfold_pose: {unfold}")

    def run_once(cur_prep: Path, cur_segs: dict[str, Any]) -> dict[str, Any]:
        spec = common.RigSpec(
            char_id=CHAR_ID,
            source_glb=SOURCE_GLB,
            output_glb=OUTPUT_GLB,
            work_dir=WORK_DIR,
            prep_glb=cur_prep,
            target_tris=15400,
            part_tri_budgets={"PropWebBangle": 1000},
            head_center=(0.03, 1.07, 0.035),
            head_radius=0.145,
            head_inflate_k=3.2,
            target_height=1.80,
            landmarks=cur_segs,
            vert_regions_fn=make_indian_regions,
            rigid_part_bones={"PropWebBangle": "PropWebBangle"},
            smooth_iters=14,
            unfold_pose=unfold,
            realign_after_unfold=True,
            center_on_hips=True,
            anim_profile={"prop_web_bangle_visible_in_idle_only": True},
            double_sided=False,
            max_tex_size=1024,
            albedo_webp_quality=92,
        )
        return common.run_rig_pipeline(spec)

    res = run_once(prep_glb, segs)

    # Pass 2: measure Pavitr's real idle-frame-0 hands (action 'idle_Armature') and fit PropWebBangle
    # cleanly from RightHand pinch -> LeftHand pinch (keep slight inward trim so bangle hangs in front!)
    info = align_prop_to_idle_hands(OUTPUT_GLB, prep_glb, prop_meta)
    if info is not None:
        # Target rod runs straight between Pavitr's right fist center and left fist center in idle
        r_hand = np.asarray(info["RightHand"]["mean"], np.float64)
        l_hand = np.asarray(info["LeftHand"]["mean"], np.float64)
        pb_r_cur = np.asarray(info["PropWebBangle"]["r_end"], np.float64)
        pb_l_cur = np.asarray(info["PropWebBangle"]["l_end"], np.float64)

        # Compute world-space rigid+scale alignment from current idle PropWebBangle -> idle hands
        cur_dir = pb_l_cur - pb_r_cur
        tgt_dir = l_hand - r_hand
        # Slight Z nudge forward (+0.02m) keeps the hanging spool bangle clear of his chest/emblem
        tgt_mid = 0.5 * (r_hand + l_hand) + np.array([0.0, -0.02, 0.035])
        cur_mid = 0.5 * (pb_r_cur + pb_l_cur)
        cur_len = float(np.linalg.norm(cur_dir))
        tgt_len = float(np.linalg.norm(tgt_dir)) * 0.96

        if cur_len > 0.1 and tgt_len > 0.1:
            # Map world delta back into Spine2 rest space, then prep space (removing Spine2 unfold rotation)
            sp2_pose = np.asarray(info["Spine2_pose_mat"], np.float64)
            sp2_rest = np.asarray(info["Spine2_rest_mat"], np.float64)
            to_rest_3 = sp2_rest[:3, :3] @ np.linalg.inv(sp2_pose[:3, :3])
            R_world = _shortest_arc(cur_dir, tgt_dir)
            s_fit = float(np.clip(tgt_len / cur_len, 0.50, 1.22))

            R_sp2_unfold = Rot.from_euler("YXZ", [-8.0, -2.0, 2.0], degrees=True).as_matrix()
            R_prep = R_sp2_unfold.T @ to_rest_3 @ R_world @ to_rest_3.T @ R_sp2_unfold
            delta_rest = to_rest_3 @ (tgt_mid - cur_mid)
            body_h = float(np.ptp(body_part.positions[:, 1]))
            out_scale = 1.80 / max(body_h, 1e-4)
            delta_prep = (R_sp2_unfold.T @ delta_rest) / out_scale

            prop_part = parts[1]
            pp = prop_part.positions.astype(np.float64)
            pr_end = pp[int(np.argmin(pp[:, 0]))]
            pl_end = pp[int(np.argmax(pp[:, 0]))]
            p_mid_prep = 0.5 * (pr_end + pl_end)

            pp_new = (R_prep @ (pp - p_mid_prep).T).T * s_fit + p_mid_prep + delta_prep
            pn_new = _unit((R_prep @ prop_part.normals.astype(np.float64).T).T)
            ptan_new = common.compute_tangents(pp_new, pn_new, prop_part.uvs, prop_part.indices)
            parts_aligned = [
                parts[0],
                common.MeshPart("PropWebBangle", pp_new.astype(np.float32), pn_new.astype(np.float32), prop_part.uvs, ptan_new, prop_part.indices),
            ]
            prep2 = WORK_DIR / "prep_aligned.glb"
            common.save_static_glb(prep2, parts_aligned, images=src.images, material=src.material)

            segs2 = dict(segs)
            new_bc = (np.asarray(prop_meta["bangle_center"]) - p_mid_prep) @ R_prep.T * s_fit + p_mid_prep + delta_prep
            segs2["PropWebBangle"] = (
                (float(new_bc[0]), float(new_bc[1]), float(new_bc[2])),
                (float(new_bc[0]), float(new_bc[1]) + 0.08, float(new_bc[2])),
            )
            print(f"[{CHAR_ID}] aligning PropWebBangle s={s_fit:.3f} shift={np.round(delta_prep, 4).tolist()}")
            res = run_once(prep2, segs2)
            align_prop_to_idle_hands(OUTPUT_GLB, prep2, prop_meta)

    print(f"[{CHAR_ID}] DONE -> {res}")
    return res


if __name__ == "__main__":
    build()
