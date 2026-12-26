#!/usr/bin/env python3
"""Render multi-pose Three.js WebGL2 contact sheet PNGs for rigged SpiderDash GLBs.

Uses headless Playwright Chromium + SwiftShader + Three.js r175 GLTFLoader & AnimationMixer
so every contact sheet verifies the EXACT materials, normals, WebP/PNG textures, lighting,
skinning deformation, and animation clips as seen in-game.

Usage:
    .venv/bin/python tools/rigging/render_contact_sheet.py <rigged.glb> <out.png> [--ref <ref_front.jpg>] [--char-id <id>]
"""

from __future__ import annotations

import argparse
import functools
import http.server
import io
import json
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
RENDERS_DIR = REPO_ROOT / ".source-models" / "docs" / "renders"
VILLAIN_IDS = {"green_goblin", "the_spot", "doc_ock", "spiderman_2099"}

CELL_W = 360
CELL_H = 440

HTML_TEMPLATE = """<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; overflow: hidden; background: #2d323e; }
  canvas { display: block; }
</style>
<script type="importmap">
{
  "imports": {
    "three": "/node_modules/three/build/three.module.js",
    "three/examples/jsm/": "/node_modules/three/examples/jsm/"
  }
}
</script>
</head>
<body>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const W = __CELL_W__, H = __CELL_H__;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x363b47);

// Studio lighting matching game hero brightness
const hemi = new THREE.HemisphereLight(0xdce8ff, 0x3b3545, 1.35);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff5ea, 2.3);
key.position.set(2.5, 4.0, 3.8);
scene.add(key);
const rim = new THREE.DirectionalLight(0x7cc4ff, 1.35);
rim.position.set(-2.8, 2.2, -3.0);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xffd0e8, 0.75);
fill.position.set(-2.0, 1.5, 2.5);
scene.add(fill);

// Ground grid disc
const grid = new THREE.GridHelper(3.0, 12, 0x626b80, 0x454c5c);
grid.position.y = 0;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(34, W / H, 0.05, 50);

let mixer = null;
let actions = {};
let rootObj = null;
let centerY = 0.9;
let camDist = 3.2;

window.loadModel = async (url) => {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  rootObj = gltf.scene;
  scene.add(rootObj);
  rootObj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rootObj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  centerY = center.y;
  camDist = Math.max(size.y * 2.05, size.x * 1.9, 2.6);

  mixer = new THREE.AnimationMixer(rootObj);
  actions = {};
  for (const clip of gltf.animations) {
    actions[clip.name] = mixer.clipAction(clip);
  }
  const meshInfo = [];
  rootObj.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
      meshInfo.push({
        name: o.name,
        isSkinned: !!o.isSkinnedMesh,
        bones: o.skeleton ? o.skeleton.bones.length : 0,
        alphaMode: o.material ? o.material.transparent : false,
        hasMap: !!(o.material && o.material.map),
        hasNormal: !!(o.material && o.material.normalMap),
        hasRough: !!(o.material && o.material.roughnessMap),
      });
    }
  });
  return {
    clips: gltf.animations.map(c => c.name),
    size: [size.x, size.y, size.z],
    minY: box.min.y,
    meshes: meshInfo,
  };
};

window.renderShot = (clipName, timeNorm, yawDeg, pitchDeg = 6, zoom = 1.0) => {
  if (mixer) {
    mixer.stopAllAction();
    const act = actions[clipName];
    if (act) {
      act.reset();
      act.enabled = true;
      act.setEffectiveWeight(1.0);
      act.play();
      const dur = act.getClip().duration || 1.0;
      mixer.setTime(Math.min(dur * timeNorm, Math.max(dur - 1e-4, 0)));
    }
  }
  const yaw = THREE.MathUtils.degToRad(yawDeg);
  const pitch = THREE.MathUtils.degToRad(pitchDeg);
  const d = camDist * zoom;
  camera.position.set(
    Math.sin(yaw) * Math.cos(pitch) * d,
    centerY + Math.sin(pitch) * d,
    Math.cos(yaw) * Math.cos(pitch) * d
  );
  camera.lookAt(0, centerY * 0.98, 0);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
};

window.__ready = true;
</script>
</body>
</html>
"""

