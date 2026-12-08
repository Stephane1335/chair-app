# Chairs, Two Ways — Meshes and Related Data

**CPS 5745 Data Visualization project.** A single-page Flask dashboard that places
five **ModelNet40** chair meshes (interactive Three.js viewer) next to the cleaned
**IKEA Saudi Arabia** furniture catalog (two linked D3.js v7 charts).

The two sources share a **theme**, not rows. ModelNet40 meshes are synthetic CAD
geometry in unitless coordinates. IKEA records are real products with dimensions
in centimetres and prices in Saudi riyals. The dashboard never joins a mesh to an
IKEA product, and it never converts mesh coordinates to physical units.

---

## Project structure

```
cps5745-chairs-app/
├── app.py                     # Flask backend + JSON API
├── requirements.txt           # flask, pandas, gunicorn
├── templates/index.html       # single-page dashboard
├── static/
│   ├── css/style.css          # light/dark themed styles
│   └── js/
│       ├── viewer3d.js        # Three.js mesh viewer (ES module)
│       └── charts.js          # D3.js v7 bar + scatter charts
└── data/
    ├── meshes/chair_08xx.json # 5 exported ModelNet40 meshes
    ├── metadata_modelnet40.csv
    └── cleaned_ikea_furniture.csv
```

Three.js 0.160.0 (jsDelivr) and D3 7.9.0 (cdnjs) load from CDNs, so the app needs
no Node build step. The app uses no credentials or API keys.

---

## Run locally

```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py                      # http://localhost:5000
```

To use a different port, run `PORT=8080 python app.py`. Set `FLASK_DEBUG=1` to
turn on auto-reload.

To run under a production server:

```bash
gunicorn app:app --bind 0.0.0.0:${PORT:-5000}
```

### Preview in Google Colab

```python
!pip install -q flask pandas
import subprocess, os
os.environ["PORT"] = "5000"
subprocess.Popen(["python", "app.py"])
from google.colab import output
output.serve_kernel_port_as_iframe(5000, height=900)
```

---

## Deployment

The app binds to `0.0.0.0` and reads `PORT` from the environment, which is what
Render and Railway expect.

**Render** (Web Service)
1. Push this folder, including `data/`, to a GitHub repository.
2. In Render, choose **New → Web Service** and select the repository.
3. Set **Build command** to `pip install -r requirements.txt`.
4. Set **Start command** to `gunicorn app:app --bind 0.0.0.0:$PORT`.

**Railway**
1. Create a **New Project** from your GitHub repository.
2. Railway detects Python from `requirements.txt` on its own.
3. Set the start command to `gunicorn app:app --bind 0.0.0.0:$PORT`, either in
   the service settings or in a `Procfile` containing
   `web: gunicorn app:app --bind 0.0.0.0:$PORT`.

---

## API

| Route | Returns |
|---|---|
| `GET /` | Dashboard page |
| `GET /api/meshes` | Metadata for all 5 meshes: `id`, `object_id`, `split`, `object_path`, `vertex_count`, `face_count`, `bounding_box` [x, y, z], `is_watertight`, and `note` |
| `GET /api/mesh/<mesh_id>` | `vertices` (`[[x,y,z], …]`) and `faces` (`[[i,j,k], …]` triangle indices) for Three.js `BufferGeometry`, plus `meta` |
| `GET /api/data` | `records` (all 1,602 IKEA rows) plus `metadata` (title, Kaggle URL, license, download date, row count, units, cleaning steps, categories) |

The meshes `note` reads: *"ModelNet40 coordinates are normalized/unitless and do
not represent real-world physical dimensions."*

---

## Data documentation

### 1. ModelNet40 chair meshes (`data/meshes/*.json`)

