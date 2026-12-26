"""Procedural 30 FPS athletic keyframe animation synthesizer for SpiderDash rigs.

Runs inside Blender 4.0 Python (stdlib + mathutils + bpy only; no numpy required).

Coordinate convention:
All poses are authored in canonical glTF Y-up character space:
  +X = character LEFT
  +Y = UP
  +Z = FORWARD (facing direction)
Rotations follow the right-hand rule:
  rx > 0 pitches UP (+Y) toward FORWARD (+Z) (forward lean, head nod, knee bend)
  ry > 0 yaws FORWARD (+Z) toward LEFT (+X) (turn left)
  rz > 0 banks UP (+Y) toward RIGHT (-X) (tilt/bank right, left arm abduction out)

Every pose delta is transformed cleanly into Blender Z-up armature space and
conjugated by each bone's rest matrix so animations stay exact regardless of
Blender bone roll.

Public API (called inside Blender after armature & weights are finalized):
    build_all_animations(armature_obj, profile=None) -> list[str]
"""

from __future__ import annotations

import math
from typing import Any, Callable

try:
    import bpy
    from mathutils import Matrix, Quaternion, Vector
except ImportError:  # pragma: no cover - allows importing metadata from venv python
    bpy = None  # type: ignore[assignment]
    Matrix = Any  # type: ignore[assignment,misc]
    Quaternion = Any  # type: ignore[assignment,misc]
    Vector = Any  # type: ignore[assignment,misc]

FPS = 30

PLAYABLE_CLIPS: tuple[str, ...] = (
    "idle",
    "run",
    "dodge_left",
    "dodge_right",
    "air_dodge_left",
    "air_dodge_right",
    "jump",
    "flip",
    "fast_fall",
    "slide",
    "web_swing",
    "wall_crawl",
    "free_fall",
    "attack",
    "counter",
    "flurry",
    "stumble",
    "ko",
    "tag_in",
)

VILLAIN_BOSS_CLIPS: tuple[str, ...] = (
    "boss_hover",
    "boss_attack",
    "boss_stagger",
)

# Clip metadata: (duration_sec, is_loop)
CLIP_SPECS: dict[str, tuple[float, bool]] = {
    "idle": (2.00, True),
    "run": (0.56, True),
    "dodge_left": (0.32, False),
    "dodge_right": (0.32, False),
    "air_dodge_left": (0.36, False),
    "air_dodge_right": (0.36, False),
    "jump": (0.72, False),
    "flip": (0.60, False),
    "fast_fall": (0.35, False),
    "slide": (0.50, False),
    "web_swing": (0.90, True),
    "wall_crawl": (0.48, True),
    "free_fall": (0.80, True),
    "attack": (0.35, False),
    "counter": (0.45, False),
    "flurry": (0.40, True),
    "stumble": (0.45, False),
    "ko": (0.75, False),
    "tag_in": (0.50, False),
    "boss_hover": (1.60, True),
    "boss_attack": (0.60, False),
    "boss_stagger": (0.55, False),
}

WALDO_CORNERS = ("UL", "UR", "LL", "LR")
TENTACLE_CORNERS = ("UL", "UR", "LL", "LR")


# ---------------------------------------------------------------------------
# Easing & math helpers (glTF Y-up character frame)
# ---------------------------------------------------------------------------

def _clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if x < lo else (hi if x > hi else x)


def _ease_in_out_cubic(t: float) -> float:
    t = _clamp(t)
    return 4.0 * t * t * t if t < 0.5 else 1.0 - ((-2.0 * t + 2.0) ** 3) / 2.0


def _ease_out_cubic(t: float) -> float:
    t = _clamp(t)
    return 1.0 - (1.0 - t) ** 3


def _ease_in_cubic(t: float) -> float:
    t = _clamp(t)
    return t * t * t


def _ease_cos(t: float) -> float:
    t = _clamp(t)
    return 0.5 - 0.5 * math.cos(math.pi * t)


def _bump(t: float, center: float, width: float) -> float:
    d = abs(t - center) / max(width, 1e-6)
    if d >= 1.0:
        return 0.0
    return 0.5 + 0.5 * math.cos(math.pi * d)


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _keyframes(u: float, keys: list[tuple[float, float]], ease: Callable[[float], float] = _ease_cos) -> float:
    """Evaluate 1D scalar curve from sorted (time_norm, value) pairs."""
    if u <= keys[0][0]:
        return keys[0][1]
    if u >= keys[-1][0]:
        return keys[-1][1]
    for i in range(len(keys) - 1):
        t0, v0 = keys[i]
        t1, v1 = keys[i + 1]
        if t0 <= u <= t1:
            span = max(t1 - t0, 1e-6)
            return _lerp(v0, v1, ease((u - t0) / span))
    return keys[-1][1]


def _rot_x(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 3, "X")


def _rot_y(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 3, "Y")


def _rot_z(deg: float) -> Matrix:
    return Matrix.Rotation(math.radians(deg), 3, "Z")


def _euler_yxz(rx: float = 0.0, ry: float = 0.0, rz: float = 0.0) -> Matrix:
    """Right-handed rotation matrix in glTF character frame: Ry(yaw) * Rx(pitch) * Rz(roll)."""
    return _rot_y(ry) @ _rot_x(rx) @ _rot_z(rz)


def _arm_rot(
    side: int,
    pitch: float = 0.0,
    out: float = 14.0,
    twist: float = 0.0,
    rest_out: float = 45.0,
) -> Matrix:
    """Absolute arm direction relative to hanging straight down (-Y).

    Args:
        side: +1 for LeftUpperArm (+X), -1 for RightUpperArm (-X).
        pitch: Forward swing degrees (+ = forward/up, - = backward).
        out: Abduction degrees from straight down (0 = at side, 90 = T-pose, 170 = overhead).
        twist: Axial twist degrees around the arm shaft.
        rest_out: Character's rest A-pose arm abduction angle in degrees.
    """
    bring_down = _rot_z(-side * rest_out)
    target = _rot_x(-pitch) @ _rot_z(side * out) @ _rot_y(side * twist)
    return target @ bring_down


def _forearm_rot(bend: float = 0.0, twist: float = 0.0, side: int = 1, rest_out: float = 45.0) -> Matrix:
    """Elbow hinge bending forearm forward (towards +Z in arm's neutral hanging plane)."""
    bring_down = _rot_z(-side * rest_out)
    bring_up = _rot_z(side * rest_out)
    return bring_up @ _rot_x(-bend) @ _rot_y(side * twist) @ bring_down


def _leg_rot(pitch: float = 0.0, out: float = 0.0, yaw: float = 0.0, side: int = 1) -> Matrix:
    """Thigh rotation: pitch > 0 swings leg FORWARD (+Z), out > 0 spreads leg outward."""
    return _rot_y(side * yaw) @ _rot_x(-pitch) @ _rot_z(side * out)


def _knee_rot(bend: float = 0.0) -> Matrix:
    """Knee hinge: bend > 0 folds shin backward (-Z)."""
    return _rot_x(bend)


def _foot_rot(pitch: float = 0.0, yaw: float = 0.0, roll: float = 0.0) -> Matrix:
    """Ankle rotation: pitch > 0 lifts toes UP (+Y), pitch < 0 points toes down."""
    return _rot_y(yaw) @ _rot_x(-pitch) @ _rot_z(roll)


# glTF (X=Left, Y=Up, Z=Forward) -> Blender Z-up (X=Left, Y=-Forward, Z=Up)
_C_GLTF_TO_BL = Matrix(((1.0, 0.0, 0.0), (0.0, 0.0, -1.0), (0.0, 1.0, 0.0)))
_C_GLTF_TO_BL_T = _C_GLTF_TO_BL.transposed()


class PoseBuilder:
    """Collects per-bone glTF-frame rotations, translations, and scales for one keyframe."""

    def __init__(self, rest_arm_out_l: float = 45.0, rest_arm_out_r: float = 45.0) -> None:
        self.rot: dict[str, Matrix] = {}
        self.pos: dict[str, Vector] = {}
        self.scl: dict[str, Vector] = {}
        self.rest_arm_out_l = rest_arm_out_l
        self.rest_arm_out_r = rest_arm_out_r

    def set_euler(self, bone: str, rx: float = 0.0, ry: float = 0.0, rz: float = 0.0) -> None:
        self.rot[bone] = _euler_yxz(rx, ry, rz)

    def set_mat(self, bone: str, mat: Matrix) -> None:
        self.rot[bone] = mat

    def set_pos(self, bone: str, dx: float = 0.0, dy: float = 0.0, dz: float = 0.0) -> None:
        self.pos[bone] = Vector((dx, dy, dz))

    def set_scale(self, bone: str, sx: float, sy: float | None = None, sz: float | None = None) -> None:
        if sy is None:
            sy = sx
        if sz is None:
            sz = sx
        self.scl[bone] = Vector((sx, sy, sz))

    def arm_l(self, pitch: float = 0.0, out: float = 14.0, twist: float = 0.0, elbow: float = 18.0, wrist_pitch: float = 0.0, wrist_roll: float = 0.0) -> None:
        self.rot["LeftUpperArm"] = _arm_rot(1, pitch, out, twist, self.rest_arm_out_l)
        self.rot["LeftForeArm"] = _forearm_rot(elbow, 0.0, 1, self.rest_arm_out_l)
        if wrist_pitch or wrist_roll:
            bring_down = _rot_z(-self.rest_arm_out_l)
            bring_up = _rot_z(self.rest_arm_out_l)
            self.rot["LeftHand"] = bring_up @ _euler_yxz(wrist_pitch, 0.0, wrist_roll) @ bring_down

    def arm_r(self, pitch: float = 0.0, out: float = 14.0, twist: float = 0.0, elbow: float = 18.0, wrist_pitch: float = 0.0, wrist_roll: float = 0.0) -> None:
        self.rot["RightUpperArm"] = _arm_rot(-1, pitch, out, twist, self.rest_arm_out_r)
        self.rot["RightForeArm"] = _forearm_rot(elbow, 0.0, -1, self.rest_arm_out_r)
        if wrist_pitch or wrist_roll:
            bring_down = _rot_z(self.rest_arm_out_r)
            bring_up = _rot_z(-self.rest_arm_out_r)
            self.rot["RightHand"] = bring_up @ _euler_yxz(wrist_pitch, 0.0, wrist_roll) @ bring_down

    def leg_l(self, pitch: float = 0.0, knee: float = 4.0, out: float = 0.0, yaw: float = 0.0, foot_pitch: float = 0.0, toe_pitch: float = 0.0) -> None:
        self.rot["LeftUpLeg"] = _leg_rot(pitch, out, yaw, 1)
        self.rot["LeftLeg"] = _knee_rot(knee)
        self.rot["LeftFoot"] = _foot_rot(foot_pitch)
        if toe_pitch:
            self.rot["LeftToeBase"] = _foot_rot(toe_pitch)

    def leg_r(self, pitch: float = 0.0, knee: float = 4.0, out: float = 0.0, yaw: float = 0.0, foot_pitch: float = 0.0, toe_pitch: float = 0.0) -> None:
        self.rot["RightUpLeg"] = _leg_rot(pitch, out, yaw, -1)
        self.rot["RightLeg"] = _knee_rot(knee)
        self.rot["RightFoot"] = _foot_rot(foot_pitch)
        if toe_pitch:
            self.rot["RightToeBase"] = _foot_rot(toe_pitch)

    def spine_chain(self, pitch: float = 0.0, yaw: float = 0.0, roll: float = 0.0, head_stab: float = 0.65) -> None:
        """Distribute torso lean/twist/roll across Spine, Spine1, Spine2 and stabilize Head."""
        self.set_euler("Spine", pitch * 0.36, yaw * 0.30, roll * 0.35)
        self.set_euler("Spine1", pitch * 0.34, yaw * 0.35, roll * 0.35)
        self.set_euler("Spine2", pitch * 0.30, yaw * 0.35, roll * 0.30)
        self.set_euler("Neck", -pitch * head_stab * 0.4, -yaw * head_stab * 0.35, -roll * head_stab * 0.3)
        self.set_euler("Head", -pitch * head_stab * 0.6, -yaw * head_stab * 0.65, -roll * head_stab * 0.5)


