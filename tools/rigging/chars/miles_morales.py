#!/usr/bin/env python3
"""Rigging spec for Miles Morales (`miles_morales.glb`).

Preserves exact V2 PBR textures (1024px WebP q=92 albedo/emissive, lossless PNG
normal/ORM, alphaMode OPAQUE). Uses exact anatomical landmarks from the upright
1.132m source mesh, gentle A-pose & right-foot alignment via dual-quaternion
unfold, and `flip_style='miles'` corkscrew flip animation profile.
"""

from __future__ import annotations

import sys
from pathlib import Path

RIGGING_DIR = Path(__file__).resolve().parent.parent
if str(RIGGING_DIR) not in sys.path:
    sys.path.insert(0, str(RIGGING_DIR))

import common  # noqa: E402

CHAR_ID = "miles_morales"


def build_miles_landmarks() -> dict[str, tuple[tuple[float, float, float], tuple[float, float, float]]]:
    """Exact 23 canonical humanoid bone segments in Miles's 1.132m source GLB space."""
    pts = {
        "hips": (-0.006, 0.562, 0.015),
        "spine": (-0.008, 0.640, 0.014),
        "spine1": (-0.010, 0.740, 0.012),
        "spine2": (-0.008, 0.840, 0.004),
        "neck": (-0.006, 0.946, 0.008),
        "head": (-0.008, 0.996, 0.036),
        "head_top": (-0.010, 1.130, 0.042),
        "l_clavicle": (0.025, 0.916, 0.004),
        "l_shoulder": (0.104, 0.905, 0.006),
        "l_elbow": (0.156, 0.720, 0.034),
        "l_wrist": (0.152, 0.558, 0.078),
        "l_hand_tip": (0.143, 0.482, 0.090),
        "r_clavicle": (-0.035, 0.910, 0.002),
        "r_shoulder": (-0.104, 0.898, -0.024),
        "r_elbow": (-0.136, 0.715, -0.098),
        "r_wrist": (-0.160, 0.555, -0.072),
        "r_hand_tip": (-0.161, 0.482, -0.058),
        "l_hip": (0.044, 0.520, 0.028),
        "l_knee": (0.084, 0.300, 0.020),
        "l_ankle": (0.128, 0.058, 0.035),
        "l_toe": (0.130, 0.016, 0.112),
        "l_toe_tip": (0.126, 0.012, 0.166),
        "r_hip": (-0.056, 0.520, 0.000),
        "r_knee": (-0.058, 0.300, -0.060),
        "r_ankle": (-0.063, 0.058, -0.100),
        "r_toe": (-0.125, 0.016, -0.068),
        "r_toe_tip": (-0.178, 0.012, -0.036),
    }
    return common.build_humanoid_joints(pts)


def build_spec() -> common.RigSpec:
    return common.RigSpec(
        char_id=CHAR_ID,
        source_glb=common.SOURCE_MODELS_DIR / f"{CHAR_ID}.glb",
        output_glb=common.PUBLIC_MODELS_DIR / f"{CHAR_ID}.glb",
        work_dir=common.WORK_DIR / CHAR_ID,
        target_tris=17800,
        head_center=(0.0, 1.06, 0.04),
        head_radius=0.115,
        head_inflate_k=3.0,
        target_height=1.80,
        landmarks=build_miles_landmarks(),
        smooth_iters=8,
        # Gently square arms & bring turned-out right foot (-58°) closer to forward stance
        unfold_pose={
            "LeftUpperArm": (6.0, 0.0, 6.0),
            "RightUpperArm": (-12.0, 0.0, -6.0),
            "LeftForeArm": (8.0, 0.0, 0.0),
            "RightForeArm": (-4.0, 0.0, 0.0),
            "LeftUpLeg": (2.0, 0.0, -4.0),
            "RightUpLeg": (-13.0, 40.0, -2.0),
            "RightLeg": (8.0, 0.0, 0.0),
        },
        realign_after_unfold=True,
        anim_profile={
            "archetype": "default",
            "flip_style": "miles",
        },
        double_sided=False,
        max_tex_size=1024,
        albedo_webp_quality=92,
    )


def main() -> None:
    res = common.run_rig_pipeline(build_spec())
    print(f"[{CHAR_ID}] done -> {res}")


if __name__ == "__main__":
    main()
