#!/usr/bin/env python3
"""Rigging, waldo-separation, and A-pose unfolding pipeline for Iron Spider.

Source `.source-models/models/iron_spider.glb` is in a deep diagonal crouched
lunge (head at y≈0.71m, torso twisted ~-44° around Y, right arm extended back,
left arm reaching forward) with 4 machined gold spider arms (waldoes) fused to
his upper back plate.

This script:
1. Separates all 4 waldoes (`Waldo_UL`, `Waldo_UR`, `Waldo_LL`, `Waldo_LR`)
   cleanly at their 100%-gold socket flanges using welded geodesic distance
   from each blade tip (zero overlap, zero suit damage).
2. Seals the 4 tiny back-plate socket openings and waldo bases cleanly using
   `common.cap_uv_from_border` (matching adjacent metallic gold flange UV).
3. Computes exact 23 humanoid bone segments (verified against `refine.py`) plus
   the 4x3 = 12 `Waldo_{UL,UR,LL,LR}_{0,1,2}` bone chains parented to `Spine2`.
4. Uses geodesic Dijkstra body region masks (`vert_regions_fn`) so deeply bent
   arms/legs never bleed weights across torso or knees.
5. Unfolds cleanly into an upright A-pose facing +Z using exact hierarchical
   world->local Euler angles (`use_deform_preserve_volume=True`), rotating all
   4 waldoes onto his upright back and targeting `height≈2.12m` so the body
   matches ~1.72-1.80m hero scale while the waldoes arch heroically overhead
   (within the audit `[1.5m, 2.3m]` bound).
6. Enables `waldos=True` in `anim_profile` and exports `public/models/iron_spider.glb`.

Usage:
    .venv/bin/python tools/rigging/chars/iron_spider.py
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
from scipy.sparse.csgraph import dijkstra
from scipy.spatial.transform import Rotation as Rot

RIGGING_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RIGGING_DIR))
import common  # noqa: E402

CHAR_ID = "iron_spider"
SOURCE_GLB = common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb"
OUTPUT_GLB = common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb"
WORK_DIR = common.WORK_DIR / CHAR_ID

# Exact blade tip positions (character perspective after torso untwists to +Z)
# and verified 100%-gold socket geodesic cut distances.
WALDO_SPECS: dict[str, dict[str, Any]] = {
    "UL": {"tip_hint": (0.173, 0.833, 0.305), "s_cut": 0.800, "knuckles": (0.795, 0.55, 0.36, 0.18)},
    "UR": {"tip_hint": (-0.284, 0.823, 0.201), "s_cut": 0.880, "knuckles": (0.870, 0.63, 0.38, 0.20)},
    "LL": {"tip_hint": (0.185, 0.251, 0.064), "s_cut": 0.836, "knuckles": (0.830, 0.62, 0.45, 0.20)},
    "LR": {"tip_hint": (-0.307, 0.334, -0.178), "s_cut": 0.770, "knuckles": (0.765, 0.59, 0.40, 0.16)},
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


def _build_geodesic_graph(positions: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray, Any]:
    up, inv, wf = common.weld_vertices(positions, faces, tol=1e-6)
    e = np.unique(np.sort(np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]]), axis=1), axis=0)
    a, b = e.T
    el = np.linalg.norm(up[a] - up[b], axis=1)
    graph = coo_matrix((np.r_[el, el], (np.r_[a, b], np.r_[b, a])), shape=(len(up), len(up))).tocsr()
    return up, inv, graph


def _boundary_directed_edges(positions: np.ndarray, faces: np.ndarray) -> list[tuple[int, int]]:
    _, inv, _ = common.weld_vertices(positions, faces, tol=1e-6)
    counts: Counter[tuple[int, int]] = Counter()
    samples: dict[tuple[int, int], tuple[int, int]] = {}
    for tri in faces:
        for a, b in ((int(tri[0]), int(tri[1])), (int(tri[1]), int(tri[2])), (int(tri[2]), int(tri[0]))):
            wa, wb = int(inv[a]), int(inv[b])
            if wa == wb:
                continue
            key = (min(wa, wb), max(wa, wb))
            counts[key] += 1
            samples[key] = (a, b)
    return [(b, a) for key, cnt in counts.items() if cnt == 1 for (a, b) in (samples[key],)]


def _cap_holes_from_border(
    positions: np.ndarray,
    normals: np.ndarray,
    uvs: np.ndarray,
    faces: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, int]:
    """Seal every boundary hole loop cleanly using adjacent border UVs."""
    _, inv, _ = common.weld_vertices(positions, faces, tol=1e-6)
    half_edges = _boundary_directed_edges(positions, faces)
    if not half_edges:
        return positions, normals, uvs, faces, 0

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

        n_acc = np.zeros(3, dtype=np.float64)
        for b, a in comp_edges:
            n_acc += np.cross(positions[a] - positions[b], center - positions[b])
        n_len = float(np.linalg.norm(n_acc))
        cap_n = (n_acc / n_len).astype(np.float32) if n_len > 1e-10 else np.array([0.0, 0.0, -1.0], np.float32)
        cap_uv = common.cap_uv_from_border(uvs, border_vis, target_xyz=center, positions=positions)

        c_idx = next_vi
        next_vi += 1
        new_pos.append(center)
        new_nrm.append(cap_n)
        new_uv.append(cap_uv)

        for b, a in comp_edges:
            ia = next_vi
            ib = next_vi + 1
            next_vi += 2
            new_pos.extend([positions[b], positions[a]])
            new_nrm.extend([cap_n, cap_n])
            new_uv.extend([uvs[b], uvs[a]])
            new_faces.append([ia, ib, c_idx])
        caps_added += 1

    if not new_faces:
        return positions, normals, uvs, faces, 0

    return (
        np.vstack([positions, np.asarray(new_pos, np.float32)]),
        np.vstack([normals, np.asarray(new_nrm, np.float32)]),
        np.vstack([uvs, np.asarray(new_uv, np.float32)]),
        np.vstack([faces, np.asarray(new_faces, np.uint32)]),
        caps_added,
    )


def separate_waldoes(src: common.SourceGLB) -> tuple[list[common.MeshPart], dict[str, Any]]:
    """Separate all 4 gold back-arm waldoes cleanly at their socket flanges."""
    part = src.primary
    p = part.positions.astype(np.float32)
    n = part.normals.astype(np.float32)
    uv = part.uvs.astype(np.float32)
    f = part.indices.astype(np.uint32)

    up, inv, graph = _build_geodesic_graph(p, f)
    all_waldo_f = np.zeros(len(f), dtype=bool)
    waldo_parts: list[common.MeshPart] = []
    waldo_meta: dict[str, Any] = {}

    for corner, spec in WALDO_SPECS.items():
        tip_hint = np.asarray(spec["tip_hint"], np.float64)
        tip_u = int(np.argmin(np.linalg.norm(up - tip_hint, axis=1)))
        d = dijkstra(graph, indices=tip_u)
        s_cut = float(spec["s_cut"])
        # Assign faces strictly by >=2 vertices inside cut radius for a crisp single-loop seam
        in_v = (d <= s_cut)[inv]
        f_mask = (in_v[f].sum(axis=1) >= 2) & (~all_waldo_f)
        all_waldo_f |= f_mask

        wp, wn, wuv, wf = _compact_mesh(p, n, uv, f[f_mask])
        wp, wn, wuv, wf, wcaps = _cap_holes_from_border(wp, wn, wuv, wf)
        wtan = common.compute_tangents(wp, wn, wuv, wf)
        waldo_parts.append(common.MeshPart(f"Waldo_{corner}", wp, wn, wuv, wtan, wf))

        def slice_center(s_val: float) -> list[float]:
            q = up[np.abs(d - s_val) < 0.014]
            if len(q) == 0:
                q = up[np.argsort(np.abs(d - s_val))[:20]]
            return [round(float(v), 5) for v in q.mean(axis=0)]

        k_root, k0, k1, k2 = spec["knuckles"]
        waldo_meta[corner] = {
            "faces": int(len(wf)),
            "caps": wcaps,
            "root": slice_center(k_root),
            "k0": slice_center(k0),
            "k1": slice_center(k1),
            "k2": slice_center(k2),
            "tip": [round(float(v), 5) for v in up[tip_u]],
        }

    # Build separated body mesh & seal all 4 circular socket flanges on the back plate
    bp, bn, buv, bf = _compact_mesh(p, n, uv, f[~all_waldo_f])
    bp, bn, buv, bf, bcaps = _cap_holes_from_border(bp, bn, buv, bf)
    btan = common.compute_tangents(bp, bn, buv, bf)
    _, _, b_comps = common.find_connected_components(bp, bf)

    parts = [common.MeshPart("Character", bp, bn, buv, btan, bf)] + waldo_parts
    meta = {"body_faces": int(len(bf)), "body_caps": bcaps, "body_comps": b_comps[:5], "waldos": waldo_meta}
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


def _frame_from_left_up(left_vec: np.ndarray, up_vec: np.ndarray) -> np.ndarray:
    """Build orthonormal glTF rotation matrix (cols = X=left, Y=up, Z=forward)."""
    y = _unit(up_vec.astype(np.float64))
    x = left_vec.astype(np.float64) - y * float(left_vec @ y)
    x = _unit(x)
    z = _unit(np.cross(x, y))
    return np.column_stack([x, y, z])


def _compute_unfold_pose(
    segments: dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]],
    parents: dict[str, str | None],
    explicit_world_mats: dict[str, np.ndarray],
    target_dirs: dict[str, tuple[float, float, float]],
) -> dict[str, tuple[float, float, float]]:
    world_mats: dict[str, np.ndarray] = {}
    out: dict[str, tuple[float, float, float]] = {}

    order = [
        "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
        "LeftShoulder", "LeftUpperArm", "LeftForeArm", "LeftHand",
        "RightShoulder", "RightUpperArm", "RightForeArm", "RightHand",
        "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
        "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
    ]
    for bn in order:
        if bn not in segments:
            continue
        p_name = parents.get(bn)
        w_parent = world_mats.get(p_name, np.eye(3)) if p_name else np.eye(3)
        if bn in explicit_world_mats:
            w_cur = explicit_world_mats[bn]
        elif bn in target_dirs:
            h, t = np.asarray(segments[bn][0], np.float64), np.asarray(segments[bn][1], np.float64)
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

    # Optional minor splay polish for lower waldo chains if needed after Spine2 untwists
    return out


def compute_landmarks_and_unfold(
    body_p: np.ndarray,
    waldo_meta: dict[str, Any],
) -> tuple[dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]], dict[str, tuple[float, float, float]]]:
    """Build Iron Spider's exact 23 humanoid + 12 waldo bone segments and upright A-pose unfold."""
    # Exact joint centers verified from `.source-models/pipeline/chars/iron_spider/refine.py`
    # and our mesh cross-section audit.
    l_sh = np.array([0.032, 0.571, 0.083])
    r_sh = np.array([-0.074, 0.634, -0.020])
    l_el = np.array([0.078, 0.478, 0.184])
    r_el = np.array([-0.145, 0.644, -0.170])
    l_wr = np.array([0.091, 0.428, 0.270])
    r_wr = np.array([-0.225, 0.655, -0.214])
    l_ht = np.array([0.100, 0.410, 0.355])
    r_ht = np.array([-0.278, 0.656, -0.246])

    l_hip = np.array([0.020, 0.320, 0.035])
    r_hip = np.array([-0.098, 0.320, -0.030])
    l_kn = np.array([0.125, 0.192, 0.146])
    r_kn = np.array([-0.255, 0.215, -0.045])
    l_ank = np.array([0.232, 0.066, 0.136])
    r_ank = np.array([-0.243, 0.062, -0.099])
    l_toe = np.array([0.238, 0.020, 0.205])
    l_tt = np.array([0.241, 0.015, 0.256])
    r_toe = np.array([-0.282, 0.018, -0.073])
    r_tt = np.array([-0.314, 0.012, -0.052])

    hip_mid = 0.5 * (l_hip + r_hip)
    sh_mid = 0.5 * (l_sh + r_sh)
    neck = np.array([-0.032, 0.641, 0.067])
    head = np.array([-0.039, 0.675, 0.088])
    head_top = np.array([-0.042, 0.772, 0.098])

    spine = hip_mid + (sh_mid - hip_mid) * 0.22
    spine1 = hip_mid + (sh_mid - hip_mid) * 0.52
    spine2 = hip_mid + (sh_mid - hip_mid) * 0.80
    l_clav = spine2 + (l_sh - spine2) * 0.38 + np.array([0.0, 0.015, 0.0])
    r_clav = spine2 + (r_sh - spine2) * 0.38 + np.array([0.0, 0.015, 0.0])

    pts = {
        "hips": tuple(hip_mid),
        "spine": tuple(spine),
        "spine1": tuple(spine1),
        "spine2": tuple(spine2),
        "neck": tuple(neck),
        "head": tuple(head),
        "head_top": tuple(head_top),
        "l_clavicle": tuple(l_clav),
        "l_shoulder": tuple(l_sh),
        "l_elbow": tuple(l_el),
        "l_wrist": tuple(l_wr),
        "l_hand_tip": tuple(l_ht),
        "r_clavicle": tuple(r_clav),
        "r_shoulder": tuple(r_sh),
        "r_elbow": tuple(r_el),
        "r_wrist": tuple(r_wr),
        "r_hand_tip": tuple(r_ht),
        "l_hip": tuple(l_hip),
        "l_knee": tuple(l_kn),
        "l_ankle": tuple(l_ank),
        "l_toe": tuple(l_toe),
        "l_toe_tip": tuple(l_tt),
        "r_hip": tuple(r_hip),
        "r_knee": tuple(r_kn),
        "r_ankle": tuple(r_ank),
        "r_toe": tuple(r_toe),
        "r_toe_tip": tuple(r_tt),
    }
    segs = common.build_humanoid_joints(pts)

    # Add 4x3 waldo bone chains (root -> k0 -> k1 -> tip)
    for corner in ("UL", "UR", "LL", "LR"):
        wm = waldo_meta[corner]
        segs[f"Waldo_{corner}_0"] = (tuple(wm["root"]), tuple(wm["k0"]))
        segs[f"Waldo_{corner}_1"] = (tuple(wm["k0"]), tuple(wm["k1"]))
        segs[f"Waldo_{corner}_2"] = (tuple(wm["k1"]), tuple(wm["tip"]))

    # Exact body orthonormal frames in source crouched lunge:
    # Pelvis frame keeps left->right hip vector strictly horizontal -> both legs hang level at y=0!
    pelvis_src = _frame_from_left_up(l_hip - r_hip, np.array([0.0, 1.0, 0.0]))
    chest_src = _frame_from_left_up(l_sh - r_sh, neck - spine1)
    head_src = Rot.from_euler("YXZ", [11.1, -4.0, 4.0], degrees=True).as_matrix()
    # Smoothly distribute the ~61° torso->head twist across the neck cylinder (zero nape flap!)
    from scipy.spatial.transform import Slerp
    _neck_slerp = Slerp([0.0, 1.0], Rot.from_matrix([chest_src.T, head_src.T]))
    neck_tgt = _neck_slerp([0.5])[0].as_matrix()

    explicit_world = {
        "Hips": pelvis_src.T,
        "Spine": pelvis_src.T,
        "Spine1": _frame_from_left_up(0.5 * ((l_hip - r_hip) + (l_sh - r_sh)), sh_mid - hip_mid).T,
        "Spine2": chest_src.T,
        "Neck": neck_tgt,
        "Head": head_src.T,
    }

    unfold = _compute_unfold_pose(
        segs,
        common.DEFAULT_BONE_PARENTS,
        explicit_world_mats=explicit_world,
        target_dirs={
            "LeftShoulder": (1.0, 0.0, 0.0),
            "LeftUpperArm": (0.72, -0.69, 0.0),
            "LeftForeArm": (0.72, -0.69, 0.0),
            "LeftHand": (0.72, -0.69, 0.0),
            "RightShoulder": (-1.0, 0.0, 0.0),
            "RightUpperArm": (-0.72, -0.69, 0.0),
            "RightForeArm": (-0.72, -0.69, 0.0),
            "RightHand": (-0.72, -0.69, 0.0),
            # Slightly angled upright stance eases groin crease after deep lunge unfold
            "LeftUpLeg": (0.08, -1.0, 0.0),
            "LeftLeg": (0.015, -1.0, 0.0),
            "LeftFoot": (0.0, -0.48, 0.877),
            "LeftToeBase": (0.0, -0.05, 1.0),
            "RightUpLeg": (-0.08, -1.0, 0.0),
            "RightLeg": (-0.015, -1.0, 0.0),
            "RightFoot": (0.0, -0.60, 0.800),
            "RightToeBase": (0.0, -0.05, 1.0),
        },
    )
    # Give waldos a clean wide heroic spider-silhouette splay in rest pose
    unfold["Waldo_UL_0"] = (0.0, -6.0, -12.0)
    unfold["Waldo_UR_0"] = (0.0, 6.0, 12.0)
    unfold["Waldo_LL_0"] = (-6.0, -10.0, -16.0)
    unfold["Waldo_LR_0"] = (-6.0, 10.0, 8.0)
    return segs, unfold


