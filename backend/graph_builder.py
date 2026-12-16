from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Literal

import networkx as nx


class SnapFailureError(ValueError):
    """Raised when one or more buildings fail to snap within max_snap_distance_m."""

    def __init__(self, message: str, failures: list[dict[str, Any]]) -> None:
        super().__init__(message)
        self.failures = failures


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in meters between two WGS84 coordinates."""
    earth_radius_m = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    return 2 * earth_radius_m * math.asin(math.sqrt(a))


def load_buildings(path: str | Path) -> list[dict[str, Any]]:
    payload = json.loads(Path(path).read_text(encoding="utf-8"))
    raw_buildings = payload.get("buildings")
    if not isinstance(raw_buildings, list) or len(raw_buildings) == 0:
        raise ValueError("Daftar 'buildings' kosong atau tidak valid pada buildings.json.")

    excluded_names = {
        str(item.get("name", "")).strip().lower()
        for item in payload.get("excluded_locations", [])
        if isinstance(item, dict) and item.get("name")
    }

    buildings: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for b in raw_buildings:
        name = str(b.get("name", "")).strip()
        if name.lower() in excluded_names:
            continue
        bid = str(b.get("id", "")).strip()
        if not bid or not name:
            raise ValueError(f"Data gedung tidak lengkap (wajib id dan name): {b!r}")
        if bid in seen_ids:
            raise ValueError(f"ID gedung duplikat ditemukan: {bid}")
        seen_ids.add(bid)

        lat, lon = b.get("lat"), b.get("lon")
        if isinstance(lat, bool) or isinstance(lon, bool) or not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            raise ValueError(f"Koordinat bukan angka valid pada gedung {bid}")
        lat_f, lon_f = float(lat), float(lon)
        if not (math.isfinite(lat_f) and math.isfinite(lon_f) and -90.0 <= lat_f <= 90.0 and -180.0 <= lon_f <= 180.0):
            raise ValueError(f"Koordinat tidak valid: {bid}")

        buildings.append({**b, "id": bid, "name": name, "lat": lat_f, "lon": lon_f})

    if not buildings:
        raise ValueError("Tidak ada gedung aktif setelah memfilter lokasi yang dikecualikan.")
    return buildings


def load_pedestrian_network(path: str | Path) -> nx.Graph:
    """Load pedestrian network from JSON or GraphML into an undirected nx.Graph."""
    file_path = Path(path)
    if not file_path.exists():
        raise FileNotFoundError(f"File pedestrian network tidak ditemukan: {file_path}")

    if file_path.suffix.lower() == ".graphml":
        raw = nx.read_graphml(file_path)
        g = nx.Graph()
        for nid, attrs in raw.nodes(data=True):
            g.add_node(str(nid), x=float(attrs["x"]), y=float(attrs["y"]))
        for u, v, attrs in raw.edges(data=True):
            u_s, v_s = str(u), str(v)
            if u_s == v_s:
                continue
            length = float(attrs.get("length") or haversine_m(
                g.nodes[u_s]["y"], g.nodes[u_s]["x"], g.nodes[v_s]["y"], g.nodes[v_s]["x"]
            ))
            if length <= 0 or not math.isfinite(length):
                raise ValueError(f"Panjang sisi pedestrian tidak valid antara {u_s} dan {v_s}: {length}")
            if not g.has_edge(u_s, v_s) or length < g[u_s][v_s]["length"]:
                g.add_edge(u_s, v_s, length=length)
        return g

    payload = json.loads(file_path.read_text(encoding="utf-8"))
    g = nx.Graph()
    for node in payload.get("nodes", []):
        g.add_node(str(node["id"]), x=float(node["x"]), y=float(node["y"]))
    for edge in payload.get("edges", []):
        u_s, v_s = str(edge["u"]), str(edge["v"])
        if u_s == v_s:
            continue
        length = float(edge["length"])
        if length <= 0 or not math.isfinite(length):
            raise ValueError(f"Panjang sisi pedestrian tidak valid antara {u_s} dan {v_s}: {length}")
        if not g.has_edge(u_s, v_s) or length < g[u_s][v_s]["length"]:
            g.add_edge(u_s, v_s, length=length)
    return g


def build_geographic_graph(buildings: list[dict[str, Any]]) -> nx.Graph:
    """
    Complete undirected graph.
    Node = building; edge weight = Haversine distance (meters).
    """
    if not buildings:
        raise ValueError("Daftar gedung tidak boleh kosong.")

    graph = nx.Graph(model="geographic", weight_unit="meter", snap_failures=[])
    for b in buildings:
        graph.add_node(b["id"], name=b["name"], lat=b["lat"], lon=b["lon"], snapped=True, snap_distance_m=0.0)

    for i, a in enumerate(buildings):
        for b in buildings[i + 1 :]:
            distance = haversine_m(a["lat"], a["lon"], b["lat"], b["lon"])
            if not math.isfinite(distance) or distance <= 0.0:
                raise ValueError(
                    f"Jarak geografis tidak valid ({distance} m) antara {a['id']} dan {b['id']}."
                )
            graph.add_edge(
                a["id"],
                b["id"],
                weight=distance,
                distance_m=distance,
                path_coords=[[a["lat"], a["lon"]], [b["lat"], b["lon"]]],
            )
    return graph


def build_realistic_graph(
    buildings: list[dict[str, Any]],
    pedestrian_graph: nx.Graph,
    max_snap_distance_m: float = 100.0,
    on_snap_failure: Literal["raise", "isolate", "skip"] = "raise",
) -> nx.Graph:
    """
    Metric-closure graph of building access points over a pedestrian network.

    pedestrian_graph must have node attributes x=longitude, y=latitude and
    edge attribute length (meters). NetworkX is used ONLY for shortest paths;
    Prim/Kruskal MST are implemented from scratch in mst_algorithms.py.
    """
    if not buildings:
        raise ValueError("Daftar gedung tidak boleh kosong.")
    if pedestrian_graph.number_of_nodes() == 0:
        raise ValueError("Pedestrian graph kosong.")

    for _, _, edata in pedestrian_graph.edges(data=True):
        length = edata.get("length")
        if isinstance(length, bool) or not isinstance(length, (int, float)) or not math.isfinite(float(length)) or float(length) <= 0:
            raise ValueError(f"Bobot length pada pedestrian graph tidak valid: {length!r}")

    graph = nx.Graph(model="realistic", weight_unit="meter", snap_failures=[])
    snapped: dict[str, Any] = {}
    snap_failures: list[dict[str, Any]] = []

    network_nodes = list(pedestrian_graph.nodes(data=True))
    for _, attrs in network_nodes:
        if "x" not in attrs or "y" not in attrs:
            raise ValueError("Setiap node pedestrian graph wajib memiliki x (lon), y (lat).")

    for b in buildings:
        nearest_node = None
        nearest_distance = float("inf")
        for node_id, attrs in network_nodes:
            d = haversine_m(b["lat"], b["lon"], float(attrs["y"]), float(attrs["x"]))
            if d < nearest_distance:
                nearest_node, nearest_distance = node_id, d

        if nearest_distance > max_snap_distance_m:
            failure = {
                "id": b["id"],
                "name": b["name"],
                "nearest_distance_m": round(nearest_distance, 2),
                "max_snap_distance_m": max_snap_distance_m,
            }
            snap_failures.append(failure)
            if on_snap_failure == "isolate":
                graph.add_node(
                    b["id"],
                    name=b["name"],
                    lat=b["lat"],
                    lon=b["lon"],
                    network_node=None,
                    snapped=False,
                    snap_distance_m=nearest_distance,
                )
            continue

        snapped[b["id"]] = nearest_node
        net_attrs = pedestrian_graph.nodes[nearest_node]
        graph.add_node(
            b["id"],
            name=b["name"],
            lat=b["lat"],
            lon=b["lon"],
            network_node=nearest_node,
            access_lat=float(net_attrs["y"]),
            access_lon=float(net_attrs["x"]),
            snapped=True,
            snap_distance_m=nearest_distance,
        )

    graph.graph["snap_failures"] = snap_failures
    if snap_failures and on_snap_failure == "raise":
        first = snap_failures[0]
        raise SnapFailureError(
            f"{first['id']} ({first['name']}) berjarak {first['nearest_distance_m']:.1f} m "
            f"dari jaringan pedestrian; batas snap {max_snap_distance_m:.1f} m "
            f"(total gagal snap: {len(snap_failures)}).",
            failures=snap_failures,
        )

    snapped_buildings = [b for b in buildings if b["id"] in snapped]
    building_by_id = {b["id"]: b for b in snapped_buildings}
    building_ids = [b["id"] for b in snapped_buildings]

    for i, source_id in enumerate(building_ids):
        source_node = snapped[source_id]
        lengths, paths = nx.single_source_dijkstra(
            pedestrian_graph, source_node, weight="length"
        )
        src_b = building_by_id[source_id]
        for target_id in building_ids[i + 1 :]:
            target_node = snapped[target_id]
            if target_node not in lengths:
                continue  # pasangan tidak terhubung; dideteksi oleh validate_graph / MST
            dst_b = building_by_id[target_id]
            path_nodes = paths[target_node]
            raw_dist = float(lengths[target_node])
            # shortcut: if two adjacent buildings share the exact same access node, fall back to direct walk distance, upgrade if building-entrance footways are mapped
            distance_m = raw_dist if raw_dist > 0.0 else haversine_m(src_b["lat"], src_b["lon"], dst_b["lat"], dst_b["lon"])
            coords = [[src_b["lat"], src_b["lon"]]]
            for pn in path_nodes:
                p_attrs = pedestrian_graph.nodes[pn]
                coords.append([float(p_attrs["y"]), float(p_attrs["x"])])
            coords.append([dst_b["lat"], dst_b["lon"]])

            graph.add_edge(
                source_id,
                target_id,
                weight=distance_m,
                distance_m=distance_m,
                path_nodes=[str(n) for n in path_nodes],
                path_coords=coords,
            )

    return graph


def validate_graph(graph: nx.Graph, expected_nodes: int | None = None) -> dict[str, Any]:
    n, m = graph.number_of_nodes(), graph.number_of_edges()
    connected = nx.is_connected(graph) if n > 0 else False
    isolated = [str(node) for node, deg in graph.degree() if deg == 0] if n > 0 else []
    snap_failures = list(graph.graph.get("snap_failures", []))
    return {
        "nodes": n,
        "edges": m,
        "connected": connected,
        "expected_complete_edges": n * (n - 1) // 2,
        "is_complete": m == n * (n - 1) // 2,
        "expected_mst_edges": max(n - 1, 0),
        "expected_nodes_match": expected_nodes is None or n == expected_nodes,
        "components": nx.number_connected_components(graph) if n > 0 else 0,
        "isolated_nodes": isolated,
        "snap_failures": snap_failures,
    }


def graph_to_primitives(graph: nx.Graph) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract serializable node dicts and edge dicts from an nx.Graph."""
    nodes = [
        {
            "id": str(nid),
            "name": data.get("name", str(nid)),
            "lat": float(data["lat"]),
            "lon": float(data["lon"]),
            "snapped": bool(data.get("snapped", True)),
            "snap_distance_m": round(float(data.get("snap_distance_m", 0.0)), 2),
            "access_lat": data.get("access_lat"),
            "access_lon": data.get("access_lon"),
        }
        for nid, data in graph.nodes(data=True)
    ]
    edges = []
    for u, v, data in graph.edges(data=True):
        a, b = (str(u), str(v)) if str(u) <= str(v) else (str(v), str(u))
        edges.append(
            {
                "id": f"{a}--{b}",
                "source": a,
                "target": b,
                "weight": float(data["weight"]),
                "distance_m": float(data.get("distance_m", data["weight"])),
                "path_coords": data.get("path_coords"),
            }
        )
    return nodes, edges


def export_edge_list(graph: nx.Graph, output_path: str | Path) -> None:
    rows = []
    for u, v, data in graph.edges(data=True):
        rows.append(
            {
                "source": u,
                "target": v,
                "weight_m": data["weight"],
                "path_nodes": data.get("path_nodes"),
            }
        )
    Path(output_path).write_text(json.dumps(rows, indent=2), encoding="utf-8")


if __name__ == "__main__":
    project_root = Path(__file__).resolve().parents[1]
    buildings = load_buildings(project_root / "data" / "buildings.json")
    geographic = build_geographic_graph(buildings)
    print("Geographic:", validate_graph(geographic, expected_nodes=len(buildings)))
    export_edge_list(geographic, project_root / "data" / "geographic_edges.json")
    ped_path = project_root / "data" / "pedestrian_network.json"
    if ped_path.exists():
        ped = load_pedestrian_network(ped_path)
        realistic = build_realistic_graph(buildings, ped)
        print("Realistic:", validate_graph(realistic, expected_nodes=len(buildings)))
