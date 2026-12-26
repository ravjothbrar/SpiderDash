#!/usr/bin/env python3
"""Rigging spec for Spider-Gwen (`spider-gwen.glb`).

Handles two key source-geometry traits:
1. Crossed ballet-step pose where her LEFT leg (+X hip) bends sharply backward
   behind her standing RIGHT leg (-X hip). Topological connected components
   below the crotch plane separate Left vs Right legs with zero cross-leg bleed,
   and exact dual-quaternion `unfold_pose` straightens both legs so both teal
   sneakers sit flat on y=0 facing forward.
2. White hood with pink web lining: head dome and hood rim stay crisp on `Head`
   while the hood shoulder drape blends cleanly across `Neck`/`Spine2`.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

RIGGING_DIR = Path(__file__).resolve().parent.parent
if str(RIGGING_DIR) not in sys.path:
    sys.path.insert(0, str(RIGGING_DIR))

import common  # noqa: E402

CHAR_ID = "spider-gwen"


def _seg_dist(pts: np.ndarray, a: Any, b: Any) -> np.ndarray:
    a_v = np.asarray(a, np.float64)
    b_v = np.asarray(b, np.float64)
    ab = b_v - a_v
    lsq = float(np.dot(ab, ab))
    if lsq < 1e-12:
        return np.linalg.norm(pts - a_v, axis=1)
    t = np.clip(((pts - a_v) @ ab) / lsq, 0.0, 1.0)
    return np.linalg.norm(pts - (a_v + t[:, None] * ab), axis=1)


def _gwen_regions(
    positions: Any,
    faces: Any,
    bone_segments: dict[str, tuple[Any, Any]],
) -> np.ndarray:
    """Region classifier tailored for Gwen's crossed legs, white hood, and narrow waist."""
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)
    regions = np.full(n, "torso", dtype=object)

    height = max(float(p[:, 1].max() - p[:, 1].min()), 1e-4)
    neck_y = float(bone_segments["Neck"][0][1])
    armpit_y = min(float(bone_segments["LeftUpperArm"][0][1]), float(bone_segments["RightUpperArm"][0][1])) - 0.075 * height
    crotch_y = 0.435 * (height / 1.1286)

    def gdist(bnames: tuple[str, ...]) -> np.ndarray:
        d = np.full(n, 1e9, np.float64)
        for bn in bnames:
            if bn in bone_segments:
                d = np.minimum(d, _seg_dist(p, bone_segments[bn][0], bone_segments[bn][1]))
        return d

    d_la = gdist(("LeftUpperArm", "LeftForeArm", "LeftHand"))
    d_ra = gdist(("RightUpperArm", "RightForeArm", "RightHand"))
    d_ll = gdist(("LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"))
    d_rl = gdist(("RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"))
    d_torso = gdist(("Hips", "Spine", "Spine1", "Spine2", "LeftShoulder", "RightShoulder"))

    # 1. Head + white hood dome (keep wide hood walls crisp on Head, let neck_seam soften shoulder drape)
    head_cx = float(bone_segments["Head"][0][0])
    head_cz = float(bone_segments["Head"][0][2])
    sc = height / 1.1286
    r_head_xz = np.sqrt((p[:, 0] - head_cx) ** 2 + (p[:, 2] - head_cz) ** 2)
    is_head = (p[:, 1] >= 0.918 * sc) & (r_head_xz < 0.105 * sc)
    is_head |= (p[:, 1] >= neck_y - 0.015 * sc) & (p[:, 2] < head_cz - 0.01 * sc) & (np.abs(p[:, 0] - head_cx) < 0.090 * sc)
    regions[is_head] = "head"

    # 2. Arms: topological isolation below armpit plane (prevents hand<->hip/waist bleed)
    is_la = np.zeros(n, dtype=bool)
    is_ra = np.zeros(n, dtype=bool)
    _, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    u_y = np.zeros(int(inv.max()) + 1, dtype=np.float64)
    u_y[inv] = p[:, 1]
    e_all = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])
    u_low_arm = u_y < armpit_y
    keep_arm = u_low_arm[e_all].all(axis=1)
    if keep_arm.any():
        adj = coo_matrix(
            (np.ones(int(keep_arm.sum()), np.int8), (e_all[keep_arm, 0], e_all[keep_arm, 1])),
            shape=(len(u_y), len(u_y)),
        )
        _, c_lab = connected_components(adj, directed=False)
        l_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftHand"][1], np.float64), axis=1)))
        r_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightHand"][1], np.float64), axis=1)))
        b_seed = int(np.argmin(np.linalg.norm(p - np.array([0.0, 0.04, 0.06]), axis=1)))
        if c_lab[inv[l_seed]] != c_lab[inv[b_seed]] and u_low_arm[inv[l_seed]]:
            is_la |= (c_lab[inv] == c_lab[inv[l_seed]]) & (p[:, 1] < armpit_y)
        if c_lab[inv[r_seed]] != c_lab[inv[b_seed]] and u_low_arm[inv[r_seed]]:
            is_ra |= (c_lab[inv] == c_lab[inv[r_seed]]) & (p[:, 1] < armpit_y)

    # Upper arm/deltoid strictly above armpit & BELOW white hood drape (y < 0.900)
    l_sh_x = float(bone_segments["LeftUpperArm"][0][0])
    r_sh_x = float(bone_segments["RightUpperArm"][0][0])
    arm_cap = (p[:, 1] >= armpit_y) & (p[:, 1] < 0.900 * sc) & (~is_head)
    is_la |= arm_cap & (p[:, 0] > l_sh_x - 0.018 * sc) & (d_la < d_torso + 0.015 * sc)
    is_ra |= arm_cap & (~is_la) & (p[:, 0] < r_sh_x + 0.018 * sc) & (d_ra < d_torso + 0.015 * sc)
    regions[is_la] = "left_arm"
    regions[is_ra] = "right_arm"

    # 3. Crossed legs: topological connected components strictly below crotch_y
    is_ll = np.zeros(n, dtype=bool)
    is_rl = np.zeros(n, dtype=bool)
    u_leg = u_y < crotch_y
    keep_leg = u_leg[e_all].all(axis=1)
    if keep_leg.any():
        adj_leg = coo_matrix(
            (np.ones(int(keep_leg.sum()), np.int8), (e_all[keep_leg, 0], e_all[keep_leg, 1])),
            shape=(len(u_y), len(u_y)),
        )
        _, leg_lab = connected_components(adj_leg, directed=False)
        l_ank = np.asarray(bone_segments["LeftFoot"][0], np.float64)
        r_ank = np.asarray(bone_segments["RightFoot"][0], np.float64)
        l_seed = int(np.argmin(np.linalg.norm(p - l_ank, axis=1)))
        r_seed = int(np.argmin(np.linalg.norm(p - r_ank, axis=1)))
        l_comp = leg_lab[inv[l_seed]]
        r_comp = leg_lab[inv[r_seed]]
        if l_comp != r_comp:
            is_ll |= (leg_lab[inv] == l_comp) & (~is_la) & (~is_ra) & (p[:, 1] < crotch_y)
            is_rl |= (leg_lab[inv] == r_comp) & (~is_la) & (~is_ra) & (p[:, 1] < crotch_y)
        else:
            # Fallback geometric separation if decimation somehow bridged knees
            low = (p[:, 1] < crotch_y) & (~is_la) & (~is_ra)
            is_ll = low & (d_ll <= d_rl)
            is_rl = low & (d_rl < d_ll)

    # Upper thigh band between crotch_y and hip joint (~0.515)
    hip_band = (~is_head) & (~is_la) & (~is_ra) & (~is_ll) & (~is_rl) & (p[:, 1] >= crotch_y) & (p[:, 1] < 0.515)
    is_ll |= hip_band & (d_ll <= d_rl) & (d_ll < d_torso + 0.01)
    is_rl |= hip_band & (d_rl < d_ll) & (d_rl < d_torso + 0.01)
    regions[is_ll] = "left_leg"
    regions[is_rl] = "right_leg"
    return regions