- **Source:** ModelNet40, Princeton Vision & Robotics
  (<https://modelnet.cs.princeton.edu/>). These are CAD models from the `chair`
  class.
- **Export:** a Colab notebook converted the original `.off` files to JSON.
- **JSON keys in each file:**
  - `model_id`
  - `category`
  - `vertices` (a list of `[x, y, z]`)
  - `triangles` (a list of `[i, j, k]` vertex indices)
  - `coordinate_units`, set to `"source model units; physical scale is not established"`
- **Fields computed by `app.py` at startup:** the exported files do not include
  these, so `app.py` derives them from the geometry.
  - `vertex_count` and `face_count`
  - `bounding_box`: the extents along X, Y and Z
  - `is_watertight`: duplicate vertices are merged by position (rounded to 8
    decimals), and the mesh counts as watertight only if every edge is shared by
    exactly two triangles. This follows trimesh's definition, so the app does not
    need trimesh at runtime.
- **Catalog match:** each `model_id` is looked up by `object_id` in
  `data/metadata_modelnet40.csv` (columns `object_id,class,split,object_path`).

| object_id | split | object_path | vertices | faces | bbox X × Y × Z (unitless) | watertight |
|---|---|---|---:|---:|---|---|
| chair_0866 | train | chair/train/chair_0866.off | 2,585 | 2,864 | 24.41 × 23.73 × 31.21 | No |
| chair_0869 | train | chair/train/chair_0869.off | 1,116 | 1,374 | 21.60 × 22.92 × 29.70 | No |
| chair_0884 | train | chair/train/chair_0884.off | 453 | 688 | 20.90 × 24.13 × 41.00 | No |
| chair_0885 | train | chair/train/chair_0885.off | 1,537 | 1,448 | 20.01 × 20.30 × 42.94 | No |
| chair_0886 | train | chair/train/chair_0886.off | 3,062 | 2,408 | 31.75 × 36.08 × 41.05 | No |

None of the five meshes is watertight. That is common for ModelNet CAD models,
which are often built from separate, intersecting parts with open edges.

- **Units:** ModelNet40 coordinates are normalized and unitless. They do not
  represent real-world physical dimensions.
- **Axes:** Z is the up axis, and it is the tallest dimension in all five meshes.
  The viewer rotates each mesh from Z-up to Y-up, centers it at (0, 0, 0), and
  scales it uniformly so that its largest side is 2 scene units. This keeps
  every chair the same size on screen.

### 2. IKEA furniture (`data/cleaned_ikea_furniture.csv`)

| Field | Value |
|---|---|
| Dataset title | IKEA Saudi Arabia Furniture Catalog |
| Kaggle URL | <https://www.kaggle.com/datasets/ahmedkallam/ikea-sa-furniture-web-scraping> |
| License | CC0: Public Domain |
| Download date | 2026-12-08 |
| Row count | 1,602 cleaned records (181 Chairs), across 17 categories |
| Column units | price (SAR), depth (cm), height (cm), width (cm) |

**Columns:** `item_id, name, category, price, has_discount, sellable_online,
other_colors, depth, height, width, designer, link`

**Cleaning steps:**
1. Removed the `Unnamed: 0` index column.
2. Deduplicated 3,694 raw rows down to 2,962 unique `item_id`s.
3. Dropped records missing a physical dimension (`depth`, `height` or `width`),
   which left 1,602 complete rows.
4. Normalized whitespace in text fields.
5. Derived `has_discount` from `old_price`.

**Category counts:**

| Category | Items |
|---|---:|
| Bookcases & shelving units | 375 |
| Sofas & armchairs | 188 |
| Wardrobes | 187 |
| **Chairs** | **181** |
| Cabinets & cupboards | 164 |
| Chests of drawers & drawer units | 108 |
| Beds | 78 |
| Outdoor furniture | 73 |
| TV & media furniture | 68 |
| Tables & desks | 60 |
| Children's furniture | 53 |
| Bar furniture | 24 |
| Nursery furniture | 15 |
| Café furniture | 10 |
| Trolleys | 8 |
| Sideboards, buffets & console tables | 7 |
| Room dividers | 3 |

---

## Dashboard features

- **3D viewer:**
  - A dropdown switches between the five chairs.
  - OrbitControls let you rotate, zoom and pan.
  - Ambient, hemisphere and directional lights.
  - Wireframe and auto-rotate toggles, plus a reset-view button.
  - A measurements card shows `object_id`, `object_path`, `split`, vertex and
    face counts, the bounding box labeled as unitless ModelNet coordinates, and
    watertight status.
- **Filters:** both charts and the table share the same controls.
  - Category, which defaults to **Chairs**. "All Categories" and each individual
    category are also available.
  - `other_colors`: All, Yes or No.
  - A bar metric selector and a log-scale price option.
- **Chart 1, bar chart:**
  - With **All Categories** selected, it shows average price (SAR) or item count
    per category, with **Chairs** in orange.
  - With a single category selected, it shows the top 12 items by price (SAR).
  - Axes are labeled with units, transitions are animated, and hovering a bar
    shows a tooltip.
- **Chart 2, scatter plot:**
  - Plots height (cm) against price (SAR), with dots colored by `other_colors`.
  - Click a legend entry to show or hide that group.
  - Hovering a dot shows its name, category, price, W × D × H in cm, discount and
    designer.
  - The subtitle reports Pearson r between height and price.
- **Table view:** a collapsible table lists the filtered rows, for accessibility
  and inspection.
- **Theme:** light and dark modes follow the operating system setting.
