# Campus MST UNS — Simulasi & Analisis Prim vs Kruskal

Aplikasi simulasi interaktif dan dashboard perbandingan algoritma **Minimum Spanning Tree (MST)** (**Prim** dan **Kruskal**) pada jaringan gedung **Kampus Universitas Sebelas Maret (UNS) Kentingan**.

---

## Arsitektur Proyek

```text
campus_mst_dataset/
├── data/
│   ├── buildings.json            # Dataset gedung aktif (21/25 gedung; Danau UNS dikecualikan)
│   ├── pedestrian_network.json   # Jaringan jalur jalan/pedestrian OSM Kampus UNS Kentingan
│   └── geographic_edges.json     # Ekspor daftar sisi graf geografis
├── backend/
│   ├── graph_builder.py          # Geographic (Haversine) & Realistic (Pedestrian Metric Closure)
│   ├── mst_algorithms.py         # Implementasi mandiri Prim (Min-Heap), Kruskal, dan DSU
│   └── api.py                    # REST API FastAPI (/api/simulate, /api/compare, /api/dataset)
├── frontend/                     # Aplikasi React + TypeScript + Vite + Leaflet
│   └── src/
│       ├── components/
│       │   ├── CampusMap.tsx     # Visualisasi peta interaktif Leaflet
│       │   ├── SimulationView.tsx# Kontrol animasi Prim/Kruskal bertahap
│       │   └── ComparisonView.tsx# Dashboard perbandingan 4 kombinasi & grafik SVG
│       ├── api.ts
│       └── types.ts
└── tests/
    └── test_mst.py               # Unit test validitas MST, DSU, edge cases, & perubahan jumlah node
```

---

## Menjalankan Aplikasi Secara Lokal

### 1. Persiapan Backend (Python + FastAPI)
Dari direktori root proyek:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Jalankan server API FastAPI di port 8000
uvicorn backend.api:app --reload --port 8000
```

### 2. Menjalankan Frontend (React + TypeScript + Vite)
Buka terminal kedua pada direktori root proyek:

```bash
npm --prefix frontend install
npm --prefix frontend run dev
```

Buka **`http://localhost:5173`** di browser.
*(Opsional: jika `npm --prefix frontend run build` telah dijalankan, aplikasi juga dapat diakses langsung melalui `http://127.0.0.1:8000`).*

---

## Menambahkan Gedung Baru (21 → 25 Gedung) Tanpa Mengubah Kode

Sistem membaca `data/buildings.json` secara dinamis berdasarkan perubahan waktu modifikasi file (*auto-reload*). Untuk melengkapi 4 gedung tambahan:

1. Buka `data/buildings.json`.
2. Tambahkan objek gedung baru ke dalam array `"buildings"` dengan format:
   ```json
   {
     "id": "B23",
     "name": "Nama Gedung Baru",
     "lat": -7.559100,
     "lon": 110.856200
   }
   ```
3. Simpan file, lalu klik tombol **Muat Ulang Data** pada aplikasi (atau pindah tab) — jumlah node ($V$), sisi kandidat ($E$), rute pedestrian terdekat (*snap*), simulasi MST ($V-1$ sisi), dan dashboard perbandingan akan langsung diperbarui otomatis.
4. Lokasi pada `"excluded_locations"` (seperti **Danau UNS**) otomatis difilter keluar dari eksperimen utama.

---

## Metodologi Desain dan Analisis Algoritma (DAA)

1. **Dua Model Graf**:
   - **Geographic Graph**: Graf lengkap tak berarah ($E = \frac{V(V-1)}{2}$) dengan bobot jarak permukaan bumi **Haversine** (meter).
   - **Realistic Infrastructure Graph**: *Metric closure* antartitik akses gedung pada jaringan pedestrian kampus (`data/pedestrian_network.json`). Setiap gedung di-*snap* ke node jalur pedestrian terdekat (batas default `100 m`, dilengkapi validasi konektivitas dan deteksi *snap failure*), lalu bobot sisi dihitung menggunakan lintasan terpendek pedestrian (*Dijkstra*).
2. **Implementasi Mandiri MST (Tanpa MST NetworkX)**:
   - **Prim**: Menggunakan *binary min-heap* (`heapq`) untuk memilih sisi bobot minimum pada *frontier* pohon yang sedang tumbuh.
   - **Kruskal**: Mengurutkan seluruh sisi secara global diikuti struktur data **Disjoint Set Union (DSU)** dengan *path compression* dan *union by rank/size*.
   - *NetworkX* hanya digunakan sebagai struktur penyimpanan graf dan pencarian *shortest path* pedestrian pada tahap *graph building*.
3. **Pengukuran Runtime Murni**:
   - Endpoint `/api/compare` memisahkan pembacaan JSON, pembuatan graf, ekstraksi struktur data, dan perekaman *step* animasi UI di luar *timer*.
   - `runtime_ms` diukur menggunakan `time.perf_counter_ns()` murni pada eksekusi inti algoritma Prim dan Kruskal.

---

## Menjalankan Unit Test

```bash
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 python3 -m pytest -v
```

Cakupan pengujian meliputi:
- Validitas pohon rentang (terhubung, asiklik, mencakup seluruh node).
- Jumlah sisi MST tepat $V - 1$ untuk graf terhubung.
- Kesamaan total bobot MST antara Prim dan Kruskal pada graf yang sama.
- Penanganan graf tidak terhubung (`DisconnectedGraphError`) dan gedung gagal *snap* (`SnapFailureError` / isolasi node).
- Penanganan bobot sisi tidak valid (negatif, nol, `NaN`, `inf`, `None`, tipe non-numerik).
- Fleksibilitas ukuran dataset untuk jumlah node yang berubah (`1`, `5`, `12`, `21`, hingga `25` gedung).
