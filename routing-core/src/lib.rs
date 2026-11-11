//! Standalone physical routing engine. No desktop, renderer or JavaScript search.
mod geometry;
mod search;
mod types;
use geometry::*;
use search::*;
use std::{
    cmp::Ordering,
    collections::HashSet,
    sync::{
        atomic::{AtomicU64, AtomicUsize, Ordering as AO},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
pub use types::*;
pub const ENGINE_VERSION: &str = "p7-rebuild-7";
#[derive(Clone)]
pub enum Event {
    Progress(Progress),
    Candidate(Candidate),
}

fn requested(input: &Request) -> usize {
    input
        .nets
        .iter()
        .map(|n| n.groups.len().saturating_sub(1))
        .sum()
}
pub fn compare_candidates(a: &Candidate, b: &Candidate) -> Ordering {
    a.stats
        .unrouted
        .cmp(&b.stats.unrouted)
        .then(a.stats.peak_level.cmp(&b.stats.peak_level))
        .then(a.stats.sides.cmp(&b.stats.sides))
        .then(a.stats.height_changes.cmp(&b.stats.height_changes))
        .then(a.stats.raised_distance.total_cmp(&b.stats.raised_distance))
        .then(a.stats.raised_segments.cmp(&b.stats.raised_segments))
        .then(a.score.total_cmp(&b.score))
}
fn assess(input: &Request, grid: &Grid, routes: &[Routed], id: u64) -> Candidate {
    let mut stats = Stats::default();
    let mut missing = Vec::new();
    for (net, n) in input.nets.iter().enumerate() {
        let mut parent = (0..n.groups.len()).collect::<Vec<_>>();
        for r in routes.iter().filter(|r| r.net == net) {
            let a = root(&parent, r.a);
            let b = root(&parent, r.b);
            parent[b] = a;
        }
        let left = (0..parent.len())
            .map(|i| root(&parent, i))
            .collect::<HashSet<_>>()
            .len()
            .saturating_sub(1);
        stats.unrouted += left;
        if left > 0 {
            missing.push(n.id.clone())
        }
    }
    stats.connected = requested(input) - stats.unrouted;
    let mut sides = HashSet::new();
    let thickness = input
        .boards
        .iter()
        .map(|b| b.thickness_mm)
        .fold(0., f64::max);
    for w in routes.iter().flat_map(|r| &r.wires) {
        sides.insert(w.start.face);
        stats.bends += w.points.len().saturating_sub(2);
        stats.height_changes += intermediate_height_changes(w);
        for p in w.points.windows(2) {
            let length = distance(p[0], p[1]);
            stats.length += length;
            if w.solder_bridge_start.is_some() {
                continue;
            }
            let height = if w.start.face == Face::Top {
                p[0][1].max(p[1][1]) - 0.06
            } else {
                -p[0][1].min(p[1][1]) - thickness - 0.06
            };
            let level = ((height - grid.base) / grid.step).round().max(0.) as usize;
            stats.peak_level = stats.peak_level.max(level);
            if level > 0 {
                stats.raised_distance += length;
                stats.raised_segments += 1;
            }
        }
    }
    stats.sides = sides.len();
    stats.levels = if routes.is_empty() {
        0
    } else {
        stats.peak_level + 1
    };
    // A through-hole shared by wires on opposite faces is an explicit joint.
    let mut sites = std::collections::HashMap::<(String, Hole), HashSet<Face>>::new();
    for w in routes.iter().flat_map(|r| &r.wires) {
        for a in w.anchors() {
            sites
                .entry((a.board_id.clone(), a.hole.clone()))
                .or_default()
                .insert(a.face);
        }
    }
    stats.transitions = sites.values().filter(|s| s.len() > 1).count();
    let score = stats.length
        + stats.bends as f64 * 2.
        + stats.transitions as f64 * 8.
        + stats.sides.saturating_sub(1) as f64 * 4.;
    let mut shapes = routes
        .iter()
        .flat_map(|r| {
            r.wires
                .iter()
                .map(move |w| format!("{}:{:?}:{:?}", r.net, w.start.face, w.points))
        })
        .collect::<Vec<_>>();
    shapes.sort();
    let mut wires = choose_construction(
        input,
        grid,
        routes
            .iter()
            .flat_map(|r| r.wires.iter().cloned())
            .collect(),
    );
    apply_bare_wire_net_policy(input, routes, &mut wires);
    Candidate {
        id: format!("new-{id}"),
        wires,
        stats,
        score,
        unrouted_nets: missing,
        signature: shapes.join("|"),
    }
}
/// Label-based classification until imported electrical pin types are available.
/// This only limits bare wire material selection, not the routed geometry.
fn is_power_ground_net(net_id: &str) -> bool {
    let normalized = net_id.rsplit('/').next().unwrap_or(net_id).trim().to_ascii_uppercase();
    let label = normalized.as_str();
    if ["GND", "AGND", "DGND", "PGND", "SGND", "VSS", "VEE",
        "VCC", "VDD", "VIN", "VOUT", "VBAT", "VBUS", "VSYS", "VUSB",
        "VREF", "VCORE", "VMOT", "PWR", "POWER", "SUPPLY"]
        .iter().any(|prefix| label.starts_with(prefix)) { return true; }
    if label=="V+" || label=="V-" || label.starts_with("V_") {return true;}
    let voltage = label.trim_start_matches(|c| c == '+' || c == '-');
    if let Some(pos) = voltage.find('V') {
        if pos>0 && voltage[..pos].chars().all(|c| c.is_ascii_digit() || c == '.') {
            return true;
        }
    }
    label.strip_prefix('V').is_some_and(|rest|
        rest.chars().next().is_some_and(|c| c.is_ascii_digit()))
}
fn allow_bare_wire_on_net(settings: &Settings, net_id: &str) -> bool {
    settings.allow_bare_wire && if is_power_ground_net(net_id) {
        settings.bare_wire_power_ground
    } else {
        settings.bare_wire_other_nets
    }
}
fn apply_bare_wire_net_policy(input: &Request, routes: &[Routed], wires: &mut [Wire]) {
    for (wire, net) in wires.iter_mut().zip(routes.iter()
        .flat_map(|route| std::iter::repeat(route.net).take(route.wires.len()))) {
        if wire.solder_bridge_start.is_none()
            && wire.construction.as_deref()==Some("bareWire")
            && !allow_bare_wire_on_net(&input.settings, &input.nets[net].id) {
            wire.construction=Some("insulated".into());
        }
    }
}
/// Level expansion is based on the shared wall clock, never on whether a
/// particularly slow topology attempt happens to finish.
fn stage(elapsed: f64, budget: f64, flat: f64, max: usize) -> (usize, f64) {
    let flat_end = budget * flat.clamp(10., 90.) / 100.;
    if max <= 1 {
        return (1, budget);
    }
    if elapsed < flat_end {
        return (1, flat_end);
    }
    let slice = (budget - flat_end) / (max - 1) as f64;
    let step = ((elapsed - flat_end) / slice).floor() as usize;
    (
        (step + 2).min(max),
        (flat_end + slice * (step + 1) as f64).min(budget),
    )
}
fn invalid(input: &Request) -> Option<String> {
    let s = &input.settings;
    if input.boards.is_empty() {
        return Some("No boards.".into());
    }
    if ![
        s.diameter_mm,
        s.clearance_mm,
        s.maximum_height_mm,
        s.flat_search_effort,
        s.congestion_avoidance,
        s.detour_tolerance,
    ]
    .iter()
    .all(|n| n.is_finite())
        || s.diameter_mm <= 0.
        || s.clearance_mm < 0.
        || s.max_levels == 0
        || s.maximum_height_mm <= 0.
    {
        return Some("Invalid physical routing settings.".into());
    }
    for b in &input.boards {
        if b.columns == 0
            || b.rows == 0
            || b.columns > 2000
            || b.rows > 2000
            || ![
                b.pitch_mm,
                b.thickness_mm,
                b.hole_radius_mm,
                b.width_mm,
                b.depth_mm,
                b.position_mm[0],
                b.position_mm[1],
            ]
            .iter()
            .all(|n| n.is_finite())
            || b.pitch_mm <= 0.
            || b.thickness_mm <= 0.
            || b.width_mm <= 0.
            || b.depth_mm <= 0.
        {
            return Some("Invalid board geometry.".into());
        }
    }
    if input.obstacles.iter().any(|b| {
        (0..3).any(|k| {
            !b.min[k].is_finite()
                || !b.max[k].is_finite()
                || b.min[k] > b.max[k]
                || b.max[k] - b.min[k] > 10000.
        })
    }) {
        return Some("Invalid component obstacle.".into());
    }
    None
}
fn empty(reason: String) -> ResultSet {
    ResultSet {
        candidates: vec![],
        missing_contacts: vec![],
        limited: true,
        reason: Some(reason),
        attempts: 0,
        expanded_nodes: 0,
        route_probes: 0,
        ripup_attempts: 0,
        ripup_successes: 0,
        provisional_conflicts: 0,
    }
}

pub fn solve(
    input: Request,
    token: Arc<AtomicU64>,
    run_id: u64,
    emit: impl Fn(Event) + Sync,
) -> ResultSet {
    if let Some(reason) = invalid(&input) {
        return empty(reason);
    }
    if requested(&input) == 0 {
        return empty("No disconnected physical groups in scope.".into());
    }
    let start = Instant::now();
    let budget = input.settings.budget_seconds.clamp(1, 3600) as f64;
    let deadline = start + Duration::from_secs_f64(budget);
    let obstacles = Obstacles::new(&input.obstacles);
    let top = Mutex::new(Vec::<Candidate>::new());
    let nodes = Arc::new(AtomicU64::new(0));
    let probes = Arc::new(AtomicU64::new(0));
    let passes = AtomicU64::new(0);
    let ripups = AtomicU64::new(0);
    let repairs = AtomicU64::new(0);
    let conflict_count = AtomicUsize::new(0);
    let finished = AtomicUsize::new(0);
    let workers = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .max(if input.settings.side == "both" { 3 } else { 1 })
        .min(4);
    let grid = match Grid::new(&input) {
        Ok(g) => g,
        Err(e) => return empty(e),
    };
    let max_levels = grid.layers.iter().map(|l| l.1 + 1).max().unwrap_or(1);
    drop(grid);
    std::thread::scope(|scope| {
        for worker in 0..workers {
            let input = &input;
            let obstacles = &obstacles;
            let top = &top;
            let finished = &finished;
            let passes = &passes;
            let ripups = &ripups;
            let repairs = &repairs;
            let conflict_count = &conflict_count;
            let token = token.clone();
            let nodes = nodes.clone();
            let probes = probes.clone();
            scope.spawn(move||{
                let mut worker_input=input.clone();
                if worker_input.settings.side=="both"&&workers>=3 {
                    if worker==0 {worker_input.settings.side="bottom".into();}
                    if worker==1 {worker_input.settings.side="top".into();}
                }
                let input=&worker_input;
                let mut grid=Grid::new(input).unwrap();let mut memory=SearchMemory::new(&grid);
                let mut history=vec![0.;grid.len()];let mut routes=Vec::<Routed>::new();let mut iteration=input.iteration_offset;
                while token.load(AO::Relaxed)==run_id&&Instant::now()<deadline {
                    let elapsed=start.elapsed().as_secs_f64();let(levels,end)=stage(elapsed,budget,input.settings.flat_search_effort,max_levels);
                    // Diversified restarts revisit flat arrangements after expansion.
                    let allowed=if iteration>0&&iteration%5==4 {1}else{levels};
                    let stage_deadline=start+Duration::from_secs_f64(end);
                    if iteration%7==0||allowed<levels {routes.clear();history.iter_mut().for_each(|v|*v*=0.35);}
                    let mut order=(0..input.nets.len()).collect::<Vec<_>>();
                    order.sort_by_key(|&n|{
                        let count=input.nets[n].groups.len();
                        if (iteration+worker as u64)%2==0{usize::MAX-count}else{count}
                    });
                    let count=order.len();order.rotate_left((worker*7+iteration as usize*3)%count.max(1));
                    let pressure=1.+input.settings.congestion_avoidance.clamp(0.,100.)*0.08+iteration.min(15) as f64*1.2;
                    for net in order {
                        if Instant::now()>=stage_deadline||token.load(AO::Relaxed)!=run_id{break}
                        let old=routes.iter().filter(|r|r.net==net).count();
                        if old>0{ripups.fetch_add(old as u64,AO::Relaxed);}
                        routes.retain(|r|r.net!=net);
                        // Fair per-net slices: difficult early nets cannot consume
                        // the entire stage before later nets receive a search.
                        let slice=(budget/input.nets.len().max(1) as f64/4.).clamp(0.08,0.8);
                        let control=SearchControl{token:token.clone(),run_id,deadline:stage_deadline.min(Instant::now()+Duration::from_secs_f64(slice)),nodes:nodes.clone(),probes:probes.clone()};
                        let seed=iteration*workers as u64+worker as u64;
                        let added=route_net(input,obstacles,&mut grid,&mut memory,net,&routes,&history,pressure,allowed,seed,&control,false);
                        if old>0&&!added.is_empty(){repairs.fetch_add(1,AO::Relaxed);}
                        routes.extend(added);
                    }
                    // Negotiate only real physical conflicts, not intended shared
                    // solder pads. Provisional overlaps never reach the UI.
                    let mut conflicts=vec![0usize;routes.len()];
                    for a in 0..routes.len(){for b in a+1..routes.len(){
                        if routes[a].wires.iter().any(|wa|routes[b].wires.iter().any(|wb|wires_conflict(&input.boards,wa,wb,input.settings.clearance_mm))){
                            conflicts[a]+=1;conflicts[b]+=1;
                            let common=routes[a].nodes.iter().filter(|v|routes[b].nodes.binary_search(v).is_ok()).copied().collect::<Vec<_>>();
                            if common.is_empty(){for &v in routes[a].nodes.iter().chain(routes[b].nodes.iter()){history[v]=(history[v]+0.5).min(200.);}}
                            else{for v in common{history[v]=(history[v]+2.+input.settings.congestion_avoidance*0.03).min(200.);}}
                        }
                    }}
                    conflict_count.store(conflicts.iter().sum::<usize>()/2,AO::Relaxed);
                    let mut order=(0..routes.len()).collect::<Vec<_>>();order.sort_by_key(|&i|conflicts[i]);
                    let mut legal=Vec::<Routed>::new();let mut occupied=input.existing_wires.clone();
                    for i in order {
                        match valid_bundle(input,obstacles,&routes[i].wires,&occupied) {
                            Ok(())=>{occupied.extend(routes[i].wires.iter().cloned());legal.push(routes[i].clone());},
                            Err(_reason)=>{}
                        }
                    }
                    // Fill legal holes with hard occupancy, preserving the full
                    // exploratory plan for the next negotiated pass.
                    if Instant::now()<stage_deadline {
                        for net in 0..input.nets.len(){
                            if Instant::now()>=stage_deadline{break}
                            let control=SearchControl{token:token.clone(),run_id,deadline:stage_deadline.min(Instant::now()+Duration::from_millis(60)),nodes:nodes.clone(),probes:probes.clone()};
                            let added=route_net(input,obstacles,&mut grid,&mut memory,net,&legal,&history,pressure,allowed,1_000_000+iteration*workers as u64+worker as u64,&control,true);
                            legal.extend(added);
                        }
                    }
                    let candidate=assess(input,&grid,&legal,(iteration*workers as u64)+worker as u64);
                    if candidate.stats.connected>0 {
                        let mut list=top.lock().unwrap();
                        if !list.iter().any(|c|c.signature==candidate.signature){list.push(candidate);list.sort_by(compare_candidates);list.truncate(input.settings.alternatives.clamp(1,10));}
                    }
                    passes.fetch_add(1,AO::Relaxed);iteration+=1;
                }
                finished.fetch_add(1,AO::Release);
            });
        }
        let mut last_sent:Option<String>=None;
        while finished.load(AO::Acquire) < workers {
            // Copy only the current leader, not ten full wire trees every tick.
            let (leader,found,linked)={let ranked=top.lock().unwrap();
                (ranked.first().cloned(),ranked.len(),
                    ranked.first().map(|c|c.stats.connected).unwrap_or(0))};
            if let Some(c)=leader {
                if last_sent.as_deref()!=Some(c.signature.as_str()){
                    last_sent=Some(c.signature.clone());
                    emit(Event::Candidate(c));
                }
            }
            let (levels, _) = stage(
                start.elapsed().as_secs_f64(),
                budget,
                input.settings.flat_search_effort,
                max_levels,
            );
            emit(Event::Progress(Progress {
                phase: "searching",
                completed_attempts: passes.load(AO::Relaxed),
                total_attempts: 0,
                current_link: linked,
                total_links: requested(&input),
                net_id: None,
                candidates_found: found,
                expanded_nodes: nodes.load(AO::Relaxed),
                route_probes: probes.load(AO::Relaxed),
                elapsed_ms: start.elapsed().as_millis() as u64,
                budget_ms: (budget * 1000.) as u64,
                stage_levels: levels,
                provisional_conflicts: conflict_count.load(AO::Relaxed),
            }));
            std::thread::sleep(Duration::from_millis(250));
        }
    });
    let candidates = top.into_inner().unwrap();
    let complete = candidates.first().is_some_and(|c| c.stats.unrouted == 0);
    let cancelled = token.load(AO::Relaxed) != run_id;
    let reason = if cancelled {
        Some("Search cancelled; retained verified partial results.".into())
    } else if complete {
        None
    } else {
        Some("Time budget ended with unresolved physical connections.".into())
    };
    ResultSet {
        candidates,
        missing_contacts: vec![],
        limited: !complete,
        reason,
        attempts: passes.load(AO::Relaxed),
        expanded_nodes: nodes.load(AO::Relaxed),
        route_probes: probes.load(AO::Relaxed),
        ripup_attempts: ripups.load(AO::Relaxed),
        ripup_successes: repairs.load(AO::Relaxed),
        provisional_conflicts: conflict_count.load(AO::Relaxed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Request {
        Request {
            request_id: 1,
            iteration_offset: 0,
            boards: vec![Board {
                id: "b".into(),
                columns: 10,
                rows: 10,
                pitch_mm: 2.54,
                thickness_mm: 1.6,
                hole_radius_mm: 0.5,
                width_mm: 28.,
                depth_mm: 28.,
                position_mm: [0., 0.],
                rotation_quarter_turns: 0,
            }],
            nets: vec![],
            existing_wires: vec![],
            obstacles: vec![],
            pin_pads: vec![],
            settings: Settings {
                side: "bottom".into(),
                max_levels: 2,
                maximum_height_mm: 5.,
                diameter_mm: 0.54,
                clearance_mm: 0.12,
                alternatives: 10,
                budget_seconds: 1,
                congestion_avoidance: 70.,
                detour_tolerance: 70.,
                flat_search_effort: 60.,
                allow_bare_wire: true,
                bare_wire_power_ground: true,
                bare_wire_other_nets: false,
            },
        }
    }
    #[test]
    fn continuation_cursor_defaults_to_zero() {
        let mut json = serde_json::to_value(fixture()).unwrap();
        json.as_object_mut().unwrap().remove("iterationOffset");
        let request: Request = serde_json::from_value(json).unwrap();
        assert_eq!(request.iteration_offset, 0);
    }

    #[test]
    fn continuation_cursor_round_trips() {
        let mut request = fixture();
        request.iteration_offset = 17;
        let encoded = serde_json::to_value(&request).unwrap();
        assert_eq!(encoded["iterationOffset"].as_u64(), Some(17));
        let decoded: Request = serde_json::from_value(encoded).unwrap();
        assert_eq!(decoded.iteration_offset, 17);
    }

    fn a(x: usize, z: usize) -> Anchor {
        Anchor {
            board_id: "b".into(),
            hole: Hole { column: x, row: z },
            face: Face::Bottom,
        }
    }
    #[test]
    fn bare_wire_net_policy_preserves_geometry_and_solder_bridges() {
        let mut input = fixture();
        input.nets = vec![
            Net {id:"GND".into(),groups:vec![]},
            Net {id:"SDA".into(),groups:vec![]},
        ];
        let base = Wire {
            id:"bare".into(),diameter_mm:0.54,start:a(1,1),
            end:Endpoint::Connected{anchor:a(3,1)},
            points:vec![[0.,0.,0.],[1.,0.,0.]],
            construction:Some("bareWire".into()),solder_bridge_start:None,
        };
        let mut bridge=base.clone();
        bridge.id="solder-bridge".into();
        bridge.solder_bridge_start=Some(a(1,1));
        let routes=vec![
            Routed{net:0,a:0,b:0,wires:vec![base.clone()],nodes:vec![]},
            Routed{net:1,a:0,b:0,wires:vec![base.clone(),bridge.clone()],nodes:vec![]}
        ];
        let mut wires=vec![base.clone(),base.clone(),bridge.clone()];
        apply_bare_wire_net_policy(&input,&routes,&mut wires);
        assert_eq!(wires[0].construction.as_deref(),Some("bareWire"));
        assert_eq!(wires[1].construction.as_deref(),Some("insulated"));
        assert_eq!(wires[2].construction.as_deref(),Some("bareWire"));
        assert_eq!(wires[1].points,base.points);

        input.settings.bare_wire_other_nets=true;
        let mut wires=vec![base.clone(),base.clone(),bridge.clone()];
        apply_bare_wire_net_policy(&input,&routes,&mut wires);
        assert_eq!(wires[1].construction.as_deref(),Some("bareWire"));

        input.settings.allow_bare_wire=false;
        let mut wires=vec![base.clone(),base.clone(),bridge.clone()];
        apply_bare_wire_net_policy(&input,&routes,&mut wires);
        assert_eq!(wires[0].construction.as_deref(),Some("insulated"));
        assert_eq!(wires[1].construction.as_deref(),Some("insulated"));
        assert_eq!(wires[2].construction.as_deref(),Some("bareWire"));
    }
    #[test]
    fn common_voltage_and_ground_net_names_are_recognized() {
        for label in ["GND","/GND","AGND","VCC","VDD_3V3","+24V","3V3","5V","V_3V3"] {
            assert!(is_power_ground_net(label),"{label}");
        }
        for label in ["SDA","/MOTOR_EN","SIGNAL","Net-(U1-Pad3)"] {
            assert!(!is_power_ground_net(label),"{label}");
        }
    }

    #[test]
    fn bare_policy_uses_short_links_and_respects_opt_out_and_crossings() {
        let mut input = fixture();
        let grid = Grid::new(&input).unwrap();
        let link = |id: &str, from: Anchor, to: Anchor, lift: f64| {
            let a = anchor_point(&input.boards, &from).unwrap();
            let b = anchor_point(&input.boards, &to).unwrap();
            let y = a[1] - grid.base - lift;
            Wire {
                id: id.into(),
                diameter_mm: 0.54,
                start: from,
                end: Endpoint::Connected { anchor: to },
                points: vec![a, [a[0], y, a[2]], [b[0], y, b[2]], b],
                construction: Some("insulated".into()),
                solder_bridge_start: None,
            }
        };
        let short = link("short", a(2, 3), a(4, 3), 0.);
        let long = link("long", a(1, 6), a(8, 6), 0.);
        let raised = link("raised", a(2, 8), a(4, 8), grid.step);
        let crossing = link("crossing", a(3, 2), a(3, 4), grid.step);
        let result = choose_construction(&input, &grid, vec![short.clone(), long, raised]);
        assert_eq!(result[0].construction.as_deref(), Some("bareWire"));
        assert!(result[1..]
            .iter()
            .all(|w| w.construction.as_deref() == Some("insulated")));
        let result = choose_construction(&input, &grid, vec![short.clone(), crossing]);
        assert!(result
            .iter()
            .all(|w| w.construction.as_deref() == Some("insulated")));
        let mut bridge = short.clone();
        bridge.id = "bridge".into();
        bridge.solder_bridge_start = Some(bridge.start.clone());
        bridge.construction = Some("bareWire".into());
        input.settings.allow_bare_wire = false;
        let result = choose_construction(&input, &grid, vec![short, bridge]);
        assert_eq!(result[0].construction.as_deref(), Some("insulated"));
        assert_eq!(result[1].construction.as_deref(), Some("bareWire"));
    }

    #[test]
    fn insulated_fallback_does_not_expose_metal_over_foreign_pins() {
        let mut input = fixture();
        input.settings.max_levels = 1;
        let start = a(4, 4);
        let end = a(7, 4);
        input.nets = vec![Net {
            id: "signal".into(),
            groups: vec![vec![start.clone()], vec![end.clone()]],
        }];
        for x in 0..10 {
            for z in 0..10 {
                let site = a(x, z);
                if same_hole(&site, &start) || same_hole(&site, &end) {
                    continue;
                }
                input.pin_pads.push(NetPad {
                    board_id: "b".into(),
                    hole: site.hole,
                    net_id: "foreign".into(),
                });
            }
        }
        let result = solve(input.clone(), Arc::new(AtomicU64::new(1)), 1, |_| {});
        let best = result.candidates.first().expect("insulated fallback");
        assert_eq!(best.stats.unrouted, 0);
        assert!(best
            .wires
            .iter()
            .any(|w| w.construction.as_deref() == Some("insulated")));
        for wire in &best.wires {
            if wire.solder_bridge_start.is_none() {
                let bare = Wire {
                    construction: Some("bareWire".into()),
                    ..wire.clone()
                };
                assert!(valid_wire(&input, &Obstacles::new(&[]), &bare, &[]).is_err());
            }
        }
    }
    #[test]
    fn removes_height_stairs_only_when_the_flat_run_is_clear() {
        let mut input = fixture();
        let start = a(2, 2);
        let end = a(7, 2);
        let p = anchor_point(&input.boards, &start).unwrap();
        let q = anchor_point(&input.boards, &end).unwrap();
        let wire = Wire {
            id: "stairs".into(),
            diameter_mm: 0.54,
            start,
            end: Endpoint::Connected { anchor: end },
            points: vec![
                p,
                [p[0], -2.05, p[2]],
                [p[0] + 2., -2.05, p[2]],
                [p[0] + 2., -2.83, p[2]],
                [q[0] - 2., -2.83, q[2]],
                [q[0] - 2., -2.05, q[2]],
                [q[0], -2.05, q[2]],
                q,
            ],
            construction: None,
            solder_bridge_start: None,
        };
        let flat = smooth_height(&input, &Obstacles::new(&[]), wire.clone(), &[]);
        assert_eq!(intermediate_height_changes(&wire), 2);
        assert_eq!(intermediate_height_changes(&flat), 0);
        assert_eq!(flat.points.len(), 4);
        assert_eq!(flat.points[0], p);
        assert_eq!(*flat.points.last().unwrap(), q);
        input.obstacles.push(Box3 {
            min: [p[0] + 0.7, -3., p[2] - 0.1],
            max: [p[0] + 1.1, -2.7, p[2] + 0.1],
        });
        let blocked = smooth_height(&input, &Obstacles::new(&input.obstacles), wire.clone(), &[]);
        assert_eq!(blocked.points, wire.points);
    }
    #[test]
    fn routes_from_a_blocked_terminal_via_a_free_pad_bridge() {
        let mut input = fixture();
        input.settings.max_levels = 1;
        let start = a(4, 4);
        let end = a(7, 4);
        input.nets = vec![Net {
            id: "signal".into(),
            groups: vec![vec![start.clone()], vec![end]],
        }];
        let bs = a(4, 1);
        let be = a(4, 7);
        let p = anchor_point(&input.boards, &bs).unwrap();
        let q = anchor_point(&input.boards, &be).unwrap();
        let y = -2.05;
        input.existing_wires.push(Wire {
            id: "fixed-crossing".into(),
            diameter_mm: 0.54,
            start: bs,
            end: Endpoint::Connected { anchor: be },
            points: vec![p, [p[0], y, p[2]], [q[0], y, q[2]], q],
            construction: None,
            solder_bridge_start: None,
        });
        let result = solve(input.clone(), Arc::new(AtomicU64::new(1)), 1, |_| {});
        let best = result.candidates.first().expect("bridge + wire route");
        assert_eq!(best.stats.unrouted, 0);
        assert_eq!(best.stats.peak_level, 0);
        assert!(best.wires.iter().any(|w| w.solder_bridge_start.is_some()));
        assert!(best.wires.iter().all(|w| w.id != "fixed-crossing"));
        assert!(valid_bundle(
            &input,
            &Obstacles::new(&[]),
            &best.wires,
            &input.existing_wires
        )
        .is_ok());
        for (x, z) in [(3, 4), (5, 4), (4, 3), (4, 5)] {
            input.pin_pads.push(NetPad {
                board_id: "b".into(),
                hole: Hole { column: x, row: z },
                net_id: "foreign".into(),
            });
        }
        let blocked = solve(input, Arc::new(AtomicU64::new(1)), 1, |_| {});
        assert!(blocked.candidates.iter().all(|c| c.stats.unrouted > 0));
    }
    #[test]
    fn equal_height_complete_routes_prefer_one_side_over_less_raised_wire() {
        let mut one = Candidate {
            id: "one".into(),
            wires: vec![],
            stats: Stats {
                sides: 1,
                peak_level: 1,
                raised_distance: 500.,
                ..Stats::default()
            },
            score: 3000.,
            unrouted_nets: vec![],
            signature: "one".into(),
        };
        let mut two = one.clone();
        two.stats.sides = 2;
        two.stats.raised_distance = 200.;
        two.score = 2000.;
        assert_eq!(compare_candidates(&one, &two), Ordering::Less);
        one.stats.unrouted = 1;
        assert_eq!(compare_candidates(&one, &two), Ordering::Greater);
    }
    #[test]
    fn three_parallel_low_routes_are_complete_and_physically_valid() {
        let mut input = fixture();
        input.settings.max_levels = 1;
        for i in 0..3 {
            input.nets.push(Net {
                id: format!("n{i}"),
                groups: vec![vec![a(1, i + 2)], vec![a(8, i + 2)]],
            });
        }
        let before = serde_json::to_string(&input).unwrap();
        let result = solve(input.clone(), Arc::new(AtomicU64::new(1)), 1, |_| {});
        let best = &result.candidates[0];
        assert_eq!(best.stats.connected, 3);
        assert_eq!(best.stats.unrouted, 0);
        assert_eq!(best.stats.peak_level, 0);
        assert!(best
            .wires
            .iter()
            .any(|w| w.solder_bridge_start.is_none()
                && w.construction.as_deref() == Some("insulated")));
        let obstacles = Obstacles::new(&input.obstacles);
        let mut occupied=input.existing_wires.clone();
        for wire in &best.wires{
            assert!(valid_wire(&input,&obstacles,wire,&occupied).is_ok());
            occupied.push(wire.clone());
        }
        assert_eq!(before, serde_json::to_string(&input).unwrap());
    }
    #[test]
    fn rust_solver_connects_a_net_across_two_separate_boards() {
        let mut input=fixture();
        let mut second=input.boards[0].clone();
        second.id="second".into();
        second.position_mm=[38.,0.];
        second.thickness_mm=1.2;
        input.boards.push(second);
        let start=Anchor{board_id:"b".into(),
            hole:Hole{column:9,row:4},face:Face::Bottom};
        let end=Anchor{board_id:"second".into(),
            hole:Hole{column:0,row:4},face:Face::Bottom};
        input.nets=vec![Net{id:"SDA".into(),
            groups:vec![vec![start],vec![end]]}];
        input.settings.budget_seconds=3;
        let result=solve(input.clone(),Arc::new(AtomicU64::new(1)),1,|_|{});
        let best=result.candidates.first().expect("cross-board connected candidate");
        assert_eq!(best.stats.unrouted,0);
        assert_eq!(best.stats.connected,1);
        assert!(best.wires.iter().any(|wire|
            matches!(&wire.end,Endpoint::Connected{anchor}
                if wire.start.board_id!=anchor.board_id)));
        assert!(valid_bundle(&input,&Obstacles::new(&[]),
            &best.wires,&input.existing_wires).is_ok());
    }
    #[test]
    fn cross_board_connection_uses_each_boards_own_solder_surface() {
        let mut input=fixture();
        let mut second=input.boards[0].clone();
        second.id="thin-board".into();
        second.position_mm=[38.,0.];
        second.thickness_mm=1.2;
        input.boards.push(second);
        let thick=Anchor{board_id:"b".into(),hole:Hole{column:9,row:5},face:Face::Bottom};
        let thin=Anchor{board_id:"thin-board".into(),hole:Hole{column:0,row:5},face:Face::Bottom};
        let a=anchor_point(&input.boards,&thick).unwrap();
        let b=anchor_point(&input.boards,&thin).unwrap();
        let mid_y=-input.boards[0].thickness_mm-0.06-0.54/2.0-0.12;
        let wire=Wire{id:"across-boards".into(),diameter_mm:0.54,
            start:thick.clone(),end:Endpoint::Connected{anchor:thin.clone()},
            points:vec![a,[a[0],mid_y,a[2]],[b[0],mid_y,b[2]],b],
            construction:Some("insulated".into()),solder_bridge_start:None};
        let obs=Obstacles::new(&[]);
        assert!(valid_wire(&input,&obs,&wire,&[]).is_ok(),
            "A thick-board start must connect to a thinner-board end");
        let reversed=Wire{id:"reversed".into(),start:thin,
            end:Endpoint::Connected{anchor:thick},
            points:wire.points.iter().copied().rev().collect(),..wire};
        assert!(valid_wire(&input,&obs,&reversed,&[]).is_ok(),
            "The cross-board route must also be legal in the reverse direction");
    }
    #[test]
    fn trimmed_pin_obstacles_allow_terminal_entry_without_ignoring_bodies() {
        let mut input=fixture();
        let start=a(1,4);let end=a(8,4);
        let p=anchor_point(&input.boards,&start).unwrap();
        let q=anchor_point(&input.boards,&end).unwrap();
        let y=-2.05;
        let wire=Wire{id:"terminal".into(),diameter_mm:0.54,start:start.clone(),
            end:Endpoint::Connected{anchor:end.clone()},
            points:vec![p,[p[0],y,p[2]],[q[0],y,q[2]],q],
            construction:Some("insulated".into()),solder_bridge_start:None};
        // Same obstacle preparation as the editor: matched tails end halfway
        // into this 1.6 mm board, not at an arbitrary global board height.
        let raw=Box3{min:[q[0]-0.3,-3.0,q[2]-0.3],max:[q[0]+0.3,1.0,q[2]+0.3]};
        input.obstacles=vec![raw.clone()];
        assert!(valid_wire(&input,&Obstacles::new(&input.obstacles),&wire,&[]).is_err());
        input.obstacles[0].min[1]=-0.8;
        assert!(valid_wire(&input,&Obstacles::new(&input.obstacles),&wire,&[]).is_ok());
        input.nets=vec![Net{id:"SIGNAL".into(),groups:vec![vec![start],vec![end]]}];
        let result=solve(input.clone(),Arc::new(AtomicU64::new(1)),1,|_|{});
        let best=result.candidates.first().expect("trimmed terminal route");
        assert_eq!(best.stats.unrouted,0);
        assert!(valid_bundle(&input,&Obstacles::new(&input.obstacles),&best.wires,&[]).is_ok());
        input.obstacles.push(Box3{min:[-1.0,-3.0,p[2]-1.0],max:[1.0,-1.8,p[2]+1.0]});
        assert!(valid_wire(&input,&Obstacles::new(&input.obstacles),&wire,&[]).is_err());
    }
    #[test]
    fn fixed_manual_wire_is_preserved_and_avoided() {
        let mut input = fixture();
        let from = a(4, 2);
        let to = a(4, 7);
        let p = anchor_point(&input.boards, &from).unwrap();
        let q = anchor_point(&input.boards, &to).unwrap();
        let manual = Wire {
            id: "manual".into(),
            diameter_mm: 0.54,
            start: from,
            end: Endpoint::Connected { anchor: to },
            points: vec![p, [p[0], -2.05, p[2]], [q[0], -2.05, q[2]], q],
            construction: None,
            solder_bridge_start: None,
        };
        input.existing_wires.push(manual);
        input.nets.push(Net {
            id: "signal".into(),
            groups: vec![vec![a(1, 4)], vec![a(8, 4)]],
        });
        let result = solve(input.clone(), Arc::new(AtomicU64::new(1)), 1, |_| {});
        let best = &result.candidates[0];
        assert_eq!(best.stats.connected, 1);
        assert!(best.wires.iter().all(|w| w.id != "manual"));
        let obstacles=Obstacles::new(&input.obstacles);
        let mut occupied=input.existing_wires.clone();
        for wire in &best.wires{
            assert!(valid_wire(&input,&obstacles,wire,&occupied).is_ok());
            occupied.push(wire.clone());
        }
    }
    #[test]
    fn clock_opens_one_level_at_a_time() {
        assert_eq!(stage(0., 90., 60., 4).0, 1);
        assert_eq!(stage(54., 90., 60., 4).0, 2);
        assert_eq!(stage(66., 90., 60., 4).0, 3);
        assert_eq!(stage(78., 90., 60., 4).0, 4);
    }
    #[test]
    fn already_cancelled_run_returns_without_search() {
        let mut input = fixture();
        input.nets.push(Net {
            id: "n".into(),
            groups: vec![vec![a(1, 1)], vec![a(8, 8)]],
        });
        let result = solve(input, Arc::new(AtomicU64::new(2)), 1, |_| {});
        assert_eq!(result.expanded_nodes, 0);
        assert!(result.candidates.is_empty());
        assert!(result.reason.as_deref().unwrap_or_default().contains("cancelled"));
    }
    #[test]
    fn diagonal_or_undeclared_board_contacts_are_rejected() {
        let input = fixture();
        let start = a(1, 1);
        let end = a(8, 8);
        let p = anchor_point(&input.boards, &start).unwrap();
        let q = anchor_point(&input.boards, &end).unwrap();
        let mut w = Wire {
            id: "bad".into(),
            diameter_mm: 0.54,
            start,
            end: Endpoint::Connected { anchor: end },
            points: vec![p, q],
            construction: None,
            solder_bridge_start: None,
        };
        assert!(valid_wire(&input, &Obstacles::new(&[]), &w, &[]).is_err());
        w.points = vec![p, [p[0], 0., p[2]], [q[0], 0., p[2]], [q[0], 0., q[2]], q];
        assert!(valid_wire(&input, &Obstacles::new(&[]), &w, &[]).is_err());
    }
}

