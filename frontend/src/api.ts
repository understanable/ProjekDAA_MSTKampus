import type {
  AlgorithmName,
  ComparisonResponse,
  GraphModel,
  PedestrianNetworkResponse,
  SimulationResponse,
} from "./types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      if (err?.detail) detail = String(err.detail);
    } catch {
      // keep fallback status text
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export function fetchSimulation(
  model: GraphModel,
  algorithm: AlgorithmName,
  startNode?: string | null
): Promise<SimulationResponse> {
  const params = new URLSearchParams({ model, algorithm });
  if (startNode) params.set("start_node", startNode);
  return getJson<SimulationResponse>(`/api/simulate?${params.toString()}`);
}

export function fetchComparison(runs = 25): Promise<ComparisonResponse> {
  return getJson<ComparisonResponse>(`/api/compare?runs=${runs}`);
}

export function fetchPedestrianNetwork(): Promise<PedestrianNetworkResponse> {
  return getJson<PedestrianNetworkResponse>("/api/pedestrian-network");
}
