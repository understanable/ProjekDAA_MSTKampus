from __future__ import annotations

import json
import statistics
from dataclasses import asdict
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.graph_builder import (
    SnapFailureError,
    build_geographic_graph,
    build_realistic_graph,
    graph_to_primitives,
    load_buildings,
    load_pedestrian_network,
    validate_graph,
)
from backend.mst_algorithms import (
    DisconnectedGraphError,
    InvalidEdgeWeightError,
    kruskal_mst,
    prim_mst,
)

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BUILDINGS_PATH = PROJECT_ROOT / "data" / "buildings.json"
PEDESTRIAN_PATH = PROJECT_ROOT / "data" / "pedestrian_network.json"

app = FastAPI(
    title="Campus MST UNS API",
    description="Simulasi & Analisis Algoritma Prim dan Kruskal pada Graf Kampus UNS Kentingan",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_cache: dict[str, Any] = {
    "signature": None,
    "dataset_meta": None,
    "buildings": None,
    "pedestrian_graph": None,
    "pedestrian_polylines": None,
    "graphs": {},
}


def _get_state(max_snap_distance_m: float = 100.0) -> dict[str, Any]:
    if not BUILDINGS_PATH.exists():
        raise HTTPException(status_code=500, detail="File data/buildings.json tidak ditemukan.")
    if not PEDESTRIAN_PATH.exists():
        raise HTTPException(status_code=500, detail="File data/pedestrian_network.json tidak ditemukan.")

    b_mtime = BUILDINGS_PATH.stat().st_mtime_ns
    p_mtime = PEDESTRIAN_PATH.stat().st_mtime_ns
    sig = (b_mtime, p_mtime, max_snap_distance_m)

    if _cache["signature"] != sig:
        raw_payload = json.loads(BUILDINGS_PATH.read_text(encoding="utf-8"))
        buildings = load_buildings(BUILDINGS_PATH)
        ped_graph = load_pedestrian_network(PEDESTRIAN_PATH)

        geo_graph = build_geographic_graph(buildings)
        # Use isolate mode if a user-added building exceeds snap threshold so UI can show clear diagnostics
        real_graph = build_realistic_graph(
            buildings,
            ped_graph,
            max_snap_distance_m=max_snap_distance_m,
            on_snap_failure="isolate",
        )

        polylines = [
            [
                [float(ped_graph.nodes[u]["y"]), float(ped_graph.nodes[u]["x"])],
                [float(ped_graph.nodes[v]["y"]), float(ped_graph.nodes[v]["x"])],
            ]
            for u, v in ped_graph.edges()
        ]

        _cache["signature"] = sig
        _cache["dataset_meta"] = {
            "dataset_name": raw_payload.get("dataset_name", "UNS Kentingan Campus Buildings"),
            "version": raw_payload.get("version", "0.1.0"),
            "active_building_count": len(buildings),
            "target_building_count": raw_payload.get("target_building_count", 25),
            "excluded_locations": raw_payload.get("excluded_locations", []),
        }
        _cache["buildings"] = buildings
        _cache["pedestrian_graph"] = ped_graph
        _cache["pedestrian_polylines"] = polylines
        _cache["graphs"] = {
            "geographic": {
                "graph": geo_graph,
                "validation": validate_graph(geo_graph, expected_nodes=len(buildings)),
                "primitives": graph_to_primitives(geo_graph),
            },
            "realistic": {
                "graph": real_graph,
                "validation": validate_graph(real_graph, expected_nodes=len(buildings)),
                "primitives": graph_to_primitives(real_graph),
            },
        }
    return _cache


@app.get("/api/dataset")
def get_dataset() -> dict[str, Any]:
    state = _get_state()
    return {
        **state["dataset_meta"],
        "buildings": state["buildings"],
    }


@app.get("/api/pedestrian-network")
def get_pedestrian_network() -> dict[str, Any]:
    state = _get_state()
    ped = state["pedestrian_graph"]
    return {
        "node_count": ped.number_of_nodes(),
        "edge_count": ped.number_of_edges(),
        "segments": state["pedestrian_polylines"],
    }


@app.get("/api/simulate")
def simulate_mst(
    model: Literal["geographic", "realistic"] = Query("geographic"),
    algorithm: Literal["prim", "kruskal"] = Query("prim"),
    start_node: str | None = Query(None),
    max_snap_distance_m: float = Query(100.0, gt=0.0, le=1000.0),
) -> dict[str, Any]:
    try:
        state = _get_state(max_snap_distance_m=max_snap_distance_m)
        bundle = state["graphs"][model]
        nodes, edges = bundle["primitives"]
        node_ids = [n["id"] for n in nodes]
        effective_start = start_node if start_node in node_ids else node_ids[0]

        if algorithm == "prim":
            res = prim_mst(node_ids, edges, start_node=effective_start, include_steps=True)
        else:
            res = kruskal_mst(node_ids, edges, include_steps=True)

        return {
            "model": model,
            "algorithm": algorithm,
            "start_node": effective_start if algorithm == "prim" else None,
            "dataset": state["dataset_meta"],
            "validation": bundle["validation"],
            "nodes": nodes,
            "edges": edges,
            "result": asdict(res),
        }
    except (SnapFailureError, DisconnectedGraphError, InvalidEdgeWeightError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/compare")
def compare_all(
    runs: int = Query(25, ge=1, le=200),
    start_node: str | None = Query(None),
    max_snap_distance_m: float = Query(100.0, gt=0.0, le=1000.0),
) -> dict[str, Any]:
    """
    Benchmark all 4 combinations:
    - Geographic + Prim
    - Geographic + Kruskal
    - Realistic + Prim
    - Realistic + Kruskal
    Graph building & primitive extraction occur outside algorithm timing.
    """
    try:
        state = _get_state(max_snap_distance_m=max_snap_distance_m)
        items: list[dict[str, Any]] = []

        configs: list[tuple[Literal["geographic", "realistic"], Literal["prim", "kruskal"], str]] = [
            ("geographic", "prim", "Geographic + Prim"),
            ("geographic", "kruskal", "Geographic + Kruskal"),
            ("realistic", "prim", "Realistic + Prim"),
            ("realistic", "kruskal", "Realistic + Kruskal"),
        ]

        for model, algo, label in configs:
            bundle = state["graphs"][model]
            nodes, edges = bundle["primitives"]
            node_ids = [n["id"] for n in nodes]
            effective_start = start_node if start_node in node_ids else node_ids[0]

            # Warmup run (excluded from timing statistics)
            if algo == "prim":
                prim_mst(node_ids, edges, start_node=effective_start, include_steps=False)
            else:
                kruskal_mst(node_ids, edges, include_steps=False)

            timings: list[float] = []
            last_res = None
            for _ in range(runs):
                if algo == "prim":
                    last_res = prim_mst(node_ids, edges, start_node=effective_start, include_steps=False)
                else:
                    last_res = kruskal_mst(node_ids, edges, include_steps=False)
                timings.append(last_res.runtime_ms)

            assert last_res is not None
            items.append(
                {
                    "key": f"{model}_{algo}",
                    "label": label,
                    "model": model,
                    "algorithm": algo,
                    "node_count": last_res.node_count,
                    "edge_count": last_res.edge_count,
                    "selected_edge_count": last_res.selected_edge_count,
                    "rejected_edge_count": last_res.rejected_edge_count,
                    "total_weight": round(last_res.total_weight, 4),
                    "runtime_ms": round(statistics.median(timings), 5),
                    "runtime_mean_ms": round(statistics.mean(timings), 5),
                    "runtime_min_ms": round(min(timings), 5),
                    "runs": runs,
                    "operations": last_res.operations,
                    "mst_edges": last_res.mst_edges,
                    "validation": bundle["validation"],
                }
            )

        by_key = {item["key"]: item for item in items}
        geo_w = by_key["geographic_prim"]["total_weight"]
        real_w = by_key["realistic_prim"]["total_weight"]
        geo_edge_set = {e["id"] for e in by_key["geographic_prim"]["mst_edges"]}
        real_edge_set = {e["id"] for e in by_key["realistic_prim"]["mst_edges"]}

        return {
            "dataset": state["dataset_meta"],
            "runs_per_config": runs,
            "comparisons": items,
            "summary": {
                "geographic_prim_kruskal_diff_m": abs(
                    by_key["geographic_prim"]["total_weight"] - by_key["geographic_kruskal"]["total_weight"]
                ),
                "realistic_prim_kruskal_diff_m": abs(
                    by_key["realistic_prim"]["total_weight"] - by_key["realistic_kruskal"]["total_weight"]
                ),
                "realistic_vs_geographic_diff_m": round(real_w - geo_w, 4),
                "detour_ratio": round(real_w / geo_w, 4) if geo_w > 0 else 1.0,
                "shared_mst_edge_count": len(geo_edge_set & real_edge_set),
                "total_mst_edges": len(geo_edge_set),
            },
        }
    except (SnapFailureError, DisconnectedGraphError, InvalidEdgeWeightError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"
if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
