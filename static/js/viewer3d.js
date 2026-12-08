/**
 * viewer3d.js — Three.js viewer for the 5 ModelNet40 chair meshes.
 *
 * Geometry comes straight from /api/mesh/<id> (vertices + triangle indices)
 * and is turned into an indexed BufferGeometry. Each mesh is rotated Z-up ->
 * Y-up, centered at the origin, and uniformly scaled so its largest
 * dimension equals TARGET_SIZE — so every chair frames the same way even
 * though their raw unitless coordinates differ (e.g. 31 vs 43 units tall).
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const TARGET_SIZE = 2.0;          // largest bbox side after normalization
const container = document.getElementById("viewer3d");
const select = document.getElementById("mesh-select");
const wireToggle = document.getElementById("toggle-wireframe");
const rotateToggle = document.getElementById("toggle-rotate");
const resetBtn = document.getElementById("reset-view");
const statusEl = document.getElementById("viewer-status");
const statsEl = document.getElementById("mesh-stats");

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const geometryCache = new Map();  // mesh_id -> parsed JSON (avoid refetching)
let meshMeta = [];

/* ---------------- Scene setup ---------------- */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
const HOME = new THREE.Vector3(2.6, 1.8, 3.2);
camera.position.copy(HOME);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.autoRotate = rotateToggle.checked;
controls.autoRotateSpeed = 1.6;
controls.minDistance = 1;
controls.maxDistance = 12;

// Lighting: soft ambient + hemisphere fill + key directional + rim light.
scene.add(new THREE.AmbientLight(0xffffff, 0.45));
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.5));
const key = new THREE.DirectionalLight(0xffffff, 1.4);
key.position.set(3, 5, 4);
scene.add(key);
const rim = new THREE.DirectionalLight(0xffffff, 0.5);
rim.position.set(-4, 2, -3);
scene.add(rim);

// Floor grid at the chair's base (y = -TARGET_SIZE/2 after normalization).
const grid = new THREE.GridHelper(4, 16);
grid.material.transparent = true;
grid.material.opacity = 0.35;
scene.add(grid);

const material = new THREE.MeshStandardMaterial({
  roughness: 0.55,
  metalness: 0.05,
  flatShading: true,          // crisp CAD facets; no per-vertex normals needed
  side: THREE.DoubleSide,     // ModelNet winding is not always consistent
});
let currentMesh = null;

function applyTheme() {
  scene.background = new THREE.Color(css("--viewer-bg") || "#eef0f3");
  material.color.set(css("--mesh") || "#8a94a6");
  grid.material.color?.set?.(css("--baseline") || "#c3c2b7");
}

/* ---------------- Geometry ---------------- */
function buildGeometry(data) {
  const pos = new Float32Array(data.vertices.length * 3);
  data.vertices.forEach((v, i) => pos.set(v, i * 3));
  const idx = new Uint32Array(data.faces.length * 3);
  data.faces.forEach((f, i) => idx.set(f, i * 3));

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));

  // ModelNet is Z-up; Three.js is Y-up.
  geom.rotateX(-Math.PI / 2);

  // Center at (0,0,0), then scale uniformly to TARGET_SIZE.
  geom.computeBoundingBox();
  const box = geom.boundingBox;
  const center = box.getCenter(new THREE.Vector3());
  geom.translate(-center.x, -center.y, -center.z);
  const size = box.getSize(new THREE.Vector3());
  const s = TARGET_SIZE / Math.max(size.x, size.y, size.z);
  geom.scale(s, s, s);

  geom.computeVertexNormals();
  geom.computeBoundingBox();
  return geom;
}

async function loadMesh(id) {
  statusEl.textContent = `Loading ${id}…`;
  try {
    let data = geometryCache.get(id);
    if (!data) {
      const res = await fetch(`/api/mesh/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
      geometryCache.set(id, data);
    }
    if (currentMesh) {
      scene.remove(currentMesh);
      currentMesh.geometry.dispose();
    }
    const geom = buildGeometry(data);
    currentMesh = new THREE.Mesh(geom, material);
    scene.add(currentMesh);
    grid.position.y = geom.boundingBox.min.y;   // chair sits on the grid
    renderStats(meshMeta.find((m) => m.id === id) || data.meta);
    statusEl.textContent = "";
  } catch (err) {
    console.error(err);
    statusEl.textContent = `Could not load ${id}: ${err.message}`;
  }
}

/* ---------------- Measurements card ---------------- */
const fmt = d3.format(",");
function renderStats(m) {
  const set = (k, html) => { statsEl.querySelector(`[data-k="${k}"]`).innerHTML = html; };
  set("object_id", m.object_id ?? "not in catalog");
  set("object_path", m.object_path ?? "—");
  set("split", m.split ?? "—");
  set("vertex_count", fmt(m.vertex_count));
  set("face_count", fmt(m.face_count));
  set("bounding_box", m.bounding_box.map((v) => v.toFixed(2)).join(" × ") +
    ' <span class="muted" style="font-weight:400">(unitless)</span>');
  set("is_watertight", m.is_watertight
    ? '<span class="badge yes">✓ Yes</span>'
    : '<span class="badge no">✕ No</span>');
}

/* ---------------- Resize + render loop ---------------- */
function resize() {
  const w = container.clientWidth, h = container.clientHeight;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(container);

renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

/* ---------------- UI wiring ---------------- */
wireToggle.addEventListener("change", () => { material.wireframe = wireToggle.checked; });
rotateToggle.addEventListener("change", () => { controls.autoRotate = rotateToggle.checked; });
resetBtn.addEventListener("click", () => {
  camera.position.copy(HOME);
  controls.target.set(0, 0, 0);
  controls.update();
});
select.addEventListener("change", () => loadMesh(select.value));
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

/* ---------------- Boot ---------------- */
(async function init() {
  applyTheme();
  resize();
  try {
    const res = await fetch("/api/meshes");
    const payload = await res.json();
    meshMeta = payload.meshes;
    select.innerHTML = meshMeta
      .map((m) => `<option value="${m.id}">${m.id} (${m.split ?? "?"})</option>`)
      .join("");
    if (meshMeta.length) await loadMesh(meshMeta[0].id);
    const note = document.getElementById("mesh-note");
    if (note && payload.note) note.textContent = payload.note + ".";
  } catch (err) {
    console.error(err);
    statusEl.textContent = "Could not load mesh list.";
  }
})();
