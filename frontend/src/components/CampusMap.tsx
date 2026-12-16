import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { BuildingNode, GraphEdge, GraphModel, SimulationStep } from "../types";

interface CampusMapProps {
  model: GraphModel;
  nodes: BuildingNode[];
  edges: GraphEdge[];
  step: SimulationStep | null;
  startNodeId: string | null;
  focusedEdgeId: string | null;
  pedestrianSegments: [[number, number], [number, number]][];
  showCandidates: boolean;
  showRejected: boolean;
  showPedestrianNet: boolean;
  showAllGraphEdges: boolean;
}

const DARK_TILES = "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
const LIGHT_TILES = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

export function CampusMap({
  model,
  nodes,
  edges,
  step,
  startNodeId,
  focusedEdgeId,
  pedestrianSegments,
  showCandidates,
  showRejected,
  showPedestrianNet,
  showAllGraphEdges,
}: CampusMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const pedLayerRef = useRef<L.LayerGroup | null>(null);
  const edgeLayerRef = useRef<L.LayerGroup | null>(null);
  const nodeLayerRef = useRef<L.LayerGroup | null>(null);
  const fittedCountRef = useRef<number>(0);

  const [lightBasemap, setLightBasemap] = useState(false);

  const nodeMap = useMemo(() => {
    const m = new Map<string, BuildingNode>();
    for (const n of nodes) m.set(n.id, n);
    return m;
  }, [nodes]);

  const edgeMap = useMemo(() => {
    const m = new Map<string, GraphEdge>();
    for (const e of edges) m.set(e.id, e);
    return m;
  }, [edges]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [-7.5593, 110.8565],
      zoom: 16,
      zoomControl: true,
      preferCanvas: true,
    });

    tileRef.current = L.tileLayer(DARK_TILES, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; CARTO',
      maxZoom: 20,
    }).addTo(map);

    pedLayerRef.current = L.layerGroup().addTo(map);
    edgeLayerRef.current = L.layerGroup().addTo(map);
    nodeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch basemap theme
  useEffect(() => {
    if (!tileRef.current) return;
    tileRef.current.setUrl(lightBasemap ? LIGHT_TILES : DARK_TILES);
  }, [lightBasemap]);

  // Fit bounds when building set changes size
  useEffect(() => {
    if (!mapRef.current || nodes.length === 0) return;
    if (fittedCountRef.current !== nodes.length) {
      const bounds = L.latLngBounds(nodes.map((n) => [n.lat, n.lon] as [number, number]));
      mapRef.current.fitBounds(bounds.pad(0.12));
      fittedCountRef.current = nodes.length;
    }
  }, [nodes]);

  // Render pedestrian network overlay
  useEffect(() => {
    const group = pedLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (model !== "realistic" || !showPedestrianNet || pedestrianSegments.length === 0) return;

    L.polyline(pedestrianSegments, {
      color: lightBasemap ? "#64748b" : "#334155",
      weight: 1.4,
      opacity: lightBasemap ? 0.45 : 0.55,
      interactive: false,
    }).addTo(group);
  }, [model, showPedestrianNet, pedestrianSegments, lightBasemap]);

  // Render edges & nodes for current simulation step
  useEffect(() => {
    const eGroup = edgeLayerRef.current;
    const nGroup = nodeLayerRef.current;
    if (!eGroup || !nGroup) return;
    eGroup.clearLayers();
    nGroup.clearLayers();

    const coordsFor = (edge: GraphEdge): [number, number][] => {
      if (model === "realistic" && edge.path_coords && edge.path_coords.length >= 2) {
        return edge.path_coords;
      }
      const u = nodeMap.get(edge.source);
      const v = nodeMap.get(edge.target);
      return u && v ? [[u.lat, u.lon], [v.lat, v.lon]] : [];
    };

    const acceptedSet = new Set(step?.accepted_edge_ids ?? []);
    const rejectedSet = new Set(step?.rejected_edge_ids ?? []);
    const candidateSet = new Set(step?.candidate_edge_ids ?? []);
    const visitedSet = new Set(step?.visited_nodes ?? []);
    const currentId = step?.current_edge_id ?? null;

    // 1. Optional full background graph edges
    if (showAllGraphEdges) {
      for (const edge of edges) {
        if (acceptedSet.has(edge.id) || candidateSet.has(edge.id) || rejectedSet.has(edge.id)) continue;
        const pts = coordsFor(edge);
        if (pts.length >= 2) {
          L.polyline(pts, {
            color: "#475569",
            weight: 1,
            opacity: 0.16,
            interactive: false,
          }).addTo(eGroup);
        }
      }
    }

    // 2. Candidate edges
    if (showCandidates) {
      for (const cid of candidateSet) {
        if (acceptedSet.has(cid) || cid === currentId) continue;
        const edge = edgeMap.get(cid);
        if (!edge) continue;
        const pts = coordsFor(edge);
        if (pts.length >= 2) {
          L.polyline(pts, {
            color: "#38bdf8",
            weight: 1.8,
            opacity: 0.5,
            dashArray: "5 6",
          })
            .bindTooltip(`Kandidat ${edge.source}–${edge.target}: ${edge.weight.toFixed(1)} m`)
            .addTo(eGroup);
        }
      }
    }

    // 3. Rejected edges
    if (showRejected) {
      for (const rid of rejectedSet) {
        if (rid === currentId) continue;
        const edge = edgeMap.get(rid);
        if (!edge) continue;
        const pts = coordsFor(edge);
        if (pts.length >= 2) {
          L.polyline(pts, {
            color: "#ef4444",
            weight: 1.6,
            opacity: 0.42,
            dashArray: "3 5",
          })
            .bindTooltip(`Ditolak (siklus) ${edge.source}–${edge.target}: ${edge.weight.toFixed(1)} m`)
            .addTo(eGroup);
        }
      }
    }

    // 4. Accepted MST edges
    let orderIdx = 0;
    for (const aid of step?.accepted_edge_ids ?? []) {
      orderIdx += 1;
      const edge = edgeMap.get(aid);
      if (!edge) continue;
      const pts = coordsFor(edge);
      if (pts.length < 2) continue;
      const isFocused = focusedEdgeId === aid;
      L.polyline(pts, {
        color: isFocused ? "#fde047" : "#10b981",
        weight: isFocused ? 5.5 : 3.8,
        opacity: 0.95,
      })
        .bindTooltip(`MST #${orderIdx}: ${edge.source}–${edge.target} (${edge.weight.toFixed(1)} m)`)
        .addTo(eGroup);
    }

    // 5. Currently evaluated edge highlight
    if (currentId) {
      const curEdge = edgeMap.get(currentId);
      if (curEdge) {
        const pts = coordsFor(curEdge);
        if (pts.length >= 2) {
          const isAccept = step?.action === "accept";
          L.polyline(pts, {
            color: isAccept ? "#fbbf24" : "#f87171",
            weight: 5.5,
            opacity: 1,
            dashArray: isAccept ? undefined : "6 5",
          })
            .bindTooltip(
              `${isAccept ? "Dipilih" : "Ditolak"}: ${curEdge.source}–${curEdge.target} (${curEdge.weight.toFixed(1)} m)`
            )
            .addTo(eGroup);
        }
      }
    }

    // 6. Building nodes
    for (const node of nodes) {
      const isStart = startNodeId === node.id;
      const isVisited = visitedSet.has(node.id);
      const fill = !node.snapped
        ? "#ef4444"
        : isStart
          ? "#f59e0b"
          : isVisited
            ? "#10b981"
            : "#64748b";
      const border = isStart ? "#fef08a" : isVisited ? "#a7f3d0" : "#cbd5e1";

      const marker = L.circleMarker([node.lat, node.lon], {
        radius: isStart ? 8.5 : isVisited ? 7.5 : 6,
        fillColor: fill,
        color: border,
        weight: isStart ? 2.5 : 1.8,
        fillOpacity: 0.95,
      });

      marker.bindTooltip(`${node.id} · ${node.name}`, {
        direction: "top",
        offset: [0, -6],
      });

      const snapLine =
        model === "realistic"
          ? `<div style="margin-top:4px;color:#94a3b8">Snap pedestrian: <b>${node.snap_distance_m.toFixed(1)} m</b></div>`
          : "";
      marker.bindPopup(
        `<div style="font-family:Inter,system-ui,sans-serif;font-size:12px;line-height:1.45">
          <div style="font-weight:700;font-size:13px">${node.id} — ${node.name}</div>
          <div style="color:#64748b">${node.lat.toFixed(6)}, ${node.lon.toFixed(6)}</div>
          ${snapLine}
        </div>`
      );
      marker.addTo(nGroup);
    }
  }, [
    model,
    nodes,
    edges,
    step,
    startNodeId,
    focusedEdgeId,
    nodeMap,
    edgeMap,
    showCandidates,
    showRejected,
    showAllGraphEdges,
  ]);

  return (
    <div className="map-shell">
      <div ref={containerRef} className="leaflet-box" />
      <button
        type="button"
        className="map-theme-btn"
        onClick={() => setLightBasemap((v) => !v)}
        title="Ganti tema peta dasar"
      >
        {lightBasemap ? "Peta Gelap" : "Peta Terang"}
      </button>
      <div className="map-legend">
        <span><i className="dot dot-mst" /> Sisi MST</span>
        <span><i className="dot dot-active" /> Evaluasi Aktif</span>
        <span><i className="dot dot-cand" /> Kandidat</span>
        <span><i className="dot dot-rej" /> Ditolak (Siklus)</span>
        {startNodeId && <span><i className="dot dot-start" /> Node Awal Prim</span>}
      </div>
    </div>
  );
}
