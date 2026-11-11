use crate::{geometry::*, types::*};
use std::{
    cmp::Ordering,
    collections::{BinaryHeap, HashMap, HashSet},
    sync::{
        atomic::{AtomicU64, Ordering as AtomicOrdering},
        Arc,
    },
    time::Instant,
};

#[derive(Clone)]
pub struct Routed {
    pub net: usize,
    pub a: usize,
    pub b: usize,
    pub wires: Vec<Wire>,
    pub nodes: Vec<usize>,
}
pub struct Grid {
    pub xs: Vec<f64>,
    pub zs: Vec<f64>,
    pub ys: Vec<f64>,
    pub layers: Vec<(Face, usize)>,
    pub edge_cache: Vec<u8>,
    pub base: f64,
    pub step: f64,
}
impl Grid {
    pub fn new(input: &Request) -> Result<Self, String> {
        let clearance = input.settings.clearance_mm.max(0.1);
        let spacing = input.settings.diameter_mm + clearance + 0.025;
        let mut xs = Vec::new();
        let mut zs = Vec::new();
        for b in &input.boards {
            let divisions = (b.pitch_mm / spacing).floor().clamp(1., 4.) as usize;
            for col in 0..b.columns {
                for row in 0..b.rows {
                    // Coordinates are independently collected; do not materialize a
                    // quadratic number of duplicate points for every board hole.
                    if row > 0 && col > 0 {
                        continue;
                    }
                    let [x, z] = b.xz(&Hole { column: col, row });
                    xs.push(x);
                    zs.push(z);
                    for part in 1..divisions {
                        let offset = part as f64 * b.pitch_mm / divisions as f64;
                        if b.rotation_quarter_turns % 2 == 0 {
                            if col + 1 < b.columns {
                                xs.push(
                                    x + if b.rotation_quarter_turns == 0 {
                                        offset
                                    } else {
                                        -offset
                                    },
                                );
                            }
                            if row + 1 < b.rows {
                                zs.push(
                                    z + if b.rotation_quarter_turns == 0 {
                                        offset
                                    } else {
                                        -offset
                                    },
                                );
                            }
                        } else {
                            if col + 1 < b.columns {
                                zs.push(
                                    z + if b.rotation_quarter_turns == 1 {
                                        -offset
                                    } else {
                                        offset
                                    },
                                );
                            }
                            if row + 1 < b.rows {
                                xs.push(
                                    x + if b.rotation_quarter_turns == 1 {
                                        offset
                                    } else {
                                        -offset
                                    },
                                );
                            }
                        }
                    }
                }
            }
            let bb = b.bounds();
            let margin = input.settings.diameter_mm / 2. + clearance + 0.06;
            xs.extend([bb.min[0] + margin, bb.max[0] - margin]);
            zs.extend([bb.min[2] + margin, bb.max[2] - margin]);
        }
        for v in [&mut xs, &mut zs] {
            v.sort_by(f64::total_cmp);
            v.dedup_by(|a, b| (*a - *b).abs() < EPS);
        }
        let base = input.settings.diameter_mm / 2. + clearance;
        let step = input.settings.diameter_mm + 2. * clearance;
        let thickness = input
            .boards
            .iter()
            .map(|b| b.thickness_mm)
            .fold(0., f64::max);
        let mut ys = Vec::new();
        let mut layers = Vec::new();
        for face in [Face::Bottom, Face::Top] {
            if input.settings.side == "top" && face == Face::Bottom
                || input.settings.side == "bottom" && face == Face::Top
            {
                continue;
            }
            for level in 0..input.settings.max_levels.min(12) {
                let height = 0.06 + base + step * level as f64;
                if height > input.settings.maximum_height_mm + EPS {
                    break;
                }
                layers.push((face, level));
                ys.push(if face == Face::Top {
                    height
                } else {
                    -thickness - height
                });
            }
        }
        let size = xs.len() * zs.len() * ys.len();
        if size == 0 {
            return Err("No legal routing height or empty board.".into());
        }
        if size > 1_500_000 {
            return Err("Routing lattice exceeds 1.5 million points; reduce maximum levels or route a smaller assembly.".into());
        }
        Ok(Self {
            xs,
            zs,
            ys,
            layers,
            edge_cache: vec![0; size * 3],
            base,
            step,
        })
    }
    pub fn len(&self) -> usize {
        self.xs.len() * self.zs.len() * self.ys.len()
    }
    pub fn id(&self, x: usize, z: usize, l: usize) -> usize {
        (l * self.zs.len() + z) * self.xs.len() + x
    }
    pub fn indices(&self, id: usize) -> (usize, usize, usize) {
        let x = id % self.xs.len();
        let rest = id / self.xs.len();
        (x, rest % self.zs.len(), rest / self.zs.len())
    }
    pub fn point(&self, id: usize) -> Point {
        let (x, z, l) = self.indices(id);
        [self.xs[x], self.ys[l], self.zs[z]]
    }
    pub fn at(&self, p: Point, layer: usize) -> Option<usize> {
        Some(self.id(
            self.xs.iter().position(|x| (*x - p[0]).abs() < EPS)?,
            self.zs.iter().position(|z| (*z - p[2]).abs() < EPS)?,
            layer,
        ))
    }
    fn neighbours(&self, id: usize, levels: usize) -> Vec<(usize, usize)> {
        let (x, z, l) = self.indices(id);
        let mut out = Vec::with_capacity(6);
        if x > 0 {
            out.push((self.id(x - 1, z, l), 0))
        }
        if x + 1 < self.xs.len() {
            out.push((self.id(x + 1, z, l), 1))
        }
        if z > 0 {
            out.push((self.id(x, z - 1, l), 2))
        }
        if z + 1 < self.zs.len() {
            out.push((self.id(x, z + 1, l), 3))
        }
        for next in [l.checked_sub(1), Some(l + 1)].into_iter().flatten() {
            if next < self.layers.len()
                && self.layers[next].0 == self.layers[l].0
                && self.layers[next].1 < levels
            {
                out.push((self.id(x, z, next), if next < l { 4 } else { 5 }));
            }
        }
        out
    }
    fn fixed_edge(
        &mut self,
        input: &Request,
        obstacles: &Obstacles,
        a: usize,
        b: usize,
        dir: usize,
    ) -> bool {
        let key = a.min(b) * 3 + dir / 2;
        if self.edge_cache[key] == 0 {
            let p = self.point(a);
            let q = self.point(b);
            let r = input.settings.diameter_mm / 2. + input.settings.clearance_mm.max(0.1);
            let blocked = obstacles.blocked(p, q, r)
                || input
                    .boards
                    .iter()
                    .any(|board| segment_box(p, q, &board.bounds(), r));
            self.edge_cache[key] = if blocked { 2 } else { 1 };
        }
        self.edge_cache[key] == 1
    }
    pub fn resources(&self, path: &[usize], radius: f64) -> Vec<usize> {
        let mut all = HashSet::new();
        for &id in path {
            all.insert(id);
            let (x, z, l) = self.indices(id);
            let p = self.point(id);
            // Include nearby tracks for closely spaced coordinates on rotated
            // or independently positioned boards, not only exact node overlap.
            for xx in x.saturating_sub(1)..=(x + 1).min(self.xs.len() - 1) {
                for zz in z.saturating_sub(1)..=(z + 1).min(self.zs.len() - 1) {
                    for ll in l.saturating_sub(1)..=(l + 1).min(self.ys.len() - 1) {
                        let v = self.id(xx, zz, ll);
                        if distance(p, self.point(v)) < radius - EPS {
                            all.insert(v);
                        }
                    }
                }
            }
        }
        let mut out = all.into_iter().collect::<Vec<_>>();
        out.sort_unstable();
        out
    }
}
#[derive(Clone, Copy)]
struct Entry {
    cost: f64,
    g: f64,
    state: usize,
}
impl PartialEq for Entry {
    fn eq(&self, b: &Self) -> bool {
        self.cost == b.cost && self.state == b.state
    }
}
impl Eq for Entry {}
impl Ord for Entry {
    fn cmp(&self, b: &Self) -> Ordering {
        b.cost
            .total_cmp(&self.cost)
            .then_with(|| b.g.total_cmp(&self.g))
            .then_with(|| self.state.cmp(&b.state))
    }
}
impl PartialOrd for Entry {
    fn partial_cmp(&self, b: &Self) -> Option<Ordering> {
        Some(self.cmp(b))
    }
}
pub struct SearchMemory {
    distance: Vec<f64>,
    previous: Vec<usize>,
    stamp: Vec<u32>,
    epoch: u32,
}
impl SearchMemory {
    pub fn new(grid: &Grid) -> Self {
        let n = grid.len() * 7;
        Self {
            distance: vec![0.; n],
            previous: vec![usize::MAX; n],
            stamp: vec![0; n],
            epoch: 0,
        }
    }
    fn reset(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        if self.epoch == 0 {
            self.stamp.fill(0);
            self.epoch = 1;
        }
    }
    fn get(&self, s: usize) -> f64 {
        if self.stamp[s] == self.epoch {
            self.distance[s]
        } else {
            f64::INFINITY
        }
    }
    fn set(&mut self, s: usize, g: f64, prev: usize) {
        self.stamp[s] = self.epoch;
        self.distance[s] = g;
        self.previous[s] = prev;
    }
}
pub struct SearchControl {
    pub token: Arc<AtomicU64>,
    pub run_id: u64,
    pub deadline: Instant,
    pub nodes: Arc<AtomicU64>,
    pub probes: Arc<AtomicU64>,
}
impl SearchControl {
    pub fn active(&self) -> bool {
        Instant::now() < self.deadline && self.token.load(AtomicOrdering::Relaxed) == self.run_id
    }
}
fn terminal_clear(input: &Request, obs: &Obstacles, anchor: &Anchor, raised: Point) -> bool {
    let Some(p) = anchor_point(&input.boards, anchor) else {
        return false;
    };
    let b = input
        .boards
        .iter()
        .find(|b| b.id == anchor.board_id)
        .unwrap();
    if input.settings.diameter_mm > b.hole_radius_mm * 2. - 0.04 {
        return false;
    }
    let length = distance(p, raised);
    let collar = input.settings.diameter_mm + 2. * input.settings.clearance_mm.max(0.08);
    if length <= collar {
        return true;
    }
    let cut = [p[0], p[1] + (raised[1] - p[1]) * collar / length, p[2]];
    !obs.blocked(
        cut,
        raised,
        input.settings.diameter_mm / 2. + input.settings.clearance_mm.max(0.1),
    )
}
fn occupied_edge(
    input: &Request,
    occupied: &[Wire],
    a: Point,
    b: Point,
    from: &Anchor,
    to: &Anchor,
) -> bool {
    for w in occupied {
        let r = (w.diameter_mm + input.settings.diameter_mm) / 2.
            + input.settings.clearance_mm.max(0.1);
        for (i, p) in w.points.windows(2).enumerate() {
            if separated_above_bridge(
                a,
                b,
                input.settings.diameter_mm / 2.,
                false,
                p[0],
                p[1],
                w.diameter_mm / 2.,
                w.solder_bridge_start.is_some() && i + 2 == w.points.len(),
                input.settings.clearance_mm.max(0.1),
            ) {
                continue;
            }
            if segment_distance(a, b, p[0], p[1]) >= r - EPS {
                continue;
            }
            let shared = [from, to].iter().any(|site| {
                w.anchors().iter().any(|x| same_hole(site, x))
                    && anchor_point(&input.boards, site).is_some_and(|pad| {
                        let near = |v: Point| {
                            (v[0] - pad[0]).abs() < EPS
                                && (v[2] - pad[2]).abs() < EPS
                                && (v[1] - pad[1]).abs() < 2.5
                        };
                        [a, b].iter().any(|&v| near(v)) && p.iter().any(|&v| near(v))
                    })
            });
            if !shared {
                return true;
            }
        }
    }
    false
}
#[derive(Clone)]
struct Port {
    anchor: Anchor,
    bridge: Option<Wire>,
    cost: f64,
}
// A port is either the terminal itself or one unused adjacent pad reached by
// a real solder bridge. Never borrow a pin, a foreign net, or an occupied pad.
fn ports(
    input: &Request,
    obstacles: &Obstacles,
    occupied: &[Wire],
    terminal: &Anchor,
    reserved: &[Anchor],
    id: &str,
    label: &str,
) -> Vec<Port> {
    let mut out = vec![Port {
        anchor: terminal.clone(),
        bridge: None,
        cost: 0.,
    }];
    let Some(board) = input.boards.iter().find(|b| b.id == terminal.board_id) else {
        return out;
    };
    for (dx, dz) in [(-1, 0), (1, 0), (0, -1), (0, 1)] {
        let x = terminal.hole.column as i32 + dx;
        let z = terminal.hole.row as i32 + dz;
        if x < 0 || z < 0 || x >= board.columns as i32 || z >= board.rows as i32 {
            continue;
        }
        let pad = Anchor {
            hole: Hole {
                column: x as usize,
                row: z as usize,
            },
            ..terminal.clone()
        };
        if reserved.iter().any(|a| same_hole(a, &pad))
            || input
                .pin_pads
                .iter()
                .any(|p| p.board_id == pad.board_id && p.hole == pad.hole)
            || input
                .nets
                .iter()
                .flat_map(|n| n.groups.iter().flatten())
                .any(|a| same_hole(a, &pad))
            || occupied
                .iter()
                .flat_map(|w| w.anchors())
                .any(|a| same_hole(a, &pad))
        {
            continue;
        }
        let (Some(a), Some(b)) = (
            anchor_point(&input.boards, terminal),
            anchor_point(&input.boards, &pad),
        ) else {
            continue;
        };
        let bridge = Wire {
            id: format!("{id}-{label}-bridge-{x}-{z}-{:?}", pad.face),
            diameter_mm: input.settings.diameter_mm,
            start: terminal.clone(),
            end: Endpoint::Connected {
                anchor: pad.clone(),
            },
            points: vec![a, b],
            construction: Some("bareWire".into()),
            solder_bridge_start: Some(terminal.clone()),
        };
        if valid_wire(input, obstacles, &bridge, occupied).is_ok() {
            out.push(Port {
                anchor: pad,
                bridge: Some(bridge),
                cost: board.pitch_mm,
            });
        }
    }
    out
}
pub fn valid_bundle(
    input: &Request,
    obstacles: &Obstacles,
    wires: &[Wire],
    occupied: &[Wire],
) -> Result<(), String> {
    let mut all = occupied.to_vec();
    for wire in wires {
        valid_wire(input, obstacles, wire, &all)?;
        all.push(wire.clone());
    }
    Ok(())
}
pub fn intermediate_height_changes(wire: &Wire) -> usize {
    wire.points
        .windows(2)
        .enumerate()
        .filter(|(i, p)| *i > 0 && *i + 2 < wire.points.len() && (p[1][1] - p[0][1]).abs() > EPS)
        .count()
}
/// Keep the existing maximum height, but avoid intermediate stair steps when
/// the complete flat run and its two terminal legs are physically legal.
pub fn smooth_height(
    input: &Request,
    obstacles: &Obstacles,
    wire: Wire,
    occupied: &[Wire],
) -> Wire {
    if wire.solder_bridge_start.is_some() || intermediate_height_changes(&wire) == 0 {
        return wire;
    }
    let inner = &wire.points[1..wire.points.len() - 1];
    let y = inner
        .iter()
        .map(|p| p[1])
        .reduce(|a, b| {
            if wire.start.face == Face::Top {
                a.max(b)
            } else {
                a.min(b)
            }
        })
        .unwrap();
    let mut points = vec![wire.points[0]];
    points.extend(inner.iter().map(|p| [p[0], y, p[2]]));
    points.push(*wire.points.last().unwrap());
    let flat = Wire {
        points: simplify(points),
        ..wire.clone()
    };
    if valid_wire(input, obstacles, &flat, occupied).is_ok() {
        flat
    } else {
        wire
    }
}
#[derive(Clone, Copy)]
pub struct RouteQuery<'a> {
    pub input: &'a Request,
    pub obstacles: &'a Obstacles,
    pub occupied: &'a [Wire],
    pub reserved_pads: &'a [Anchor],
    pub occupancy: &'a [u16],
    pub history: &'a [f64],
    pub pressure: f64,
    pub from: &'a Anchor,
    pub to: &'a Anchor,
    pub id: &'a str,
    pub levels: usize,
    pub control: &'a SearchControl,
}
pub fn route(
    grid: &mut Grid,
    memory: &mut SearchMemory,
    q: RouteQuery<'_>,
) -> Option<(Vec<Wire>, Vec<usize>)> {
    q.control.probes.fetch_add(1, AtomicOrdering::Relaxed);
    let input = q.input;
    let diameter = input.settings.diameter_mm;
    let mut targets = HashMap::<usize, Port>::new();
    let mut origins = HashMap::<usize, Port>::new();
    let mut starts = Vec::new();
    let mut endpoints = Vec::new();
    for l in 0..grid.layers.len() {
        let (face, level) = grid.layers[l];
        if level >= q.levels {
            continue;
        }
        let from = Anchor {
            face,
            ..q.from.clone()
        };
        let to = Anchor {
            face,
            ..q.to.clone()
        };
        for port in ports(
            input,
            q.obstacles,
            q.occupied,
            &from,
            q.reserved_pads,
            q.id,
            "source",
        ) {
            let a = anchor_point(&input.boards, &port.anchor)?;
            if let Some(s) = grid.at(a, l) {
                if terminal_clear(input, q.obstacles, &port.anchor, grid.point(s)) {
                    starts.push((
                        s,
                        distance(a, grid.point(s)) + level as f64 * 12. + port.cost,
                    ));
                    origins.insert(s, port);
                }
            }
        }
        for mut port in ports(
            input,
            q.obstacles,
            q.occupied,
            &to,
            q.reserved_pads,
            q.id,
            "target",
        ) {
            let b = anchor_point(&input.boards, &port.anchor)?;
            if let Some(t) = grid.at(b, l) {
                if terminal_clear(input, q.obstacles, &port.anchor, grid.point(t)) {
                    port.cost += distance(b, grid.point(t)) + level as f64 * 12.;
                    endpoints.push((grid.point(t), port.cost));
                    targets.insert(t, port);
                }
            }
        }
    }
    if starts.is_empty() || endpoints.is_empty() {
        return None;
    }
    memory.reset();
    let mut heap = BinaryHeap::new();
    let heuristic = |p: Point| {
        endpoints
            .iter()
            .map(|(t, cost)| (p[0] - t[0]).abs() + (p[2] - t[2]).abs() + cost)
            .fold(f64::INFINITY, f64::min)
    };
    for (s, g) in starts {
        let state = s * 7 + 6;
        memory.set(state, g, usize::MAX);
        heap.push(Entry {
            cost: g + heuristic(grid.point(s)),
            g,
            state,
        });
    }
    let bend = 0.3 + (100. - input.settings.detour_tolerance).clamp(0., 100.) * 0.025;
    let mut popped = 0;
    let mut best = None;
    let mut best_cost = f64::INFINITY;
    while let Some(Entry { g, state, cost }) = heap.pop() {
        if cost >= best_cost - EPS {
            return best;
        }
        if popped % 128 == 0 && !q.control.active() {
            return best;
        }
        popped += 1;
        if g > memory.get(state) + EPS {
            continue;
        }
        q.control.nodes.fetch_add(1, AtomicOrdering::Relaxed);
        let node = state / 7;
        let dir = state % 7;
        let (_, _, l) = grid.indices(node);
        let face = grid.layers[l].0;
        let from = Anchor {
            face,
            ..q.from.clone()
        };
        let to = Anchor {
            face,
            ..q.to.clone()
        };
        if let Some(target) = targets.get(&node) {
            let mut path = vec![node];
            let mut prev = memory.previous[state];
            while prev != usize::MAX {
                path.push(prev / 7);
                prev = memory.previous[prev];
            }
            path.reverse();
            let source = origins.get(path.first()?)?;
            let mut points = vec![anchor_point(&input.boards, &source.anchor)?];
            points.extend(path.iter().map(|&v| grid.point(v)));
            points.push(anchor_point(&input.boards, &target.anchor)?);
            let w = Wire {
                id: q.id.into(),
                diameter_mm: diameter,
                start: source.anchor.clone(),
                end: Endpoint::Connected {
                    anchor: target.anchor.clone(),
                },
                points: simplify(points),
                construction: Some("insulated".into()),
                solder_bridge_start: None,
            };
            let mut local = q.occupied.to_vec();
            local.extend(source.bridge.iter().chain(target.bridge.iter()).cloned());
            let old_points = w.points.clone();
            let w = smooth_height(input, q.obstacles, w, &local);
            if w.points != old_points {
                if let Some(layer) = grid
                    .ys
                    .iter()
                    .position(|y| (*y - w.points[1][1]).abs() < EPS)
                {
                    path = path
                        .iter()
                        .map(|&v| {
                            let (x, z, _) = grid.indices(v);
                            grid.id(x, z, layer)
                        })
                        .collect();
                    path.dedup();
                }
            }
            let mut wires = Vec::new();
            if let Some(bridge) = &source.bridge {
                wires.push(bridge.clone());
            }
            if !same_hole(&source.anchor, &target.anchor) {
                wires.push(w);
            }
            if let Some(bridge) = &target.bridge {
                wires.push(bridge.clone());
            }
            if valid_bundle(input, q.obstacles, &wires, q.occupied).is_ok() {
                // Elevated terminal legs occupy the lower crossing tracks too.
                for terminal in [*path.first().unwrap(), *path.last().unwrap()] {
                    let (x, z, ll) = grid.indices(terminal);
                    for k in 0..grid.layers.len() {
                        if grid.layers[k].0 == face && grid.layers[k].1 < grid.layers[ll].1 {
                            path.push(grid.id(x, z, k));
                        }
                    }
                }
                let cost = g + target.cost;
                if cost < best_cost {
                    best_cost = cost;
                    best = Some((
                        wires,
                        grid.resources(&path, diameter + input.settings.clearance_mm.max(0.1)),
                    ));
                }
            }
            continue;
        }
        for (next, next_dir) in grid.neighbours(node, q.levels) {
            if dir < 6 && next_dir == (dir ^ 1) {
                continue;
            }
            if !grid.fixed_edge(input, q.obstacles, node, next, next_dir) {
                continue;
            }
            // Reserve distinct cardinal approaches at shared solder pads.
            // Enforce this during search, not only after reaching the target.
            if next_dir < 4 {
                let p = grid.point(node);
                let qpoint = grid.point(next);
                let outgoing = (if next_dir < 2 { 0 } else { 2 }, next_dir % 2 == 1);
                let incoming = (outgoing.0, !outgoing.1);
                let at = |v: Point, anchor: &Anchor| {
                    anchor_point(&input.boards, anchor).is_some_and(|pad| {
                        (pad[0] - v[0]).abs() < EPS && (pad[2] - v[2]).abs() < EPS
                    })
                };
                let from = origins.get(&node).map(|port| &port.anchor).unwrap_or(&from);
                let to = targets.get(&next).map(|port| &port.anchor).unwrap_or(&to);
                if q.occupied.iter().any(|w| {
                    at(p, &from)
                        && w.anchors()
                            .iter()
                            .any(|a| same_hole(a, &from) && a.face == face)
                        && approach(w, &from) == Some(outgoing)
                        || at(qpoint, &to)
                            && w.anchors()
                                .iter()
                                .any(|a| same_hole(a, &to) && a.face == face)
                            && approach(w, &to) == Some(incoming)
                }) {
                    continue;
                }
            }
            let a = grid.point(node);
            let b = grid.point(next);
            if occupied_edge(input, q.occupied, a, b, &from, &to) {
                continue;
            }
            let count = q.occupancy[next] as f64;
            let layer = grid.layers[grid.indices(next).2].1;
            let congestion = count * q.pressure + q.history[next];
            let ng = g
                + distance(a, b) * (1. + layer as f64 * 0.12)
                + congestion
                + if dir != 6 && dir / 2 != next_dir / 2 {
                    bend
                } else {
                    0.
                }
                + if next_dir >= 4 { 24. } else { 0. };
            let ns = next * 7 + next_dir;
            if ng + EPS >= memory.get(ns) {
                continue;
            }
            memory.set(ns, ng, state);
            heap.push(Entry {
                cost: ng + heuristic(b),
                g: ng,
                state: ns,
            });
        }
    }
    best
}
pub fn root(parent: &[usize], mut i: usize) -> usize {
    while parent[i] != i {
        i = parent[i]
    }
    i
}
pub fn route_net(
    input: &Request,
    obstacles: &Obstacles,
    grid: &mut Grid,
    memory: &mut SearchMemory,
    net: usize,
    routes: &[Routed],
    history: &[f64],
    pressure: f64,
    levels: usize,
    seed: u64,
    control: &SearchControl,
    hard: bool,
) -> Vec<Routed> {
    let groups = &input.nets[net].groups;
    let mut parent = (0..groups.len()).collect::<Vec<_>>();
    let mut occupied = input.existing_wires.clone();
    let mut occupancy = vec![0u16; grid.len()];
    for r in routes {
        for &v in &r.nodes {
            occupancy[v] = occupancy[v].saturating_add(1)
        }
        if r.net == net {
            let a = root(&parent, r.a);
            let b = root(&parent, r.b);
            parent[b] = a;
        }
        if hard || r.net == net {
            occupied.extend(r.wires.iter().cloned());
        }
    }
    let reserved_pads = routes
        .iter()
        .flat_map(|r| &r.wires)
        .flat_map(|w| w.anchors().into_iter().cloned())
        .collect::<Vec<_>>();
    let mut added = Vec::new();
    let mut failed = HashSet::new();
    while control.active() {
        let mut pairs = Vec::new();
        for a in 0..groups.len() {
            for b in a + 1..groups.len() {
                if root(&parent, a) == root(&parent, b) || failed.contains(&(a, b)) {
                    continue;
                }
                for from in &groups[a] {
                    for to in &groups[b] {
                        if let (Some(p), Some(q)) = (
                            anchor_point(&input.boards, from),
                            anchor_point(&input.boards, to),
                        ) {
                            let jitter =
                                1. + ((a * 31 + b * 17 + seed as usize) % 7) as f64 * 0.035;
                            let bridge = from.board_id == to.board_id
                                && from.hole.column.abs_diff(to.hole.column)
                                    + from.hole.row.abs_diff(to.hole.row)
                                    == 1;
                            let shared = occupied
                                .iter()
                                .flat_map(|w| w.anchors())
                                .any(|site| same_hole(site, from) || same_hole(site, to));
                            let tier = if bridge {
                                0
                            } else if shared {
                                1
                            } else {
                                2
                            };
                            pairs.push((tier, distance(p, q) * jitter, a, b, from, to));
                        }
                    }
                }
            }
        }
        pairs.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
        let mut success = false;
        for (_, _, a, b, from, to) in pairs {
            if !control.active() {
                break;
            }
            let id = format!("route-{seed}-{net}-{}", routes.len() + added.len());
            // A direct adjacent solder bridge is an explicit fabrication option.
            // It may never claim a foreign pad or arbitrary surface contact.
            let mut found = None;
            if from.board_id == to.board_id
                && from.hole.column.abs_diff(to.hole.column) + from.hole.row.abs_diff(to.hole.row)
                    == 1
            {
                for face in [Face::Bottom, Face::Top] {
                    let start = Anchor {
                        face,
                        ..from.clone()
                    };
                    let end = Anchor { face, ..to.clone() };
                    if let (Some(p), Some(q)) = (
                        anchor_point(&input.boards, &start),
                        anchor_point(&input.boards, &end),
                    ) {
                        let w = Wire {
                            id: id.clone(),
                            diameter_mm: input.settings.diameter_mm,
                            start: start.clone(),
                            end: Endpoint::Connected { anchor: end },
                            points: vec![p, q],
                            construction: Some("bareWire".into()),
                            solder_bridge_start: Some(start),
                        };
                        if valid_wire(input, obstacles, &w, &occupied).is_ok() {
                            // Reserve projected low tracks for congestion accounting.
                            let mut nodes: Vec<usize> = (0..grid.layers.len())
                                .filter(|&l| grid.layers[l] == (face, 0))
                                .flat_map(|l| [grid.at(p, l), grid.at(q, l)].into_iter().flatten())
                                .collect();
                            nodes.sort_unstable();
                            nodes.dedup();
                            found = Some((vec![w], nodes));
                            break;
                        }
                    }
                }
            }
            if found.is_none() {
                found = route(
                    grid,
                    memory,
                    RouteQuery {
                        input,
                        obstacles,
                        occupied: &occupied,
                        reserved_pads: &reserved_pads,
                        occupancy: &occupancy,
                        history,
                        pressure,
                        from,
                        to,
                        id: &id,
                        levels,
                        control,
                    },
                );
            }
            if let Some((wires, nodes)) = found {
                let ra = root(&parent, a);
                let rb = root(&parent, b);
                parent[rb] = ra;
                for &v in &nodes {
                    occupancy[v] = occupancy[v].saturating_add(1)
                }
                occupied.extend(wires.iter().cloned());
                added.push(Routed {
                    net,
                    a,
                    b,
                    wires,
                    nodes,
                });
                success = true;
                break;
            }
            failed.insert((a, b));
        }
        if !success {
            break;
        }
    }
    added
}

