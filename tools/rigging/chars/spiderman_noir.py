#!/usr/bin/env python3
"""Rigging spec for Spider-Man Noir (`spiderman_noir.glb`).

Key geometry features handled cleanly:
1. Fedora brim & white goggles: `is_head` cylinder cleanly separates the masked
   head + fedora brim from the wide popped trench-coat collar so head turns
   never swing the collar wings through the shoulders.
2. Flared black trench coat + inner legs: below y=0.30 topological components
   isolate the coat hem cleanly from both boots; between y=0.30..0.495 radial
   clearance from both leg axes separates the outer trench coat from the inner
   thighs. Lower coat panels bind to `CoatBack_L` and `CoatBack_R` (parented to
   `Hips`) with `coat_physics=True` so the coat billows dynamically in `run`,
   `jump`, `slide`, `web_swing`, and `free_fall` with zero leg-to-coat bleed.
3. `double_sided=True` preserves the dark interior lining of the popped collar
   and coat hem from every camera angle.
"""

from __future__ import annotations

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

CHAR_ID = "spiderman_noir"


def _seg_dist(pts: np.ndarray, a: Any, b: Any) -> np.ndarray:
    a_v = np.asarray(a, np.float64)
    b_v = np.asarray(b, np.float64)
    ab = b_v - a_v
    lsq = float(np.dot(ab, ab))
    if lsq < 1e-12:
        return np.linalg.norm(pts - a_v, axis=1)
    t = np.clip(((pts - a_v) @ ab) / lsq, 0.0, 1.0)
    return np.linalg.norm(pts - (a_v + t[:, None] * ab), axis=1)


def _xz_dist_to_leg_chain(pts: np.ndarray, seg_a: tuple[Any, Any], seg_b: tuple[Any, Any]) -> np.ndarray:
    """Horizontal distance from vertex to upper+lower leg centerline at matching height."""
    p0 = np.asarray(seg_a[0], np.float64)
    p1 = np.asarray(seg_a[1], np.float64)
    p2 = np.asarray(seg_b[1], np.float64)
    y = pts[:, 1]
    t_up = np.clip((p0[1] - y) / max(p0[1] - p1[1], 1e-5), 0.0, 1.0)
    c_up = p0[None, :] + t_up[:, None] * (p1 - p0)[None, :]
    t_lo = np.clip((p1[1] - y) / max(p1[1] - p2[1], 1e-5), 0.0, 1.0)
    c_lo = p1[None, :] + t_lo[:, None] * (p2 - p1)[None, :]
    use_up = y >= p1[1]
    c = np.where(use_up[:, None], c_up, c_lo)
    return np.sqrt((pts[:, 0] - c[:, 0]) ** 2 + (pts[:, 2] - c[:, 2]) ** 2)