def make_iron_spider_regions(
    positions: np.ndarray,
    faces: np.ndarray,
    bone_segments: dict[str, tuple[np.ndarray, np.ndarray]],
) -> np.ndarray:
    """Strictly geodesic Dijkstra body segmentation for Iron Spider's deep crouched pose."""
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    up, inv, graph = _build_geodesic_graph(p, f)

    def near_u(xyz: np.ndarray) -> int:
        return int(np.argmin(np.linalg.norm(up - xyz, axis=1)))

    # Geodesic distances from each distal extremity (hand tips, foot tips, head top, hips)
    l_ht = near_u(np.asarray(bone_segments["LeftHand"][1]))
    r_ht = near_u(np.asarray(bone_segments["RightHand"][1]))
    l_sh = np.asarray(bone_segments["LeftUpperArm"][0])
    r_sh = np.asarray(bone_segments["RightUpperArm"][0])
    l_tt = near_u(np.asarray(bone_segments["LeftToeBase"][1]))
    r_tt = near_u(np.asarray(bone_segments["RightToeBase"][1]))
    l_hip = np.asarray(bone_segments["LeftUpLeg"][0])
    r_hip = np.asarray(bone_segments["RightUpLeg"][0])
    head_top = near_u(np.asarray(bone_segments["Head"][1]))
    neck = np.asarray(bone_segments["Neck"][0])

    d_la = dijkstra(graph, indices=l_ht)
    d_ra = dijkstra(graph, indices=r_ht)
    d_ll = dijkstra(graph, indices=l_tt)
    d_rl = dijkstra(graph, indices=r_tt)
    d_hd = dijkstra(graph, indices=head_top)

    # Exact geodesic thresholds at shoulder / hip / neck joints
    cut_la = float(d_la[near_u(l_sh)]) + 0.015
    cut_ra = float(d_ra[near_u(r_sh)]) + 0.015
    cut_ll = float(d_ll[near_u(l_hip)]) + 0.025
    cut_rl = float(d_rl[near_u(r_hip)]) + 0.025
    cut_hd = float(d_hd[near_u(neck)]) + 0.010

    regions_u = np.full(len(up), "torso", dtype=object)

    # Head/neck first (include anterior chin/jawline down to y=0.632, z>=0.096 so smoothing never bleeds torso into chin!)
    regions_u[d_hd <= cut_hd] = "head"
    is_chin_u = (up[:, 1] >= 0.632) & (up[:, 2] >= 0.096) & (np.abs(up[:, 0] + 0.041) < 0.068)
    regions_u[is_chin_u] = "head"

    # Arms (never collide with torso or legs thanks to geodesic path along the limb!)
    la_m = (regions_u == "torso") & (d_la <= cut_la) & (d_la <= d_ra)
    ra_m = (regions_u == "torso") & (d_ra <= cut_ra) & (d_ra < d_la)
    regions_u[la_m] = "left_arm"
    regions_u[ra_m] = "right_arm"

    # Legs (deeply bent knees split strictly along geodesic distance from left vs right foot!)
    ll_m = (regions_u == "torso") & (d_ll <= cut_ll) & (d_ll <= d_rl)
    rl_m = (regions_u == "torso") & (d_rl <= cut_rl) & (d_rl < d_ll)
    regions_u[ll_m] = "left_leg"
    regions_u[rl_m] = "right_leg"

    return regions_u[inv]