# ---------------------------------------------------------------------------
# Core clip evaluators (return PoseBuilder state for normalized phase u in [0, 1])
# ---------------------------------------------------------------------------

def _slide_env(u: float) -> float:
    """Fast drop-in (0..0.15), low hold (0.15..0.82), snappy stand-up (0.82..1.0)."""
    if u <= 0.15:
        return _ease_out_cubic(u / 0.15)
    if u <= 0.82:
        return 1.0
    return 1.0 - _ease_in_out_cubic((u - 0.82) / 0.18)


def _goblin_glider_pose(
    clip: str,
    u: float,
    prof: dict[str, Any],
) -> tuple[tuple[float, float, float], float, float, float]:
    """Single source of truth for Green Goblin's GliderRoot (pos, rx, ry, rz) in glTF frame."""
    two_pi_u = 2.0 * math.pi * u
    s = math.sin(two_pi_u)
    c = math.cos(two_pi_u)
    s2 = math.sin(4.0 * math.pi * u)
    c2 = math.cos(4.0 * math.pi * u)
    env = math.sin(math.pi * u) ** 0.8

    if clip == "idle":
        return ((0.020 * s, 0.44 + 0.035 * c, 0.0), 1.5 * c, 6.0 * s, -2.5 * s)
    if clip == "run":
        return ((0.07 * s, 0.52 + 0.045 * s, 0.02), 8.0 + 2.0 * c, -6.0 + 8.0 * s, 11.0 * s)
    if clip in ("dodge_left", "dodge_right"):
        d = 1.0 if clip == "dodge_left" else -1.0
        d_env = math.sin(math.pi * u) ** 0.80
        return ((d * 0.14 * d_env, 0.54 + 0.04 * d_env, 0.0), 5.0 * d_env, d * 12.0 * d_env, -d * 24.0 * d_env)
    if clip in ("air_dodge_left", "air_dodge_right"):
        d = 1.0 if clip == "air_dodge_left" else -1.0
        tuck = math.sin(math.pi * u) ** 0.75
        return (
            (d * 0.08 * tuck, 0.54 + 0.14 * tuck, 0.02 * tuck),
            8.0 * tuck,
            d * 10.0 * math.sin(math.pi * u),
            -d * 360.0 * _ease_in_out_cubic(u),
        )
    if clip == "web_swing":
        return ((0.06 * s, 0.62 + 0.06 * c, 0.04), 14.0 + 4.0 * c, -8.0, 16.0 * s)
    if clip == "wall_crawl":
        return ((0.03 * s, 0.52 + 0.04 * s2, 0.04), -18.0, 8.0 * s, 6.0 * s)
    if clip == "free_fall":
        fl2 = math.sin(4.0 * math.pi * u + 0.5)
        return ((0.04 * s, 0.48 + 0.04 * fl2, 0.04), 32.0 + 6.0 * s, 8.0 * s, 12.0 * fl2)
    if clip == "fast_fall":
        dive = _ease_out_cubic(min(u * 2.2, 1.0))
        return ((0.0, 0.48 - 0.10 * dive, 0.04 * dive), 42.0 * dive, 0.0, 4.0 * s2 * dive)
    if clip == "jump":
        parab = 4.0 * u * (1.0 - u)
        jump_y = 0.52 + 0.34 * parab
        crouch = math.sin(math.pi * u) ** 1.15
        # Nose pitches UP (rx < 0) during booster climb, levels smoothly over apex & descent
        nose_rx = 4.0 - 16.0 * s * math.sin(math.pi * u)
        return ((0.0, jump_y, 0.01 * crouch), nose_rx, -6.0 * crouch, 4.0 * crouch)
    if clip == "flip":
        tuck = math.sin(math.pi * u) ** 0.65
        return ((0.0, 0.52 + 0.24 * tuck, 0.0), 360.0 * _ease_in_out_cubic(u), 0.0, 0.0)
    if clip == "slide":
        s_env = _slide_env(u)
        return ((-0.02 * s_env, 0.16 + 0.36 * (1.0 - s_env), 0.01 * s_env), 6.0 * s_env, -8.0 * s_env, -6.0 * s_env)
    if clip == "boss_hover":
        return ((0.04 * s, 0.52 + 0.08 * s, 0.02 * c), 6.0 + 4.0 * c, 8.0 * s, -5.0 * s)
    if clip == "attack":
        wind = _keyframes(u, [(0.0, 0.0), (0.26, -1.0), (0.54, 1.0), (0.82, 0.45), (1.0, 0.0)], _ease_cos)
        fwd = _keyframes(u, [(0.0, 0.0), (0.24, -0.05), (0.54, 0.14), (1.0, 0.0)], _ease_out_cubic)
        return ((0.0, 0.50 - 0.03 * max(0.0, wind), fwd), 6.0, -20.0 * wind, 8.0 * wind)
    if clip == "counter":
        phase = _keyframes(u, [(0.0, 0.0), (0.34, -1.0), (0.64, 1.0), (1.0, 0.0)], _ease_in_out_cubic)
        return ((0.0, 0.52 + 0.04 * max(0.0, -phase) - 0.02 * max(0.0, phase), 0.08 * phase), 8.0 * phase, -12.0 * phase, 5.0 * phase)
    if clip == "flurry":
        return ((0.03 * s, 0.52 + 0.03 * c2, 0.04), 8.0 + 2.0 * c, -8.0 * s, 8.0 * s)
    if clip == "boss_attack":
        charge = _keyframes(u, [(0.0, 0.0), (0.38, -1.0), (0.64, 1.0), (1.0, 0.0)], _ease_in_out_cubic)
        return ((0.0, 0.52 + 0.12 * max(0.0, -charge) - 0.05 * max(0.0, charge), 0.14 * charge), 10.0 * charge, -18.0 * charge, 4.0 * charge)
    if clip in ("boss_stagger", "stumble"):
        return ((-0.06 * env, 0.48 - 0.04 * env, 0.0), -14.0 * env, 16.0 * s * env, 18.0 * env)
    if clip == "ko":
        t = _ease_out_cubic(u)
        arc = math.sin(math.pi * min(u * 1.35, 1.0))
        return ((0.0, 0.48 * (1.0 - t) + 0.08 * t + 0.10 * arc, -0.22 * t), -28.0 * t, 14.0 * t, 20.0 * t)
    if clip == "tag_in":
        drop = _keyframes(u, [(0.0, 0.90), (0.42, 0.42), (0.70, 0.48), (1.0, 0.44)], _ease_out_cubic)
        crouch = _keyframes(u, [(0.0, 0.25), (0.42, 1.0), (0.68, 0.65), (1.0, 0.0)], _ease_cos)
        return ((0.0, drop, 0.04 * crouch), 8.0 * crouch, -6.0 * crouch, 4.0 * crouch)
    return ((0.0, 0.48 + 0.03 * s, 0.0), 4.0 * c, 0.0, 6.0 * s)


def _apply_goblin_hips_lock(
    p: PoseBuilder,
    prof: dict[str, Any],
    g_pos: tuple[float, float, float],
    g_rx: float,
    g_ry: float,
    g_rz: float,
    crouch_dy: float = 0.0,
    torso_rx: float = 0.0,
    torso_ry: float = 0.0,
    torso_rz: float = 0.0,
) -> None:
    """Position and orient Hips rigidly with respect to GliderRoot so boots never detach."""
    off = Vector(prof.get("_glider_offset", (-0.010, 0.661, -0.039)))
    r_g = _euler_yxz(g_rx, g_ry, g_rz)
    local_crouch = r_g @ Vector((0.0, crouch_dy, 0.0))
    d_hips = Vector(g_pos) + (r_g @ off - off) + local_crouch
    p.set_pos("Hips", dx=float(d_hips.x), dy=float(d_hips.y), dz=float(d_hips.z))
    p.set_mat("Hips", r_g @ _euler_yxz(torso_rx, torso_ry, torso_rz))


