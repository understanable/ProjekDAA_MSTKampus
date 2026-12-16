import { useCallback, useState } from "react";
import { ComparisonView } from "./components/ComparisonView";
import { SimulationView } from "./components/SimulationView";
import type { DatasetMeta } from "./types";

type ActiveTab = "simulation" | "comparison";

export function App() {
  const [tab, setTab] = useState<ActiveTab>("simulation");
  const [meta, setMeta] = useState<DatasetMeta | null>(null);

  const handleMeta = useCallback((m: DatasetMeta) => {
    setMeta(m);
  }, []);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-tag">DAA · MST</span>
          <div>
            <h1>Campus MST — Universitas Sebelas Maret</h1>
            <p>Simulasi & Analisis Algoritma Prim dan Kruskal pada Jaringan Gedung Kampus Kentingan</p>
          </div>
        </div>

        <div className="topbar-right">
          {meta && (
            <div className="dataset-pill" title="Tambahkan gedung ke data/buildings.json tanpa mengubah kode">
              Gedung Aktif:{" "}
              <strong className="mono">
                {meta.active_building_count}/{meta.target_building_count}
              </strong>
            </div>
          )}

          <nav className="nav-tabs" aria-label="Halaman aplikasi">
            <button
              type="button"
              className={tab === "simulation" ? "active" : ""}
              onClick={() => setTab("simulation")}
            >
              Simulasi Peta Interaktif
            </button>
            <button
              type="button"
              className={tab === "comparison" ? "active" : ""}
              onClick={() => setTab("comparison")}
            >
              Dashboard Perbandingan
            </button>
          </nav>
        </div>
      </header>

      <main className="main-content">
        {tab === "simulation" ? (
          <SimulationView onDatasetMeta={handleMeta} />
        ) : (
          <ComparisonView onDatasetMeta={handleMeta} />
        )}
      </main>
    </div>
  );
}