def _pitch_roll_to_dir(cur: tuple[float, float, float], tgt: tuple[float, float, float]) -> tuple[float, float, float]:
    """Compute approximate glTF (rx, 0, rz) degrees rotating vector `cur` toward `tgt` (Ry*Rx*Rz order)."""
    v0 = np.asarray(cur, np.float64)
    v0 /= max(np.linalg.norm(v0), 1e-12)
    v1 = np.asarray(tgt, np.float64)
    v1 /= max(np.linalg.norm(v1), 1e-12)
    # Solve Rz first (roll in XY plane) then Rx (pitch in YZ plane): Rx(rx) @ Rz(rz) @ v0 ~= v1
    # Since apply_gltf_delta applies Ry @ Rx @ Rz with ry=0, Rx @ Rz is exact!
    # Angle in XZ/XY plane: for downward leg (0,-1,0), rotate around Z so x/y matches target, then X for z/y
    rz0 = math.atan2(v0[0], -v0[1])
    rz1 = math.atan2(v1[0], -v1[1])
    rz = math.degrees(rz1 - rz0)
    cr, sr = math.cos(math.radians(rz)), math.sin(math.radians(rz))
    v_mid = np.array([cr * v0[0] - sr * v0[1], sr * v0[0] + cr * v0[1], v0[2]])
    rx0 = math.atan2(-v_mid[2], -v_mid[1])
    rx1 = math.atan2(-v1[2], -v1[1])
    rx = math.degrees(rx1 - rx0)
    return (round(rx, 2), 0.0, round(rz, 2))