def _noir_regions(
    positions: Any,
    faces: Any,
    bone_segments: dict[str, tuple[Any, Any]],
) -> np.ndarray:
    """Region classifier isolating Noir's fedora, popped collar, arms, legs, and trench coat."""
    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    n = len(p)
    regions = np.full(n, "torso", dtype=object)

    height = max(float(p[:, 1].max() - p[:, 1].min()), 1e-4)
    sc = height / 1.1062
    hips = np.asarray(bone_segments["Hips"][0], np.float64)
    neck_y = float(bone_segments["Neck"][0][1])
    head_cx = float(bone_segments["Head"][0][0])
    head_cz = float(bone_segments["Head"][0][2])
    armpit_y = 0.72 * sc
    coat_top_y = 0.485 * sc
    coat_comp_cut_y = 0.295 * sc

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

    # 1. Head + fedora brim cleanly separated from the wide popped collar
    r_head_xz = np.sqrt((p[:, 0] - head_cx) ** 2 + (p[:, 2] - head_cz) ** 2)
    is_head = (p[:, 1] >= 1.022 * sc) | ((p[:, 1] >= neck_y + 0.006 * sc) & (r_head_xz < 0.074 * sc))
    regions[is_head] = "head"

    # 2. Arms: topological isolation below armpit plane y=0.72 (captures full sleeves, cuffs & fists!)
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
        l_hand_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftHand"][1], np.float64), axis=1)))
        r_hand_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightHand"][1], np.float64), axis=1)))
        foot_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftFoot"][0], np.float64), axis=1)))
        fc = c_lab[inv[foot_seed]]
        if c_lab[inv[l_hand_seed]] != fc and u_low_arm[inv[l_hand_seed]]:
            is_la |= (c_lab[inv] == c_lab[inv[l_hand_seed]]) & (p[:, 1] < armpit_y) & (p[:, 1] > 0.43 * sc)
        if c_lab[inv[r_hand_seed]] != fc and u_low_arm[inv[r_hand_seed]]:
            is_ra |= (c_lab[inv] == c_lab[inv[r_hand_seed]]) & (p[:, 1] < armpit_y) & (p[:, 1] > 0.43 * sc)

    # Upper sleeves above armpit y=0.72, strictly outside collar/head and torso core
    l_sh_x = float(bone_segments["LeftUpperArm"][0][0])
    r_sh_x = float(bone_segments["RightUpperArm"][0][0])
    l_arm_hi = (p[:, 1] >= armpit_y) & (p[:, 1] < 0.895 * sc) & (~is_head)
    is_la |= l_arm_hi & (p[:, 0] > l_sh_x - 0.032 * sc) & (d_la < d_torso + 0.022 * sc)
    is_ra |= l_arm_hi & (~is_la) & (p[:, 0] < r_sh_x + 0.032 * sc) & (d_ra < d_torso + 0.022 * sc)
    regions[is_la] = "left_arm"
    regions[is_ra] = "right_arm"

    # 3. Separate lower trench coat skirt vs inner legs (NEVER capture front kneecaps!)
    is_coat = np.zeros(n, dtype=bool)
    is_ll = np.zeros(n, dtype=bool)
    is_rl = np.zeros(n, dtype=bool)

    # Interpolate each leg's center Z at each vertex height so front thighs/knees stay strictly in leg regions!
    d_xz_l = _xz_dist_to_leg_chain(p, bone_segments["LeftUpLeg"], bone_segments["LeftLeg"])
    d_xz_r = _xz_dist_to_leg_chain(p, bone_segments["RightUpLeg"], bone_segments["RightLeg"])
    d_xz_leg = np.minimum(d_xz_l, d_xz_r)
    l_p0, l_p1 = np.asarray(bone_segments["LeftUpLeg"][0]), np.asarray(bone_segments["LeftUpLeg"][1])
    r_p0, r_p1 = np.asarray(bone_segments["RightUpLeg"][0]), np.asarray(bone_segments["RightUpLeg"][1])
    tl = np.clip((l_p0[1] - p[:, 1]) / max(l_p0[1] - l_p1[1], 1e-5), 0.0, 1.0)
    tr = np.clip((r_p0[1] - p[:, 1]) / max(r_p0[1] - r_p1[1], 1e-5), 0.0, 1.0)
    lz_at_y = l_p0[2] + tl * (l_p1[2] - l_p0[2])
    rz_at_y = r_p0[2] + tr * (r_p1[2] - r_p0[2])
    near_leg_z = np.where(d_xz_l <= d_xz_r, lz_at_y, rz_at_y)
    behind_leg_plane = p[:, 2] < (near_leg_z + 0.004 * sc)

    # Below y=0.295: exact topological components (coat hem, left boot, right boot)
    u_bot = u_y < coat_comp_cut_y
    keep_bot = u_bot[e_all].all(axis=1)
    comp_ok = False
    if keep_bot.any():
        adj_b = coo_matrix(
            (np.ones(int(keep_bot.sum()), np.int8), (e_all[keep_bot, 0], e_all[keep_bot, 1])),
            shape=(len(u_y), len(u_y)),
        )
        _, b_lab = connected_components(adj_b, directed=False)
        l_boot = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftFoot"][0], np.float64), axis=1)))
        r_boot = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightFoot"][0], np.float64), axis=1)))
        lc = b_lab[inv[l_boot]]
        rc = b_lab[inv[r_boot]]
        if lc != rc:
            low_mask = (p[:, 1] < coat_comp_cut_y) & (~is_la) & (~is_ra)
            is_ll |= low_mask & (b_lab[inv] == lc)
            is_rl |= low_mask & (b_lab[inv] == rc)
            comp_coat = low_mask & (b_lab[inv] != lc) & (b_lab[inv] != rc)
            is_coat |= comp_coat & behind_leg_plane
            front_hem_tip = comp_coat & (~behind_leg_plane)
            is_ll |= front_hem_tip & (d_ll <= d_rl)
            is_rl |= front_hem_tip & (d_rl < d_ll)
            comp_ok = True

    # Upper legs & flared skirt (y in [coat_comp_cut_y, coat_top_y])
    mid_band = (p[:, 1] >= (coat_comp_cut_y if comp_ok else 0.0)) & (p[:, 1] < coat_top_y) & (~is_head) & (~is_la) & (~is_ra)

    # Only assign coat on vertices genuinely behind the front face of the nearest leg OR far behind
    coat_rad = 0.060 * sc + 0.012 * sc * np.clip((p[:, 1] - 0.30 * sc) / (0.19 * sc), 0.0, 1.0)
    is_mid_coat = mid_band & behind_leg_plane & (d_xz_leg > coat_rad)
    is_mid_coat |= mid_band & (p[:, 1] < 0.44 * sc) & (p[:, 2] < near_leg_z - 0.052 * sc)
    is_coat |= is_mid_coat

    mid_legs = mid_band & (~is_mid_coat)
    is_ll |= mid_legs & (d_ll <= d_rl)
    is_rl |= mid_legs & (d_rl < d_ll)

    coat_l = is_coat & (p[:, 0] >= hips[0])
    coat_r = is_coat & (p[:, 0] < hips[0])
    regions[coat_l] = "coat_back_l"
    regions[coat_r] = "coat_back_r"
    regions[is_ll] = "left_leg"
    regions[is_rl] = "right_leg"
    return regions