def lock_iron_spider_head_weights(
    positions: np.ndarray,
    _faces: np.ndarray,
    bone_names: list[str],
    weights: np.ndarray,
    vert_regions: np.ndarray,
) -> np.ndarray:
    """Lock 100% Head weight on the entire sculpted mask above the jawline BEFORE unfolding."""
    w = weights.copy()
    head_idx = bone_names.index("Head")
    p = np.asarray(positions, np.float64)
    in_head = vert_regions == "head"
    # Sloped jaw plane: y=0.658 at neck/side-jaw (z<=0.080) tapering down to chin bottom y=0.632 (z>=0.128)
    jaw_y = 0.658 - 0.55 * np.clip(p[:, 2] - 0.080, 0.0, 0.048)
    mask = (in_head & (p[:, 1] >= jaw_y)) | ((p[:, 1] >= 0.632) & (p[:, 2] >= 0.096) & (np.abs(p[:, 0] + 0.041) < 0.068))
    w[mask, :] = 0.0
    w[mask, head_idx] = 1.0
    print(f"[{CHAR_ID}] locked 100% Head weight on {int(mask.sum())} mask/chin vertices (neck cylinder blended: {int((in_head & ~mask).sum())})")
    return w


def equalize_right_leg(
    body_part: common.MeshPart,
) -> tuple[common.MeshPart, dict[str, np.ndarray]]:
    """Smoothly elongate Iron Spider's back-lunge Right leg ~4.4cm (split across thigh+shin,
    keeping boot shape crisp and UVs/textures untouched) so both feet sit flush at y=0.000
    after unfolding from the tiptoe lunge pose."""
    p = body_part.positions.astype(np.float64).copy()
    f = body_part.indices.astype(np.int64).reshape(-1, 3)
    up, inv, graph = _build_geodesic_graph(p, f)

    r_hip = np.array([-0.098, 0.320, -0.030])
    r_kn = np.array([-0.255, 0.215, -0.045])
    r_ank = np.array([-0.243, 0.062, -0.099])
    r_toe = np.array([-0.282, 0.018, -0.073])
    r_tt = np.array([-0.314, 0.012, -0.052])

    # Isolate strictly right-leg vertices via geodesic distance from right toe tip
    r_tt_u = int(np.argmin(np.linalg.norm(up - r_tt, axis=1)))
    d_rl = dijkstra(graph, indices=r_tt_u)
    cut_rl = float(d_rl[int(np.argmin(np.linalg.norm(up - r_hip, axis=1)))])
    r_mask = (d_rl <= cut_rl + 0.015)[inv]

    # Distribute +0.022m along thigh direction and +0.022m along shin direction
    d_thigh = _unit(r_kn - r_hip)
    d_shin = _unit(r_ank - r_kn)
    s_thigh = 0.022
    s_shin = 0.022

    # Smooth ramp along thigh [0..1] (y from hip to knee) and shin [0..1] (y from knee to ankle)
    t_th = np.clip((r_hip[1] - p[:, 1]) / max(r_hip[1] - r_kn[1], 0.05), 0.0, 1.0)
    t_sh = np.clip((r_kn[1] - p[:, 1]) / max(r_kn[1] - r_ank[1], 0.05), 0.0, 1.0)
    shift = np.where(r_mask[:, None], t_th[:, None] * d_thigh * s_thigh + t_sh[:, None] * d_shin * s_shin, 0.0)
    p_new = p + shift

    # Keep boot sole exact & recompute normals/tangents cleanly on body only
    new_part = common.MeshPart(
        body_part.name,
        p_new.astype(np.float32),
        body_part.normals,
        body_part.uvs,
        common.compute_tangents(p_new, body_part.normals, body_part.uvs, body_part.indices),
        body_part.indices,
    )
    shifted_r = {
        "r_hip": r_hip,
        "r_kn": r_kn + d_thigh * s_thigh,
        "r_ank": r_ank + d_thigh * s_thigh + d_shin * s_shin,
        "r_toe": r_toe + d_thigh * s_thigh + d_shin * s_shin,
        "r_tt": r_tt + d_thigh * s_thigh + d_shin * s_shin,
    }
    return new_part, shifted_r


