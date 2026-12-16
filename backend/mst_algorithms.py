from __future__ import annotations

import heapq
import math
import time
from dataclasses import dataclass, field
from typing import Any


class InvalidEdgeWeightError(ValueError):
    """Raised when an edge weight is missing, non-numeric, NaN, infinite, or <= 0."""


class DisconnectedGraphError(ValueError):
    """Raised when a graph is disconnected and cannot form a single spanning tree."""


def validate_weight(weight: Any, u: str = "", v: str = "") -> float:
    if isinstance(weight, bool) or not isinstance(weight, (int, float)):
        raise InvalidEdgeWeightError(f"Bobot edge ({u}, {v}) bukan angka valid: {weight!r}")
    val = float(weight)
    if not math.isfinite(val) or val <= 0.0:
        raise InvalidEdgeWeightError(f"Bobot edge ({u}, {v}) harus positif dan berhingga: {weight!r}")
    return val


def canonical_edge_id(u: str, v: str) -> str:
    return f"{u}--{v}" if u <= v else f"{v}--{u}"


class DisjointSetUnion:
    """Disjoint Set Union with path compression and union by rank/size."""

    def __init__(self, elements: list[str]) -> None:
        self.parent: dict[str, str] = {x: x for x in elements}
        self.rank: dict[str, int] = {x: 0 for x in elements}
        self.size: dict[str, int] = {x: 1 for x in elements}
        self.components: int = len(elements)
        self.find_ops: int = 0
        self.union_ops: int = 0
        self.path_compressions: int = 0

    def find(self, x: str) -> str:
        self.find_ops += 1
        root = x
        while self.parent[root] != root:
            root = self.parent[root]
        curr = x
        while curr != root:
            nxt = self.parent[curr]
            if nxt != root:
                self.path_compressions += 1
            self.parent[curr] = root
            curr = nxt
        return root

    def union(self, a: str, b: str) -> bool:
        self.union_ops += 1
        ra = self.find(a)
        rb = self.find(b)
        if ra == rb:
            return False
        if self.rank[ra] < self.rank[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        self.size[ra] += self.size[rb]
        if self.rank[ra] == self.rank[rb]:
            self.rank[ra] += 1
        self.components -= 1
        return True


@dataclass
class MSTResult:
    algorithm: str
    mst_edges: list[dict[str, Any]]
    total_weight: float
    node_count: int
    edge_count: int
    selected_edge_count: int
    rejected_edge_count: int
    is_connected: bool
    runtime_ms: float
    operations: dict[str, int]
    steps: list[dict[str, Any]] = field(default_factory=list)


def _normalize_inputs(
    nodes: list[str],
    edges: list[dict[str, Any]],
) -> tuple[list[str], list[tuple[float, str, str, dict[str, Any]]]]:
    if not nodes:
        raise ValueError("Graf tidak boleh kosong (0 node).")
    unique_nodes = list(dict.fromkeys(str(n) for n in nodes))
    node_set = set(unique_nodes)

    normalized: list[tuple[float, str, str, dict[str, Any]]] = []
    for raw in edges:
        u = str(raw["source"])
        v = str(raw["target"])
        if u not in node_set or v not in node_set:
            raise ValueError(f"Edge merujuk ke node yang tidak terdaftar: ({u}, {v})")
        w = validate_weight(raw.get("weight", raw.get("weight_m")), u, v)
        a, b = (u, v) if u <= v else (v, u)
        meta = {
            "id": raw.get("id") or canonical_edge_id(a, b),
            "source": a,
            "target": b,
            "weight": w,
        }
        if "path_coords" in raw and raw["path_coords"] is not None:
            meta["path_coords"] = raw["path_coords"]
        normalized.append((w, a, b, meta))
    return unique_nodes, normalized


def prim_mst(
    nodes: list[str],
    edges: list[dict[str, Any]],
    start_node: str | None = None,
    require_connected: bool = True,
    include_steps: bool = False,
) -> MSTResult:
    """
    Prim's MST using a binary min-heap (heapq).
    Runtime strictly measures the core Prim execution, excluding graph preprocessing
    and optional UI simulation snapshot construction.
    """
    unique_nodes, norm_edges = _normalize_inputs(nodes, edges)
    n = len(unique_nodes)
    m = len(norm_edges)

    if n == 1:
        return MSTResult(
            algorithm="prim",
            mst_edges=[],
            total_weight=0.0,
            node_count=1,
            edge_count=m,
            selected_edge_count=0,
            rejected_edge_count=0,
            is_connected=True,
            runtime_ms=0.0,
            operations={"heap_pushes": 0, "heap_pops": 0, "visited_checks": 0, "total_operations": 0},
            steps=[],
        )

    origin = start_node if start_node in unique_nodes else unique_nodes[0]

    # Build adjacency list prior to timing core Prim algorithm
    adj: dict[str, list[tuple[float, str, str, int]]] = {nid: [] for nid in unique_nodes}
    for idx, (w, a, b, _) in enumerate(norm_edges):
        if a == b:
            continue
        adj[a].append((w, a, b, idx))
        adj[b].append((w, b, a, idx))

    # --- Pure Prim execution (timed) ---
    t0 = time.perf_counter_ns()
    visited: set[str] = {origin}
    heap: list[tuple[float, str, str, str, str, int]] = []
    heap_pushes = 0
    heap_pops = 0
    visited_checks = 0

    for w, frm, to, idx in adj[origin]:
        a, b = (frm, to) if frm <= to else (to, frm)
        heapq.heappush(heap, (w, a, b, frm, to, idx))
        heap_pushes += 1

    accepted_indices: list[tuple[int, str, str]] = []
    rejected_indices: list[tuple[int, str, str]] = []
    total_weight = 0.0

    while heap and len(visited) < n:
        w, _, _, frm, to, idx = heapq.heappop(heap)
        heap_pops += 1
        visited_checks += 1
        if to in visited:
            rejected_indices.append((idx, frm, to))
            continue

        visited.add(to)
        accepted_indices.append((idx, frm, to))
        total_weight += w

        if len(visited) < n:
            for nw, nfrm, nto, nidx in adj[to]:
                visited_checks += 1
                if nto not in visited:
                    na, nb = (nfrm, nto) if nfrm <= nto else (nto, nfrm)
                    heapq.heappush(heap, (nw, na, nb, nfrm, nto, nidx))
                    heap_pushes += 1

    t1 = time.perf_counter_ns()
    runtime_ms = (t1 - t0) / 1_000_000.0

    is_connected = len(visited) == n and len(accepted_indices) == n - 1
    if require_connected and not is_connected:
        raise DisconnectedGraphError(
            f"Graf tidak terhubung: Prim hanya menjangkau {len(visited)}/{n} gedung."
        )

    mst_edges = [
        {**norm_edges[idx][3], "order": order + 1, "from_node": frm, "to_node": to}
        for order, (idx, frm, to) in enumerate(accepted_indices)
    ]

    steps: list[dict[str, Any]] = []
    if include_steps:
        steps = _build_prim_steps(unique_nodes, norm_edges, adj, origin)

    return MSTResult(
        algorithm="prim",
        mst_edges=mst_edges,
        total_weight=total_weight,
        node_count=n,
        edge_count=m,
        selected_edge_count=len(mst_edges),
        rejected_edge_count=len(rejected_indices),
        is_connected=is_connected,
        runtime_ms=runtime_ms,
        operations={
            "heap_pushes": heap_pushes,
            "heap_pops": heap_pops,
            "visited_checks": visited_checks,
            "total_operations": heap_pushes + heap_pops + visited_checks,
        },
        steps=steps,
    )


def _build_prim_steps(
    unique_nodes: list[str],
    norm_edges: list[tuple[float, str, str, dict[str, Any]]],
    adj: dict[str, list[tuple[float, str, str, int]]],
    origin: str,
) -> list[dict[str, Any]]:
    n = len(unique_nodes)
    visited: set[str] = {origin}
    heap: list[tuple[float, str, str, str, str, int]] = []
    for w, frm, to, idx in adj[origin]:
        a, b = (frm, to) if frm <= to else (to, frm)
        heapq.heappush(heap, (w, a, b, frm, to, idx))

    accepted: list[str] = []
    rejected: list[str] = []
    running_weight = 0.0

    def frontier_ids() -> list[str]:
        seen: set[str] = set()
        out: list[str] = []
        for _, _, _, _, to, idx in sorted(heap):
            eid = norm_edges[idx][3]["id"]
            if to not in visited and eid not in seen:
                seen.add(eid)
                out.append(eid)
        return out

    steps: list[dict[str, Any]] = [
        {
            "step": 0,
            "action": "init",
            "current_edge_id": None,
            "description": f"Mulai Prim dari gedung awal {origin}. Masukkan {len(heap)} sisi insiden ke min-heap.",
            "visited_nodes": sorted(visited),
            "candidate_edge_ids": frontier_ids(),
            "accepted_edge_ids": [],
            "rejected_edge_ids": [],
            "total_weight": 0.0,
        }
    ]

    step_no = 0
    while heap and len(visited) < n:
        w, _, _, frm, to, idx = heapq.heappop(heap)
        eid = norm_edges[idx][3]["id"]
        step_no += 1

        if to in visited:
            if eid not in rejected and eid not in accepted:
                rejected.append(eid)
            steps.append(
                {
                    "step": step_no,
                    "action": "reject",
                    "current_edge_id": eid,
                    "from_node": frm,
                    "to_node": to,
                    "weight": w,
                    "description": f"Tolak sisi {frm} → {to} ({w:.1f} m): {to} sudah dikunjungi (membentuk siklus).",
                    "visited_nodes": sorted(visited),
                    "candidate_edge_ids": frontier_ids(),
                    "accepted_edge_ids": list(accepted),
                    "rejected_edge_ids": list(rejected),
                    "total_weight": running_weight,
                }
            )
            continue

        visited.add(to)
        accepted.append(eid)
        running_weight += w

        if len(visited) < n:
            for nw, nfrm, nto, nidx in adj[to]:
                if nto not in visited:
                    na, nb = (nfrm, nto) if nfrm <= nto else (nto, nfrm)
                    heapq.heappush(heap, (nw, na, nb, nfrm, nto, nidx))

        steps.append(
            {
                "step": step_no,
                "action": "accept",
                "current_edge_id": eid,
                "from_node": frm,
                "to_node": to,
                "weight": w,
                "selection_order": len(accepted),
                "description": f"Pilih sisi #{len(accepted)}: {frm} → {to} ({w:.1f} m).",
                "visited_nodes": sorted(visited),
                "candidate_edge_ids": frontier_ids() if len(visited) < n else [],
                "accepted_edge_ids": list(accepted),
                "rejected_edge_ids": list(rejected),
                "total_weight": running_weight,
            }
        )

    return steps


def kruskal_mst(
    nodes: list[str],
    edges: list[dict[str, Any]],
    require_connected: bool = True,
    include_steps: bool = False,
) -> MSTResult:
    """
    Kruskal's MST using global edge sorting and Disjoint Set Union (path compression + union by rank).
    Runtime strictly measures sorting + DSU scan, excluding graph preprocessing and step snapshots.
    """
    unique_nodes, norm_edges = _normalize_inputs(nodes, edges)
    n = len(unique_nodes)
    m = len(norm_edges)

    if n == 1:
        return MSTResult(
            algorithm="kruskal",
            mst_edges=[],
            total_weight=0.0,
            node_count=1,
            edge_count=m,
            selected_edge_count=0,
            rejected_edge_count=0,
            is_connected=True,
            runtime_ms=0.0,
            operations={
                "edges_sorted": 0,
                "edge_evaluations": 0,
                "dsu_finds": 0,
                "dsu_unions": 0,
                "path_compressions": 0,
                "total_operations": 0,
            },
            steps=[],
        )

    indexed_edges = [(w, a, b, idx) for idx, (w, a, b, _) in enumerate(norm_edges)]

    # --- Pure Kruskal execution (timed) ---
    t0 = time.perf_counter_ns()
    sorted_edges = sorted(indexed_edges)
    dsu = DisjointSetUnion(unique_nodes)

    accepted_indices: list[int] = []
    rejected_indices: list[int] = []
    total_weight = 0.0
    edge_evaluations = 0

    for w, a, b, idx in sorted_edges:
        edge_evaluations += 1
        if a == b:
            rejected_indices.append(idx)
            continue
        if dsu.union(a, b):
            accepted_indices.append(idx)
            total_weight += w
            if len(accepted_indices) == n - 1:
                break
        else:
            rejected_indices.append(idx)

    t1 = time.perf_counter_ns()
    runtime_ms = (t1 - t0) / 1_000_000.0

    is_connected = dsu.components == 1 and len(accepted_indices) == n - 1
    if require_connected and not is_connected:
        raise DisconnectedGraphError(
            f"Graf tidak terhubung: tersisa {dsu.components} komponen terpisah."
        )

    mst_edges = [
        {**norm_edges[idx][3], "order": order + 1, "from_node": norm_edges[idx][1], "to_node": norm_edges[idx][2]}
        for order, idx in enumerate(accepted_indices)
    ]

    sort_work_est = int(round(m * math.log2(m))) if m > 1 else m
    steps: list[dict[str, Any]] = []
    if include_steps:
        steps = _build_kruskal_steps(unique_nodes, norm_edges, sorted_edges)

    return MSTResult(
        algorithm="kruskal",
        mst_edges=mst_edges,
        total_weight=total_weight,
        node_count=n,
        edge_count=m,
        selected_edge_count=len(mst_edges),
        rejected_edge_count=len(rejected_indices),
        is_connected=is_connected,
        runtime_ms=runtime_ms,
        operations={
            "edges_sorted": m,
            "sort_comparisons_est": sort_work_est,
            "edge_evaluations": edge_evaluations,
            "dsu_finds": dsu.find_ops,
            "dsu_unions": dsu.union_ops,
            "path_compressions": dsu.path_compressions,
            "total_operations": sort_work_est + edge_evaluations + dsu.find_ops + dsu.union_ops,
        },
        steps=steps,
    )


def _build_kruskal_steps(
    unique_nodes: list[str],
    norm_edges: list[tuple[float, str, str, dict[str, Any]]],
    sorted_edges: list[tuple[float, str, str, int]],
) -> list[dict[str, Any]]:
    n = len(unique_nodes)
    dsu = DisjointSetUnion(unique_nodes)
    accepted: list[str] = []
    rejected: list[str] = []
    touched_nodes: set[str] = set()
    running_weight = 0.0

    def upcoming_ids(start_pos: int, limit: int = 12) -> list[str]:
        return [norm_edges[idx][3]["id"] for _, _, _, idx in sorted_edges[start_pos : start_pos + limit]]

    steps: list[dict[str, Any]] = [
        {
            "step": 0,
            "action": "init",
            "current_edge_id": None,
            "description": f"Urutkan {len(sorted_edges)} sisi dari bobot terkecil. Inisialisasi {n} himpunan DSU.",
            "visited_nodes": [],
            "candidate_edge_ids": upcoming_ids(0),
            "accepted_edge_ids": [],
            "rejected_edge_ids": [],
            "components": dsu.components,
            "total_weight": 0.0,
        }
    ]

    step_no = 0
    for pos, (w, a, b, idx) in enumerate(sorted_edges):
        eid = norm_edges[idx][3]["id"]
        step_no += 1
        if a != b and dsu.union(a, b):
            accepted.append(eid)
            touched_nodes.add(a)
            touched_nodes.add(b)
            running_weight += w
            done = len(accepted) == n - 1
            steps.append(
                {
                    "step": step_no,
                    "action": "accept",
                    "current_edge_id": eid,
                    "from_node": a,
                    "to_node": b,
                    "weight": w,
                    "selection_order": len(accepted),
                    "description": f"Pilih sisi #{len(accepted)}: {a} — {b} ({w:.1f} m). Komponen tersisa: {dsu.components}.",
                    "visited_nodes": sorted(touched_nodes),
                    "candidate_edge_ids": [] if done else upcoming_ids(pos + 1),
                    "accepted_edge_ids": list(accepted),
                    "rejected_edge_ids": list(rejected),
                    "components": dsu.components,
                    "total_weight": running_weight,
                }
            )
            if done:
                break
        else:
            rejected.append(eid)
            steps.append(
                {
                    "step": step_no,
                    "action": "reject",
                    "current_edge_id": eid,
                    "from_node": a,
                    "to_node": b,
                    "weight": w,
                    "description": f"Tolak sisi {a} — {b} ({w:.1f} m): kedua gedung sudah dalam satu himpunan DSU (siklus).",
                    "visited_nodes": sorted(touched_nodes),
                    "candidate_edge_ids": upcoming_ids(pos + 1),
                    "accepted_edge_ids": list(accepted),
                    "rejected_edge_ids": list(rejected),
                    "components": dsu.components,
                    "total_weight": running_weight,
                }
            )

    return steps