/// Material selection is a construction policy, not a search objective. Evaluate
/// the complete layout so later wires cannot leave an earlier bare link crossing.
pub fn choose_construction(input: &Request, grid: &Grid, wires: Vec<Wire>) -> Vec<Wire> {
    let obstacles = Obstacles::new(&input.obstacles);
    wires.iter().map(|wire| {
        if wire.solder_bridge_start.is_some() { return wire.clone(); }
        let mut selected = wire.clone();
        selected.construction = Some("insulated".into());
        if !input.settings.allow_bare_wire { return selected; }
        let Some(board) = input.boards.iter().find(|b| b.id == wire.start.board_id) else { return selected; };
        if !matches!(&wire.end, Endpoint::Connected {anchor} if anchor.board_id == board.id && anchor.face == wire.start.face) { return selected; }
        let horizontal: Vec<_> = wire.points.windows(2).filter(|p| axis(p[0],p[1]).is_some_and(|a| a != 1)).collect();
        // Initial, deliberately conservative support heuristic, not a standard.
        // Long distribution rails require explicit support/tap planning.
        let span: f64 = horizontal.iter().map(|p| distance(p[0],p[1])).sum();
        if horizontal.is_empty() || horizontal.len() > 2 || span > 3. * board.pitch_mm + EPS
            || intermediate_height_changes(wire) > 0 { return selected; }
        let low = if wire.start.face == Face::Top { 0.06 + grid.base } else { -board.thickness_mm - 0.06 - grid.base };
        if horizontal.iter().any(|p| (p[0][1]-low).abs()>EPS) { return selected; }
        let others: Vec<_> = input.existing_wires.iter().chain(wires.iter()).filter(|w| w.id != wire.id).cloned().collect();
        if others.iter().any(|other| other.start.face == wire.start.face && projected_crossing(input, wire, other)) { return selected; }
        selected.construction = Some("bareWire".into());
        if valid_wire(input, &obstacles, &selected, &others).is_err() {
            selected.construction = Some("insulated".into());
        }
        selected
    }).collect()
}