def _eval_clip(clip: str, u: float, p: PoseBuilder, prof: dict[str, Any]) -> None:
    arch = prof.get("archetype", "default")
    flip_style = prof.get("flip_style", "default")
    is_goblin = arch == "goblin"
    is_2099 = arch == "spidey_2099"
    is_spot = arch == "the_spot"
    is_doc = arch == "doc_ock"

    two_pi_u = 2.0 * math.pi * u
    s = math.sin(two_pi_u)
    c = math.cos(two_pi_u)
    s2 = math.sin(4.0 * math.pi * u)
    c2 = math.cos(4.0 * math.pi * u)

    if clip == "idle":
        breath = 0.5 - 0.5 * c
        sway = math.sin(two_pi_u)
        glance = math.sin(two_pi_u - 0.6)
        p.set_pos("Hips", dx=0.012 * sway, dy=-0.010 * breath, dz=0.005 * breath)
        p.set_euler("Hips", rx=1.5 * breath, ry=2.5 * sway, rz=-1.4 * sway)
        p.spine_chain(pitch=2.5 + 1.8 * breath, yaw=-2.0 * sway, roll=1.2 * sway, head_stab=0.7)
        p.set_euler("Head", rx=-1.8 * breath, ry=5.0 * glance, rz=1.5 * sway)
        p.set_euler("LeftShoulder", rz=2.0 * breath)
        p.set_euler("RightShoulder", rz=-2.0 * breath)
        if prof.get("prop_web_bangle_visible_in_idle_only"):
            # Pavitr frames his web line & gold spool bangle naturally across his torso in idle
            p.arm_r(pitch=34.0 + 2.5 * breath, out=46.0, twist=-6.0, elbow=52.0 + 3.0 * breath)
            p.arm_l(pitch=22.0 + 2.0 * breath, out=38.0, twist=-4.0, elbow=40.0 + 2.5 * breath)
        elif is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(
                p,
                prof,
                g_pos,
                g_rx,
                g_ry,
                g_rz,
                crouch_dy=-0.075 - 0.015 * breath,
                torso_rx=6.0,
                torso_ry=8.0 * sway,
                torso_rz=-2.0 * sway,
            )
            p.spine_chain(pitch=14.0 + 2.0 * breath, yaw=-6.0 * sway, roll=2.0 * sway)
            p.arm_l(pitch=18.0 + 4.0 * breath, out=28.0, elbow=44.0)
            p.arm_r(pitch=32.0 + 5.0 * breath, out=30.0, elbow=56.0)
            p.leg_l(pitch=24.0, knee=42.0, out=16.0, foot_pitch=-16.0)
            p.leg_r(pitch=20.0, knee=38.0, out=16.0, foot_pitch=-14.0)
            return
        elif is_spot:
            p.arm_r(pitch=62.0 + 4.0 * breath, out=26.0, elbow=78.0)
            p.arm_l(pitch=10.0, out=18.0, elbow=24.0 + 4.0 * breath)
        elif is_2099:
            p.set_pos("Hips", dy=-0.045 - 0.012 * breath)
            p.spine_chain(pitch=8.0 + 2.0 * breath, yaw=-2.0 * sway, roll=1.5 * sway)
            p.arm_l(pitch=22.0 + 3.0 * breath, out=22.0, elbow=48.0)
            p.arm_r(pitch=22.0 + 3.0 * breath, out=22.0, elbow=50.0)
            p.leg_l(pitch=10.0, knee=18.0, out=8.0, foot_pitch=-8.0)
            p.leg_r(pitch=8.0, knee=16.0, out=8.0, foot_pitch=-8.0)
            return
        else:
            p.arm_l(pitch=12.0 + 2.0 * breath, out=16.0 + 1.5 * breath, elbow=28.0 + 4.0 * breath)
            p.arm_r(pitch=14.0 + 2.5 * breath, out=16.0 + 1.5 * breath, elbow=32.0 + 4.0 * breath)
        p.leg_l(pitch=3.0 + 1.5 * breath, knee=6.0 + 3.0 * breath, out=4.5, foot_pitch=-3.0)
        p.leg_r(pitch=3.0 + 1.5 * breath, knee=6.0 + 3.0 * breath, out=4.5, foot_pitch=-3.0)

    elif clip == "run":
        if is_goblin:
            # Hovering glider jet-surf cruise: steady athletic bend & smooth carving bank (zero knee-pumping!)
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(
                p,
                prof,
                g_pos,
                g_rx,
                g_ry,
                g_rz,
                crouch_dy=-0.085,
                torso_rx=8.0,
                torso_ry=-6.0 + 4.0 * s,
                torso_rz=-2.5 * s,
            )
            p.spine_chain(pitch=20.0 + 1.5 * c, yaw=10.0 - 4.0 * s, roll=-5.0 * s, head_stab=0.86)
            p.arm_l(pitch=-20.0 + 8.0 * s, out=38.0, elbow=42.0 + 4.0 * c)
            p.arm_r(pitch=42.0 - 6.0 * s, out=30.0, twist=-8.0, elbow=58.0 + 4.0 * (-c))
            p.leg_l(pitch=26.0 + 1.5 * s, knee=46.0 + 2.0 * s, out=17.0, foot_pitch=-18.0)
            p.leg_r(pitch=22.0 - 1.5 * s, knee=42.0 - 2.0 * s, out=16.0, foot_pitch=-18.0)
            return

        # True athletic forward-leaning sprint (aggressive predator sprint for 2099, portal stride for Spot)
        lean = 26.0 if is_2099 else (18.0 if is_doc else (23.0 if is_spot else 22.0))
        # Double-frequency foot-contact vertical bob (lowest at passing/contact, highest at push-off flight)
        bob = 0.052 * (-c2)
        hips_rx = 6.0 + 2.0 * c2
        p.set_pos("Hips", dx=0.016 * s, dy=bob - 0.052, dz=0.012 * c2)
        # Opposite hip/shoulder counter-rotation: Hips ry ±10°, world Spine2 ry ∓12° (delta yaw = ±22°)
        p.set_euler("Hips", rx=hips_rx, ry=-10.0 * s, rz=5.0 * s)
        spine_pitch = lean - hips_rx + 2.5 * c2
        p.spine_chain(pitch=spine_pitch, yaw=22.0 * s, roll=-5.0 * s, head_stab=0.88)
        # Stabilize head looking straight forward down the track
        p.set_euler("Neck", rx=-lean * 0.35, ry=-5.0 * s, rz=0.0)
        p.set_euler("Head", rx=-lean * 0.62, ry=-7.0 * s, rz=0.0)
        p.set_euler("LeftShoulder", ry=-8.0 * s, rz=3.0)
        p.set_euler("RightShoulder", ry=-8.0 * s, rz=-3.0)

        # Snappy knee drive: world UpLeg +62° / -46° (relative to Hips rx≈+6° -> local +56° / -52°)
        l_phase = s
        r_phase = -s
        l_thigh = 2.0 + 54.0 * l_phase
        r_thigh = 2.0 + 54.0 * r_phase
        # High heel kickback on recovery + crisp knee drive cushion on forward swing
        l_knee = 12.0 + 86.0 * max(0.0, math.sin(two_pi_u - 1.10)) ** 1.15 + 16.0 * max(0.0, l_phase)
        r_knee = 12.0 + 86.0 * max(0.0, math.sin(two_pi_u + math.pi - 1.10)) ** 1.15 + 16.0 * max(0.0, r_phase)
        l_knee = min(l_knee, 98.0)
        r_knee = min(r_knee, 98.0)
        l_foot = -20.0 * max(0.0, -l_phase) + 14.0 * max(0.0, math.cos(two_pi_u))
        r_foot = -20.0 * max(0.0, -r_phase) + 14.0 * max(0.0, -math.cos(two_pi_u))

        p.leg_l(pitch=l_thigh, knee=l_knee, out=3.5, foot_pitch=l_foot, toe_pitch=22.0 * max(0.0, -l_phase))
        p.leg_r(pitch=r_thigh, knee=r_knee, out=3.5, foot_pitch=r_foot, toe_pitch=22.0 * max(0.0, -r_phase))

        # Active elbow pump close to the ribs (opposite legs!), sharp athletic 90°-112° forward bend
        l_arm = 8.0 + 56.0 * (-s)
        r_arm = 8.0 + 56.0 * s
        l_elb = 90.0 + 22.0 * max(0.0, -s)
        r_elb = 90.0 + 22.0 * max(0.0, s)
        arm_out = 15.0 if is_2099 else (12.0 if is_spot else 10.0)
        p.arm_l(pitch=l_arm, out=arm_out, twist=-6.0 * max(0.0, -s), elbow=l_elb)
        p.arm_r(pitch=r_arm, out=arm_out, twist=-6.0 * max(0.0, s), elbow=r_elb)

    elif clip in ("dodge_left", "dodge_right"):
        # side = +1 dodge left (+X), -1 dodge right (-X); crisp crossover lane-step with ±18° bank
        d = 1.0 if clip == "dodge_left" else -1.0
        env = math.sin(math.pi * u) ** 0.80
        bank = -d * 18.0 * env  # +rz banks right (-X), -rz banks left (+X)
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.10 * env - 0.08, torso_rx=8.0 * env, torso_ry=-6.0 * d * env)
            p.spine_chain(pitch=18.0 * env + 10.0, yaw=-d * 10.0 * env, roll=bank * 0.25, head_stab=0.82)
            p.leg_l(pitch=28.0 * env + 16.0, knee=52.0 * env + 26.0, out=18.0, foot_pitch=-16.0)
            p.leg_r(pitch=24.0 * env + 14.0, knee=48.0 * env + 24.0, out=18.0, foot_pitch=-16.0)
            p.arm_l(pitch=34.0 * env + 10.0, out=38.0, elbow=48.0)
            p.arm_r(pitch=-22.0 * env + 22.0, out=36.0, elbow=46.0)
            return

        p.set_pos("Hips", dx=d * 0.14 * env, dy=-0.09 * env, dz=0.04 * env)
        p.set_euler("Hips", rx=8.0 * env, ry=d * 18.0 * env, rz=bank * 0.60)
        p.spine_chain(pitch=16.0 * env, yaw=-d * 18.0 * env, roll=bank * 0.40, head_stab=0.82)
        # Crossover athletic lane-step
        if d > 0:
            p.leg_l(pitch=30.0 * env, knee=46.0 * env, out=20.0 * env, foot_pitch=-12.0 * env)
            p.leg_r(pitch=-20.0 * env, knee=34.0 * env, out=-12.0 * env, foot_pitch=-22.0 * env)
            p.arm_l(pitch=42.0 * env, out=38.0 * env + 12.0, elbow=62.0)
            p.arm_r(pitch=-28.0 * env, out=32.0 * env + 12.0, elbow=44.0)
        else:
            p.leg_r(pitch=30.0 * env, knee=46.0 * env, out=20.0 * env, foot_pitch=-12.0 * env)
            p.leg_l(pitch=-20.0 * env, knee=34.0 * env, out=-12.0 * env, foot_pitch=-22.0 * env)
            p.arm_r(pitch=42.0 * env, out=38.0 * env + 12.0, elbow=62.0)
            p.arm_l(pitch=-28.0 * env, out=32.0 * env + 12.0, elbow=44.0)

    elif clip in ("air_dodge_left", "air_dodge_right"):
        # Clean mid-air 360° barrel twist/roll returning strictly to 0° facing forward
        d = 1.0 if clip == "air_dodge_left" else -1.0
        tuck = math.sin(math.pi * u) ** 0.75
        roll_angle = -d * 360.0 * _ease_in_out_cubic(u)
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.09, torso_rx=8.0 * tuck, torso_ry=0.0)
            p.spine_chain(pitch=20.0 * tuck, yaw=-d * 8.0 * tuck, roll=0.0, head_stab=0.25)
            p.leg_l(pitch=28.0, knee=50.0, out=18.0, foot_pitch=-18.0)
            p.leg_r(pitch=24.0, knee=46.0, out=18.0, foot_pitch=-18.0)
            p.arm_l(pitch=26.0 * tuck + 10.0, out=38.0, elbow=44.0)
            p.arm_r(pitch=38.0 * tuck + 14.0, out=34.0, elbow=48.0)
            return
        p.set_pos("Hips", dx=d * 0.08 * tuck, dy=0.14 * tuck, dz=0.03 * tuck)
        # ry uses sin(pi*u) so it cleanly returns to 0.0° at u=0 and u=1; rz completes full 360° ≡ 0°
        p.set_euler("Hips", rx=12.0 * tuck, ry=d * 24.0 * math.sin(math.pi * u), rz=roll_angle)
        p.spine_chain(pitch=24.0 * tuck, yaw=-d * 14.0 * math.sin(math.pi * u), roll=0.0, head_stab=0.25)
        p.leg_l(pitch=66.0 * tuck, knee=104.0 * tuck, out=10.0, foot_pitch=-30.0 * tuck)
        p.leg_r(pitch=50.0 * tuck, knee=94.0 * tuck, out=10.0, foot_pitch=-30.0 * tuck)
        p.arm_l(pitch=60.0 * tuck, out=24.0, elbow=92.0 * tuck + 20.0)
        p.arm_r(pitch=60.0 * tuck, out=24.0, elbow=92.0 * tuck + 20.0)

    elif clip == "jump":
        if is_goblin:
            # Glider ollie / high-boost hop: boots stay planted squarely on the glider footpads!
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            crouch = math.sin(math.pi * u) ** 1.15
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08 - 0.04 * crouch, torso_rx=8.0 + 4.0 * crouch)
            p.spine_chain(pitch=16.0 + 10.0 * crouch, yaw=8.0 * crouch, head_stab=0.78)
            p.leg_l(pitch=26.0 + 8.0 * crouch, knee=46.0 + 12.0 * crouch, out=17.0, foot_pitch=-16.0)
            p.leg_r(pitch=22.0 + 8.0 * crouch, knee=42.0 + 12.0 * crouch, out=17.0, foot_pitch=-16.0)
            p.arm_l(pitch=-18.0 * crouch + 12.0, out=44.0 + 10.0 * crouch, elbow=38.0)
            p.arm_r(pitch=42.0 + 24.0 * crouch, out=34.0, elbow=52.0 - 12.0 * crouch)
            return
        # Perfectly symmetric parabolic Spider-Man leap (0.72 s):
        # Smooth coiled takeoff (0.0-0.20), balanced mid-air arch around apex (0.20-0.80),
        # and mirrored cushioned landing reach (0.80-1.0). Every basis satisfies f(u) == f(1-u).
        parab = 4.0 * u * (1.0 - u)
        arc = math.sin(math.pi * u)
        arm_env = arc ** 0.95
        coil = _bump(u, 0.0, 0.22) + _bump(u, 1.0, 0.22)
        ext = _bump(u, 0.20, 0.18) + _bump(u, 0.80, 0.18)
        mid = _bump(u, 0.50, 0.36)

        hip_y = -0.08 + 0.34 * parab
        hips_rx = 8.0 * coil + 2.0 * ext + 6.0 * mid
        spine_p = 14.0 * coil + 4.0 * ext + 12.0 * mid
        # Left knee drives high forward (+66° world thigh at apex); right leg trails bent cleanly
        l_th = 28.0 * coil - 8.0 * ext + 72.0 * mid
        l_kn = 50.0 * coil + 12.0 * ext + 106.0 * mid
        r_th = 28.0 * coil - 10.0 * ext - 12.0 * mid
        r_kn = 50.0 * coil + 14.0 * ext + 68.0 * mid
        # Monotonic symmetric arm rise/fall kept cleanly wide of the mask silhouette
        l_arm_p = -20.0 * coil + 76.0 * arm_env
        l_arm_o = 20.0 + 28.0 * arm_env
        r_arm_p = -20.0 * coil + 54.0 * arm_env
        r_arm_o = 20.0 + 34.0 * arm_env
        foot_p = -6.0 * coil - 26.0 * ext - 32.0 * mid

        p.set_pos("Hips", dy=hip_y)
        p.set_euler("Hips", rx=hips_rx, ry=0.0, rz=0.0)
        p.spine_chain(pitch=spine_p, yaw=0.0, head_stab=0.80)
        p.leg_l(pitch=l_th, knee=l_kn, out=7.0, foot_pitch=foot_p)
        p.leg_r(pitch=r_th, knee=r_kn, out=8.0, foot_pitch=foot_p)
        p.arm_l(pitch=l_arm_p, out=l_arm_o, elbow=40.0 + 14.0 * arm_env)
        p.arm_r(pitch=r_arm_p, out=r_arm_o, elbow=42.0 + 18.0 * arm_env)

    elif clip == "flip":
        # Full crisp 360° forward athletic tuck/front-flip returning STRICTLY to 0° yaw/roll/pitch!
        tuck = math.sin(math.pi * u) ** 0.65
        spin = 360.0 * _ease_in_out_cubic(u)
        if is_goblin:
            # Glider-attached full 360° forward loop (boots locked on glider throughout, ends strictly at 0°!)
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.09 - 0.04 * tuck, torso_rx=0.0)
            p.spine_chain(pitch=24.0 * tuck, head_stab=0.10)
            p.leg_l(pitch=28.0 + 6.0 * tuck, knee=50.0 + 10.0 * tuck, out=18.0, foot_pitch=-18.0)
            p.leg_r(pitch=24.0 + 6.0 * tuck, knee=46.0 + 10.0 * tuck, out=18.0, foot_pitch=-18.0)
            p.arm_l(pitch=34.0 * tuck, out=38.0, elbow=52.0)
            p.arm_r(pitch=42.0 * tuck, out=34.0, elbow=52.0)
            return

        if flip_style == "miles":
            # Full 360° front-flip with subtle mid-air swagger; sin(2*pi*u) == 0 strictly at u=0 and u=1!
            p.set_pos("Hips", dy=0.22 * tuck)
            p.set_euler("Hips", rx=spin, ry=16.0 * math.sin(two_pi_u), rz=12.0 * math.sin(two_pi_u))
            p.spine_chain(pitch=36.0 * tuck, yaw=12.0 * math.sin(two_pi_u), head_stab=0.10)
        elif flip_style == "gwen":
            # Full 360° graceful front-flip with mid-air flair; strictly 0° yaw/roll/pitch at u=0 and u=1!
            p.set_pos("Hips", dy=0.24 * tuck)
            p.set_euler("Hips", rx=spin, ry=18.0 * math.sin(two_pi_u), rz=14.0 * math.sin(two_pi_u))
            p.spine_chain(pitch=26.0 * tuck, yaw=-10.0 * math.sin(two_pi_u), roll=8.0 * math.sin(two_pi_u), head_stab=0.10)
        else:
            # Clean tight 360° front-tuck somersault
            p.set_pos("Hips", dy=0.22 * tuck)
            p.set_euler("Hips", rx=spin, ry=0.0, rz=0.0)
            p.spine_chain(pitch=42.0 * tuck, head_stab=0.10)

        p.leg_l(pitch=82.0 * tuck, knee=118.0 * tuck, out=8.0, foot_pitch=-34.0 * tuck)
        p.leg_r(
            pitch=(68.0 if flip_style == "gwen" else 82.0) * tuck,
            knee=(100.0 if flip_style == "gwen" else 118.0) * tuck,
            out=10.0,
            foot_pitch=-34.0 * tuck,
        )
        if flip_style == "gwen":
            p.arm_l(pitch=92.0 * tuck, out=56.0 * tuck + 18.0, elbow=32.0)
            p.arm_r(pitch=-22.0 * tuck, out=52.0 * tuck + 18.0, elbow=28.0)
        else:
            p.arm_l(pitch=74.0 * tuck, out=18.0, elbow=102.0 * tuck + 15.0)
            p.arm_r(pitch=74.0 * tuck, out=18.0, elbow=102.0 * tuck + 15.0)

    elif clip == "fast_fall":
        # Steep head-down superhero dive-slam
        dive = _ease_out_cubic(min(u * 2.2, 1.0))
        flutter = math.sin(4.0 * math.pi * u) * dive
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08, torso_rx=0.0)
            p.spine_chain(pitch=22.0 * dive, head_stab=0.60)
            p.leg_l(pitch=28.0, knee=52.0, out=18.0, foot_pitch=-20.0)
            p.leg_r(pitch=24.0, knee=48.0, out=18.0, foot_pitch=-20.0)
            p.arm_l(pitch=-32.0 * dive, out=48.0, elbow=34.0)
            p.arm_r(pitch=42.0 * dive + 24.0, out=30.0, elbow=42.0)
            return
        p.set_pos("Hips", dy=0.08 * (1.0 - dive) - 0.14 * dive, dz=0.06 * dive)
        p.set_euler("Hips", rx=68.0 * dive, ry=0.0, rz=4.0 * flutter)
        p.spine_chain(pitch=26.0 * dive, head_stab=0.55)
        p.arm_l(pitch=140.0 * dive, out=22.0, elbow=28.0)
        p.arm_r(pitch=145.0 * dive, out=18.0, elbow=22.0)
        p.leg_l(pitch=-18.0 * dive, knee=26.0 + 10.0 * flutter, out=8.0, foot_pitch=-35.0 * dive)
        p.leg_r(pitch=16.0 * dive, knee=62.0 - 10.0 * flutter, out=8.0, foot_pitch=-35.0 * dive)

    elif clip == "slide":
        # Authentic Spider-Man Unlimited low ground sliding front-kick:
        # Quick drop-in (0..0.15), held flush near deck (0.15..0.82), snappy stand-up (0.82..1.0)
        env = _slide_env(u)

        if is_goblin:
            # Deep low-profile glider surfer-duck: boots locked solidly onto footpads!
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08 - 0.22 * env, torso_rx=10.0 * env)
            p.spine_chain(pitch=42.0 * env + 10.0, yaw=10.0 * env, roll=4.0 * env, head_stab=0.80)
            p.set_euler("Neck", rx=-22.0 * env, ry=-4.0 * env)
            p.set_euler("Head", rx=-26.0 * env, ry=-4.0 * env)
            p.leg_l(pitch=46.0 * env + 18.0, knee=86.0 * env + 32.0, out=22.0, foot_pitch=-32.0 * env)
            p.leg_r(pitch=42.0 * env + 16.0, knee=82.0 * env + 28.0, out=22.0, foot_pitch=-30.0 * env)
            p.arm_l(pitch=-24.0 * env, out=46.0, elbow=32.0)
            p.arm_r(pitch=30.0 * env + 16.0, out=36.0, elbow=48.0)
            return

        # Drop hips flush close to the deck (dy ≈ -0.68m from ~0.90m hip height -> ~0.22m deck clearance)
        rest_hip_y = float(prof.get("_rest_hip_y", 0.90))
        drop_dy = min(-0.62, max(-0.74, -(rest_hip_y - 0.22)))
        hips_rx = -52.0 * env
        p.set_pos("Hips", dx=-0.02 * env, dy=drop_dy * env, dz=-0.04 * env)
        p.set_euler("Hips", rx=hips_rx, ry=-8.0 * env, rz=-6.0 * env)
        # Spine counter-curl +18° (world torso reclined at -34°); Neck+Head tilted forward to look straight down track
        p.set_euler("Spine", rx=6.5 * env, ry=2.5 * env, rz=2.0 * env)
        p.set_euler("Spine1", rx=6.0 * env, ry=3.0 * env, rz=2.0 * env)
        p.set_euler("Spine2", rx=5.5 * env, ry=2.5 * env, rz=1.5 * env)
        p.set_euler("Neck", rx=15.0 * env, ry=0.0, rz=1.0 * env)
        p.set_euler("Head", rx=19.0 * env, ry=0.0, rz=1.0 * env)
        # Front kicking leg (right): WORLD pitch ≈ +84° (parallel to deck, skimming cleanly above y=0!)
        # Because Hips rx = -52° already swings -Y forward +52°, local pitch = 84° - 52° = +32°!
        hold_osc = math.sin(2.0 * math.pi * (u - 0.15) / 0.67) * (1.0 if 0.15 < u < 0.82 else 0.0)
        p.leg_r(pitch=(32.0 + 1.5 * hold_osc) * env, knee=8.0 * env, out=6.0 * env, foot_pitch=20.0 * env)
        # Trail leg (left): tucked low flat sideways cleanly above y=0 (FK verified: foot y≈0.12m, toe y≈0.06m!)
        p.leg_l(pitch=8.0 * env, knee=116.0 * env, out=52.0 * env, yaw=-64.0 * env, foot_pitch=-20.0 * env)
        # Left arm angled down bracing near rooftop deck (FK verified: hand y≈0.08m); right arm raised for balance (y≈0.64m)
        p.arm_l(pitch=-20.0 * env, out=28.0 * env + 10.0, elbow=12.0)
        p.arm_r(pitch=14.0 * env, out=56.0 * env + 12.0, elbow=32.0 + 8.0 * env)

    elif clip == "web_swing":
        if is_goblin:
            # Dynamic glider banking boost-fly forward surge (boots glued on glider!)
            sw = s
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.10, torso_rx=8.0, torso_ry=-6.0)
            p.spine_chain(pitch=28.0 + 4.0 * c, yaw=10.0, roll=-8.0 * sw, head_stab=0.82)
            p.arm_l(pitch=-42.0, out=48.0, elbow=36.0)
            p.arm_r(pitch=56.0, out=24.0, elbow=30.0)
            p.leg_l(pitch=34.0, knee=60.0, out=18.0, foot_pitch=-22.0)
            p.leg_r(pitch=20.0, knee=50.0, out=16.0, foot_pitch=-26.0)
            return
        if is_spot:
            # Rift dash / portal-glide leaning surge with leading right arm into rift
            sw = s
            p.set_pos("Hips", dx=0.03 * sw, dy=0.18 + 0.05 * c, dz=0.05)
            p.set_euler("Hips", rx=24.0 + 6.0 * sw, ry=10.0 * sw, rz=-8.0 * sw)
            p.spine_chain(pitch=16.0, yaw=-10.0 * sw, roll=6.0 * sw, head_stab=0.78)
            p.arm_r(pitch=132.0 + 10.0 * c, out=16.0, elbow=14.0)
            p.arm_l(pitch=-32.0 + 12.0 * sw, out=52.0, elbow=34.0)
            p.leg_l(pitch=22.0 + 12.0 * sw, knee=78.0 + 10.0 * c, out=8.0, foot_pitch=-30.0)
            p.leg_r(pitch=-14.0 - 10.0 * sw, knee=52.0, out=8.0, foot_pitch=-34.0)
            return

        # Authentic one-arm upward web-reach with dynamic body arch & smoothly swept-back knees
        sw = math.sin(two_pi_u)
        arc = math.cos(two_pi_u)
        arch_bias = -10.0 if not is_2099 else -6.0
        p.set_pos("Hips", dx=0.028 * sw, dy=0.12 + 0.07 * (-arc), dz=0.05 * sw)
        p.set_euler("Hips", rx=-8.0 + 18.0 * sw, ry=-10.0 + 6.0 * sw, rz=6.0 * arc)
        p.spine_chain(pitch=arch_bias + 12.0 * (-sw), yaw=12.0, roll=-4.0 * arc, head_stab=0.68)
        # Right arm straight up toward web line (laser-web aggressive extension for 2099)
        reach = 166.0 if is_2099 else 160.0
        p.arm_r(pitch=reach - 10.0 * sw, out=10.0, twist=6.0, elbow=12.0 + 6.0 * arc)
        # Left arm counter-balanced down-out
        p.arm_l(pitch=-24.0 + 14.0 * arc, out=62.0 + 6.0 * sw, elbow=34.0 + 10.0 * sw)
        # Knees swept smoothly back with athletic asymmetric split through the pendulum arc
        p.leg_l(pitch=22.0 + 14.0 * sw, knee=88.0 + 12.0 * sw, out=8.0, foot_pitch=-34.0)
        p.leg_r(pitch=-8.0 + 14.0 * (-sw), knee=64.0 + 16.0 * arc, out=8.0, foot_pitch=-38.0)

    elif clip == "wall_crawl":
        if is_goblin:
            # Vertical glider thrust climb
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08, torso_rx=0.0)
            p.spine_chain(pitch=24.0, yaw=-6.0 * s, head_stab=0.72)
            p.arm_l(pitch=128.0 + 8.0 * s, out=28.0, elbow=36.0)
            p.arm_r(pitch=122.0 - 8.0 * s, out=28.0, elbow=38.0)
            p.leg_l(pitch=38.0, knee=72.0, out=22.0, foot_pitch=-10.0)
            p.leg_r(pitch=34.0, knee=68.0, out=22.0, foot_pitch=-10.0)
            return

        # Fast contralateral 4-limb spider scramble!
        p.set_pos("Hips", dx=0.032 * s, dy=-0.12 + 0.025 * c2, dz=0.08)
        p.set_euler("Hips", rx=28.0, ry=-18.0 * s, rz=10.0 * s)
        p.spine_chain(pitch=22.0, yaw=18.0 * s, roll=-8.0 * s, head_stab=0.65)
        # Contralateral pairs: L-arm & R-leg reach high while R-arm & L-leg push low
        p.arm_l(pitch=112.0 + 36.0 * s, out=34.0 - 8.0 * s, elbow=56.0 + 22.0 * (-s))
        p.arm_r(pitch=112.0 - 36.0 * s, out=34.0 + 8.0 * s, elbow=56.0 + 22.0 * s)
        p.leg_l(pitch=52.0 - 34.0 * s, knee=92.0 + 22.0 * s, out=24.0, foot_pitch=10.0)
        p.leg_r(pitch=52.0 + 34.0 * s, knee=92.0 - 22.0 * s, out=24.0, foot_pitch=10.0)

    elif clip == "free_fall":
        # Arched skydiving / head-first portal dive with flutter
        fl1 = math.sin(two_pi_u)
        fl2 = math.sin(4.0 * math.pi * u + 0.5)
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08, torso_rx=4.0)
            p.spine_chain(pitch=18.0, head_stab=0.65)
            p.arm_l(pitch=24.0, out=64.0 + 8.0 * fl2, elbow=32.0)
            p.arm_r(pitch=42.0, out=58.0 - 8.0 * fl2, elbow=44.0)
            p.leg_l(pitch=34.0, knee=62.0, out=18.0, foot_pitch=-24.0)
            p.leg_r(pitch=28.0, knee=58.0, out=18.0, foot_pitch=-24.0)
            return
        p.set_pos("Hips", dx=0.03 * fl1, dy=0.10 + 0.04 * c, dz=0.0)
        p.set_euler("Hips", rx=74.0 + 6.0 * fl1, ry=8.0 * fl1, rz=6.0 * fl2)
        p.spine_chain(pitch=-22.0 + 6.0 * c, head_stab=0.45)
        p.arm_l(pitch=108.0 + 18.0 * fl2, out=58.0 + 10.0 * fl1, elbow=42.0 + 12.0 * fl1)
        p.arm_r(pitch=108.0 - 18.0 * fl2, out=58.0 - 10.0 * fl1, elbow=42.0 - 12.0 * fl1)
        p.leg_l(pitch=-14.0 + 14.0 * fl2, knee=52.0 + 16.0 * fl1, out=16.0, foot_pitch=-28.0)
        p.leg_r(pitch=-14.0 - 14.0 * fl2, knee=52.0 - 16.0 * fl1, out=16.0, foot_pitch=-28.0)

    elif clip == "attack":
        # Energetic forward lunge-punch (2099 = twin blade cross-slash, spot = double-arm blast, goblin = dramatic pumpkin hurl)
        wind = _keyframes(u, [(0.0, 0.0), (0.26, -1.0), (0.54, 1.0), (0.82, 0.45), (1.0, 0.0)], _ease_cos)
        fwd = _keyframes(u, [(0.0, 0.0), (0.24, -0.05), (0.54, 0.16), (1.0, 0.0)], _ease_out_cubic)
        if is_goblin:
            # Dramatic overhead pumpkin bomb windup & whipping hurl (boots locked on glider!)
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08 - 0.04 * max(0.0, wind), torso_rx=4.0 * max(0.0, wind), torso_ry=-14.0 * wind)
            p.spine_chain(pitch=12.0 + 18.0 * wind, yaw=36.0 * wind, head_stab=0.75)
            p.arm_r(
                pitch=_keyframes(u, [(0.0, 28.0), (0.28, 168.0), (0.54, 88.0), (0.80, 62.0), (1.0, 30.0)]),
                out=_keyframes(u, [(0.0, 30.0), (0.28, 22.0), (0.54, 14.0), (1.0, 30.0)]),
                elbow=_keyframes(u, [(0.0, 58.0), (0.28, 42.0), (0.54, 10.0), (1.0, 54.0)]),
            )
            p.arm_l(pitch=-26.0 * max(0.0, wind) + 22.0, out=44.0, elbow=42.0)
            p.leg_l(pitch=28.0, knee=50.0, out=17.0, foot_pitch=-16.0)
            p.leg_r(pitch=22.0, knee=44.0, out=17.0, foot_pitch=-16.0)
            return

        p.set_pos("Hips", dy=-0.10 * max(0.0, wind) - 0.04 * abs(wind), dz=fwd)
        if is_2099:
            p.set_euler("Hips", rx=14.0 * max(0.0, wind), ry=-16.0 * wind)
            p.spine_chain(pitch=24.0 * max(0.0, wind) - 10.0 * min(0.0, wind), yaw=18.0 * wind, head_stab=0.72)
            # Twin forearm-blade cross-slash!
            p.arm_l(pitch=86.0 * max(0.0, wind) + 24.0, out=54.0 * (1.0 - max(0.0, wind)) + 8.0, twist=28.0 * wind, elbow=48.0)
            p.arm_r(pitch=92.0 * max(0.0, wind) + 24.0, out=54.0 * (1.0 - max(0.0, wind)) + 8.0, twist=-28.0 * wind, elbow=42.0)
        elif is_spot:
            p.set_euler("Hips", rx=12.0 * max(0.0, wind))
            p.spine_chain(pitch=22.0 * wind, head_stab=0.76)
            p.arm_l(pitch=94.0 * max(0.0, wind) + 20.0, out=16.0, elbow=14.0 if wind > 0 else 86.0)
            p.arm_r(pitch=98.0 * max(0.0, wind) + 20.0, out=16.0, elbow=12.0 if wind > 0 else 86.0)
        else:
            p.set_euler("Hips", rx=12.0 * max(0.0, wind), ry=-32.0 * wind)
            p.spine_chain(pitch=22.0 * max(0.0, wind) - 10.0 * min(0.0, wind), yaw=46.0 * wind, head_stab=0.80)
            # Explosive snapping lunge-punch + tight coiled recoil guard
            p.arm_r(pitch=94.0 * max(0.0, wind) - 36.0 * max(0.0, -wind) + 12.0, out=12.0, elbow=8.0 if wind > 0.2 else 96.0)
            p.arm_l(pitch=-32.0 * max(0.0, wind) + 46.0 * max(0.0, -wind), out=26.0, elbow=92.0)
        p.leg_l(pitch=44.0 * max(0.0, wind) - 14.0 * max(0.0, -wind), knee=56.0 * max(0.0, wind) + 12.0, out=10.0)
        p.leg_r(pitch=-32.0 * max(0.0, wind) + 18.0 * max(0.0, -wind), knee=18.0 * max(0.0, wind) + 12.0, out=10.0)

    elif clip == "counter":
        # Lean-back two-handed web-yank -> whip sling throw
        phase = _keyframes(u, [(0.0, 0.0), (0.34, -1.0), (0.64, 1.0), (1.0, 0.0)], _ease_in_out_cubic)
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08 - 0.04 * abs(phase), torso_rx=8.0 * phase)
            p.spine_chain(pitch=18.0 * phase + 10.0, yaw=12.0 * phase, head_stab=0.75)
            arm_pitch = _keyframes(u, [(0.0, 30.0), (0.32, 118.0), (0.62, -26.0), (1.0, 22.0)])
            p.arm_l(pitch=arm_pitch, out=26.0, elbow=34.0 if u < 0.5 else 68.0)
            p.arm_r(pitch=arm_pitch + 8.0, out=26.0, elbow=30.0 if u < 0.5 else 64.0)
            p.leg_l(pitch=26.0, knee=46.0, out=17.0, foot_pitch=-18.0)
            p.leg_r(pitch=22.0, knee=42.0, out=17.0, foot_pitch=-18.0)
            return
        p.set_pos("Hips", dy=-0.10 * abs(phase), dz=0.10 * phase)
        p.set_euler("Hips", rx=18.0 * phase, ry=-12.0 * phase)
        p.spine_chain(pitch=28.0 * phase, yaw=12.0 * phase, head_stab=0.75)
        arm_pitch = _keyframes(u, [(0.0, 30.0), (0.32, 118.0), (0.62, -26.0), (1.0, 22.0)])
        p.arm_l(pitch=arm_pitch, out=22.0, elbow=32.0 if u < 0.5 else 68.0)
        p.arm_r(pitch=arm_pitch + 8.0, out=22.0, elbow=28.0 if u < 0.5 else 64.0)
        p.leg_l(pitch=32.0 * max(0.0, -phase) + 18.0 * max(0.0, phase), knee=48.0 * abs(phase) + 10.0, out=12.0)
        p.leg_r(pitch=-22.0 * max(0.0, -phase) - 24.0 * max(0.0, phase), knee=34.0 * abs(phase) + 12.0, out=12.0)

    elif clip == "flurry":
        # Rapid alternating left / right / uppercut punch barrage (loop)
        p1 = math.sin(2.0 * math.pi * u)
        p2 = math.sin(4.0 * math.pi * u)
        upper = max(0.0, math.sin(2.0 * math.pi * (u - 0.65)))
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.085, torso_rx=8.0, torso_ry=-14.0 * p1)
            p.spine_chain(pitch=16.0 - 6.0 * upper, yaw=28.0 * p1, head_stab=0.80)
            p.arm_l(pitch=72.0 + 34.0 * (-p1) + 22.0 * upper, out=22.0, elbow=18.0 + 76.0 * max(0.0, p1))
            p.arm_r(pitch=72.0 + 34.0 * p1 + 14.0 * upper, out=22.0, elbow=18.0 + 76.0 * max(0.0, -p1))
            p.leg_l(pitch=26.0, knee=46.0, out=17.0, foot_pitch=-18.0)
            p.leg_r(pitch=22.0, knee=42.0, out=17.0, foot_pitch=-18.0)
            return
        p.set_pos("Hips", dx=0.025 * p1, dy=-0.06 + 0.025 * upper, dz=0.04 + 0.02 * abs(p2))
        p.set_euler("Hips", rx=12.0, ry=-26.0 * p1, rz=4.0 * p1)
        p.spine_chain(pitch=18.0 - 8.0 * upper, yaw=34.0 * p1, head_stab=0.80)
        if is_2099:
            p.arm_l(pitch=82.0 + 28.0 * (-p1), out=24.0, twist=24.0 * p1, elbow=24.0 + 62.0 * max(0.0, p1))
            p.arm_r(pitch=82.0 + 28.0 * p1, out=24.0, twist=-24.0 * p1, elbow=24.0 + 62.0 * max(0.0, -p1))
        else:
            p.arm_l(pitch=78.0 + 38.0 * (-p1) + 28.0 * upper, out=14.0, elbow=14.0 + 82.0 * max(0.0, p1))
            p.arm_r(pitch=78.0 + 38.0 * p1 + 16.0 * upper, out=14.0, elbow=14.0 + 82.0 * max(0.0, -p1))
        p.leg_l(pitch=26.0, knee=38.0, out=12.0, foot_pitch=-10.0)
        p.leg_r(pitch=-14.0, knee=28.0, out=12.0, foot_pitch=-16.0)

    elif clip == "stumble":
        # Side stagger, arm windmill, quick athletic recovery
        env = math.sin(math.pi * u) ** 0.75
        wm = math.sin(4.0 * math.pi * u) * env
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.085, torso_rx=-10.0 * env)
            p.spine_chain(pitch=-12.0 * env, yaw=-14.0 * env, roll=-10.0 * env, head_stab=0.35)
            p.arm_l(pitch=60.0 * env + 38.0 * wm, out=52.0 * env + 22.0, elbow=32.0)
            p.arm_r(pitch=46.0 * env - 42.0 * wm, out=56.0 * env + 22.0, elbow=28.0)
            p.leg_l(pitch=26.0, knee=46.0, out=17.0, foot_pitch=-18.0)
            p.leg_r(pitch=22.0, knee=42.0, out=17.0, foot_pitch=-18.0)
            return
        p.set_pos("Hips", dx=-0.10 * env, dy=-0.08 * env, dz=-0.08 * env)
        p.set_euler("Hips", rx=-16.0 * env, ry=24.0 * env, rz=20.0 * env)
        p.spine_chain(pitch=-12.0 * env, yaw=-18.0 * env, roll=-14.0 * env, head_stab=0.35)
        p.arm_l(pitch=70.0 * env + 48.0 * wm, out=56.0 * env + 18.0, elbow=32.0)
        p.arm_r(pitch=50.0 * env - 52.0 * wm, out=62.0 * env + 18.0, elbow=28.0)
        p.leg_l(pitch=28.0 * env, knee=44.0 * env, out=18.0 * env)
        p.leg_r(pitch=-14.0 * env, knee=32.0 * env, out=10.0 * env)

    elif clip == "ko":
        # Dramatic knockback arc & tumble to ground
        t = _ease_out_cubic(u)
        arc = math.sin(math.pi * min(u * 1.35, 1.0))
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.085 - 0.08 * t, torso_rx=-20.0 * t)
            p.spine_chain(pitch=-18.0 * arc - 14.0 * t, head_stab=0.15)
            p.arm_l(pitch=92.0 * arc + 24.0 * t, out=52.0 * t + 22.0, elbow=42.0)
            p.arm_r(pitch=72.0 * arc + 38.0 * t, out=42.0 * t + 22.0, elbow=56.0)
            p.leg_l(pitch=26.0 + 10.0 * t, knee=46.0 + 16.0 * t, out=17.0, foot_pitch=-18.0)
            p.leg_r(pitch=22.0 + 8.0 * t, knee=42.0 + 14.0 * t, out=17.0, foot_pitch=-18.0)
            return
        p.set_pos("Hips", dy=0.14 * arc - 0.56 * t, dz=-0.28 * t)
        p.set_euler("Hips", rx=-92.0 * t, ry=18.0 * t, rz=22.0 * arc)
        p.spine_chain(pitch=-18.0 * arc + 10.0 * t, head_stab=0.15)
        p.arm_l(pitch=110.0 * arc + 30.0 * t, out=54.0 * t + 20.0, elbow=42.0)
        p.arm_r(pitch=80.0 * arc + 45.0 * t, out=42.0 * t + 20.0, elbow=56.0)
        p.leg_l(pitch=38.0 * arc + 12.0 * t, knee=64.0 * arc + 20.0 * t, out=14.0 * t)
        p.leg_r(pitch=18.0 * arc + 6.0 * t, knee=36.0 * arc + 12.0 * t, out=10.0 * t)

    elif clip == "tag_in":
        # Swinging drop-in three-point superhero landing -> rise to heroic stance
        drop = _keyframes(u, [(0.0, 0.34), (0.34, -0.36), (0.58, -0.30), (1.0, 0.0)], _ease_out_cubic)
        crouch = _keyframes(u, [(0.0, 0.35), (0.34, 1.0), (0.56, 0.92), (1.0, 0.0)], _ease_cos)
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08 - 0.14 * crouch, torso_rx=10.0 * crouch)
            p.spine_chain(pitch=18.0 + 18.0 * crouch, yaw=8.0 * crouch, head_stab=0.80)
            p.arm_r(pitch=42.0 + 30.0 * crouch, out=28.0, elbow=44.0)
            p.arm_l(pitch=-24.0 * crouch + 16.0, out=42.0, elbow=40.0)
            p.leg_l(pitch=26.0 + 16.0 * crouch, knee=46.0 + 26.0 * crouch, out=18.0, foot_pitch=-18.0)
            p.leg_r(pitch=22.0 + 14.0 * crouch, knee=42.0 + 24.0 * crouch, out=18.0, foot_pitch=-18.0)
            return
        p.set_pos("Hips", dy=drop, dz=0.06 * crouch)
        p.set_euler("Hips", rx=22.0 * crouch, ry=-12.0 * crouch)
        p.spine_chain(pitch=38.0 * crouch, yaw=14.0 * crouch, head_stab=0.80)
        # Right hand slaps ground, left knee up, right knee down
        p.arm_r(pitch=74.0 * crouch + 12.0, out=22.0, elbow=16.0 if crouch > 0.5 else 34.0)
        p.arm_l(pitch=-38.0 * crouch + 14.0, out=48.0 * crouch + 16.0, elbow=52.0)
        p.leg_l(pitch=82.0 * crouch, knee=104.0 * crouch, out=16.0 * crouch, foot_pitch=-10.0)
        p.leg_r(pitch=-18.0 * crouch, knee=110.0 * crouch, out=18.0 * crouch, foot_pitch=-28.0)

    elif clip == "boss_hover":
        # Menacing floating/hovering boss idle loop
        bob = 0.08 * s
        sw = c
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08, torso_rx=4.0)
            p.spine_chain(pitch=14.0 + 3.0 * sw, yaw=-8.0 * s, roll=4.0 * s, head_stab=0.72)
            p.leg_l(pitch=28.0, knee=50.0, out=18.0, foot_pitch=-18.0)
            p.leg_r(pitch=24.0, knee=46.0, out=18.0, foot_pitch=-16.0)
            p.arm_r(pitch=42.0 + 10.0 * s, out=38.0, elbow=48.0)
            p.arm_l(pitch=18.0 - 8.0 * s, out=36.0, elbow=38.0)
        else:
            p.set_pos("Hips", dx=0.04 * s, dy=0.06 + bob, dz=0.02 * sw)
            p.set_euler("Hips", rx=10.0 + 4.0 * sw, ry=8.0 * s, rz=-5.0 * s)
            p.spine_chain(pitch=14.0 + 3.0 * sw, yaw=-10.0 * s, roll=4.0 * s, head_stab=0.72)
            p.arm_l(pitch=24.0 + 8.0 * s, out=36.0 + 8.0 * c, elbow=46.0)
            p.arm_r(pitch=34.0 - 8.0 * s, out=38.0 + 8.0 * c, elbow=52.0)
            p.leg_l(pitch=18.0 + 6.0 * s, knee=34.0 + 8.0 * c, out=10.0, foot_pitch=-22.0)
            p.leg_r(pitch=6.0 - 6.0 * s, knee=22.0 - 8.0 * c, out=10.0, foot_pitch=-24.0)

    elif clip == "boss_attack":
        # Big telegraphed villain signature strike!
        charge = _keyframes(u, [(0.0, 0.0), (0.38, -1.0), (0.64, 1.0), (1.0, 0.0)], _ease_in_out_cubic)
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08 - 0.05 * max(0.0, charge), torso_rx=6.0 * charge, torso_ry=-12.0 * charge)
            p.spine_chain(pitch=18.0 * charge + 10.0, yaw=32.0 * charge, head_stab=0.74)
            p.arm_r(
                pitch=_keyframes(u, [(0.0, 35.0), (0.36, 172.0), (0.62, 86.0), (1.0, 32.0)]),
                out=22.0,
                elbow=_keyframes(u, [(0.0, 56.0), (0.36, 40.0), (0.62, 10.0), (1.0, 50.0)]),
            )
            p.arm_l(pitch=-24.0 * max(0.0, charge) + 22.0, out=48.0, elbow=38.0)
            p.leg_l(pitch=30.0, knee=52.0, out=18.0, foot_pitch=-18.0)
            p.leg_r(pitch=24.0, knee=46.0, out=18.0, foot_pitch=-18.0)
            return

        p.set_pos("Hips", dy=0.10 * max(0.0, -charge) - 0.12 * max(0.0, charge), dz=0.14 * charge)
        p.set_euler("Hips", rx=16.0 * charge, ry=-24.0 * charge)
        p.spine_chain(pitch=26.0 * charge, yaw=28.0 * charge, head_stab=0.72)
        if is_spot:
            p.arm_l(pitch=_keyframes(u, [(0.0, 20.0), (0.38, 120.0), (0.64, 96.0), (1.0, 24.0)]), out=_keyframes(u, [(0.0, 24.0), (0.38, 62.0), (0.64, 12.0), (1.0, 22.0)]), elbow=18.0)
            p.arm_r(pitch=_keyframes(u, [(0.0, 56.0), (0.38, 124.0), (0.64, 98.0), (1.0, 52.0)]), out=_keyframes(u, [(0.0, 26.0), (0.38, 62.0), (0.64, 12.0), (1.0, 24.0)]), elbow=18.0)
            p.leg_l(pitch=22.0, knee=36.0, out=12.0, foot_pitch=-18.0)
            p.leg_r(pitch=-14.0, knee=28.0, out=12.0, foot_pitch=-18.0)
        elif is_doc:
            p.arm_l(pitch=52.0 * max(0.0, charge) + 28.0, out=48.0, elbow=42.0)
            p.arm_r(pitch=58.0 * max(0.0, charge) + 28.0, out=48.0, elbow=42.0)
            p.leg_l(pitch=28.0, knee=44.0, out=14.0)
            p.leg_r(pitch=-14.0, knee=30.0, out=14.0)
        else:  # 2099 laser-web cross-slash dive
            p.arm_l(pitch=92.0 * max(0.0, charge) + 28.0, out=58.0 * max(0.0, -charge) + 12.0, twist=28.0 * charge, elbow=44.0)
            p.arm_r(pitch=96.0 * max(0.0, charge) + 28.0, out=58.0 * max(0.0, -charge) + 12.0, twist=-28.0 * charge, elbow=44.0)
            p.leg_l(pitch=42.0, knee=62.0, out=12.0, foot_pitch=-22.0)
            p.leg_r(pitch=-22.0, knee=34.0, out=12.0, foot_pitch=-22.0)

    elif clip == "boss_stagger":
        # Heavy recoil opening counter/flurry window
        env = math.sin(math.pi * u) ** 0.65
        if is_goblin:
            g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
            _apply_goblin_hips_lock(p, prof, g_pos, g_rx, g_ry, g_rz, crouch_dy=-0.08, torso_rx=-14.0 * env)
            p.spine_chain(pitch=-18.0 * env, yaw=-12.0 * env, head_stab=0.25)
            p.arm_l(pitch=64.0 * env, out=72.0 * env + 18.0, elbow=38.0)
            p.arm_r(pitch=52.0 * env, out=68.0 * env + 18.0, elbow=42.0)
            p.leg_l(pitch=26.0, knee=46.0, out=17.0, foot_pitch=-16.0)
            p.leg_r(pitch=22.0, knee=42.0, out=17.0, foot_pitch=-16.0)
            return
        p.set_pos("Hips", dy=-0.10 * env, dz=-0.16 * env)
        p.set_euler("Hips", rx=-28.0 * env, ry=18.0 * math.sin(two_pi_u) * env, rz=12.0 * env)
        p.spine_chain(pitch=-20.0 * env, yaw=-14.0 * env, head_stab=0.25)
        p.arm_l(pitch=64.0 * env, out=72.0 * env + 18.0, elbow=38.0)
        p.arm_r(pitch=52.0 * env, out=68.0 * env + 18.0, elbow=42.0)
        p.leg_l(pitch=24.0 * env, knee=42.0 * env, out=16.0)
        p.leg_r(pitch=14.0 * env, knee=34.0 * env, out=14.0)


