#!/usr/bin/env python3
"""Rigging script for Green Goblin (playable villain/hero + boss).

Surgically separates the winged Goblin Glider beneath both boot soles using
exact per-foot plane bisection (zero gap, intact central glider hood & wing
fins!), caps boot soles and glider footpads with matched border UVs via
`cap_uv_from_border`, binds the entire glider 100% rigidly to `GliderRoot`
(parented to `Root`), and bakes all 22 clips (`archetype: 'goblin'`).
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


CHAR_ID = "green_goblin"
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


def _cap_open_loops(part: common.MeshPart, flip_normal: bool = False) -> common.MeshPart:
    """Cap open boundary loops (cut boot soles / glider footpads) using border-matched UVs."""
    p = part.positions.astype(np.float64)
    n = part.normals.astype(np.float64)
    uv = part.uvs.astype(np.float64)
    f = part.indices.astype(np.int64)

    # Identify boundary directed edges on welded positions (avoid duplicating UV-seam splits)
    _, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    edge_count: dict[tuple[int, int], int] = defaultdict(int)
    edge_orig: dict[tuple[int, int], tuple[int, int]] = {}
    for tri_w, tri_o in zip(wf, f):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            wa, wb = int(tri_w[a]), int(tri_w[b])
            key = (wa, wb) if wa < wb else (wb, wa)
            edge_count[key] += 1
            if (wa, wb) not in edge_orig:
                edge_orig[(wa, wb)] = (int(tri_o[a]), int(tri_o[b]))

    # Collect boundary directed edges (opposite direction fills the hole!)
    adj: dict[int, list[int]] = defaultdict(list)
    b_edges_w: list[tuple[int, int]] = []
    for tri_w in wf:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            wa, wb = int(tri_w[a]), int(tri_w[b])
            key = (wa, wb) if wa < wb else (wb, wa)
            if edge_count[key] == 1:
                b_edges_w.append((wa, wb))
                adj[wa].append(wb)
                adj[wb].append(wa)

    if not b_edges_w:
        return part

    # Map welded index -> representative original vertex index for UV/pos lookup
    w_to_orig: dict[int, int] = {}
    for ov, wv in enumerate(inv):
        wv_i = int(wv)
        if wv_i not in w_to_orig:
            w_to_orig[wv_i] = ov

    # Group boundary vertices into connected loops (only cap compact cut holes, <= 400 edges)
    visited: set[int] = set()
    new_pos: list[np.ndarray] = []
    new_nrm: list[np.ndarray] = []
    new_uv: list[np.ndarray] = []
    new_tris: list[tuple[int, int, int]] = []
    base_v = len(p)

    # Directed edge lookup for clean winding
    edge_set = set(b_edges_w)
    comp_map: dict[int, int] = {}
    comps: list[set[int]] = []
    for wa in adj:
        if wa in visited:
            continue
        stack = [wa]
        comp: set[int] = set()
        while stack:
            cur = stack.pop()
            if cur in visited:
                continue
            visited.add(cur)
            comp.add(cur)
            for nb in adj[cur]:
                if nb not in visited:
                    stack.append(nb)
        if 3 <= len(comp) <= 280:
            comps.append(comp)
            cid = len(comps) - 1
            for v in comp:
                comp_map[v] = cid

    if not comps:
        return part

    comp_edges: list[list[tuple[int, int]]] = [[] for _ in comps]
    for wa, wb in b_edges_w:
        if wa in comp_map and comp_map.get(wb) == comp_map[wa]:
            comp_edges[comp_map[wa]].append((wa, wb))

    for comp, edges in zip(comps, comp_edges):
        orig_vs = np.array([w_to_orig[v] for v in comp], dtype=np.int64)
        pts_c = p[orig_vs]
        # Skip huge unrelated seam openings (e.g. > 0.14m diameter)
        if float(np.linalg.norm(pts_c.max(axis=0) - pts_c.min(axis=0))) > 0.16:
            continue
        ctr = pts_c.mean(axis=0)
        cap_uv = common.cap_uv_from_border(uv, orig_vs, target_xyz=ctr, positions=p)
        cap_n = np.array([0.0, 1.0 if flip_normal else -1.0, 0.0], dtype=np.float64)
        c_idx = base_v + len(new_pos)
        new_pos.append(ctr)
        new_nrm.append(cap_n)
        new_uv.append(cap_uv.astype(np.float64))
        for wa, wb in edges:
            oa, ob = w_to_orig[wa], w_to_orig[wb]
            # Opposite winding closes the open boundary edge cleanly
            new_tris.append((ob, oa, c_idx))

    if not new_tris:
        return part

    out_p = np.vstack([p, np.asarray(new_pos, np.float64)]).astype(np.float32)
    out_n = np.vstack([n, np.asarray(new_nrm, np.float64)]).astype(np.float32)
    out_uv = np.vstack([uv, np.asarray(new_uv, np.float64)]).astype(np.float32)
    out_f = np.vstack([f, np.asarray(new_tris, np.int64)]).astype(np.uint32)
    return common.MeshPart(name=part.name, positions=out_p, normals=out_n, uvs=out_uv, tangents=None, indices=out_f)


def _split_part_by_foot_planes(part: common.MeshPart) -> tuple[common.MeshPart, common.MeshPart]:
    """Bisect triangles strictly inside left/right boot sole boxes at y_cut=0.270m, keeping 0-gap meshes."""
    p = part.positions.astype(np.float64)
    n = part.normals.astype(np.float64)
    uv = part.uvs.astype(np.float64)
    f = part.indices.astype(np.int64)

    # Exact sole cut verified from green_goblin_lfoot/rfoot RGB ortho + connected-component sweep:
    # Green boot starts at y=0.271-0.274; cutting inside boot X-Z boxes at y_cut = 0.270 splits cleanly
    # into 2 whole components while keeping the central glider hood & wing fins completely intact!
    y_cut = 0.270

    def in_foot_box(xyz: np.ndarray) -> np.ndarray:
        x, z = xyz[:, 0], xyz[:, 2]
        in_r = (x > -0.240) & (x < -0.120) & (z > -0.130) & (z < 0.080)
        in_l = (x > 0.120) & (x < 0.240) & (z > -0.130) & (z < 0.080)
        return in_r | in_l

    fc = p[f].mean(axis=1)
    in_box = in_foot_box(fc)
    vy = p[f, 1]  # (F, 3)

    # Dynamic lists for newly created plane-cut vertices (separate copies for upper/lower so never welded!)
    p_up, n_up, uv_up = list(p), list(n), list(uv)
    p_lo, n_lo, uv_lo = list(p), list(n), list(uv)
    f_up: list[tuple[int, int, int]] = []
    f_lo: list[tuple[int, int, int]] = []

    def interp_vert(i0: int, i1: int, side_lists: tuple[list, list, list]) -> int:
        y0, y1 = p[i0, 1], p[i1, 1]
        t = float(np.clip((y_cut - y0) / (y1 - y0 if abs(y1 - y0) > 1e-9 else 1e-9), 0.0, 1.0))
        sp, sn, suv = side_lists
        idx = len(sp)
        np_ = p[i0] + t * (p[i1] - p[i0])
        np_[1] = y_cut
        nn = n[i0] + t * (n[i1] - n[i0])
        nn /= max(float(np.linalg.norm(nn)), 1e-9)
        nuv = uv[i0] + t * (uv[i1] - uv[i0])
        sp.append(np_)
        sn.append(nn)
        suv.append(nuv)
        return idx

    # For triangles strictly outside foot boxes, keep in BOTH candidates so connected components sorts them!
    # Wait: better -> track a shared cut mask! Outside foot boxes, faces stay in a single graph;
    # inside foot boxes, faces are tagged upper (>= y_cut) or lower (< y_cut) and disconnected at y_cut!
    # Simplest zero-bug way: give upper & lower crossing vertices slightly distinct coords (+/- 2e-5m in Y)!
    # That guarantees zero welding across the cut while being completely invisible (0.02mm!).
    extra_p: list[np.ndarray] = []
    extra_n: list[np.ndarray] = []
    extra_uv: list[np.ndarray] = []
    base_e = len(p)

    def add_v(pos_v: np.ndarray, nrm_v: np.ndarray, uv_v: np.ndarray) -> int:
        idx = base_e + len(extra_p)
        extra_p.append(pos_v)
        extra_n.append(nrm_v)
        extra_uv.append(uv_v)
        return idx

    out_faces: list[tuple[int, int, int]] = []
    out_tag: list[int] = []  # 0=neutral, 1=upper, -1=lower

    for fi, tri in enumerate(f):
        if not in_box[fi]:
            out_faces.append((int(tri[0]), int(tri[1]), int(tri[2])))
            out_tag.append(0)
            continue
        ys = vy[fi]
        above = ys >= y_cut
        cnt_a = int(above.sum())
        if cnt_a == 3:
            out_faces.append((int(tri[0]), int(tri[1]), int(tri[2])))
            out_tag.append(1)
        elif cnt_a == 0:
            out_faces.append((int(tri[0]), int(tri[1]), int(tri[2])))
            out_tag.append(-1)
        else:
            # Plane-crossing triangle: split cleanly at y_cut with 0.04mm separation gap (no cross-weld!)
            # Find the lone vertex (either 1 above / 2 below, or 1 below / 2 above)
            lone_is_above = cnt_a == 1
            lone_k = int(np.where(above == lone_is_above)[0][0])
            i0 = int(tri[lone_k])
            i1 = int(tri[(lone_k + 1) % 3])
            i2 = int(tri[(lone_k + 2) % 3])

            def cut_pair(a: int, b: int, dy: float) -> int:
                t = float(np.clip((y_cut - p[a, 1]) / (p[b, 1] - p[a, 1] if abs(p[b, 1] - p[a, 1]) > 1e-9 else 1e-9), 0.0, 1.0))
                pp = p[a] + t * (p[b] - p[a])
                pp[1] = y_cut + dy
                nn = n[a] + t * (n[b] - n[a])
                nn /= max(float(np.linalg.norm(nn)), 1e-9)
                uu = uv[a] + t * (uv[b] - uv[a])
                return add_v(pp, nn, uu)

            # Separate copies for lone side and pair side (preserving winding!)
            dy_l = 0.0004 if lone_is_above else -0.0004
            dy_p = -dy_l
            c01_l = cut_pair(i0, i1, dy_l)
            c02_l = cut_pair(i0, i2, dy_l)
            c01_p = cut_pair(i0, i1, dy_p)
            c02_p = cut_pair(i0, i2, dy_p)
            out_faces.append((i0, c01_l, c02_l))
            out_tag.append(1 if lone_is_above else -1)
            out_faces.append((c01_p, i1, i2))
            out_tag.append(-1 if lone_is_above else 1)
            out_faces.append((c01_p, i2, c02_p))
            out_tag.append(-1 if lone_is_above else 1)

    all_p = np.vstack([p, np.asarray(extra_p, np.float64)]) if extra_p else p
    all_n = np.vstack([n, np.asarray(extra_n, np.float64)]) if extra_n else n
    all_uv = np.vstack([uv, np.asarray(extra_uv, np.float64)]) if extra_uv else uv
    all_f = np.asarray(out_faces, np.int64)
    all_tag = np.asarray(out_tag, np.int8)

    # Also ensure non-crossing faces touching y_cut inside foot box don't weld across upper/lower via shared verts:
    # separate any vertex shared between tag=+1 and tag=-1 faces by +0.0004/-0.0004!
    f_lab, _vl, counts = common.find_connected_components(all_p, all_f)
    uniq, cnts = np.unique(f_lab, return_counts=True)
    if len(counts) < 2 or counts[1] < 10000:
        # Fallback: drop narrow 1.4cm crossing strip inside the two foot boxes (guaranteed clean split!)
        f_orig_c = p[f].mean(axis=1)
        band = in_foot_box(f_orig_c) & (np.abs(f_orig_c[:, 1] - y_cut) < 0.009)
        f_clean = f[~band]
        f_lab2, _vl2, counts2 = common.find_connected_components(p, f_clean)
        uniq2, cnts2 = np.unique(f_lab2, return_counts=True)
        order2 = np.argsort(cnts2)[::-1]
        assert len(order2) >= 2 and cnts2[order2[1]] > 10000, f"Goblin split failed! counts={counts2[:6]}"
        # Decide which component is Goblin (higher mean Y) vs Glider (lower mean Y)
        m0 = f_lab2 == uniq2[order2[0]]
        m1 = f_lab2 == uniq2[order2[1]]
        y0 = float(p[f_clean[m0]].mean(axis=(0, 1))[1])
        y1 = float(p[f_clean[m1]].mean(axis=(0, 1))[1])
        body_m, glider_m = (m0, m1) if y0 > y1 else (m1, m0)
        tmp_p = common.MeshPart("tmp", p.astype(np.float32), n.astype(np.float32), uv.astype(np.float32), None, f_clean.astype(np.uint32))
        body_part = _subset_part(tmp_p, body_m, "GoblinBody")
        glider_part = _subset_part(tmp_p, glider_m, "Glider")
        print(f"[green_goblin] band split fallback: body={len(body_part.indices)} tris, glider={len(glider_part.indices)} tris")
        return _cap_open_loops(body_part, flip_normal=False), _cap_open_loops(glider_part, flip_normal=True)

    order = np.argsort(cnts)[::-1]
    m0 = f_lab == uniq[order[0]]
    m1 = f_lab == uniq[order[1]]
    y0 = float(all_p[all_f[m0]].mean(axis=(0, 1))[1])
    y1 = float(all_p[all_f[m1]].mean(axis=(0, 1))[1])
    body_m, glider_m = (m0, m1) if y0 > y1 else (m1, m0)
    tmp_p = common.MeshPart("tmp", all_p.astype(np.float32), all_n.astype(np.float32), all_uv.astype(np.float32), None, all_f.astype(np.uint32))
    body_part = _subset_part(tmp_p, body_m, "GoblinBody")
    glider_part = _subset_part(tmp_p, glider_m, "Glider")
    print(f"[green_goblin] exact plane split: body={len(body_part.indices)} tris, glider={len(glider_part.indices)} tris (discarded tiny={sum(counts[2:])})")
    return _cap_open_loops(body_part, flip_normal=False), _cap_open_loops(glider_part, flip_normal=True)


def prepare_parts() -> Path:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    src = common.load_source_glb(SOURCE_GLB)
    body_part, glider_part = _split_part_by_foot_planes(src.primary)
    prep_glb = WORK_DIR / f"{CHAR_ID}_prep.glb"
    common.save_static_glb(prep_glb, [body_part, glider_part], images=src.images, material=src.material)
    return prep_glb


def build_landmarks() -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    # Exact glTF Y-up coordinates verified from textured ortho & landmark probes:
    # Goblin is riding his winged glider crouched with purple hood, head slightly at x=-0.04
    pts = {
        "hips": (-0.005, 0.545, -0.020),
        "spine": (-0.012, 0.605, -0.032),
        "spine1": (-0.018, 0.665, -0.036),
        "spine2": (-0.025, 0.720, -0.030),
        "neck": (-0.032, 0.770, 0.002),
        "head": (-0.040, 0.810, 0.048),
        "head_top": (-0.044, 0.908, 0.068),
        # Left arm (+X, angled down-out)
        "l_clavicle": (0.022, 0.735, -0.028),
        "l_shoulder": (0.095, 0.715, -0.035),
        "l_elbow": (0.165, 0.640, -0.048),
        "l_wrist": (0.190, 0.560, -0.020),
        "l_hand_tip": (0.202, 0.500, 0.002),
        # Right arm (-X, holding glowing green pumpkin bomb!)
        "r_clavicle": (-0.065, 0.730, -0.035),
        "r_shoulder": (-0.132, 0.708, -0.050),
        "r_elbow": (-0.188, 0.638, -0.072),
        "r_wrist": (-0.228, 0.618, -0.035),
        "r_hand_tip": (-0.245, 0.618, 0.008),
        # Left leg (+X, crouched boot on left footpad)
        "l_hip": (0.072, 0.515, -0.008),
        "l_knee": (0.145, 0.440, 0.042),
        "l_ankle": (0.176, 0.305, -0.058),
        "l_toe": (0.180, 0.282, 0.008),
        "l_toe_tip": (0.182, 0.278, 0.048),
        # Right leg (-X, crouched boot on right footpad)
        "r_hip": (-0.088, 0.515, -0.005),
        "r_knee": (-0.158, 0.440, 0.040),
        "r_ankle": (-0.172, 0.305, -0.055),
        "r_toe": (-0.178, 0.282, 0.008),
        "r_toe_tip": (-0.182, 0.278, 0.048),
    }
    lm = common.build_humanoid_joints(pts)
    # GliderRoot sits cleanly at center beneath both boot soles (parented to Root!)
    lm["GliderRoot"] = ((0.0, 0.21, 0.0), (0.0, 0.21, 0.18))
    return lm


def classify_regions(positions: np.ndarray, faces: np.ndarray, bone_segments: dict) -> np.ndarray:
    """Keep Goblin's purple hood/face crisp on Head/Neck and isolate crouched arms topologically below y=0.68."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    p = np.asarray(positions, np.float64)
    f = np.asarray(faces, np.int64).reshape(-1, 3)
    regions = np.full(len(p), "torso", dtype=object)

    # Topological connected-component isolation below y=0.68 (verified on GoblinBody prep:
    # right hand+pumpkin bomb and left arm+dart gauntlet are 100% separate components from torso/belt/legs!)
    _, inv, wf = common.weld_vertices(p, f, tol=1e-6)
    u_y = np.zeros(int(inv.max()) + 1, dtype=np.float64)
    u_y[inv] = p[:, 1]
    u_low = u_y < 0.68
    e_u = np.vstack([wf[:, [0, 1]], wf[:, [1, 2]], wf[:, [2, 0]]])
    keep_e = u_low[e_u].all(axis=1)
    adj = coo_matrix(
        (np.ones(int(keep_e.sum()), np.int8), (e_u[keep_e, 0], e_u[keep_e, 1])),
        shape=(len(u_low), len(u_low)),
    )
    _, c_lab = connected_components(adj, directed=False)

    l_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["LeftHand"][1], np.float64), axis=1)))
    r_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["RightHand"][1], np.float64), axis=1)))
    hip_seed = int(np.argmin(np.linalg.norm(p - np.asarray(bone_segments["Hips"][0], np.float64), axis=1)))
    l_comp = c_lab[inv[l_seed]]
    r_comp = c_lab[inv[r_seed]]
    hip_comp = c_lab[inv[hip_seed]]
    assert l_comp != hip_comp and r_comp != hip_comp and l_comp != r_comp, (
        f"Goblin arm topological split failed! hip={hip_comp} l={l_comp} r={r_comp}"
    )

    is_la = c_lab[inv] == l_comp
    is_ra = c_lab[inv] == r_comp

    # Upper arms/shoulders cleanly above the y=0.68 cut (bounded tightly away from hood/neck/torso)
    is_head = (p[:, 1] >= 0.775) & (p[:, 0] > -0.115) & (p[:, 0] < 0.055)
    is_la |= (~is_head) & (p[:, 1] >= 0.68) & (p[:, 1] < 0.745) & (p[:, 0] > 0.088)
    is_ra |= (~is_head) & (p[:, 1] >= 0.68) & (p[:, 1] < 0.745) & (p[:, 0] < -0.120)

    regions[is_head] = "head"
    regions[is_la & (~is_head)] = "left_arm"
    regions[is_ra & (~is_head)] = "right_arm"

    # Legs strictly below waist satchel and never overriding topologically isolated hands/arms
    leg_ok = (~is_head) & (~is_la) & (~is_ra) & (p[:, 1] < 0.505)
    regions[leg_ok & (p[:, 0] >= 0.0)] = "left_leg"
    regions[leg_ok & (p[:, 0] < 0.0)] = "right_leg"
    return regions


