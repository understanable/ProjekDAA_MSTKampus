export type GraphModel = "geographic" | "realistic";
export type AlgorithmName = "prim" | "kruskal";

export interface ExcludedLocation {
  name: string;
  reason: string;
}

export interface DatasetMeta {
  dataset_name: string;
  version: string;
  active_building_count: number;
  target_building_count: number;
  excluded_locations: ExcludedLocation[];
}

export interface SnapFailure {
  id: string;
  name: string;
  nearest_distance_m: number;
  max_snap_distance_m: number;
}

export interface GraphValidation {
  nodes: number;
  edges: number;
  connected: boolean;
  expected_complete_edges: number;
  is_complete: boolean;
  expected_mst_edges: number;
  expected_nodes_match: boolean;
  components: number;
  isolated_nodes: string[];
  snap_failures: SnapFailure[];
}

export interface BuildingNode {
  id: string;
  name: string;
  lat: number;
  lon: number;
  snapped: boolean;
  snap_distance_m: number;
  access_lat?: number | null;
  access_lon?: number | null;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  weight: number;
  distance_m: number;
  path_coords?: [number, number][] | null;
}

export interface MSTSelectedEdge extends GraphEdge {
  order: number;
  from_node: string;
  to_node: string;
}

export interface SimulationStep {
  step: number;
  action: "init" | "accept" | "reject";
  current_edge_id: string | null;
  from_node?: string;
  to_node?: string;
  weight?: number;
  selection_order?: number;
  description: string;
  visited_nodes: string[];
  candidate_edge_ids: string[];
  accepted_edge_ids: string[];
  rejected_edge_ids: string[];
  components?: number;
  total_weight: number;
}

export interface MSTResultPayload {
  algorithm: AlgorithmName;
  mst_edges: MSTSelectedEdge[];
  total_weight: number;
  node_count: number;
  edge_count: number;
  selected_edge_count: number;
  rejected_edge_count: number;
  is_connected: boolean;
  runtime_ms: number;
  operations: Record<string, number>;
  steps: SimulationStep[];
}

export interface SimulationResponse {
  model: GraphModel;
  algorithm: AlgorithmName;
  start_node: string | null;
  dataset: DatasetMeta;
  validation: GraphValidation;
  nodes: BuildingNode[];
  edges: GraphEdge[];
  result: MSTResultPayload;
}

export interface ComparisonItem {
  key: string;
  label: string;
  model: GraphModel;
  algorithm: AlgorithmName;
  node_count: number;
  edge_count: number;
  selected_edge_count: number;
  rejected_edge_count: number;
  total_weight: number;
  runtime_ms: number;
  runtime_mean_ms: number;
  runtime_min_ms: number;
  runs: number;
  operations: Record<string, number>;
  mst_edges: MSTSelectedEdge[];
  validation: GraphValidation;
}

export interface ComparisonResponse {
  dataset: DatasetMeta;
  runs_per_config: number;
  comparisons: ComparisonItem[];
  summary: {
    geographic_prim_kruskal_diff_m: number;
    realistic_prim_kruskal_diff_m: number;
    realistic_vs_geographic_diff_m: number;
    detour_ratio: number;
    shared_mst_edge_count: number;
    total_mst_edges: number;
  };
}

export interface PedestrianNetworkResponse {
  node_count: number;
  edge_count: number;
  segments: [[number, number], [number, number]][];
}