# ---------------------------------------------------------------------------
# Extra bone layers (PropWebBangle, CoatBack, Waldoes, Tentacles, Glider, SpotOrb)
# ---------------------------------------------------------------------------

def _apply_extras(clip: str, u: float, p: PoseBuilder, prof: dict[str, Any], bones: set[str]) -> None:
    two_pi_u = 2.0 * math.pi * u
    s = math.sin(two_pi_u)
    c = math.cos(two_pi_u)
    s2 = math.sin(4.0 * math.pi * u)
    c2 = math.cos(4.0 * math.pi * u)
    env = math.sin(math.pi * u) ** 0.8

    # 1. Indian Spider-Man bangle/web line (visible ONLY in idle!)
    if "PropWebBangle" in bones and prof.get("prop_web_bangle_visible_in_idle_only", False):
        if clip == "idle":
            p.set_scale("PropWebBangle", 1.0)
            p.set_euler("PropWebBangle", rx=2.5 * s, rz=2.0 * c)
        else:
            p.set_scale("PropWebBangle", 0.0001)

    # 2. Trench coat dynamic flaring (Spider-Man Noir & optionally Doc Ock)
    if prof.get("coat_physics", False) or ("CoatBack_L" in bones and "CoatBack_R" in bones):
        if clip == "idle":
            flare, sway = 3.0 + 2.0 * s, 2.0 * c
        elif clip == "run":
            flare, sway = 28.0 + 10.0 * s2, 12.0 * s
        elif clip in ("jump", "web_swing", "wall_crawl", "flip"):
            flare, sway = 42.0 + 12.0 * s, 10.0 * c
        elif clip in ("free_fall", "fast_fall"):
            flare, sway = 58.0 + 14.0 * s2, 14.0 * s
        elif clip == "slide":
            s_env = _slide_env(u)
            flare, sway = 52.0 * s_env, 6.0 * s * s_env
        elif clip in ("dodge_left", "dodge_right", "air_dodge_left", "air_dodge_right"):
            d = 1.0 if "left" in clip else -1.0
            flare, sway = 34.0 * env, -d * 26.0 * env
        else:
            flare, sway = 18.0 * env + 4.0, 8.0 * s
        if "CoatBack_L" in bones:
            # +rx lifts backward tail? Wait: CoatBack hangs -Y; -rx swings -Y forward, +rx swings -Y BACKWARD!
            p.set_euler("CoatBack_L", rx=flare, rz=max(0.0, sway) * 0.6 + 6.0)
        if "CoatBack_R" in bones:
            p.set_euler("CoatBack_R", rx=flare, rz=-max(0.0, -sway) * 0.6 - 6.0)

    # 3. Iron Spider 4x3 gold waldoes
    if prof.get("waldos", False):
        for ci, corner in enumerate(WALDO_CORNERS):
            is_upper = corner.startswith("U")
            is_left = corner.endswith("L")
            sx = 1.0 if is_left else -1.0
            phase = ci * 1.57
            sw = math.sin(two_pi_u + phase)
            cw = math.cos(two_pi_u + phase)
            if clip == "idle":
                r0 = (4.0 * sw + (6.0 if is_upper else -6.0), sx * (8.0 + 4.0 * cw), sx * (12.0 if is_upper else 18.0))
                r1 = (10.0 + 6.0 * cw, 0.0, sx * 6.0)
                r2 = (14.0 + 8.0 * sw, 0.0, 0.0)
            elif clip == "run":
                r0 = (-18.0 + 16.0 * sw if is_upper else -12.0 - 16.0 * sw, sx * 12.0, sx * (22.0 + 6.0 * cw))
                r1 = (18.0 + 14.0 * cw, 0.0, sx * 8.0)
                r2 = (22.0 + 10.0 * sw, 0.0, 0.0)
            elif clip == "slide":
                # Spine is reclined -34° in slide: positive pitch keeps waldoes soaring dynamically back & clear of deck!
                s_env = _slide_env(u)
                r0 = ((28.0 if is_upper else 14.0) * s_env + 4.0 * sw, sx * (18.0 * s_env + 8.0), -sx * (34.0 * s_env if is_upper else 44.0 * s_env))
                r1 = (12.0 * s_env + 6.0 * cw, 0.0, -sx * 12.0 * s_env)
                r2 = (8.0 * s_env + 6.0 * sw, 0.0, 0.0)
            elif clip in ("attack", "flurry", "boss_attack"):
                lunge = env if clip != "flurry" else (0.5 + 0.5 * math.sin(4.0 * math.pi * u + phase))
                r0 = (48.0 * lunge, -sx * 26.0 * lunge, sx * 16.0)
                r1 = (-28.0 * lunge, 0.0, -sx * 10.0 * lunge)
                r2 = (-18.0 * lunge, 0.0, 0.0)
            elif clip in ("jump", "flip", "web_swing", "free_fall"):
                r0 = (-22.0 + 18.0 * sw, sx * 22.0, sx * 30.0)
                r1 = (12.0 + 16.0 * cw, 0.0, sx * 10.0)
                r2 = (18.0 + 12.0 * sw, 0.0, 0.0)
            elif clip == "wall_crawl":
                r0 = (26.0 * sw, sx * 18.0 * cw, sx * 18.0)
                r1 = (24.0 * cw, 0.0, sx * 10.0)
                r2 = (16.0 * sw, 0.0, 0.0)
            else:
                r0 = (14.0 * sw, sx * 10.0 * cw, sx * 16.0)
                r1 = (14.0 * cw, 0.0, sx * 6.0)
                r2 = (12.0 * sw, 0.0, 0.0)
            for idx, rvec in enumerate((r0, r1, r2)):
                bn = f"Waldo_{corner}_{idx}"
                if bn in bones:
                    p.set_euler(bn, rvec[0], rvec[1], rvec[2])

    # 4. Doc Ock 4x4 steel tentacles
    if prof.get("archetype") == "doc_ock":
        for ci, corner in enumerate(TENTACLE_CORNERS):
            is_upper = corner.startswith("U")
            is_left = corner.endswith("L")
            sx = 1.0 if is_left else -1.0
            phase = ci * 1.45
            sw = math.sin(two_pi_u + phase)
            cw = math.cos(two_pi_u + phase)
            # Note glTF frame: +X=Left, +Y=Up, +Z=Forward.
            # rz > 0 rolls +Y toward -X (Right), so outward flare for upper tentacles is -sx * angle!
            if clip in ("idle", "boss_hover"):
                base = (8.0 * sw, sx * (14.0 + 8.0 * cw), -sx * (16.0 if is_upper else 10.0))
                mid = (10.0 * cw, sx * 8.0 * sw, -sx * (8.0 if is_upper else 0.0))
                tip = (16.0 * sw, sx * 10.0 * cw, 0.0)
            elif clip == "run":
                # Tentacles vault/stride vigorously matching run cadence, upper pair framed wide
                base = (22.0 * sw if not is_upper else -12.0 + 16.0 * sw, sx * (16.0 + 10.0 * cw), -sx * (24.0 if is_upper else 14.0))
                mid = (18.0 * cw, sx * 10.0 * sw, -sx * (8.0 if is_upper else 4.0))
                tip = (22.0 * sw, sx * 10.0 * cw, 0.0)
            elif clip == "slide":
                # Spine is reclined -34° in slide: positive pitch keeps upper/lower tentacles soaring wide above deck!
                s_env = _slide_env(u)
                if is_upper:
                    base = (28.0 * s_env + 6.0 * sw, sx * (22.0 * s_env + 8.0), -sx * (40.0 * s_env + 8.0))
                    mid = (14.0 * s_env + 6.0 * cw, sx * 8.0 * sw, -sx * 14.0 * s_env)
                    tip = (10.0 * s_env + 8.0 * sw, sx * 6.0, 0.0)
                else:
                    base = (26.0 * s_env + 6.0 * sw, sx * (24.0 * s_env + 6.0), -sx * (38.0 * s_env + 8.0))
                    mid = (22.0 * s_env + 6.0 * cw, sx * 10.0 * sw, -sx * 14.0 * s_env)
                    tip = (14.0 * s_env + 8.0 * sw, 0.0, 0.0)
            elif clip in ("attack", "flurry", "boss_attack"):
                # Flare Tentacle_UL / Tentacle_UR wide outward (±34–40°) so face & sunglasses stay 100% readable!
                strike = env if clip != "flurry" else (0.5 + 0.5 * math.sin(4.0 * math.pi * u + phase))
                if is_upper:
                    base = (28.0 * strike - 14.0 * (1.0 - strike), sx * (22.0 + 14.0 * strike), -sx * (34.0 + 8.0 * strike))
                    mid = (-18.0 * strike + 12.0 * cw, sx * (10.0 + 8.0 * strike), -sx * 12.0)
                    tip = (-14.0 * strike + 10.0 * sw, sx * 6.0, 0.0)
                else:
                    base = (48.0 * strike - 16.0 * (1.0 - strike), sx * (20.0 + 10.0 * strike), -sx * 24.0)
                    mid = (-22.0 * strike + 14.0 * cw, sx * 10.0 * strike, 0.0)
                    tip = (-16.0 * strike + 10.0 * sw, 0.0, 0.0)
            elif clip in ("web_swing", "wall_crawl"):
                # Grapple upward / climb wide around shoulders — never crossing across Doc Ock's face!
                if is_upper:
                    base = (24.0 + 18.0 * sw, sx * (24.0 + 8.0 * cw), -sx * 38.0)
                    mid = (-12.0 + 16.0 * cw, sx * 10.0 * sw, -sx * 12.0)
                    tip = (14.0 * sw, sx * 6.0, 0.0)
                else:
                    base = (18.0 + 24.0 * cw, sx * 18.0, -sx * 22.0)
                    mid = (-16.0 + 18.0 * cw, sx * 8.0 * sw, 0.0)
                    tip = (14.0 * sw, 0.0, 0.0)
            elif clip in ("stumble", "ko", "boss_stagger"):
                base = (-22.0 * env + 18.0 * sw, sx * 22.0 * cw, -sx * (28.0 * env + 8.0))
                mid = (24.0 * cw, sx * 16.0 * sw, -sx * 10.0)
                tip = (20.0 * sw, 0.0, 0.0)
            else:
                base = (14.0 * sw, sx * (14.0 + 8.0 * cw), -sx * (26.0 if is_upper else 16.0))
                mid = (14.0 * cw, sx * 10.0 * sw, -sx * 6.0)
                tip = (18.0 * sw, 0.0, 0.0)
            for idx, rvec in enumerate((base, mid, mid, tip)):
                bn = f"Tentacle_{corner}_{idx}"
                if bn in bones:
                    p.set_euler(bn, rvec[0], rvec[1], rvec[2])

    # 5. Green Goblin GliderRoot (single source of truth synced rigidly with Hips!)
    if prof.get("archetype") == "goblin" and "GliderRoot" in bones:
        g_pos, g_rx, g_ry, g_rz = _goblin_glider_pose(clip, u, prof)
        p.set_pos("GliderRoot", dx=g_pos[0], dy=g_pos[1], dz=g_pos[2])
        p.set_euler("GliderRoot", rx=g_rx, ry=g_ry, rz=g_rz)

    # 6. The Spot floating portal orb
    if prof.get("archetype") == "the_spot" and "SpotOrb" in bones:
        pulse = 1.0 + 0.14 * s2
        if clip in ("attack", "boss_attack"):
            surge = env
            p.set_pos("SpotOrb", dx=-0.08 + 0.14 * surge, dy=0.04 * surge, dz=0.45 * surge)
            p.set_scale("SpotOrb", 1.0 + 0.55 * surge)
            p.set_euler("SpotOrb", ry=360.0 * u, rz=90.0 * u)
        elif clip == "idle":
            p.set_pos("SpotOrb", dx=-0.04 + 0.03 * s, dy=0.06 * c, dz=0.06 + 0.03 * s2)
            p.set_scale("SpotOrb", pulse)
            p.set_euler("SpotOrb", rx=15.0 * s, ry=360.0 * u)
        elif clip == "run":
            # Orbit orb clearly out-right, slightly forward & at chest/shoulder height so it never hides Spot's face!
            p.set_pos("SpotOrb", dx=-0.10 + 0.04 * s, dy=-0.26 + 0.04 * c2, dz=0.14 + 0.05 * c)
            p.set_scale("SpotOrb", 0.96 + 0.10 * c2)
            p.set_euler("SpotOrb", ry=360.0 * u, rx=20.0 * s)
        elif clip == "slide":
            # SpotOrb is parented to Spine2 (local +0.34y, -0.39x, +0.21z): tuck cleanly right in front of chest!
            s_env = _slide_env(u)
            p.set_pos("SpotOrb", dx=0.24 * s_env, dy=-0.30 * s_env + 0.03 * s2, dz=0.14 * s_env)
            p.set_scale("SpotOrb", 0.84 + 0.08 * s2)
            p.set_euler("SpotOrb", ry=360.0 * u, rx=18.0 * s)
        else:
            p.set_pos("SpotOrb", dx=-0.10 + 0.06 * c, dy=0.08 * s, dz=0.14 + 0.06 * s)
            p.set_scale("SpotOrb", pulse)
            p.set_euler("SpotOrb", rx=180.0 * u, ry=360.0 * u)


