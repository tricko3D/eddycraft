use crate::types::*;
use std::collections::HashMap;
pub const EPS: f64 = 1e-5;
pub fn distance(a: Point, b: Point) -> f64 {
    (0..3).map(|k| (a[k] - b[k]).powi(2)).sum::<f64>().sqrt()
}
pub fn axis(a: Point, b: Point) -> Option<usize> {
    let mut found = None;
    for k in 0..3 {
        if (a[k] - b[k]).abs() > EPS {
            if found.is_some() {
                return None;
            }
            found = Some(k);
        }
    }
    found
}
pub fn same_hole(a: &Anchor, b: &Anchor) -> bool {
    a.board_id == b.board_id && a.hole == b.hole
}
impl Board {
    pub fn xz(&self, h: &Hole) -> [f64; 2] {
        let x = (h.column as f64 - (self.columns as f64 - 1.) / 2.) * self.pitch_mm;
        let z = (h.row as f64 - (self.rows as f64 - 1.) / 2.) * self.pitch_mm;
        let (x, z) = match self.rotation_quarter_turns % 4 {
            1 => (z, -x),
            2 => (-x, -z),
            3 => (-z, x),
            _ => (x, z),
        };
        [x + self.position_mm[0], z + self.position_mm[1]]
    }
    pub fn bounds(&self) -> Box3 {
        let (w, h) = if self.rotation_quarter_turns % 2 == 0 {
            (self.width_mm, self.depth_mm)
        } else {
            (self.depth_mm, self.width_mm)
        };
        Box3 {
            min: [
                self.position_mm[0] - w / 2.,
                -self.thickness_mm,
                self.position_mm[1] - h / 2.,
            ],
            max: [
                self.position_mm[0] + w / 2.,
                0.,
                self.position_mm[1] + h / 2.,
            ],
        }
    }
}
pub fn anchor_point(boards: &[Board], a: &Anchor) -> Option<Point> {
    let b = boards.iter().find(|b| b.id == a.board_id)?;
    if a.hole.column >= b.columns || a.hole.row >= b.rows {
        return None;
    }
    let [x, z] = b.xz(&a.hole);
    Some([
        x,
        if a.face == Face::Top {
            0.06
        } else {
            -b.thickness_mm - 0.06
        },
        z,
    ])
}
pub fn simplify(points: Vec<Point>) -> Vec<Point> {
    let mut out = Vec::new();
    for p in points {
        if out.last().is_some_and(|&q| distance(p, q) < EPS) {
            continue;
        }
        out.push(p);
        while out.len() > 2 {
            let n = out.len();
            let (a, b, c) = (out[n - 3], out[n - 2], out[n - 1]);
            match (axis(a, b), axis(b, c)) {
                (Some(i), Some(j)) if i == j && (b[i] - a[i]) * (c[i] - b[i]) > 0. => {
                    out.remove(n - 2);
                }
                _ => break,
            }
        }
    }
    out
}
pub fn segment_box(a: Point, b: Point, bounds: &Box3, r: f64) -> bool {
    segment_box_padding(a, b, bounds, [r, r, r])
}
fn segment_box_padding(a: Point, b: Point, bounds: &Box3, padding: Point) -> bool {
    let (mut lo, mut hi) = (0_f64, 1_f64);
    for k in 0..3 {
        let (min, max) = (bounds.min[k] - padding[k], bounds.max[k] + padding[k]);
        let delta = b[k] - a[k];
        if delta.abs() < EPS {
            if a[k] < min || a[k] > max {
                return false;
            }
        } else {
            let p = (min - a[k]) / delta;
            let q = (max - a[k]) / delta;
            lo = lo.max(p.min(q));
            hi = hi.min(p.max(q));
            if lo > hi {
                return false;
            }
        }
    }
    true
}
// Exact distance for cardinal segments, including parallel and zero-length cases.
pub fn segment_distance(a: Point, b: Point, c: Point, d: Point) -> f64 {
    let mut sq = 0.;
    for k in 0..3 {
        let gap = (a[k].min(b[k]) - c[k].max(d[k]))
            .max(c[k].min(d[k]) - a[k].max(b[k]))
            .max(0.);
        sq += gap * gap;
    }
    sq.sqrt()
}
pub struct Obstacles {
    boxes: Vec<Box3>,
    buckets: HashMap<(i32, i32), Vec<usize>>,
}
impl Obstacles {
    pub fn new(boxes: &[Box3]) -> Self {
        let mut buckets: HashMap<_, Vec<usize>> = HashMap::new();
        for (i, b) in boxes.iter().enumerate() {
            for x in (b.min[0] / 5.).floor() as i32..=(b.max[0] / 5.).floor() as i32 {
                for z in (b.min[2] / 5.).floor() as i32..=(b.max[2] / 5.).floor() as i32 {
                    buckets.entry((x, z)).or_default().push(i);
                }
            }
        }
        Self {
            boxes: boxes.to_vec(),
            buckets,
        }
    }
    pub fn blocked(&self, a: Point, b: Point, r: f64) -> bool {
        for x in
            ((a[0].min(b[0]) - r) / 5.).floor() as i32..=((a[0].max(b[0]) + r) / 5.).floor() as i32
        {
            for z in ((a[2].min(b[2]) - r) / 5.).floor() as i32
                ..=((a[2].max(b[2]) + r) / 5.).floor() as i32
            {
                if let Some(ids) = self.buckets.get(&(x, z)) {
                    if ids.iter().any(|&i| segment_box(a, b, &self.boxes[i], r)) {
                        return true;
                    }
                }
            }
        }
        false
    }
}
pub fn approach(w: &Wire, a: &Anchor) -> Option<(usize, bool)> {
    let points = if same_hole(&w.start, a) {
        w.points.clone()
    } else if matches!(&w.end,Endpoint::Connected{anchor} if same_hole(anchor,a)) {
        w.points.iter().copied().rev().collect()
    } else {
        return None;
    };
    for p in points.windows(2) {
        if let Some(k) = axis(p[0], p[1]) {
            if k != 1 {
                return Some((k, p[1][k] > p[0][k]));
            }
        }
    }
    None
}
/// A pad-plane solder bridge has lateral width but consumes no wire height.
pub fn separated_above_bridge(
    a: Point,
    b: Point,
    ar: f64,
    ab: bool,
    c: Point,
    d: Point,
    br: f64,
    bb: bool,
    clearance: f64,
) -> bool {
    if !ab && !bb {
        return false;
    }
    let gap = (a[1].min(b[1]) - c[1].max(d[1])).max(c[1].min(d[1]) - a[1].max(b[1]));
    gap > EPS && gap >= (if ab { 0. } else { ar }) + (if bb { 0. } else { br }) + clearance - EPS
}
pub fn wires_conflict(boards: &[Board], a: &Wire, b: &Wire, clearance: f64) -> bool {
    let common = a
        .anchors()
        .into_iter()
        .filter(|p| b.anchors().iter().any(|q| same_hole(p, q)))
        .collect::<Vec<_>>();
    for site in &common {
        if site.face == b.start.face && approach(a, site) == approach(b, site) {
            return true;
        }
    }
    let r = (a.diameter_mm + b.diameter_mm) / 2. + clearance.max(0.1);
    for (i, p) in a.points.windows(2).enumerate() {
        for (j, q) in b.points.windows(2).enumerate() {
            if separated_above_bridge(
                p[0],
                p[1],
                a.diameter_mm / 2.,
                a.solder_bridge_start.is_some() && i + 2 == a.points.len(),
                q[0],
                q[1],
                b.diameter_mm / 2.,
                b.solder_bridge_start.is_some() && j + 2 == b.points.len(),
                clearance.max(0.1),
            ) {
                continue;
            }
            if segment_distance(p[0], p[1], q[0], q[1]) >= r - EPS {
                continue;
            }
            let contact = common.iter().any(|s| {
                anchor_point(boards, s).is_some_and(|pad| {
                    let at = |v: Point| {
                        (v[0] - pad[0]).abs() < EPS
                            && (v[2] - pad[2]).abs() < EPS
                            && (v[1] - pad[1]).abs() < 2.5
                    };
                    p.iter().any(|&v| at(v))
                        && q.iter().any(|&v| at(v))
                        && approach(a, s) != approach(b, s)
                })
            });
            if !contact {
                return true;
            }
        }
    }
    false
}
/// Uninsulated runs must also clear unrelated populated through-hole contacts.
/// Shared declared endpoints are intentional joints; a nearby pin is not.
pub fn bare_segment_clear(
    input: &Request,
    a: Point,
    b: Point,
    anchors: &[&Anchor],
    diameter: f64,
) -> bool {
    input.pin_pads.iter().all(|pad| {
        if anchors
            .iter()
            .any(|site| site.board_id == pad.board_id && site.hole == pad.hole)
        {
            return true;
        }
        let Some(board) = input.boards.iter().find(|board| board.id == pad.board_id) else {
            return false;
        };
        let [x, z] = board.xz(&pad.hole);
        segment_distance(a, b, [x, 0.06, z], [x, -board.thickness_mm - 0.06, z])
            >= diameter / 2. + board.hole_radius_mm + input.settings.clearance_mm.max(0.1) - EPS
    })
}
pub fn valid_wire(
    input: &Request,
    obstacles: &Obstacles,
    w: &Wire,
    occupied: &[Wire],
) -> Result<(), String> {
    let fail = |reason: &str| Err(reason.to_string());
    if w.points.len() < 2 || w.points.iter().flatten().any(|n| !n.is_finite()) {
        return fail("invalid points");
    }
    let Endpoint::Connected { anchor: end } = &w.end else {
        return fail("open wire");
    };
    let Some(start_point) = anchor_point(&input.boards, &w.start) else {
        return fail("missing start");
    };
    let Some(end_point) = anchor_point(&input.boards, end) else {
        return fail("missing end");
    };
    if distance(w.points[0], start_point) > EPS
        || distance(*w.points.last().unwrap(), end_point) > EPS
    {
        return fail("unanchored terminal");
    }
    if end.face != w.start.face {
        return fail("undeclared face transition");
    }
    if input.settings.side == "top" && w.start.face != Face::Top
        || input.settings.side == "bottom" && w.start.face != Face::Bottom
    {
        return fail("disallowed side");
    }
    for anchor in [&w.start, end] {
        let b = input
            .boards
            .iter()
            .find(|b| b.id == anchor.board_id)
            .unwrap();
        if w.diameter_mm > b.hole_radius_mm * 2. - 0.04 + EPS {
            return fail("hole too small");
        }
        let arrivals = occupied
            .iter()
            .filter(|x| {
                x.anchors()
                    .iter()
                    .any(|a| same_hole(a, anchor) && a.face == anchor.face)
            })
            .count();
        if arrivals >= 4 {
            return fail("joint capacity");
        }
    }
    let owner = input
        .boards
        .iter()
        .find(|b| b.id == w.start.board_id)
        .unwrap();
    let surface = if w.start.face == Face::Top {
        0.06
    } else {
        -owner.thickness_mm - 0.06
    };
    // Cross-board routes may connect different substrate thicknesses.
    // The far terminal belongs to the *destination* board's surface, not
    // the source board's. Solid intersection is checked for every segment below.
    let cross_board = w.start.board_id != end.board_id;
    if w.points.iter().enumerate().any(|(index,p)| {
        if cross_board && index+1==w.points.len(){return false;}
        let height = if w.start.face == Face::Top {
            p[1] - surface
        } else {
            surface - p[1]
        };
        height < -EPS || height > input.settings.maximum_height_mm + EPS
    }) {
        return fail("height or board face");
    }
    let bridge = w.solder_bridge_start.as_ref();
    if let Some(a) = bridge {
        if a.board_id != end.board_id
            || a.face != end.face
            || a.hole.column.abs_diff(end.hole.column) + a.hole.row.abs_diff(end.hole.row) != 1
        {
            return fail("invalid solder bridge");
        }
        if anchor_point(&input.boards, a)
            .is_none_or(|p| distance(p, w.points[w.points.len() - 2]) > EPS)
        {
            return fail("invalid solder bridge");
        }
    }
    let clearance = input.settings.clearance_mm.max(0.1);
    let r = w.diameter_mm / 2. + clearance;
    let collar = w.diameter_mm + 2. * input.settings.clearance_mm.max(0.08);
    for (i, p) in w.points.windows(2).enumerate() {
        let Some(k) = axis(p[0], p[1]) else {
            return fail("non-cardinal segment");
        };
        if i > 0
            && axis(w.points[i - 1], p[0]) == Some(k)
            && (p[0][k] - w.points[i - 1][k]) * (p[1][k] - p[0][k]) < 0.
        {
            return fail("backtracking");
        }
        let terminal = k == 1 && (i == 0 || i + 2 == w.points.len());
        for b in &input.boards {
            if bridge.is_some_and(|a| a.board_id == b.id) && i + 2 == w.points.len() {
                continue;
            }
            if segment_box(p[0], p[1], &b.bounds(), r)
                && !(terminal
                    && (i == 0 && w.start.board_id == b.id
                        || i + 2 == w.points.len() && end.board_id == b.id))
            {
                return fail("substrate");
            }
        }
        let mut a = p[0];
        let mut b = p[1];
        if terminal {
            let length = distance(a, b);
            if length > collar {
                if i == 0 {
                    a[1] += (b[1] - a[1]) * collar / length
                } else {
                    b[1] -= (b[1] - a[1]) * collar / length
                }
            } else {
                a = b;
            }
        }
        let component_blocked = if bridge.is_some() && i + 2 == w.points.len() {
            input
                .obstacles
                .iter()
                .any(|bounds| segment_box_padding(a, b, bounds, [r, 0., r]))
        } else {
            obstacles.blocked(a, b, r)
        };
        if distance(a, b) > EPS && component_blocked {
            return fail("component");
        }
        for j in 0..i.saturating_sub(1) {
            if segment_distance(p[0], p[1], w.points[j], w.points[j + 1])
                < w.diameter_mm + clearance - EPS
            {
                return fail("self contact");
            }
        }
    }
    if w.construction.as_deref() == Some("bareWire") && w.solder_bridge_start.is_none() {
        if w.points
            .windows(2)
            .any(|p| !bare_segment_clear(input, p[0], p[1], &w.anchors(), w.diameter_mm))
        {
            return fail("bare conductor near unrelated pin");
        }
    }
    for other in occupied {
        if wires_conflict(&input.boards, w, other, clearance) {
            return fail(&format!("wire {}", other.id));
        }
    }
    Ok(())
}

#[cfg(test)]
mod bridge_clearance_tests {
    use super::*;
    #[test]
    fn flat_bridge_consumes_no_wire_level() {
        assert!(separated_above_bridge(
            [0., -1.66, 0.],
            [2.54, -1.66, 0.],
            0.27,
            true,
            [1., -2.05, -2.],
            [1., -2.05, 2.],
            0.27,
            false,
            0.12
        ));
        assert!(!separated_above_bridge(
            [0., -1.66, 0.],
            [2.54, -1.66, 0.],
            0.27,
            true,
            [1., -1.66, -2.],
            [1., -1.66, 2.],
            0.27,
            false,
            0.12
        ));
    }
}
