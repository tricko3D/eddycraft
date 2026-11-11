use serde::{Deserialize, Serialize};
pub type Point = [f64; 3];
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Face {
    Top,
    Bottom,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct Hole {
    pub column: usize,
    pub row: usize,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub struct Anchor {
    pub board_id: String,
    pub hole: Hole,
    pub face: Face,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Endpoint {
    Open,
    Connected { anchor: Anchor },
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wire {
    pub id: String,
    pub diameter_mm: f64,
    pub start: Anchor,
    pub end: Endpoint,
    pub points: Vec<Point>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub construction: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub solder_bridge_start: Option<Anchor>,
}
impl Wire {
    pub fn anchors(&self) -> Vec<&Anchor> {
        let mut a = vec![&self.start];
        if let Endpoint::Connected { anchor } = &self.end {
            a.push(anchor);
        }
        if let Some(anchor) = &self.solder_bridge_start {
            a.push(anchor);
        }
        a
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub id: String,
    pub columns: usize,
    pub rows: usize,
    pub pitch_mm: f64,
    pub thickness_mm: f64,
    pub hole_radius_mm: f64,
    pub width_mm: f64,
    pub depth_mm: f64,
    pub position_mm: [f64; 2],
    pub rotation_quarter_turns: u8,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Box3 {
    pub min: Point,
    pub max: Point,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Net {
    pub id: String,
    pub groups: Vec<Vec<Anchor>>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetPad {
    pub board_id: String,
    pub hole: Hole,
    pub net_id: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub side: String,
    pub max_levels: usize,
    pub maximum_height_mm: f64,
    pub diameter_mm: f64,
    pub clearance_mm: f64,
    pub alternatives: usize,
    pub budget_seconds: u64,
    pub congestion_avoidance: f64,
    pub detour_tolerance: f64,
    #[serde(default = "flat_default")]
    pub flat_search_effort: f64,
    #[serde(default = "bare_default")]
    pub allow_bare_wire: bool,
    #[serde(default = "bare_default")]
    pub bare_wire_power_ground: bool,
    #[serde(default)]
    pub bare_wire_other_nets: bool,
}
fn bare_default() -> bool {
    true
}
fn flat_default() -> f64 {
    60.
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub request_id: u64,
    /// Continue exploration with a new range of topology seeds.
    #[serde(default)]
    pub iteration_offset: u64,
    pub boards: Vec<Board>,
    pub nets: Vec<Net>,
    pub existing_wires: Vec<Wire>,
    pub obstacles: Vec<Box3>,
    pub settings: Settings,
    #[serde(default)]
    pub pin_pads: Vec<NetPad>,
}
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub sides: usize,
    pub levels: usize,
    pub bends: usize,
    pub transitions: usize,
    pub congestion: f64,
    pub length: f64,
    pub connected: usize,
    pub unrouted: usize,
    #[serde(default)]
    pub peak_level: usize,
    #[serde(default)]
    pub raised_distance: f64,
    #[serde(default)]
    pub raised_segments: usize,
    #[serde(default)]
    pub height_changes: usize,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub id: String,
    pub wires: Vec<Wire>,
    pub stats: Stats,
    pub score: f64,
    pub unrouted_nets: Vec<String>,
    pub signature: String,
}
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Counters {
    pub negotiated_passes: u64,
    pub expanded_nodes: u64,
    pub route_probes: u64,
    pub provisional_conflicts: usize,
    pub ripup_attempts: u64,
    pub ripup_successes: u64,
    pub legalization_rejections: u64,
    pub stage_levels: usize,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultSet {
    pub candidates: Vec<Candidate>,
    pub missing_contacts: Vec<String>,
    pub limited: bool,
    pub reason: Option<String>,
    pub attempts: u64,
    pub expanded_nodes: u64,
    pub route_probes: u64,
    pub ripup_attempts: u64,
    pub ripup_successes: u64,
    pub provisional_conflicts: usize,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub phase: &'static str,
    pub completed_attempts: u64,
    pub total_attempts: u64,
    pub current_link: usize,
    pub total_links: usize,
    pub net_id: Option<String>,
    pub candidates_found: usize,
    pub expanded_nodes: u64,
    pub route_probes: u64,
    pub elapsed_ms: u64,
    pub budget_ms: u64,
    pub stage_levels: usize,
    pub provisional_conflicts: usize,
}