def _smooth_coat_leg_seam(glb_path: Path, hops: int = 4, iters: int = 8) -> None:
    """Smooth weights cleanly across CoatBack<->Leg seam rings without touching textures or clips."""
    import json
    import struct
    from scipy.sparse import diags

    gltf, bin_data = common._read_glb_chunks(glb_path)
    buf = bytearray(bin_data)
    skin = gltf["skins"][0]
    jnames = [gltf["nodes"][j]["name"] for j in skin["joints"]]
    nb = len(jnames)
    jmap = {nm: i for i, nm in enumerate(jnames)}
    cb_ids = [jmap["CoatBack_L"], jmap["CoatBack_R"]]
    leg_ids = [jmap[b] for b in ("LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot") if b in jmap]

    prim = gltf["meshes"][0]["primitives"][0]
    attrs = prim["attributes"]
    pos = common._read_accessor(gltf, bytes(buf), attrs["POSITION"]).astype(np.float64)
    idx = common._read_accessor(gltf, bytes(buf), prim["indices"]).reshape(-1, 3).astype(np.int64)
    jts_raw = common._read_accessor(gltf, bytes(buf), attrs["JOINTS_0"]).astype(np.int64)
    w_acc = gltf["accessors"][attrs["WEIGHTS_0"]]
    wts_raw = common._read_accessor(gltf, bytes(buf), attrs["WEIGHTS_0"]).astype(np.float64)
    if w_acc["componentType"] == 5121:
        wts_raw /= 255.0
    elif w_acc["componentType"] == 5123:
        wts_raw /= 65535.0

    n = len(pos)
    dense = np.zeros((n, nb), np.float64)
    rows = np.arange(n)[:, None]
    np.add.at(dense, (rows, np.clip(jts_raw, 0, nb - 1)), wts_raw)

    # Identify coat-vs-leg boundary vertices (excluding arms and head completely!)
    arm_ids = [jmap[b] for b in ("LeftUpperArm", "LeftForeArm", "LeftHand", "RightUpperArm", "RightForeArm", "RightHand") if b in jmap]
    head_ids = [jmap[b] for b in ("Head", "Neck") if b in jmap]
    has_cb = dense[:, cb_ids].sum(axis=1) > 0.05
    has_leg = dense[:, leg_ids].sum(axis=1) > 0.05
    protected = (dense[:, arm_ids].sum(axis=1) > 0.15) | (dense[:, head_ids].sum(axis=1) > 0.15) | (pos[:, 1] < 0.20)

    e = np.vstack([idx[:, [0, 1]], idx[:, [1, 2]], idx[:, [2, 0]], idx[:, [1, 0]], idx[:, [2, 1]], idx[:, [0, 2]]])
    adj = coo_matrix((np.ones(len(e), np.float64), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    adj.data[:] = 1.0

    # Seed = vertices participating in edges mixing CoatBack and Leg
    v0_cb = has_cb[e[:, 0]]
    v1_cb = has_cb[e[:, 1]]
    v0_lg = has_leg[e[:, 0]]
    v1_lg = has_leg[e[:, 1]]
    mix_edge = (v0_cb & v1_lg) | (v1_cb & v0_lg)
    zone = np.zeros(n, dtype=bool)
    zone[e[mix_edge, 0]] = True
    zone[e[mix_edge, 1]] = True
    for _ in range(hops):
        nbrs = np.asarray(adj @ zone.astype(np.float64)).ravel() > 0
        zone |= nbrs
    zone &= ~protected
    # Keep lower rear coat tail strong on CoatBack_L/R
    zone &= ~((pos[:, 1] < 0.55) & (pos[:, 2] < -0.10))

    if zone.any():
        # Also include UV-seam duplicates by position so seams never open
        _, w_inv, _ = common.weld_vertices(pos, idx, tol=1e-6)
        deg = np.asarray(adj.sum(axis=1)).ravel()
        op = diags(np.where(deg > 0, 1.0 / np.maximum(deg, 1.0), 0.0)) @ adj
        w = dense.copy()
        for _ in range(iters):
            w_new = op @ w
            w[zone] = 0.42 * w[zone] + 0.58 * w_new[zone]
        # Re-sync coincident UV-seam verts
        nu = int(w_inv.max()) + 1
        w_sum = np.zeros((nu, nb), np.float64)
        cnt = np.bincount(w_inv, minlength=nu).astype(np.float64)
        np.add.at(w_sum, w_inv, w)
        w = (w_sum / np.maximum(cnt[:, None], 1.0))[w_inv]
        # Clamp top 4 influences & normalize strictly
        top_i = np.argpartition(w, -4, axis=1)[:, -4:]
        top_w = w[rows, top_i]
        # Sort descending for tidiness
        order = np.argsort(-top_w, axis=1)
        out_j = np.take_along_axis(top_i, order, axis=1).astype(np.uint16)
        out_w = np.take_along_axis(top_w, order, axis=1)
        out_w[out_w < 1e-4] = 0.0
        sums = out_w.sum(axis=1, keepdims=True)
        bad = sums[:, 0] < 1e-6
        if bad.any():
            out_w[bad, 0] = 1.0
            sums = out_w.sum(axis=1, keepdims=True)
        out_w = (out_w / sums).astype(np.float32)

        def write_back(acc_idx: int, arr: np.ndarray, comp_type: int) -> None:
            acc = gltf["accessors"][acc_idx]
            raw_b = np.ascontiguousarray(arr).tobytes()
            pad = (-len(buf)) % 4
            if pad:
                buf.extend(b"\0" * pad)
            off = len(buf)
            buf.extend(raw_b)
            bv = gltf["bufferViews"][acc["bufferView"]]
            bv["byteOffset"] = off
            bv["byteLength"] = len(raw_b)
            bv.pop("byteStride", None)
            acc["componentType"] = comp_type
            acc["byteOffset"] = 0
            acc.pop("normalized", None)

        write_back(attrs["JOINTS_0"], out_j, 5123)
        write_back(attrs["WEIGHTS_0"], out_w, 5126)
        gltf["buffers"][0]["byteLength"] = len(buf)
        common._write_glb_chunks(glb_path, gltf, buf)
        print(f"[{CHAR_ID}] smoothed {int(zone.sum())} CoatBack<->Leg seam vertices across {hops} hops / {iters} iters")


def build_noir_landmarks() -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    """Exact 23 humanoid bones + CoatBack_L & CoatBack_R in Noir's 1.106m source GLB space."""
    pts = {
        "hips": (0.000, 0.545, 0.015),
        "spine": (0.002, 0.625, 0.014),
        "spine1": (0.004, 0.725, 0.014),
        "spine2": (0.004, 0.820, 0.016),
        "neck": (0.006, 0.918, 0.016),
        "head": (0.008, 0.968, 0.018),
        "head_top": (0.008, 1.104, 0.018),
        "l_clavicle": (0.030, 0.892, 0.020),
        "l_shoulder": (0.118, 0.875, 0.022),
        "l_elbow": (0.168, 0.690, 0.044),
        "l_wrist": (0.192, 0.562, 0.078),
        "l_hand_tip": (0.186, 0.486, 0.088),
        "r_clavicle": (-0.028, 0.892, 0.010),
        "r_shoulder": (-0.118, 0.875, -0.012),
        "r_elbow": (-0.156, 0.692, -0.084),
        "r_wrist": (-0.172, 0.558, -0.070),
        "r_hand_tip": (-0.170, 0.484, -0.062),
        "l_hip": (0.062, 0.505, 0.068),
        "l_knee": (0.095, 0.310, 0.122),
        "l_ankle": (0.125, 0.070, 0.096),
        "l_toe": (0.138, 0.018, 0.150),
        "l_toe_tip": (0.143, 0.015, 0.205),
        "r_hip": (-0.072, 0.505, -0.018),
        "r_knee": (-0.105, 0.310, -0.045),
        "r_ankle": (-0.114, 0.070, -0.072),
        "r_toe": (-0.152, 0.018, -0.036),
        "r_toe_tip": (-0.188, 0.014, 0.002),
    }
    lm = common.build_humanoid_joints(pts)
    lm["CoatBack_L"] = ((0.048, 0.485, -0.038), (0.090, 0.165, -0.118))
    lm["CoatBack_R"] = ((-0.068, 0.485, -0.062), (-0.112, 0.165, -0.140))
    return lm


def build_spec() -> common.RigSpec:
    return common.RigSpec(
        char_id=CHAR_ID,
        source_glb=common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb",
        output_glb=common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb",
        work_dir=common.WORK_DIR / CHAR_ID,
        target_tris=18500,
        head_center=(0.008, 1.03, 0.015),
        head_radius=0.135,
        head_inflate_k=3.0,
        target_height=1.80,
        landmarks=build_noir_landmarks(),
        vert_regions_fn=_noir_regions,
        bone_parents={"CoatBack_L": "Hips", "CoatBack_R": "Hips"},
        smooth_iters=8,
        unfold_pose={
            "LeftUpperArm": (6.0, 0.0, 9.0),
            "RightUpperArm": (-10.0, 0.0, -9.0),
            "RightUpLeg": (-8.0, 32.0, 0.0),
            "LeftUpLeg": (6.0, 0.0, -2.0),
        },
        realign_after_unfold=True,
        anim_profile={
            "archetype": "default",
            "flip_style": "default",
            "coat_physics": True,
        },
        double_sided=True,
        max_tex_size=1024,
        albedo_webp_quality=92,
    )


def main() -> None:
    spec = build_spec()
    res = common.run_rig_pipeline(spec)
    _smooth_coat_leg_seam(spec.output_glb, hops=4, iters=8)
    print(f"[{CHAR_ID}] done -> {res}")


if __name__ == "__main__":
    main()
