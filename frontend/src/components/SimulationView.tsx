import { useEffect, useMemo, useState } from "react";
import { fetchPedestrianNetwork, fetchSimulation } from "../api";
import type {
  AlgorithmName,
  BuildingNode,
  DatasetMeta,
  GraphEdge,
  GraphModel,
  SimulationResponse,
} from "../types";
import { CampusMap } from "./CampusMap";

interface SimulationViewProps {
  onDatasetMeta?: (meta: DatasetMeta) => void;
}

export function SimulationView({ onDatasetMeta }: SimulationViewProps) {
  const [model, setModel] = useState<GraphModel>("geographic");
  const [algorithm, setAlgorithm] = useState<AlgorithmName>("prim");
  const [startNode, setStartNode] = useState<string>("B01");

  const [data, setData] = useState<SimulationResponse | null>(null);
  const [pedSegments, setPedSegments] = useState<[[number, number], [number, number]][]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [stepIdx, setStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  // Speed level 1..10 => 1100ms down to 90ms per step
  const [speedLevel, setSpeedLevel] = useState<number>(6);
  const [focusedEdgeId, setFocusedEdgeId] = useState<string | null>(null);

  const [showCandidates, setShowCandidates] = useState<boolean>(true);
  const [showRejected, setShowRejected] = useState<boolean>(true);
  const [showPedestrianNet, setShowPedestrianNet] = useState<boolean>(true);
  const [showAllGraphEdges, setShowAllGraphEdges] = useState<boolean>(false);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const intervalMs = useMemo(() => Math.round(1190 - speedLevel * 110), [speedLevel]);

  // Load pedestrian network once when realistic mode is first visited
  useEffect(() => {
    if (model !== "realistic" || pedSegments.length > 0) return;
    fetchPedestrianNetwork()
      .then((res) => setPedSegments(res.segments))
      .catch(() => {
        // non-fatal overlay fallback
      });
  }, [model, pedSegments.length]);

  // Fetch simulation whenever model, algorithm, startNode, or reloadTick changes
  useEffect(() => {
    let cancelled = false;
    setIsPlaying(false);
    setLoading(true);
    setError(null);

    fetchSimulation(model, algorithm, algorithm === "prim" ? startNode : null)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        if (res.start_node) setStartNode(res.start_node);
        // Show final MST initially? No: start at step 0 ready to animate, or step 0!
        // Starting at final step makes map look great immediately, OR step 0?
        // Wait: starting at step 0 with candidate edges visible and pressing Play (or stepping) is classic simulation!
        // Even better: start at last step? No, in algorithm simulators Reset=0, and starting at last step makes Play do nothing unless reset.
        // Wait: if user clicks Play when already at the end, auto-restart from step 0!
        setStepIdx(0);
        setFocusedEdgeId(null);
        onDatasetMeta?.(res.dataset);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [model, algorithm, startNode, reloadTick, onDatasetMeta]);

  const steps = data?.result.steps ?? [];
  const maxStep = Math.max(steps.length - 1, 0);
  const currentStep = steps[Math.min(stepIdx, maxStep)] ?? null;

  // Animation playback timer
  useEffect(() => {
    if (!isPlaying || steps.length === 0) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= steps.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, steps.length, intervalMs]);

  const nodeById = useMemo(() => {
    const m = new Map<string, BuildingNode>();
    for (const n of data?.nodes ?? []) m.set(n.id, n);
    return m;
  }, [data?.nodes]);

  const edgeById = useMemo(() => {
    const m = new Map<string, GraphEdge>();
    for (const e of data?.edges ?? []) m.set(e.id, e);
    return m;
  }, [data?.edges]);

  const selectedEdgesSoFar = useMemo(() => {
    if (!currentStep) return [];
    return currentStep.accepted_edge_ids
      .map((eid, idx) => {
        const edge = edgeById.get(eid);
        if (!edge) return null;
        return {
          order: idx + 1,
          edge,
          uName: nodeById.get(edge.source)?.name ?? edge.source,
          vName: nodeById.get(edge.target)?.name ?? edge.target,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [currentStep, edgeById, nodeById]);

  const handlePlayToggle = () => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (stepIdx >= maxStep) {
      setStepIdx(0);
    }
    setIsPlaying(true);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setStepIdx(0);
    setFocusedEdgeId(null);
  };

  const handlePrev = () => {
    setIsPlaying(false);
    setStepIdx((s) => Math.max(0, s - 1));
  };

  const handleNext = () => {
    setIsPlaying(false);
    setStepIdx((s) => Math.min(maxStep, s + 1));
  };

  return (
    <div className="sim-layout">
      {/* Top configuration bar */}
      <section className="panel toolbar-grid">
        <div className="control-group">
          <label>Model Graf</label>
          <div className="segmented">
            <button
              type="button"
              className={model === "geographic" ? "active" : ""}
              onClick={() => setModel("geographic")}
            >
              Geographic (Haversine)
            </button>
            <button
              type="button"
              className={model === "realistic" ? "active" : ""}
              onClick={() => setModel("realistic")}
            >
              Realistic (Pedestrian)
            </button>
          </div>
        </div>

        <div className="control-group">
          <label>Algoritma MST</label>
          <div className="segmented">
            <button
              type="button"
              className={algorithm === "prim" ? "active" : ""}
              onClick={() => setAlgorithm("prim")}
            >
              Prim (Min-Heap)
            </button>
            <button
              type="button"
              className={algorithm === "kruskal" ? "active" : ""}
              onClick={() => setAlgorithm("kruskal")}
            >
              Kruskal (Sort + DSU)
            </button>
          </div>
        </div>

        {algorithm === "prim" && (
          <div className="control-group">
            <label htmlFor="start-node-select">Node Awal (Prim)</label>
            <select
              id="start-node-select"
              value={startNode}
              onChange={(e) => setStartNode(e.target.value)}
            >
              {(data?.nodes ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.id} — {n.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="control-group control-right">
          <label>Sinkronisasi Dataset</label>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setReloadTick((t) => t + 1)}
            title="Muat ulang buildings.json tanpa restart"
          >
            Muat Ulang Data
          </button>
        </div>
      </section>

      {error && (
        <div className="alert-error">
          <strong>Gagal menjalankan simulasi:</strong> {error}
        </div>
      )}

      {data && data.validation.snap_failures.length > 0 && (
        <div className="alert-warn">
          <strong>Peringatan Snap Pedestrian:</strong>{" "}
          {data.validation.snap_failures
            .map((f) => `${f.id} (${f.name}: ${f.nearest_distance_m} m)`)
            .join(", ")}{" "}
          melebihi batas snap.
        </div>
      )}

      {/* Main split: Map + Telemetry Sidebar */}
      <div className="sim-main">
        <div className="sim-left">
          <CampusMap
            model={model}
            nodes={data?.nodes ?? []}
            edges={data?.edges ?? []}
            step={currentStep}
            startNodeId={algorithm === "prim" ? (data?.start_node ?? startNode) : null}
            focusedEdgeId={focusedEdgeId}
            pedestrianSegments={pedSegments}
            showCandidates={showCandidates}
            showRejected={showRejected}
            showPedestrianNet={showPedestrianNet}
            showAllGraphEdges={showAllGraphEdges}
          />

          {/* Playback controls */}
          <section className="panel playback-panel">
            <div className="playback-row">
              <div className="btn-row">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handlePlayToggle}
                  disabled={loading || steps.length === 0}
                >
                  {isPlaying ? "⏸ Pause" : stepIdx >= maxStep && maxStep > 0 ? "▶ Putar Ulang" : "▶ Play"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handlePrev}
                  disabled={loading || stepIdx <= 0}
                >
                  ◀ Prev
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleNext}
                  disabled={loading || stepIdx >= maxStep}
                >
                  Next ▶
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleReset}
                  disabled={loading || steps.length === 0}
                >
                  ⟲ Reset
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setIsPlaying(false);
                    setStepIdx(maxStep);
                  }}
                  disabled={loading || stepIdx >= maxStep}
                >
                  ⏭ Akhir
                </button>
              </div>

              <div className="speed-box">
                <label htmlFor="speed-slider">
                  Kecepatan: <span className="mono">{intervalMs} ms/langkah</span>
                </label>
                <input
                  id="speed-slider"
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={speedLevel}
                  onChange={(e) => setSpeedLevel(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="scrubber-row">
              <span className="mono step-counter">
                Langkah {stepIdx} / {maxStep}
              </span>
              <input
                type="range"
                min={0}
                max={maxStep}
                value={Math.min(stepIdx, maxStep)}
                onChange={(e) => {
                  setIsPlaying(false);
                  setStepIdx(Number(e.target.value));
                }}
                disabled={loading || steps.length === 0}
              />
            </div>

            <div className="step-banner">
              <span
                className={`badge badge-${currentStep?.action ?? "init"}`}
              >
                {currentStep?.action === "accept"
                  ? "TERPILIH"
                  : currentStep?.action === "reject"
                    ? "DITOLAK"
                    : "INISIALISASI"}
              </span>
              <span>{loading ? "Memuat graf dan langkah algoritma..." : currentStep?.description ?? "-"}</span>
            </div>

            <div className="layer-toggles">
              <label>
                <input
                  type="checkbox"
                  checked={showCandidates}
                  onChange={(e) => setShowCandidates(e.target.checked)}
                />
                Sisi Kandidat
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showRejected}
                  onChange={(e) => setShowRejected(e.target.checked)}
                />
                Sisi Ditolak
              </label>
              {model === "realistic" && (
                <label>
                  <input
                    type="checkbox"
                    checked={showPedestrianNet}
                    onChange={(e) => setShowPedestrianNet(e.target.checked)}
                  />
                  Jalur Pedestrian OSM
                </label>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={showAllGraphEdges}
                  onChange={(e) => setShowAllGraphEdges(e.target.checked)}
                />
                Semua Sisi Graf ({data?.result.edge_count ?? 0})
              </label>
            </div>
          </section>
        </div>

        {/* Right telemetry & ordered MST edges */}
        <aside className="sim-sidebar">
          <div className="kpi-grid">
            <div className="kpi-card highlight">
              <div className="kpi-label">Total Bobot MST (Real-Time)</div>
              <div className="kpi-value mono">
                {(currentStep?.total_weight ?? 0).toFixed(2)} <small>m</small>
              </div>
              <div className="kpi-sub">
                Akhir: {(data?.result.total_weight ?? 0).toFixed(2)} m
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Sisi MST Terpilih</div>
              <div className="kpi-value mono">
                {currentStep?.accepted_edge_ids.length ?? 0}{" "}
                <small>/ {Math.max((data?.result.node_count ?? 1) - 1, 0)}</small>
              </div>
              <div className="kpi-sub">
                Ditolak: {currentStep?.rejected_edge_ids.length ?? 0} sisi
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Struktur Graf</div>
              <div className="kpi-value mono">
                {data?.result.node_count ?? 0}V · {data?.result.edge_count ?? 0}E
              </div>
              <div className="kpi-sub">
                {data?.validation.connected ? "Terhubung (1 komponen)" : "Tidak terhubung"}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Runtime Algoritma</div>
              <div className="kpi-value mono">
                {(data?.result.runtime_ms ?? 0).toFixed(4)} <small>ms</small>
              </div>
              <div className="kpi-sub">
                Operasi: {data?.result.operations.total_operations ?? 0}
              </div>
            </div>
          </div>

          <section className="panel edge-list-panel">
            <div className="panel-header">
              <h3>Urutan Pemilihan Sisi MST</h3>
              <span className="mono muted">
                {selectedEdgesSoFar.length} sisi
              </span>
            </div>
            <div className="edge-scroll">
              {selectedEdgesSoFar.length === 0 ? (
                <p className="empty-hint">
                  Belum ada sisi terpilih pada langkah ini. Tekan <strong>Play</strong> atau <strong>Next</strong>.
                </p>
              ) : (
                <table className="compact-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Pasangan Gedung</th>
                      <th className="num">Bobot (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedEdgesSoFar.map(({ order, edge, uName, vName }) => {
                      const active = focusedEdgeId === edge.id || currentStep?.current_edge_id === edge.id;
                      return (
                        <tr
                          key={edge.id}
                          className={active ? "row-active" : ""}
                          onClick={() =>
                            setFocusedEdgeId((prev) => (prev === edge.id ? null : edge.id))
                          }
                          title="Klik untuk menyorot sisi pada peta"
                        >
                          <td className="mono">{order}</td>
                          <td>
                            <div className="edge-codes mono">
                              {edge.source} — {edge.target}
                            </div>
                            <div className="edge-names">
                              {uName} ↔ {vName}
                            </div>
                          </td>
                          <td className="num mono">{edge.weight.toFixed(2)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
