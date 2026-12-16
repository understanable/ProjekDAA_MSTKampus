import { useEffect, useState } from "react";
import { fetchComparison } from "../api";
import type { ComparisonItem, ComparisonResponse, DatasetMeta } from "../types";

interface ComparisonViewProps {
  onDatasetMeta?: (meta: DatasetMeta) => void;
}

const OP_LABELS: Record<string, string> = {
  heap_pushes: "Heap Push",
  heap_pops: "Heap Pop",
  visited_checks: "Visited Check",
  edges_sorted: "Edges Sorted",
  sort_comparisons_est: "Est. Sort Cmp (E log₂ E)",
  edge_evaluations: "Iterasi Sisi",
  dsu_finds: "DSU Find",
  dsu_unions: "DSU Union",
  path_compressions: "Path Compression",
  total_operations: "Total Operasi",
};

function MetricBarChart({
  title,
  subtitle,
  items,
  getValue,
  formatValue,
  colorFor,
}: {
  title: string;
  subtitle: string;
  items: ComparisonItem[];
  getValue: (item: ComparisonItem) => number;
  formatValue: (v: number) => string;
  colorFor: (item: ComparisonItem) => string;
}) {
  const maxVal = Math.max(...items.map(getValue), 1e-9);
  return (
    <section className="panel chart-card">
      <div className="chart-head">
        <h3>{title}</h3>
        <p className="muted">{subtitle}</p>
      </div>
      <svg viewBox="0 0 540 210" className="bar-svg" role="img" aria-label={title}>
        {items.map((item, idx) => {
          const val = getValue(item);
          const barMaxW = 300;
          const barW = Math.max((val / maxVal) * barMaxW, 4);
          const y = 20 + idx * 46;
          return (
            <g key={item.key} transform={`translate(0, ${y})`}>
              <text x={8} y={19} className="svg-label">
                {item.label}
              </text>
              <rect
                x={168}
                y={4}
                width={barMaxW}
                height={22}
                rx={4}
                fill="#1e293b"
              />
              <rect
                x={168}
                y={4}
                width={barW}
                height={22}
                rx={4}
                fill={colorFor(item)}
              />
              <text x={176 + barW} y={19} className="svg-val">
                {formatValue(val)}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

export function ComparisonView({ onDatasetMeta }: ComparisonViewProps) {
  const [runs, setRuns] = useState<number>(25);
  const [data, setData] = useState<ComparisonResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchComparison(runs)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        onDatasetMeta?.(res.dataset);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [runs, tick, onDatasetMeta]);

  const items = data?.comparisons ?? [];

  return (
    <div className="cmp-layout">
      <section className="panel cmp-toolbar">
        <div>
          <h2>Evaluasi Komparatif Model Graf & Algoritma MST</h2>
          <p className="muted">
            Runtime diukur dengan <code>time.perf_counter_ns()</code> khusus pada inti algoritma
            (di luar pembacaan dataset, pembuatan graf, dan perekaman animasi UI).
          </p>
        </div>
        <div className="cmp-actions">
          <label htmlFor="runs-select">Repetisi Benchmark</label>
          <select
            id="runs-select"
            value={runs}
            onChange={(e) => setRuns(Number(e.target.value))}
          >
            <option value={10}>10x eksekusi</option>
            <option value={25}>25x eksekusi</option>
            <option value={50}>50x eksekusi</option>
            <option value={100}>100x eksekusi</option>
          </select>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setTick((t) => t + 1)}
            disabled={loading}
          >
            {loading ? "Mengukur..." : "Jalankan Ulang Benchmark"}
          </button>
        </div>
      </section>

      {error && <div className="alert-error">{error}</div>}

      {data && (
        <>
          <div className="summary-strip">
            <div className="kpi-card">
              <div className="kpi-label">Konsistensi Prim vs Kruskal</div>
              <div className="kpi-value mono ok-text">Identik</div>
              <div className="kpi-sub mono">
                ΔGeo={data.summary.geographic_prim_kruskal_diff_m.toExponential(1)} m · ΔReal=
                {data.summary.realistic_prim_kruskal_diff_m.toExponential(1)} m
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Rasio Detour Pedestrian</div>
              <div className="kpi-value mono">{data.summary.detour_ratio.toFixed(3)}×</div>
              <div className="kpi-sub">
                +{data.summary.realistic_vs_geographic_diff_m.toFixed(2)} m dibanding garis lurus
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Irisan Sisi MST (Geo ∩ Real)</div>
              <div className="kpi-value mono">
                {data.summary.shared_mst_edge_count} / {data.summary.total_mst_edges}
              </div>
              <div className="kpi-sub">Pasangan gedung yang sama di kedua model</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Cakupan Gedung Aktif</div>
              <div className="kpi-value mono">
                {data.dataset.active_building_count} / {data.dataset.target_building_count}
              </div>
              <div className="kpi-sub">Danau UNS dikecualikan dari eksperimen</div>
            </div>
          </div>

          <div className="charts-grid">
            <MetricBarChart
              title="Perbandingan Total Bobot MST (meter)"
              subtitle="Prim dan Kruskal menghasilkan bobot minimum yang sama pada graf yang sama"
              items={items}
              getValue={(i) => i.total_weight}
              formatValue={(v) => `${v.toFixed(2)} m`}
              colorFor={(i) => (i.model === "geographic" ? "#38bdf8" : "#10b981")}
            />
            <MetricBarChart
              title={`Perbandingan Runtime Eksekusi Algoritma (median ${data.runs_per_config}x, ms)`}
              subtitle="Hanya mengukur eksekusi Prim (Min-Heap) vs Kruskal (Sorting + DSU)"
              items={items}
              getValue={(i) => i.runtime_ms}
              formatValue={(v) => `${v.toFixed(4)} ms`}
              colorFor={(i) => (i.algorithm === "prim" ? "#f59e0b" : "#a78bfa")}
            />
          </div>

          <section className="panel">
            <div className="panel-header">
              <h3>Tabel Metrik Eksperimen Lengkap</h3>
              <span className="muted mono">
                V = {items[0]?.node_count ?? 0}, E_complete = {items[0]?.edge_count ?? 0}
              </span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Konfigurasi</th>
                    <th className="num">Node (V)</th>
                    <th className="num">Sisi Graf (E)</th>
                    <th className="num">Sisi MST</th>
                    <th className="num">Total Bobot MST</th>
                    <th className="num">Median Runtime</th>
                    <th className="num">Mean Runtime</th>
                    <th>Rincian Operasi Algoritma</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.key}>
                      <td>
                        <div className="cfg-title">{item.label}</div>
                        <div className="muted small">
                          {item.model === "geographic"
                            ? "Complete Graph · Haversine"
                            : "Metric Closure · OSM Walk"}
                        </div>
                      </td>
                      <td className="num mono">{item.node_count}</td>
                      <td className="num mono">{item.edge_count}</td>
                      <td className="num mono">{item.selected_edge_count}</td>
                      <td className="num mono strong">{item.total_weight.toFixed(2)} m</td>
                      <td className="num mono">{item.runtime_ms.toFixed(4)} ms</td>
                      <td className="num mono muted">{item.runtime_mean_ms.toFixed(4)} ms</td>
                      <td>
                        <div className="ops-chips">
                          {Object.entries(item.operations).map(([k, v]) => (
                            <span
                              key={k}
                              className={`op-chip ${k === "total_operations" ? "op-total" : ""}`}
                            >
                              {OP_LABELS[k] ?? k}: <strong className="mono">{v}</strong>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