# ---------------------------------------------------------------------------
# Blender Action baking helper
# ---------------------------------------------------------------------------

def _apply_pose_to_blender(
    arm_obj: Any,
    rest_mats: dict[str, Matrix],
    rest_mats_inv: dict[str, Matrix],
    pose_state: PoseBuilder,
    frame: int,
) -> None:
    """Write PoseBuilder transforms into Blender pose bones and insert keyframes."""
    for bname, pb in arm_obj.pose.bones.items():
        pb.rotation_mode = "QUATERNION"
        rm = rest_mats[bname]
        rminv = rest_mats_inv[bname]

        if bname in pose_state.rot:
            r_bl = _C_GLTF_TO_BL @ pose_state.rot[bname] @ _C_GLTF_TO_BL_T
            q_local = (rminv @ r_bl @ rm).to_quaternion()
        else:
            q_local = Quaternion((1.0, 0.0, 0.0, 0.0))

        # Keep quaternion sign continuous with previous frame to prevent spin glitches
        if frame > 0:
            prev_q = pb.rotation_quaternion
            if q_local.dot(prev_q) < 0.0:
                q_local.negate()
        pb.rotation_quaternion = q_local
        pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)

        if bname in pose_state.pos:
            v_bl = _C_GLTF_TO_BL @ pose_state.pos[bname]
            pb.location = rminv @ v_bl
        else:
            pb.location = (0.0, 0.0, 0.0)
        pb.keyframe_insert(data_path="location", frame=frame)

        if bname in pose_state.scl:
            pb.scale = pose_state.scl[bname]
        else:
            pb.scale = (1.0, 1.0, 1.0)
        pb.keyframe_insert(data_path="scale", frame=frame)


