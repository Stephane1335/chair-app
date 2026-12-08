"""
CPS 5745 Data Visualization — "Meshes and Related Data"

Flask backend that links 5 ModelNet40 chair meshes (synthetic CAD geometry,
unitless coordinates) with the cleaned IKEA Saudi Arabia furniture catalog
(real-world dimensions in cm, prices in SAR) on one dashboard page.

Routes
------
GET /                     -> dashboard page (templates/index.html)
GET /api/meshes           -> metadata for every chair mesh
GET /api/mesh/<mesh_id>   -> raw geometry (vertices + faces) for Three.js
GET /api/data             -> IKEA records + dataset documentation

Every mesh statistic (counts, bounding box, watertight flag) is computed from
the JSON geometry at startup, so `trimesh` is NOT needed at runtime.
"""

import json
import math
import os
from collections import Counter
from pathlib import Path

import pandas as pd
from flask import Flask, abort, jsonify, render_template

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
MESH_DIR = DATA_DIR / "meshes"
MODELNET_META_CSV = DATA_DIR / "metadata_modelnet40.csv"
IKEA_CSV = DATA_DIR / "cleaned_ikea_furniture.csv"

UNITS_NOTE = (
    "ModelNet40 coordinates are normalized/unitless and do not represent "
    "real-world physical dimensions"
)

# Documentation returned alongside the IKEA records by /api/data.
IKEA_METADATA = {
    "title": "IKEA Saudi Arabia Furniture Catalog",
    "kaggle_url": "https://www.kaggle.com/datasets/ahmedkallam/ikea-sa-furniture-web-scraping",
    "license": "CC0: Public Domain",
    "download_date": "2026-12-08",
    "row_count": "1,602 cleaned records (181 Chairs)",
    "column_units": "price (SAR), depth (cm), height (cm), width (cm)",
    "cleaning_steps": (
        "Removed Unnamed: 0 index column, deduplicated 3,694 raw rows down to "
        "2,962 unique item_ids, dropped records missing physical dimensions "
        "(depth, height, width) leaving 1,602 complete rows, normalized text "
        "whitespace, and derived has_discount from old_price."
    ),
}

app = Flask(__name__)


# --------------------------------------------------------------------------
# Mesh helpers
# --------------------------------------------------------------------------
def is_watertight(vertices, faces, decimals=8):
    """Edge-manifold watertight test (mirrors trimesh's definition).

    Duplicate vertices are first merged by rounded position (as trimesh does
    on load); the mesh is watertight when every undirected edge is shared by
    exactly two triangles.
    """
    index_of, remap = {}, []
    for v in vertices:
        key = tuple(round(c, decimals) for c in v)
        remap.append(index_of.setdefault(key, len(index_of)))

    edge_use = Counter()
    for a, b, c in faces:
        a, b, c = remap[a], remap[b], remap[c]
        for u, w in ((a, b), (b, c), (c, a)):
            edge_use[(min(u, w), max(u, w))] += 1
    return bool(edge_use) and all(n == 2 for n in edge_use.values())


def load_modelnet_metadata():
    """Map object_id -> {split, object_path, class} from the official catalog."""
    meta = pd.read_csv(MODELNET_META_CSV)
    return meta.set_index("object_id").to_dict(orient="index")


def load_meshes():
    """Read every mesh JSON once, compute its stats, and match the catalog."""
    catalog = load_modelnet_metadata()
    meshes = {}
    for path in sorted(MESH_DIR.glob("*.json")):
        with path.open() as fh:
            raw = json.load(fh)

        # The Colab export uses `model_id` / `triangles`; accept common aliases.
        mesh_id = raw.get("model_id") or raw.get("id") or path.stem
        vertices = raw["vertices"]
        faces = raw.get("triangles") or raw.get("faces")

        mins = [min(v[i] for v in vertices) for i in range(3)]
        maxs = [max(v[i] for v in vertices) for i in range(3)]
        extent = [round(hi - lo, 4) for lo, hi in zip(mins, maxs)]

        row = catalog.get(mesh_id, {})
        meshes[mesh_id] = {
            "geometry": {"vertices": vertices, "faces": faces},
            "meta": {
                "id": mesh_id,
                "object_id": mesh_id if row else None,
                "class": row.get("class", raw.get("category")),
                "split": row.get("split"),
                "object_path": row.get("object_path"),
                "vertex_count": len(vertices),
                "face_count": len(faces),
                "bounding_box": extent,  # [x, y, z] extents, unitless
                "bounding_box_min": [round(m, 4) for m in mins],
                "bounding_box_max": [round(m, 4) for m in maxs],
                "is_watertight": is_watertight(vertices, faces),
                "up_axis": "z",  # ModelNet OFF files are Z-up
                "source_file": path.name,
                "note": UNITS_NOTE,
            },
        }
    return meshes


def load_ikea():
    """Load the cleaned IKEA CSV as JSON-safe records."""
    df = pd.read_csv(IKEA_CSV)
    df["item_id"] = df["item_id"].astype(str)
    records = df.to_dict(orient="records")
    # Replace any NaN with None so the JSON stays valid.
    for rec in records:
        for k, v in rec.items():
            if isinstance(v, float) and math.isnan(v):
                rec[k] = None
    return df, records


# Load everything once at import time (files are small, ~0.5 MB total).
MESHES = load_meshes()
IKEA_DF, IKEA_RECORDS = load_ikea()


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/meshes")
def api_meshes():
    return jsonify(
        {
            "source": "ModelNet40 (Princeton) — chair class",
            "note": UNITS_NOTE,
            "meshes": [m["meta"] for m in MESHES.values()],
        }
    )


@app.route("/api/mesh/<mesh_id>")
def api_mesh(mesh_id):
    mesh = MESHES.get(mesh_id)
    if mesh is None:
        abort(404, description=f"Unknown mesh id: {mesh_id}")
    return jsonify({"id": mesh_id, **mesh["geometry"], "meta": mesh["meta"]})


@app.route("/api/data")
def api_data():
    counts = IKEA_DF["category"].value_counts()
    return jsonify(
        {
            "metadata": {
                **IKEA_METADATA,
                "actual_rows": int(len(IKEA_DF)),
                "actual_chairs": int(counts.get("Chairs", 0)),
                "categories": sorted(counts.index.tolist()),
                "columns": IKEA_DF.columns.tolist(),
            },
            "records": IKEA_RECORDS,
        }
    )


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)