fn projected_crossing(input: &Request, wire: &Wire, other: &Wire) -> bool {
    let project = |p: Point| [p[0], 0., p[2]];
    for p in wire.points.windows(2) {
        let (a, b) = (project(p[0]), project(p[1]));
        for q in other.points.windows(2) {
            let (c, d) = (project(q[0]), project(q[1]));
            if segment_distance(a, b, c, d) > EPS {
                continue;
            }
            // A shared soldered endpoint is joinery, not a crossing. Allow
            // divergent approaches but never overlapping collinear runs.
            let shared = wire.anchors().iter().any(|wa| {
                other.anchors().iter().any(|oa| {
                    if !same_hole(wa, oa) || wa.face != oa.face {
                        return false;
                    }
                    let Some(at) = anchor_point(&input.boards, wa).map(project) else {
                        return false;
                    };
                    let away = |x: Point, y: Point| {
                        if distance(x, at) < EPS {
                            Some(y)
                        } else if distance(y, at) < EPS {
                            Some(x)
                        } else {
                            None
                        }
                    };
                    match (away(a, b), away(c, d)) {
                        (Some(u), Some(v)) => {
                            (u[0] - at[0]) * (v[0] - at[0]) + (u[2] - at[2]) * (v[2] - at[2]) <= EPS
                        }
                        _ => false,
                    }
                })
            });
            if !shared {
                return true;
            }
        }
    }
    false
}
