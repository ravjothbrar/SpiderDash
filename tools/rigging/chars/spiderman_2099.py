#!/usr/bin/env python3
"""Rigging script for Spider-Man 2099 (playable villain/hero + final boss).

Uses verified topological arm isolation below y=0.72 (where both arms + hands +
forearm blades are 100% separate connected components from torso/legs!), locks
BOTH red forearm blades rigidly from base to tip onto `LeftForeArm`/`RightForeArm`,
and applies exact mathematical A-pose unfolding so all 22 clips look heroic and
razor-sharp.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

RIGGING_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RIGGING_DIR))

import common


CHAR_ID = "spiderman_2099"
SOURCE_GLB = common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb"
OUTPUT_GLB = common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb"
WORK_DIR = common.WORK_DIR / CHAR_ID


def build_landmarks() -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    # Exact glTF Y-up coordinates verified from silver-watch, blade-color, and y-slice probes:
    # - Right arm (-X): bends FORWARD (z goes -0.02 -> +0.06 -> +0.14 -> +0.17), blade goes OUT -X & UP!
    # - Left arm (+X): sweeps BACKWARD (z goes -0.03 -> -0.17 -> -0.09 -> -0.04), watch at (+0.20, 0.55, -0.09), blade goes BACK -Z!
    pts = {
        "hips": (0.002, 0.555, 0.015),
        "spine": (0.002, 0.630, 0.018),
        "spine1": (0.002, 0.715, 0.015),
        "spine2": (0.002, 0.805, 0.005),
        "neck": (0.004, 0.905, 0.022),
        "head": (0.004, 0.942, 0.028),
        "head_top": (0.004, 1.052, 0.032),
        # Left arm (+X, rear-swept forearm blade + silver watch)
        "l_clavicle": (0.042, 0.855, 0.002),
        "l_shoulder": (0.125, 0.840, -0.018),
        "l_elbow": (0.165, 0.680, -0.145),
        "l_wrist": (0.205, 0.555, -0.090),
        "l_hand_tip": (0.208, 0.488, -0.042),
        # Right arm (-X, forward hand + huge outer-left sweeping red blade)
        "r_clavicle": (-0.042, 0.855, 0.002),
        "r_shoulder": (-0.125, 0.845, -0.012),
        "r_elbow": (-0.232, 0.675, 0.055),
        "r_wrist": (-0.165, 0.560, 0.135),
        "r_hand_tip": (-0.138, 0.488, 0.172),
        # Left leg (+X)
        "l_hip": (0.068, 0.515, 0.015),
        "l_knee": (0.118, 0.285, 0.028),
        "l_ankle": (0.128, 0.055, -0.022),
        "l_toe": (0.152, 0.018, 0.055),
        "l_toe_tip": (0.178, 0.014, 0.120),
        # Right leg (-X)
        "r_hip": (-0.064, 0.515, 0.015),
        "r_knee": (-0.105, 0.285, 0.025),
        "r_ankle": (-0.145, 0.055, -0.045),
        "r_toe": (-0.150, 0.018, 0.025),
        "r_toe_tip": (-0.156, 0.014, 0.088),
    }
    return common.build_humanoid_joints(pts)


def classify_regions(positions: np.ndarray, faces: np.ndarray, bone_segments: dict) -> np.ndarray:
    """Topological isolation of BOTH arms + blades below y=0.72 -> ZERO hip/thigh/torso bleed!"""
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)
    regions = np.full(n, "torso", dtype=object)

    # Topological connected components below armpit cut y=0.72
    _, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    u_y = np.zeros(int(inv.max()) + 1, dtype=np.float64)
    u_y[inv] = p[:, 1]
    u_low = u_y < 0.72
    e_u = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])
    keep_e = u_low[e_u].all(axis=1)
    adj = coo_matrix((np.ones(int(keep_e.sum()), np.int8), (e_u[keep_e, 0], e_u[keep_e, 1])), shape=(len(u_low), len(u_low)))
    _, c_lab = connected_components(adj, directed=False)

    l_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftHand"][1], np.float64), axis=1)))
    r_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightHand"][1], np.float64), axis=1)))
    body_seed = int(np.argmin(np.linalg.norm(p - np.array([0.0, 0.05, 0.0]), axis=1)))
    l_comp = c_lab[inv[l_seed]]
    r_comp = c_lab[inv[r_seed]]
    body_comp = c_lab[inv[body_seed]]
    assert l_comp != body_comp and r_comp != body_comp and l_comp != r_comp, (
        f"2099 arms failed topological split! body={body_comp} l={l_comp} r={r_comp}"
    )

    is_la = c_lab[inv] == l_comp
    is_ra = c_lab[inv] == r_comp

    # Upper arms above y=0.72 (tightened right armpit gate at x<-0.130 for y<0.80 so ribcage/lat never bleeds!)
    is_la |= (p[:, 1] >= 0.72) & (p[:, 1] < 0.80) & (p[:, 0] > 0.130)
    is_la |= (p[:, 1] >= 0.80) & (p[:, 1] < 0.91) & (p[:, 0] > 0.120)
    is_la |= (p[:, 1] >= 0.72) & (p[:, 1] < 0.88) & (p[:, 2] < -0.178) & (p[:, 0] > 0.055)  # left blade upper tip only!
    is_ra |= (p[:, 1] >= 0.72) & (p[:, 1] < 0.80) & (p[:, 0] < -0.130)
    is_ra |= (p[:, 1] >= 0.80) & (p[:, 1] < 0.91) & (p[:, 0] < -0.120)

    neck_y = float(bone_segments["Neck"][0][1])
    is_head = (p[:, 1] >= neck_y - 0.006) & (p[:, 0] > -0.065) & (p[:, 0] < 0.075) & (p[:, 2] > -0.12)
    regions[is_head] = "head"
    regions[is_la & (~is_head)] = "left_arm"
    regions[is_ra & (~is_head)] = "right_arm"

    # Legs strictly below crotch on non-arm vertices
    l_hip = np.asarray(bone_segments["LeftUpLeg"][0], np.float64)
    r_hip = np.asarray(bone_segments["RightUpLeg"][0], np.float64)
    crotch_y = min(l_hip[1], r_hip[1]) - 0.015
    leg_mask = (~is_head) & (~is_la) & (~is_ra) & (p[:, 1] < crotch_y + 0.035)
    d_ll = np.minimum(
        common._point_to_segment_dist(p, l_hip, np.asarray(bone_segments["LeftLeg"][0])),
        common._point_to_segment_dist(p, np.asarray(bone_segments["LeftLeg"][0]), np.asarray(bone_segments["LeftFoot"][0])),
    )
    d_rl = np.minimum(
        common._point_to_segment_dist(p, r_hip, np.asarray(bone_segments["RightLeg"][0])),
        common._point_to_segment_dist(p, np.asarray(bone_segments["RightLeg"][0]), np.asarray(bone_segments["RightFoot"][0])),
    )
    regions[leg_mask & (d_ll <= d_rl)] = "left_leg"
    regions[leg_mask & (d_rl < d_ll)] = "right_leg"
    return regions


def _extract_source_blade_points() -> tuple[np.ndarray, np.ndarray]:
    """Return exact source vertex clouds for right and left red forearm blades (excluding shoulder cape!)."""
    src = common.load_source_glb(SOURCE_GLB)
    sp = src.primary.positions.astype(np.float64)
    sf = src.primary.indices.astype(np.int64)
    alb = np.asarray(src.images["albedo"], dtype=np.float32)
    h, w, _ = alb.shape
    su = np.mod(src.primary.uvs[:, 0], 1.0)
    sv = np.mod(src.primary.uvs[:, 1], 1.0)
    col = alb[np.clip((sv * (h - 1)).astype(int), 0, h - 1), np.clip((su * (w - 1)).astype(int), 0, w - 1), :3]
    is_red = (col[:, 0] > 140) & (col[:, 0] > col[:, 2] * 1.4)

    _, inv, wf = common.weld_vertices(sp, sf, tol=1e-6)
    e = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])

    def blade_cloud(side_mask: np.ndarray, exclude_shoulder: np.ndarray) -> np.ndarray:
        cand = is_red & side_mask & (~exclude_shoulder)
        u_cand = np.zeros(int(inv.max()) + 1, dtype=bool)
        u_cand[inv[cand]] = True
        ke = u_cand[e].all(axis=1)
        adj = coo_matrix((np.ones(int(ke.sum()), np.int8), (e[ke, 0], e[ke, 1])), shape=(len(u_cand), len(u_cand)))
        _, cl = connected_components(adj, directed=False)
        u_lbls, cnts = np.unique(cl[u_cand], return_counts=True)
        # Keep substantial red blade components (>= 150 welded verts -> upper + lower blades!)
        keep_lbls = u_lbls[cnts >= 150]
        m = np.isin(cl[inv], keep_lbls) & cand
        return sp[m]

    r_pts = blade_cloud(
        (sp[:, 0] < -0.17) & (sp[:, 1] > 0.57) & (sp[:, 1] < 0.89),
        (sp[:, 1] > 0.77) & (sp[:, 0] > -0.215),  # exclude red right shoulder cape!
    )
    l_pts = blade_cloud(
        (sp[:, 0] > 0.10) & (sp[:, 2] < -0.15) & (sp[:, 1] > 0.55) & (sp[:, 1] < 0.89),
        (sp[:, 1] > 0.77) & (sp[:, 2] > -0.18),  # exclude red left shoulder cape!
    )
    print(f"[spiderman_2099] exact source blade clouds: r={len(r_pts)} l={len(l_pts)}")
    return r_pts, l_pts


def _align_euler_yxz_delta(v_from: np.ndarray, v_to: np.ndarray) -> tuple[float, float, float]:
    """Minimal rotation from v_from to v_to returned as glTF (rx, ry, rz) deg matching _euler_yxz = Ry*Rx*Rz."""
    a = v_from / max(float(np.linalg.norm(v_from)), 1e-9)
    b = v_to / max(float(np.linalg.norm(v_to)), 1e-9)
    # Use scipy Rotation for exact YXZ Euler
    from scipy.spatial.transform import Rotation
    axis = np.cross(a, b)
    sin_ang = float(np.linalg.norm(axis))
    cos_ang = float(np.clip(np.dot(a, b), -1.0, 1.0))
    if sin_ang < 1e-6:
        return (0.0, 0.0, 0.0)
    rotvec = (axis / sin_ang) * np.arctan2(sin_ang, cos_ang)
    # Note: common.py uses Ry(ry) @ Rx(rx) @ Rz(rz) => intrinsic 'YXZ'
    ry, rx, rz = Rotation.from_rotvec(rotvec).as_euler("YXZ", degrees=True)
    return (round(float(rx), 2), round(float(ry), 2), round(float(rz), 2))


def main() -> None:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    landmarks = build_landmarks()
    from scipy.spatial import cKDTree

    r_blade_pts, l_blade_pts = _extract_source_blade_points()
    r_tree = cKDTree(r_blade_pts) if len(r_blade_pts) else None
    l_tree = cKDTree(l_blade_pts) if len(l_blade_pts) else None

    orig_fn = common.compute_region_gated_weights

    def _blade_locked_weights(pos, faces, bone_segs, **kwargs):
        b_names, w = orig_fn(pos, faces, bone_segs, **kwargs)
        b_idx = {b: i for i, b in enumerate(b_names)}
        p = np.asarray(pos, np.float64)
        v_regs = kwargs.get("vert_regions")

        # Tighten right/left armpit-shoulder weights: zero forearm bleed into upper shoulder/torso!
        is_ra = (v_regs == "right_arm") if v_regs is not None else (p[:, 0] < -0.15)
        is_la = (v_regs == "left_arm") if v_regs is not None else (p[:, 0] > 0.12)
        is_torso = (v_regs == "torso") if v_regs is not None else np.zeros(len(p), dtype=bool)

        # Ensure torso vertices right below armpit (y < 0.78) never carry forearm/arm bleed
        low_torso = is_torso & (p[:, 1] < 0.78)
        if low_torso.any():
            for ab in ("RightForeArm", "RightHand", "LeftForeArm", "LeftHand", "RightUpperArm", "LeftUpperArm"):
                if ab in b_idx:
                    w[low_torso, b_idx[ab]] = 0.0
            sums = w[low_torso].sum(axis=1, keepdims=True)
            dead = sums[:, 0] < 1e-6
            if dead.any():
                idx_lt = np.where(low_torso)[0][dead]
                w[idx_lt, b_idx["Spine1"]] = 1.0
                sums = w[low_torso].sum(axis=1, keepdims=True)
            w[low_torso] /= sums

        # Lock ONLY true red forearm-blade vertices (never blue deltoid/bicep/shoulder!) to ForeArm
        if r_tree is not None and is_ra.any():
            idx_ra = np.where(is_ra)[0]
            d_r, _ = r_tree.query(p[idx_ra])
            r_blade_idx = idx_ra[(d_r < 0.012) & (p[idx_ra, 0] < -0.185)]
            if len(r_blade_idx):
                w[r_blade_idx, :] = 0.0
                w[r_blade_idx, b_idx["RightForeArm"]] = 1.0

        if l_tree is not None and is_la.any():
            idx_la = np.where(is_la)[0]
            d_l, _ = l_tree.query(p[idx_la])
            l_blade_idx = idx_la[(d_l < 0.012) & (p[idx_la, 2] < -0.150)]
            if len(l_blade_idx):
                w[l_blade_idx, :] = 0.0
                w[l_blade_idx, b_idx["LeftForeArm"]] = 1.0

        # Sync across exact UV seams just in case a blade seam vertex was on the boundary
        u_pts, w_inv, _ = common.weld_vertices(p, faces, tol=1e-6)
        if len(u_pts) < len(p):
            w_sum = np.zeros((len(u_pts), w.shape[1]), np.float64)
            cnt = np.bincount(w_inv, minlength=len(u_pts)).astype(np.float64)
            np.add.at(w_sum, w_inv, w)
            w = (w_sum / np.maximum(cnt[:, None], 1.0))[w_inv].astype(np.float32)

        return b_names, w

    common.compute_region_gated_weights = _blade_locked_weights

    # Exact A-pose unfold computed directly from verified landmarks!
    from scipy.spatial.transform import Rotation
    def _mat_yxz(eu):
        rx, ry, rz = eu
        return Rotation.from_euler("YXZ", [ry, rx, rz], degrees=True).as_matrix()

    # Left arm -> clean ~30° outward, nearly zero Z pitch (forward slight +0.08)
    l_tgt = np.array([0.46, -0.88, 0.10])
    l_eu_ua = _align_euler_yxz_delta(np.array(landmarks["LeftUpperArm"][1]) - np.array(landmarks["LeftUpperArm"][0]), l_tgt)
    l_fa_after = _mat_yxz(l_eu_ua) @ (np.array(landmarks["LeftForeArm"][1]) - np.array(landmarks["LeftForeArm"][0]))
    l_eu_fa = _align_euler_yxz_delta(l_fa_after, l_tgt)

    # Right arm -> clean mirror ~30° outward, slight forward +0.10
    r_tgt = np.array([-0.46, -0.88, 0.10])
    r_eu_ua = _align_euler_yxz_delta(np.array(landmarks["RightUpperArm"][1]) - np.array(landmarks["RightUpperArm"][0]), r_tgt)
    r_fa_after = _mat_yxz(r_eu_ua) @ (np.array(landmarks["RightForeArm"][1]) - np.array(landmarks["RightForeArm"][0]))
    r_eu_fa = _align_euler_yxz_delta(r_fa_after, r_tgt)

    unfold = {
        "LeftUpperArm": l_eu_ua,
        "LeftForeArm": l_eu_fa,
        "RightUpperArm": r_eu_ua,
        "RightForeArm": r_eu_fa,
        "LeftUpLeg": (0.0, 0.0, -5.0),
        "RightUpLeg": (0.0, 0.0, 5.0),
    }
    print(f"[spiderman_2099] exact unfold: {unfold}")

    spec = common.RigSpec(
        char_id=CHAR_ID,
        source_glb=SOURCE_GLB,
        output_glb=OUTPUT_GLB,
        work_dir=WORK_DIR,
        target_tris=17500,
        head_center=(0.004, 0.99, 0.032),
        head_radius=0.115,
        head_inflate_k=3.0,
        target_height=1.82,
        landmarks=landmarks,
        vert_regions_fn=classify_regions,
        smooth_iters=6,
        unfold_pose=unfold,
        realign_after_unfold=True,
        double_sided=True,
        max_tex_size=1024,
        albedo_webp_quality=92,
        anim_profile={
            "archetype": "spidey_2099",
            "include_boss_clips": True,
        },
    )
    res = common.run_rig_pipeline(spec)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
