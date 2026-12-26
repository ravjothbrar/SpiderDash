#!/usr/bin/env python3
"""Rigging script for The Spot (playable villain/hero + boss).

Separates the floating portal orb (already a distinct connected component) into
a dedicated `SpotOrbMesh` mapped rigidly to `SpotOrb` (parented to `Spine2`).
Uses strict armpit-cut topological isolation (y < 0.78) so ZERO torso/waist
vertices ever bleed onto either arm, cleanly unfolds the sharply folded right
elbow into an upright A-pose, and preserves his chalk-white / crisp-black PBR
textures identically.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

RIGGING_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RIGGING_DIR))

import common


CHAR_ID = "the_spot"
SOURCE_GLB = common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb"
OUTPUT_GLB = common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb"
WORK_DIR = common.WORK_DIR / CHAR_ID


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


def prepare_parts() -> tuple[Path, tuple[float, float, float]]:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    src = common.load_source_glb(SOURCE_GLB)
    p, f = src.primary.positions, src.primary.indices
    f_lab, _v_lab, counts = common.find_connected_components(p, f)
    assert len(counts) == 2, f"Expected 2 connected components for {CHAR_ID}, got {len(counts)}: {counts}"

    uniq, cnts = np.unique(f_lab, return_counts=True)
    body_lab = int(uniq[np.argmax(cnts)])
    orb_lab = int(uniq[np.argmin(cnts)])

    body_part = _subset_part(src.primary, f_lab == body_lab, "SpotBody")
    orb_part = _subset_part(src.primary, f_lab == orb_lab, "SpotOrbMesh")

    # Position orb cleanly above his raised right hand during `idle`
    orb_shift = np.array([0.04, -0.04, 0.14], dtype=np.float32)
    orb_part.positions = orb_part.positions + orb_shift
    oc = orb_part.positions.mean(axis=0)

    prep_glb = WORK_DIR / f"{CHAR_ID}_prep.glb"
    common.save_static_glb(prep_glb, [body_part, orb_part], images=src.images, material=src.material)
    return prep_glb, (float(oc[0]), float(oc[1]), float(oc[2]))


def build_landmarks(orb_center: tuple[float, float, float]) -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    pts = {
        "hips": (0.005, 0.565, 0.015),
        "spine": (0.005, 0.640, 0.012),
        "spine1": (0.005, 0.725, 0.010),
        "spine2": (0.005, 0.815, 0.008),
        "neck": (0.006, 0.915, 0.028),
        "head": (0.006, 0.955, 0.040),
        "head_top": (0.006, 1.066, 0.044),
        # Left arm (+X, hanging down cleanly)
        "l_clavicle": (0.042, 0.875, 0.008),
        "l_shoulder": (0.125, 0.855, 0.005),
        "l_elbow": (0.168, 0.695, 0.018),
        "l_wrist": (0.175, 0.530, 0.036),
        "l_hand_tip": (0.168, 0.425, 0.048),
        # Right arm (-X, sharply folded hairpin V-bend; true elbow hinge sits at (-0.156, 0.655)!)
        "r_clavicle": (-0.035, 0.875, 0.008),
        "r_shoulder": (-0.118, 0.865, 0.008),
        "r_elbow": (-0.156, 0.655, 0.010),
        "r_wrist": (-0.198, 0.822, 0.022),
        "r_hand_tip": (-0.285, 0.892, 0.028),
        # Left leg (+X)
        "l_hip": (0.068, 0.540, 0.015),
        "l_knee": (0.072, 0.300, 0.018),
        "l_ankle": (0.105, 0.055, 0.002),
        "l_toe": (0.112, 0.018, 0.068),
        "l_toe_tip": (0.118, 0.014, 0.122),
        # Right leg (-X)
        "r_hip": (-0.055, 0.540, 0.015),
        "r_knee": (-0.088, 0.300, 0.016),
        "r_ankle": (-0.118, 0.055, 0.002),
        "r_toe": (-0.152, 0.018, 0.078),
        "r_toe_tip": (-0.175, 0.014, 0.135),
    }
    lm = common.build_humanoid_joints(pts)
    lm["SpotOrb"] = (orb_center, (orb_center[0], orb_center[1] + 0.09, orb_center[2]))
    return lm


def classify_regions(positions: np.ndarray, faces: np.ndarray, bone_segments: dict) -> np.ndarray:
    """Strictly topological arm isolation below y=0.78 -> zero torso/waist/rib bleed!"""
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)

    # Start from auto regions using ONLY body connectivity (zero forced x-slab over torso!)
    regions = np.full(n, "torso", dtype=object)
    neck_y = float(bone_segments["Neck"][0][1])
    l_hip = np.asarray(bone_segments["LeftUpLeg"][0], np.float64)
    r_hip = np.asarray(bone_segments["RightUpLeg"][0], np.float64)
    crotch_y = min(l_hip[1], r_hip[1]) - 0.018

    # Topological connected components below armpit y=0.78:
    # We verified on source mesh: comps=3 ([32170 body, 11947 left/right, 5207 right/left])!
    _, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    u_y = np.zeros(int(inv.max()) + 1, dtype=np.float64)
    u_y[inv] = p[:, 1]
    u_low = u_y < 0.78
    e_u = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])
    keep_e = u_low[e_u].all(axis=1)
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    adj = coo_matrix((np.ones(int(keep_e.sum()), np.int8), (e_u[keep_e, 0], e_u[keep_e, 1])), shape=(len(u_low), len(u_low)))
    _, c_lab = connected_components(adj, directed=False)

    l_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftHand"][1], np.float64), axis=1)))
    r_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightForeArm"][0], np.float64), axis=1)))
    body_seed = int(np.argmin(np.linalg.norm(p - np.array([0.0, 0.05, 0.0]), axis=1)))

    l_comp = c_lab[inv[l_seed]]
    r_comp = c_lab[inv[r_seed]]
    body_comp = c_lab[inv[body_seed]]
    assert l_comp != body_comp and r_comp != body_comp and l_comp != r_comp, (
        f"Arm comps failed to separate cleanly! body={body_comp} l={l_comp} r={r_comp}"
    )

    is_la = c_lab[inv] == l_comp
    is_ra = c_lab[inv] == r_comp
    # Raised right palm & wrist sit above y=0.78 out past x < -0.155
    is_ra |= (p[:, 1] >= 0.78) & (p[:, 0] < -0.155)
    # Shoulder caps above y=0.78
    is_la |= (p[:, 1] >= 0.78) & (p[:, 1] < 0.90) & (p[:, 0] > 0.105)
    is_ra |= (p[:, 1] >= 0.78) & (p[:, 1] < 0.90) & (p[:, 0] < -0.105) & (p[:, 0] >= -0.155)

    # Head strictly above neck plane near center x
    is_head = (p[:, 1] >= neck_y - 0.008) & (p[:, 0] > -0.075) & (p[:, 0] < 0.095)
    regions[is_head] = "head"
    regions[is_la & (~is_head)] = "left_arm"
    regions[is_ra & (~is_head)] = "right_arm"

    # Legs strictly on body/non-arm vertices below crotch plane
    leg_mask = (~is_head) & (~is_la) & (~is_ra) & (p[:, 1] < crotch_y + 0.04)
    d_ll = np.minimum(
        common._point_to_segment_dist(p, np.asarray(bone_segments["LeftUpLeg"][0]), np.asarray(bone_segments["LeftLeg"][0])),
        common._point_to_segment_dist(p, np.asarray(bone_segments["LeftLeg"][0]), np.asarray(bone_segments["LeftFoot"][0])),
    )
    d_rl = np.minimum(
        common._point_to_segment_dist(p, np.asarray(bone_segments["RightUpLeg"][0]), np.asarray(bone_segments["RightLeg"][0])),
        common._point_to_segment_dist(p, np.asarray(bone_segments["RightLeg"][0]), np.asarray(bone_segments["RightFoot"][0])),
    )
    regions[leg_mask & (d_ll <= d_rl)] = "left_leg"
    regions[leg_mask & (d_rl < d_ll)] = "right_leg"
    return regions


def _rz_deg(v_from: np.ndarray, v_to: np.ndarray) -> float:
    """Signed CCW angle in glTF XY plane (degrees around +Z) rotating v_from onto v_to."""
    a1 = np.arctan2(v_from[1], v_from[0])
    a2 = np.arctan2(v_to[1], v_to[0])
    diff = np.degrees(a2 - a1)
    while diff > 180.0:
        diff -= 360.0
    while diff < -180.0:
        diff += 360.0
    return float(diff)


def _rot_z_mat(deg: float) -> np.ndarray:
    r = np.radians(deg)
    c, s = np.cos(r), np.sin(r)
    return np.array([[c, -s, 0.0], [s, c, 0.0], [0.0, 0.0, 1.0]], dtype=np.float64)


def main() -> None:
    prep_glb, orb_center = prepare_parts()
    landmarks = build_landmarks(orb_center)

    # Also sharpen right-arm upper vs forearm separation right along the V-fold
    # using the exact crease lines read from spot_rarm_zoom.png!
    orig_w_fn = common.compute_region_gated_weights

    def _spot_weights(pos, faces, bone_segs, **kwargs):
        b_names, w = orig_w_fn(pos, faces, bone_segs, **kwargs)
        b_idx = {b: i for i, b in enumerate(b_names)}
        p = np.asarray(pos, np.float64)
        f = np.asarray(faces, np.int64).reshape(-1, 3)
        v_regs = kwargs.get("vert_regions")
        is_ra = (v_regs == "right_arm") if v_regs is not None else ((p[:, 0] < -0.11) & (p[:, 1] > 0.60))
        if not is_ra.any():
            return b_names, w

        idx_r = np.where(is_ra)[0]
        pr = p[idx_r]
        w_orig = w[idx_r].copy()

        # From the_spot/diag_rarm.png:
        # - Right arm is a tight hairpin fold whose true rounded elbow bottom reaches y=0.61:
        #   descending bicep sits right of x=-0.156, ascending forearm sits left of x=-0.156!
        # - Split cleanly down the centerline x=-0.156 (smooth 2.4cm blend) so the lower elbow
        #   never stays stranded on RightUpperArm during the ~155° A-pose unfold!
        on_fore = np.clip((-0.144 - pr[:, 0]) / 0.024, 0.0, 1.0)
        # Keep the bottom tip of the elbow (y < 0.655) gently blended across the crease for roundness
        low_cap = np.clip((0.665 - pr[:, 1]) / 0.055, 0.0, 1.0)
        on_fore = on_fore * (1.0 - 0.15 * low_cap) + 0.5 * 0.15 * low_cap

        # - Wrist seam line separates forearm stalk from ENTIRE open palm + fingers + curled thumb:
        #   all hand vertices lie above y_wr = 0.805 (for x < -0.160)!
        on_hand = np.clip((pr[:, 1] - 0.805) / 0.022, 0.0, 1.0) * np.clip((-0.160 - pr[:, 0]) / 0.018, 0.0, 1.0)

        # - Keep shoulder cap blended cleanly with original torso/clavicle weights
        keep_sh = np.clip((pr[:, 0] - (-0.140)) / 0.030, 0.0, 1.0) * np.clip((pr[:, 1] - 0.790) / 0.065, 0.0, 1.0)

        w_new = np.zeros_like(w_orig)
        w_new[:, b_idx["RightUpperArm"]] = (1.0 - on_fore) * (1.0 - on_hand)
        w_new[:, b_idx["RightForeArm"]] = on_fore * (1.0 - on_hand)
        w_new[:, b_idx["RightHand"]] = on_hand
        w_blend = w_new * (1.0 - keep_sh[:, None]) + w_orig * keep_sh[:, None]
        w_blend /= np.maximum(w_blend.sum(axis=1, keepdims=True), 1e-6)
        w[idx_r] = w_blend

        # Final UV-seam sync
        u_pts, w_inv, _ = common.weld_vertices(p, f, tol=1e-6)
        if len(u_pts) < len(p):
            w_sum = np.zeros((len(u_pts), w.shape[1]), np.float64)
            cnt = np.bincount(w_inv, minlength=len(u_pts)).astype(np.float64)
            np.add.at(w_sum, w_inv, w)
            w = (w_sum / np.maximum(cnt[:, None], 1.0))[w_inv].astype(np.float32)
        return b_names, w

    common.compute_region_gated_weights = _spot_weights

    # Exact math for right arm A-pose unfold:
    # Target both upper arm and forearm cleanly along (-0.42, -0.907, 0) (~25° out!)
    r_sh = np.array(landmarks["RightUpperArm"][0])
    r_el = np.array(landmarks["RightUpperArm"][1])
    r_wr = np.array(landmarks["RightForeArm"][1])
    r_ht = np.array(landmarks["RightHand"][1])

    tgt_r = np.array([-0.42, -0.907, 0.0])
    ang_rua = _rz_deg(r_el - r_sh, tgt_r)
    # After parent RightUpperArm rotates by ang_rua, child forearm's rest vector is Rz(ang_rua) @ (r_wr - r_el)
    fa_after = _rot_z_mat(ang_rua) @ (r_wr - r_el)
    ang_rfa = _rz_deg(fa_after, tgt_r)
    # Child hand straight along forearm
    h_after = _rot_z_mat(ang_rua + ang_rfa) @ (r_ht - r_wr)
    ang_rh = _rz_deg(h_after, tgt_r)

    # Left arm (+X) gentle abduct out to (+0.38, -0.925, 0)
    l_sh = np.array(landmarks["LeftUpperArm"][0])
    l_el = np.array(landmarks["LeftUpperArm"][1])
    ang_lua = _rz_deg(l_el - l_sh, np.array([0.38, -0.925, 0.0]))

    unfold = {
        "LeftUpperArm": (0.0, 0.0, round(ang_lua, 2)),
        "RightUpperArm": (0.0, 0.0, round(ang_rua, 2)),
        "RightForeArm": (0.0, 0.0, round(ang_rfa, 2)),
        "RightHand": (0.0, 0.0, round(ang_rh, 2)),
        "LeftUpLeg": (0.0, 0.0, -4.0),
        "RightUpLeg": (0.0, 0.0, 4.0),
    }
    print(f"[the_spot] exact unfold angles: {unfold}")

    spec = common.RigSpec(
        char_id=CHAR_ID,
        source_glb=SOURCE_GLB,
        prep_glb=prep_glb,
        output_glb=OUTPUT_GLB,
        work_dir=WORK_DIR,
        target_tris=17000,
        part_tri_budgets={"SpotBody": 15200, "SpotOrbMesh": 1800},
        head_center=(0.006, 1.00, 0.044),
        head_radius=0.115,
        head_inflate_k=2.6,
        target_height=1.84,
        landmarks=landmarks,
        bone_parents={"SpotOrb": "Spine2"},
        vert_regions_fn=classify_regions,
        rigid_part_bones={"SpotOrbMesh": "SpotOrb"},
        smooth_iters=6,
        unfold_pose=unfold,
        realign_after_unfold=True,
        double_sided=True,
        max_tex_size=1024,
        albedo_webp_quality=92,
        anim_profile={
            "archetype": "the_spot",
            "include_boss_clips": True,
        },
    )
    res = common.run_rig_pipeline(spec)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