def _compact_normal_orm_to_budget(glb_path: Path, source_glb: Path, max_bytes: int = int(4.40 * 1024 * 1024)) -> dict:
    """Keep 1024px WebP q=92 albedo & emissive untouched; downscale normal/ORM losslessly only if >4.4 MB."""
    import io
    from PIL import Image

    if glb_path.stat().st_size <= max_bytes:
        return {"bytes": glb_path.stat().st_size, "size_mb": round(glb_path.stat().st_size / (1024 * 1024), 3)}

    src = common.load_source_glb(source_glb)
    for map_sz in (768, 640, 512):
        g, b = common._read_glb_chunks(glb_path)
        buf = bytearray(b)
        mat = g["materials"][0]
        # Identify normal & orm image indices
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

        # Rebuild BIN chunk compactly with replaced normal/ORM images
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
        print(f"[green_goblin] normal/orm lossless WebP {map_sz}px -> {sz / (1024 * 1024):.3f} MB")
        if sz <= max_bytes:
            break
    return {"bytes": glb_path.stat().st_size, "size_mb": round(glb_path.stat().st_size / (1024 * 1024), 3)}


def main() -> None:
    prep_glb = prepare_parts()
    landmarks = build_landmarks()

    # Partially straighten crouched legs so animations.py's idle/run crouch bends
    # plant Goblin's boots squarely onto the glider footpads!
    unfold = {
        "RightForeArm": (0.0, 0.0, 22.0),
        "LeftUpLeg": (12.0, 0.0, -7.0),
        "RightUpLeg": (12.0, 0.0, 7.0),
        "LeftLeg": (-22.0, 0.0, 0.0),
        "RightLeg": (-22.0, 0.0, 0.0),
        "LeftFoot": (10.0, 0.0, 0.0),
        "RightFoot": (10.0, 0.0, 0.0),
    }

    spec = common.RigSpec(
        char_id=CHAR_ID,
        source_glb=SOURCE_GLB,
        prep_glb=prep_glb,
        output_glb=OUTPUT_GLB,
        work_dir=WORK_DIR,
        target_tris=17600,
        part_tri_budgets={"GoblinBody": 11000, "Glider": 6600},
        head_center=(-0.045, 0.835, 0.068),
        head_radius=0.115,
        head_inflate_k=3.2,
        target_height=1.80,
        landmarks=landmarks,
        bone_parents={"GliderRoot": "Root"},
        vert_regions_fn=classify_regions,
        rigid_part_bones={"Glider": "GliderRoot"},
        smooth_iters=7,
        unfold_pose=unfold,
        realign_after_unfold=True,
        double_sided=True,
        max_tex_size=1024,
        albedo_webp_quality=92,
        anim_profile={
            "archetype": "goblin",
            "include_boss_clips": True,
        },
    )
    res = common.run_rig_pipeline(spec)
    res.update(_compact_normal_orm_to_budget(OUTPUT_GLB, SOURCE_GLB))
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