def _detect_arm_rest_out_deg(arm_obj: Any, bone_name: str, side: int) -> float:
    """Measure the rest arm bone abduction angle (degrees from -Y in glTF space)."""
    bone = arm_obj.data.bones.get(bone_name)
    if bone is None:
        return 45.0
    v_bl = (bone.tail_local - bone.head_local).normalized()
    v_gltf = _C_GLTF_TO_BL_T @ v_bl
    # Angle from straight down (0, -1, 0) in the X-Y plane
    ang = math.degrees(math.atan2(v_gltf.x * side, -v_gltf.y))
    return max(0.0, min(120.0, ang))


def build_all_animations(arm_obj: Any, profile: dict[str, Any] | None = None) -> list[str]:
    """Generate all 19 PLAYABLE_CLIPS (+ 3 VILLAIN_BOSS_CLIPS if requested) on arm_obj.

    Args:
        arm_obj: Blender Armature object in canonical upright A-pose rest pose.
        profile: Optional dict supporting:
            - archetype: 'default' | 'goblin' | 'doc_ock' | 'the_spot' | 'spidey_2099'
            - flip_style: 'default' | 'miles' | 'gwen'
            - include_boss_clips: bool (default False)
            - prop_web_bangle_visible_in_idle_only: bool (default False)
            - coat_physics: bool (default False)
            - waldos: bool (default False)

    Returns:
        List of created Blender Action names.
    """
    if bpy is None:
        raise RuntimeError("build_all_animations must run inside Blender Python.")

    prof = dict(profile or {})
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.fps_base = 1.0

    # Ensure clean pose mode & rest matrices
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    arm_obj.animation_data_clear()
    arm_obj.animation_data_create()

    rest_mats = {b.name: b.matrix_local.to_3x3().normalized() for b in arm_obj.data.bones}
    rest_mats_inv = {k: m.inverted() for k, m in rest_mats.items()}
    bones = set(rest_mats.keys())
    rest_out_l = _detect_arm_rest_out_deg(arm_obj, "LeftUpperArm", 1)
    rest_out_r = _detect_arm_rest_out_deg(arm_obj, "RightUpperArm", -1)
    hips_bone = arm_obj.data.bones.get("Hips")
    if hips_bone is not None:
        h_gltf = _C_GLTF_TO_BL_T @ hips_bone.head_local
        prof["_rest_hip_y"] = float(h_gltf.y)
        glider_bone = arm_obj.data.bones.get("GliderRoot")
        if glider_bone is not None:
            g_gltf = _C_GLTF_TO_BL_T @ glider_bone.head_local
            off = h_gltf - g_gltf
            prof["_glider_offset"] = (float(off.x), float(off.y), float(off.z))

    clip_names = list(PLAYABLE_CLIPS)
    if prof.get("include_boss_clips", False):
        clip_names.extend(VILLAIN_BOSS_CLIPS)

    created: list[str] = []
    for clip in clip_names:
        dur_sec, _is_loop = CLIP_SPECS[clip]
        n_frames = max(2, int(round(dur_sec * FPS)))

        old_act = bpy.data.actions.get(clip)
        if old_act is not None:
            bpy.data.actions.remove(old_act)
        act = bpy.data.actions.new(name=clip)
        act.use_fake_user = True
        arm_obj.animation_data.action = act

        # Reset pose before sampling frame 1
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.location = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

        scene.frame_start = 0
        scene.frame_end = n_frames
        for i in range(n_frames + 1):
            u = i / float(n_frames)
            pb_state = PoseBuilder(rest_arm_out_l=rest_out_l, rest_arm_out_r=rest_out_r)
            _eval_clip(clip, u, pb_state, prof)
            _apply_extras(clip, u, pb_state, prof, bones)
            _apply_pose_to_blender(arm_obj, rest_mats, rest_mats_inv, pb_state, i)

        # Force linear interpolation between densely baked 30 FPS samples (no overshoot!)
        for fcurve in act.fcurves:
            for kp in fcurve.keyframe_points:
                kp.interpolation = "LINEAR"

        act.frame_range = (0.0, float(n_frames))
        created.append(clip)

    # Restore rest pose as idle frame 0 active action for preview convenience
    idle_act = bpy.data.actions.get("idle")
    if idle_act is not None:
        arm_obj.animation_data.action = idle_act
    scene.frame_set(0)
    return created