def build() -> dict[str, Any]:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    src = common.load_source_glb(SOURCE_GLB)
    parts, meta = separate_waldoes(src)
    print(f"[{CHAR_ID}] separated waldoes: {json.dumps(meta, indent=2)}")

    # Equalize Iron Spider's back-lunge Right leg cleanly in prep space before rigging
    body_eq, shifted_r = equalize_right_leg(parts[0])
    parts = [body_eq] + parts[1:]

    prep_glb = WORK_DIR / "prep.glb"
    common.save_static_glb(prep_glb, parts, images=src.images, material=src.material)

    body_part = parts[0]
    segs, unfold = compute_landmarks_and_unfold(body_part.positions, meta["waldos"])
    # Update Right-leg landmark segments to match the equalized Right leg exactly!
    segs["RightUpLeg"] = (tuple(shifted_r["r_hip"]), tuple(shifted_r["r_kn"]))
    segs["RightLeg"] = (tuple(shifted_r["r_kn"]), tuple(shifted_r["r_ank"]))
    segs["RightFoot"] = (tuple(shifted_r["r_ank"]), tuple(shifted_r["r_toe"]))
    segs["RightToeBase"] = (tuple(shifted_r["r_toe"]), tuple(shifted_r["r_tt"]))
    print(f"[{CHAR_ID}] unfold_pose: {json.dumps(unfold)}")

    chain_map = {
        f"Waldo_{c}": [f"Waldo_{c}_0", f"Waldo_{c}_1", f"Waldo_{c}_2"]
        for c in ("UL", "UR", "LL", "LR")
    }
    part_budgets = {f"Waldo_{c}": 1050 for c in ("UL", "UR", "LL", "LR")}

    spec = common.RigSpec(
        char_id=CHAR_ID,
        source_glb=SOURCE_GLB,
        output_glb=OUTPUT_GLB,
        work_dir=WORK_DIR,
        prep_glb=prep_glb,
        target_tris=21000,
        part_tri_budgets=part_budgets,
        head_center=(-0.041, 0.705, 0.095),
        head_radius=0.088,
        head_inflate_k=14.0,
        # Include headroom for the 4 arching waldoes so the body itself stands ~1.76m!
        target_height=2.18,
        landmarks=segs,
        vert_regions_fn=make_iron_spider_regions,
        chain_part_bones=chain_map,
        smooth_iters=12,
        post_weights_fn=lock_iron_spider_head_weights,
        unfold_pose=unfold,
        realign_after_unfold=True,
        anim_profile={"waldos": True},
        double_sided=False,
        max_tex_size=1024,
        albedo_max_tex_size=2048,
        albedo_webp_quality=92,
    )
    res = common.run_rig_pipeline(spec)
    print(f"[{CHAR_ID}] DONE -> {res}")
    return res


if __name__ == "__main__":
    build()