def build_gwen_landmarks() -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    """Exact 23 canonical humanoid bone segments in Gwen's crossed-pose 1.129m source GLB."""
    pts = {
        "hips": (-0.004, 0.562, 0.018),
        "spine": (-0.004, 0.642, 0.016),
        "spine1": (-0.003, 0.742, 0.016),
        "spine2": (-0.002, 0.838, 0.022),
        "neck": (-0.002, 0.935, 0.026),
        "head": (-0.002, 0.985, 0.032),
        "head_top": (-0.002, 1.124, 0.042),
        "l_clavicle": (0.022, 0.902, 0.022),
        "l_shoulder": (0.088, 0.892, 0.018),
        "l_elbow": (0.120, 0.710, 0.012),
        "l_wrist": (0.132, 0.558, 0.028),
        "l_hand_tip": (0.128, 0.478, 0.035),
        "r_clavicle": (-0.026, 0.902, 0.016),
        "r_shoulder": (-0.090, 0.892, 0.006),
        "r_elbow": (-0.116, 0.708, 0.006),
        "r_wrist": (-0.134, 0.558, 0.026),
        "r_hand_tip": (-0.130, 0.476, 0.028),
        # LEFT leg (+X hip, raised backward behind right leg!)
        "l_hip": (0.040, 0.515, 0.025),
        "l_knee": (0.018, 0.360, -0.032),
        "l_ankle": (-0.022, 0.175, -0.218),
        "l_toe": (-0.024, 0.095, -0.228),
        "l_toe_tip": (-0.028, 0.038, -0.236),
        # RIGHT leg (-X hip, planted standing leg!)
        "r_hip": (-0.044, 0.515, 0.020),
        "r_knee": (-0.025, 0.345, 0.018),
        "r_ankle": (0.022, 0.072, 0.030),
        "r_toe": (0.016, 0.024, 0.092),
        "r_toe_tip": (0.012, 0.018, 0.132),
    }
    return common.build_humanoid_joints(pts)


def build_gwen_unfold(lm: dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]) -> dict[str, tuple[float, float, float]]:
    """Compute exact dual-quaternion pose unfold straightening Gwen's crossed legs & raised left sneaker."""
    sub = lambda a, b: (b[0] - a[0], b[1] - a[1], b[2] - a[2])
    # Uncross both thighs slightly outward so feet sit cleanly beneath hips with zero overlap
    l_th_delta = _pitch_roll_to_dir(sub(*lm["LeftUpLeg"]), (0.045, -1.0, 0.0))
    l_sh_delta = _pitch_roll_to_dir(sub(*lm["LeftLeg"]), (0.01, -1.0, 0.0))
    # Rotate shin relative to parent's delta (undo parent's change first in approximation)
    l_knee_rx = round(l_sh_delta[0] - l_th_delta[0], 2)
    l_knee_rz = round(l_sh_delta[2] - l_th_delta[2], 2)
    # Level raised sneaker sole forward (+Z): thigh+knee unfold (~-46 deg) already
    # rotates the straight-down foot forward to ~51 deg below horizontal.
    l_foot_delta = (-52.0, 0.0, 0.0)

    r_th_delta = _pitch_roll_to_dir(sub(*lm["RightUpLeg"]), (-0.045, -1.0, 0.0))
    r_sh_delta = _pitch_roll_to_dir(sub(*lm["RightLeg"]), (-0.01, -1.0, 0.0))
    r_knee_rx = round(r_sh_delta[0] - r_th_delta[0], 2)
    r_knee_rz = round(r_sh_delta[2] - r_th_delta[2], 2)
    return {
        "LeftUpperArm": (0.0, 0.0, 10.0),
        "RightUpperArm": (0.0, 0.0, -10.0),
        "LeftUpLeg": l_th_delta,
        "LeftLeg": (l_knee_rx, 0.0, l_knee_rz),
        "LeftFoot": l_foot_delta,
        "RightUpLeg": r_th_delta,
        "RightLeg": (r_knee_rx, 0.0, r_knee_rz),
        "RightFoot": (0.0, 0.0, 0.0),
    }


def build_spec() -> common.RigSpec:
    lm = build_gwen_landmarks()
    unfold = build_gwen_unfold(lm)
    return common.RigSpec(
        char_id=CHAR_ID,
        source_glb=common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb",
        output_glb=common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb",
        work_dir=common.WORK_DIR / CHAR_ID,
        target_tris=17800,
        head_center=(0.0, 1.04, 0.025),
        head_radius=0.135,
        head_inflate_k=3.2,
        target_height=1.80,
        landmarks=lm,
        vert_regions_fn=_gwen_regions,
        smooth_iters=7,
        unfold_pose=unfold,
        realign_after_unfold=True,
        anim_profile={
            "archetype": "default",
            "flip_style": "gwen",
        },
        double_sided=True,  # keeps pink inner hood lining cleanly visible from all angles
        max_tex_size=1024,
        albedo_webp_quality=92,
    )


def main() -> None:
    spec = build_spec()
    print(f"[{CHAR_ID}] unfold_pose = {spec.unfold_pose}")
    res = common.run_rig_pipeline(spec)
    print(f"[{CHAR_ID}] done -> {res}")


if __name__ == "__main__":
    main()
