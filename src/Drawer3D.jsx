import { useEffect, useRef, useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { slotKey, layerLayout } from "./drawers.js";

// 3D picture of one drawer pulled out of a white cabinet, with a red box for every filled spot.
// Boxes that match the search rise up and turn gold; boxes taken out show as see-through ghosts.
// three.js is loaded only when this is first shown, so the rest of the app stays fast.

const LANE_W = 1.07, BOX_D = 0.39, BOX_H = 0.3;
const GAP = 0.09; // space between layers, with a purple sheet in it, so two layers read as two layers
const LH = BOX_H + GAP;
const TEXT_TURN = Math.PI / 2;
const K = 3; // box labels are drawn 3× larger than their layout size so the numbers stay sharp
let ANISO = 1; // sharper labels seen at an angle (set from the device once three.js is loaded)

// tall = a box standing with its long side front → back (rows across the drawer)
function boxTop(THREE, code, hex, hi, tall = false, turn = false) {
  const c = document.createElement("canvas");
  const W = tall ? 96 : 256, Hh = tall ? 256 : 96;
  c.width = W * K; c.height = Hh * K;
  const x = c.getContext("2d");
  x.scale(K, K);
  x.fillStyle = hi ? "#EF9F27" : "#A32D2D"; x.fillRect(0, 0, W, Hh);
  x.fillStyle = "#3a3a3a"; x.fillRect(tall ? 16 : 22, tall ? 22 : 16, tall ? 64 : 212, tall ? 212 : 64);
  x.fillStyle = hex ? "#" + hex : "#E9E4DA";
  (tall ? [[48, 62], [48, 194]] : [[62, 48], [194, 48]]).forEach(([cx, cy]) => { x.beginPath(); x.arc(cx, cy, 24, 0, 7); x.fill(); });
  const mx = W / 2, my = Hh / 2;
  x.fillStyle = "#fff"; x.beginPath(); x.arc(mx, my, 38, 0, 7); x.fill();
  x.fillStyle = hi ? "#412402" : "#111";
  x.font = `bold ${code.length > 4 ? 22 : 30}px sans-serif`; x.textAlign = "center"; x.textBaseline = "middle";
  x.save(); x.translate(mx, my + (tall ? 0 : 2)); if (turn) x.rotate(TEXT_TURN); x.fillText(code, 0, 0); x.restore();
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = ANISO;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function frontLabel(THREE, name) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 64;
  const x = c.getContext("2d");
  x.fillStyle = "#F4F4F2"; x.fillRect(0, 0, 128, 64);
  x.fillStyle = "#C0392B"; x.font = "bold 34px sans-serif"; x.fillText(name, 12, 44);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function Drawer3D({ drawer, slots, hits, hexOf, layer = 1, height = 340, label = "", onPick }) {
  const box = useRef(null);
  const api = useRef(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const [ready, setReady] = useState(false);

  // set up the scene once
  useEffect(() => {
    let dead = false, cleanup = () => {};
    import("three").then((THREE) => {
      if (dead || !box.current) return;
      const el = box.current;
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
      const ren = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      ren.setPixelRatio(Math.min(3, window.devicePixelRatio || 1));
      ANISO = ren.capabilities.getMaxAnisotropy?.() || 1;
      el.appendChild(ren.domElement);
      ren.domElement.style.display = "block";
      scene.add(new THREE.AmbientLight(0xffffff, 1.9));
      const dl = new THREE.DirectionalLight(0xffffff, 1.6);
      dl.position.set(-3, 9, 6);
      scene.add(dl);
      const root = new THREE.Group();
      scene.add(root);
      const view = { ry: -0.22, rx: 0, base: -0.22 };

      let raf = 0, moving = 0;
      const frame = () => {
        raf = 0;
        let busy = false;
        const s = api.current;
        if (s?.tray) { const dz = s.trayTarget - s.tray.position.z; if (Math.abs(dz) > 0.002) { s.tray.position.z += dz * 0.1; busy = true; } }
        for (const b of s?.boxes || []) { const dy = b.target - b.mesh.position.y; if (Math.abs(dy) > 0.002) { b.mesh.position.y += dy * 0.15; busy = true; } }
        // the chosen color: an arrow bobbing above it and the box glowing on and off, until the search changes
        if (s?.marks?.length) {
          const t = performance.now() / 1000;
          for (const m of s.marks) {
            m.arrow.material.opacity = 0.55 + 0.4 * Math.sin(t * 5);
            m.box.mesh.position.y = m.box.target + Math.sin(t * 4) * 0.06;
            m.side.emissive.setRGB(0.55 + 0.35 * Math.sin(t * 5), 0.35 + 0.22 * Math.sin(t * 5), 0);
          }
          busy = true;
        }
        root.rotation.y = view.ry; root.rotation.x = view.rx;
        // turned away from the straight-on view: the cabinet and drawer walls fade so the layers show from the side
        if (s?.fadeMats) {
          const off = Math.abs(view.ry - view.base) + Math.abs(view.rx) * 1.5;
          const k = Math.max(0, Math.min(1, (off - 0.12) / 0.4));
          for (const m of s.fadeMats) { m.opacity = 1 - 0.85 * k; m.depthWrite = k < 0.05; }
          for (const m of s.sheetMats || []) m.opacity = 0.35 + 0.55 * k;
        }
        ren.render(scene, cam);
        if (busy || moving > 0) { moving = Math.max(0, moving - 1); kick(); }
      };
      const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

      const size = () => {
        const w = el.clientWidth || 300;
        ren.setSize(w, height);
        cam.aspect = w / height;
        cam.updateProjectionMatrix();
        kick();
      };
      const ro = new ResizeObserver(size);
      ro.observe(el);

      let drag = null, start = null;
      const down = (e) => { drag = { x: e.clientX, y: e.clientY }; start = drag; el.setPointerCapture?.(e.pointerId); };
      const move = (e) => {
        if (!drag) return;
        view.ry = Math.max(view.base - 1.2, Math.min(view.base + 1.2, view.ry + (e.clientX - drag.x) * 0.01));
        view.rx = Math.max(-0.35, Math.min(0.4, view.rx + (e.clientY - drag.y) * 0.005));
        drag = { x: e.clientX, y: e.clientY };
        kick();
      };
      // a tap (not a drag) on a box picks that color
      const ray = new THREE.Raycaster();
      const up = (e) => {
        const tap = start && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) < 8;
        drag = null; start = null;
        const s = api.current;
        if (!tap || !s || !pickRef.current) return;
        const r = el.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
        const hit = ray.intersectObjects(s.boxes.filter((b) => !b.ghost).map((b) => b.mesh), false)[0];
        const b = hit && s.boxes.find((x) => x.mesh === hit.object);
        if (b) pickRef.current(b.slot);
      };
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", () => { drag = null; start = null; });

      api.current = { THREE, scene, root, cam, kick, view, size, boxes: [], tray: null, trayTarget: 0, parts: [] };
      size();
      setReady(true);
      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        el.removeEventListener("pointerdown", down);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
        scene.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
        ren.dispose();
        ren.domElement.remove();
        api.current = null;
      };
    });
    return () => { dead = true; cleanup(); };
  }, [height]);

  // cabinet + drawer (rebuilt when the drawer or its size changes)
  const shape = drawer ? `${drawer.name}|${drawer.lanes}|${drawer.depth}|${drawer.layers}|${JSON.stringify(drawer.layer_cfg || {})}` : "";
  useEffect(() => {
    const s = api.current;
    if (!ready || !s || !drawer) return;
    const { THREE, root } = s;
    s.parts.forEach((o) => { root.remove(o); o.traverse((m) => { m.geometry?.dispose(); [].concat(m.material || []).forEach((x) => { x.map?.dispose(); x.dispose(); }); }); });
    s.parts = []; s.boxes = [];
    const white = new THREE.MeshPhongMaterial({ color: 0xf4f4f2, shininess: 90, specular: 0x555555 });
    const steel = new THREE.MeshPhongMaterial({ color: 0xb8b8b8, shininess: 120, specular: 0xffffff });
    const inner = new THREE.MeshLambertMaterial({ color: 0xfafaf8 });
    const wall = new THREE.MeshLambertMaterial({ color: 0xfafaf8, transparent: true });
    white.transparent = true;
    s.fadeMats = [white, wall];
    const W = drawer.lanes * LANE_W + 0.3, D = drawer.depth * BOX_D + 0.4, Hh = drawer.layers * LH + 0.55;
    const add = (o) => { root.add(o); s.parts.push(o); return o; };

    const body = add(new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, Hh + 2.4, D + 0.3), white));
    body.position.set(0, 0.6, -(D + 0.3) / 2);
    const upper = add(new THREE.Group());
    const uf = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 1.5, 0.16), white);
    upper.add(uf);
    const handle = (g, y) => {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, Math.min(2.4, W * 0.45), 16), steel);
      bar.rotation.z = Math.PI / 2; bar.position.set(0, y, 0.38); g.add(bar);
      [-0.4, 0.4].forEach((k) => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 10), steel); p.rotation.x = Math.PI / 2; p.position.set(k * Math.min(2.4, W * 0.45), y, 0.23); g.add(p); });
    };
    handle(upper, 0.25);
    upper.position.set(0, Hh / 2 + 0.85, 0.08);

    const tray = add(new THREE.Group());
    // the front sits a little low so the row of boxes right behind it stays visible from above
    const front = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, Hh, 0.16), white);
    front.position.y = -0.3;
    tray.add(front);
    handle(tray, -0.35);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), new THREE.MeshBasicMaterial({ map: frontLabel(THREE, drawer.name) }));
    lab.position.set(-W / 2 + 0.5, -Hh / 2, 0.085);
    tray.add(lab);
    const floorY = -Hh / 2 + 0.08;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.06, D), inner);
    // a thin purple sheet between layers (matches the purple "Bottom layer" button)
    s.sheetMats = [];
    for (let l = 1; l < drawer.layers; l++) {
      const m = new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false });
      const sh = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.04, D - 0.1), m);
      sh.position.set(0, -Hh / 2 + 0.08 + 0.03 + (drawer.layers - l) * LH - GAP / 2, -D / 2 - 0.1);
      tray.add(sh);
      s.sheetMats.push(m);
    }
    floor.position.set(0, floorY, -D / 2 - 0.1);
    tray.add(floor);
    [-W / 2, W / 2].forEach((x) => { const sd = new THREE.Mesh(new THREE.BoxGeometry(0.06, Hh * 0.8, D), wall); sd.position.set(x, floorY + Hh * 0.4, -D / 2 - 0.1); tray.add(sd); });
    const back = new THREE.Mesh(new THREE.BoxGeometry(W, Hh * 0.8, 0.06), wall);
    back.position.set(0, floorY + Hh * 0.4, -D - 0.1);
    tray.add(back);
    tray.position.set(0, 0, 0.08);
    s.tray = tray; s.trayTarget = D + 0.1; s.floorY = floorY; s.W = W; s.D = D;

    // camera looking down into the open drawer, like standing in front of it
    // turned = a "rows across" layer, shown turned 90° to the left (back of the drawer on the left,
    // handle on the right, each row read top → bottom), the same way the drawer map is drawn
    s.frame = (turned) => {
      const far = Math.max(W, D) * 1.05 + 1.2;
      if (turned) {
        s.cam.position.set(D * 0.55, far * 1.25, W * 0.5 + far * 0.3);
        s.cam.lookAt(D * 0.55, floorY - 0.3, 0.35);
        s.view.base = Math.PI / 2;
      } else {
        s.cam.position.set(W * 0.1, far * 1.0, D + far * 0.62);
        s.cam.lookAt(0, floorY - 0.6, D * 0.5);
        s.view.base = -0.22;
      }
      s.view.ry = s.view.base; s.view.rx = 0;
      s.turned = turned;
      s.kick();
    };
    s.frame(false);
    s.kick();
  }, [ready, shape]); // eslint-disable-line react-hooks/exhaustive-deps

  // boxes (rebuilt when spots, matches or colors change)
  const hitKey = [...hits].sort().join(",");
  const slotSig = slots.map((x) => slotKey(x) + x.code + (x.taken ? "t" : "")).sort().join(",");
  useEffect(() => {
    const s = api.current;
    if (!ready || !s || !s.tray || !drawer) return;
    const { THREE, tray } = s;
    s.boxes.forEach((b) => { tray.remove(b.mesh); b.mesh.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => { m.map?.dispose(); m.dispose(); }); }); });
    (s.marks || []).forEach((m) => { tray.remove(m.arrow); m.arrow.geometry.dispose(); m.arrow.material.dispose(); });
    s.boxes = []; s.marks = [];
    const focus = slots.some((x) => hits.has(slotKey(x))); // something is chosen: dim everything else
    const hitSpots = new Set(slots.filter((x) => hits.has(slotKey(x))).map((x) => `${x.lane}|${x.pos}`));
    const lowestHit = new Map(); // lane|pos -> deepest layer with a match (boxes above it get out of the way)
    slots.forEach((x) => { if (hits.has(slotKey(x))) lowestHit.set(`${x.lane}|${x.pos}`, Math.max(lowestHit.get(`${x.lane}|${x.pos}`) || 0, x.layer)); });
    const turned = false; // every layer is seen from the handle side
    if (s.turned !== turned) s.frame(turned);
    const inW = s.W - 0.2, inD = s.D - 0.2;
    // where a spot sits on the drawer floor: [x, z, width, depth, standing]
    const place = (x) => {
      const L = layerLayout(drawer, x.layer);
      if (L.type === "rows") {
        // lanes left → right with box 1 at the back, plus a narrow side lane on the right
        // (boxes standing long side front → back, each as long as `per / front` boxes)
        const sw = L.front ? BOX_D : 0, lw = (inW - sw) / L.rows, back = -0.2 - inD;
        if (x.lane > L.rows) { if (x.pos > L.front) return null; const fl = inD / L.front; return [inW / 2 - sw / 2, back + (x.pos - 0.5) * fl, sw, fl, true]; }
        if (x.pos > L.per) return null;
        const dp = inD / L.per;
        return [-inW / 2 + (x.lane - 0.5) * lw, back + (x.pos - 0.5) * dp, lw, dp, false];
      }
      if (x.lane > L.lanes || x.pos > L.depth) return null;
      return [(x.lane - (L.lanes + 1) / 2) * LANE_W, -0.3 - (x.pos - 1) * BOX_D, LANE_W, BOX_D, false];
    };
    for (const x of slots) {
      const at = x.layer <= drawer.layers ? place(x) : null;
      if (!at) continue;
      const hi = hits.has(slotKey(x));
      const spot = `${x.lane}|${x.pos}`;
      const above = hitSpots.has(spot) && !hi && x.layer < (lowestHit.get(spot) || 0);
      const lifted = x.layer < layer; // looking at a lower layer: the layers above are lifted off, see-through
      const ghost = x.taken || above || lifted;
      const dim = focus && !hi && !ghost;
      const side = new THREE.MeshLambertMaterial({ color: hi ? 0xffc23d : dim ? 0x6b4a4a : x.layer > 1 ? 0x6e1818 : 0x9e2424, transparent: ghost, opacity: lifted ? 0.07 : ghost ? 0.18 : 1, depthWrite: !ghost });
      const top = new THREE.MeshBasicMaterial({ map: boxTop(THREE, x.code, hexOf(x.code), hi, at[4], false), color: dim ? 0x707070 : 0xffffff, transparent: ghost, opacity: lifted ? 0.1 : ghost ? 0.25 : 1, depthWrite: !ghost });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(at[2] - 0.05, BOX_H, at[3] - 0.03), [side, side, top, side, side, side]);
      const base = s.floorY + 0.03 + BOX_H / 2 + (drawer.layers - x.layer) * LH;
      const lift = hi ? 0.45 + (x.layer - 1) * LH : 0; // a match in a lower layer rises above the top layer
      mesh.position.set(at[0], base, at[1]);
      tray.add(mesh);
      const entry = { mesh, slot: x, ghost, target: base + (lifted ? 1.6 : hi ? (x.layer === layer ? 0.45 : lift) : 0) };
      s.boxes.push(entry);
      if (hi) {
        // white outline + a glowing gold halo on the floor around the box
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0xffffff })));
        const arrow = new THREE.Mesh(new THREE.PlaneGeometry(at[2] + 0.3, at[3] + 0.3), new THREE.MeshBasicMaterial({ color: 0xffb300, transparent: true, opacity: 0.8, depthWrite: false }));
        arrow.rotation.x = -Math.PI / 2;
        arrow.position.set(at[0], s.floorY + 0.05 + (drawer.layers - x.layer) * LH, at[1]);
        tray.add(arrow);
        s.marks.push({ arrow, box: entry, side });
      }
    }
    s.kick();
  }, [ready, shape, hitKey, slotSig, hexOf, layer]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { const s = api.current; if (s) { s.view.ry = s.view.base; s.view.rx = 0; s.kick(); } };

  return (
    <div className="relative rounded-2xl bg-brand-warmIvory border border-brand-borderLight overflow-hidden" style={{ touchAction: "none", cursor: "grab" }}>
      <div ref={box} style={{ height }} />
      {!ready && <div className="absolute inset-0 flex items-center justify-center text-brand-softSlate"><Loader2 className="animate-spin" /></div>}
      <button onClick={reset} aria-label="Reset view" className="absolute top-2 right-2 w-9 h-9 rounded-full bg-white/90 border border-brand-borderLight flex items-center justify-center text-brand-softSlate">
        <RotateCcw size={16} />
      </button>
      {label && <p className="absolute top-2 left-2 right-14 px-2.5 py-1.5 rounded-xl bg-amber-400 text-amber-950 text-sm font-black shadow pointer-events-none truncate">{label}</p>}
      <p className="absolute bottom-2 left-3 text-[11px] text-brand-softSlate pointer-events-none">Drag to turn · tap a box to find it</p>
    </div>
  );
}