NODE_RUNNER = """
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: cfg.cellW, height: cfg.cellH } });
const logs = [];
page.on('console', m => {
  if (m.type() === 'error' || (m.type() === 'warning' && /THREE/.test(m.text()))) logs.push(m.text());
});
page.on('pageerror', e => logs.push(String(e)));
await page.goto(cfg.pageUrl, { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
const info = await page.evaluate(u => window.loadModel(u), cfg.glbUrl);
const shots = [];
for (const s of cfg.shots) {
  const dataUrl = await page.evaluate(
    ([clip, t, yaw, pitch, zoom]) => window.renderShot(clip, t, yaw, pitch, zoom),
    [s.clip, s.t, s.yaw, s.pitch, s.zoom]
  );
  shots.push({ label: s.label, dataUrl });
}
await browser.close();
fs.writeFileSync(cfg.outJson, JSON.stringify({ info, shots, logs }));
"""


def _serve_root(root: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, format: str, *args: object) -> None:
            pass

    handler = functools.partial(QuietHandler, directory=str(root))
    srv = socketserver.TCPServer(("127.0.0.1", 0), handler)
    srv.allow_reuse_address = True
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, port  # type: ignore[return-value]


def _load_font(size: int = 18) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def render_contact_sheet(
    glb_path: Path | str,
    out_png: Path | str,
    *,
    ref_image: Path | str | None = None,
    char_id: str | None = None,
) -> dict:
    """Render a labelled Three.js WebGL2 multi-pose contact sheet PNG."""
    glb_p = Path(glb_path).resolve()
    out_p = Path(out_png).resolve()
    cid = char_id or glb_p.stem
    is_villain = cid in VILLAIN_IDS

    if ref_image is None:
        cand = RENDERS_DIR / f"{cid}_front.jpg"
        if cand.exists():
            ref_image = cand
    ref_p = Path(ref_image).resolve() if ref_image and Path(ref_image).exists() else None

    shots = [
        {"label": "idle (front)", "clip": "idle", "t": 0.0, "yaw": 0, "pitch": 4, "zoom": 1.0},
        {"label": "idle (3/4)", "clip": "idle", "t": 0.25, "yaw": 36, "pitch": 8, "zoom": 1.0},
        {"label": "run (stride A)", "clip": "run", "t": 0.25, "yaw": 58, "pitch": 6, "zoom": 1.05},
        {"label": "run (stride B)", "clip": "run", "t": 0.75, "yaw": -58, "pitch": 6, "zoom": 1.05},
        {"label": "dodge_right", "clip": "dodge_right", "t": 0.50, "yaw": 22, "pitch": 6, "zoom": 1.08},
        {"label": "jump", "clip": "jump", "t": 0.50, "yaw": 48, "pitch": 4, "zoom": 1.15},
        {"label": "slide", "clip": "slide", "t": 0.45, "yaw": 52, "pitch": 8, "zoom": 1.12},
        {"label": "web_swing", "clip": "web_swing", "t": 0.25, "yaw": 42, "pitch": 4, "zoom": 1.18},
        {"label": "attack", "clip": "attack", "t": 0.54, "yaw": 44, "pitch": 6, "zoom": 1.10},
    ]
    if is_villain:
        shots.append({"label": "boss_attack", "clip": "boss_attack", "t": 0.60, "yaw": 32, "pitch": 8, "zoom": 1.15})

    # Place temporary page & symlink/copy GLB inside repo root so HTTP server can read it cleanly
    with tempfile.TemporaryDirectory(prefix="sd_sheet_", dir=str(REPO_ROOT / "tools" / "rigging" / "work")) as tmp_dir:
        tmp = Path(tmp_dir)
        page_path = tmp / "sheet.html"
        page_path.write_text(HTML_TEMPLATE.replace("__CELL_W__", str(CELL_W)).replace("__CELL_H__", str(CELL_H)))
        local_glb = tmp / glb_p.name
        try:
            local_glb.symlink_to(glb_p)
        except OSError:
            local_glb.write_bytes(glb_p.read_bytes())

        runner_js = tmp / "runner.mjs"
        runner_js.write_text(NODE_RUNNER)
        out_json = tmp / "result.json"

        srv, port = _serve_root(REPO_ROOT)
        try:
            rel_page = page_path.relative_to(REPO_ROOT).as_posix()
            rel_glb = local_glb.relative_to(REPO_ROOT).as_posix()
            cfg = {
                "pageUrl": f"http://127.0.0.1:{port}/{rel_page}",
                "glbUrl": f"http://127.0.0.1:{port}/{rel_glb}",
                "cellW": CELL_W,
                "cellH": CELL_H,
                "shots": shots,
                "outJson": str(out_json),
            }
            cfg_path = tmp / "cfg.json"
            cfg_path.write_text(json.dumps(cfg))
            res = subprocess.run(["node", str(runner_js), str(cfg_path)], cwd=str(REPO_ROOT), text=True, capture_output=True)
            if res.returncode != 0:
                raise RuntimeError(f"Playwright sheet runner failed:\n{res.stdout}\n{res.stderr}")
            data = json.loads(out_json.read_text())
        finally:
            srv.shutdown()
            srv.server_close()

    # Compose labelled grid
    import base64

    tiles: list[tuple[str, Image.Image]] = []
    if ref_p is not None:
        rim = Image.open(ref_p).convert("RGB")
        # Letterbox preserve aspect into CELL_W x CELL_H
        canvas = Image.new("RGB", (CELL_W, CELL_H), (54, 59, 71))
        scale = min(CELL_W / rim.width, CELL_H / rim.height)
        rw, rh = int(rim.width * scale), int(rim.height * scale)
        canvas.paste(rim.resize((rw, rh), Image.LANCZOS), ((CELL_W - rw) // 2, (CELL_H - rh) // 2))
        tiles.append(("SOURCE REF (front)", canvas))

    for s in data["shots"]:
        b64 = s["dataUrl"].split(",", 1)[1]
        im = Image.open(io.BytesIO(base64.b64decode(b64))).convert("RGB")
        tiles.append((s["label"], im))

    cols = 4 if len(tiles) > 9 else 3
    rows = (len(tiles) + cols - 1) // cols
    header_h = 46
    pad = 8
    sheet = Image.new("RGB", (cols * CELL_W + (cols + 1) * pad, header_h + rows * CELL_H + (rows + 1) * pad), (24, 27, 34))
    draw = ImageDraw.Draw(sheet)
    title_font = _load_font(22)
    label_font = _load_font(16)

    info = data["info"]
    size_str = f"{info['size'][0]:.2f}x{info['size'][1]:.2f}x{info['size'][2]:.2f}m"
    draw.text(
        (pad, 10),
        f"{cid}  |  clips: {len(info['clips'])}  |  bbox: {size_str}  |  minY: {info['minY']:.3f}m  |  GL logs: {len(data['logs'])}",
        fill=(240, 244, 255),
        font=title_font,
    )

    for idx, (label, tile) in enumerate(tiles):
        r, c = divmod(idx, cols)
        x = pad + c * (CELL_W + pad)
        y = header_h + pad + r * (CELL_H + pad)
        sheet.paste(tile, (x, y))
        bar_color = (180, 70, 50) if label.startswith("SOURCE") else (20, 24, 32)
        draw.rectangle([x, y, x + CELL_W, y + 26], fill=bar_color)
        draw.text((x + 8, y + 4), label, fill=(255, 255, 255), font=label_font)

    out_p.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_p, "PNG", optimize=True)
    return {"output": str(out_p), "info": info, "logs": data["logs"]}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Render Three.js WebGL2 contact sheet for a rigged GLB.")
    parser.add_argument("glb", help="Path to rigged GLB file")
    parser.add_argument("out_png", help="Output contact sheet PNG path")
    parser.add_argument("--ref", default=None, help="Optional reference front JPG/PNG path")
    parser.add_argument("--char-id", default=None, help="Override character ID")
    args = parser.parse_args(argv)

    # Ensure work dir exists before TemporaryDirectory
    (REPO_ROOT / "tools" / "rigging" / "work").mkdir(parents=True, exist_ok=True)
    res = render_contact_sheet(args.glb, args.out_png, ref_image=args.ref, char_id=args.char_id)
    print(json.dumps({"output": res["output"], "clips": len(res["info"]["clips"]), "logs": res["logs"]}))
    if res["logs"]:
        print("Warnings/Errors:", res["logs"], file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
