//! Read-only KiCad footprint geometry. The board model is derived from pad
//! coordinates, never a GLB bounding box or a symbol origin.
use super::mapping::{parse_kicad_expression, Expr};
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, BTreeSet}, fs, path::{Path, PathBuf}};
use crate::assets::catalog::LibraryInstallation;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalPad {
    pub number: String,
    pub kind: String,
    pub shape: String,
    /// KiCad footprint-local X/Y, millimetres; +Y is down in the board plane.
    pub at_mm: [f64; 2],
    pub rotation_deg: f64,
    pub size_mm: [f64; 2],
    pub drill_mm: Option<[f64; 2]>,
    pub layers: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalGraphic {
    pub kind: String,
    pub layer: String,
    pub points_mm: Vec<[f64; 2]>,
    pub stroke_mm: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalModel {
    pub path: String,
    pub offset_mm: [f64; 3],
    pub scale: [f64; 3],
    pub rotation_deg: [f64; 3],
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalFootprint {
    pub id: String,
    pub pads: Vec<PhysicalPad>,
    pub graphics: Vec<PhysicalGraphic>,
    pub models: Vec<PhysicalModel>,
    /// Physical footprint-local bounding box [minX,minY,maxX,maxY].
    pub bounds_mm: [f64; 4],
    /// Pad preferred as a perfboard anchor; None for padless footprints.
    pub anchor_pad: Option<String>,
}

fn pair(node: Option<&Expr>, default: [f64; 2]) -> [f64; 2] {
    let Some(node) = node else { return default };
    match (node.number(1), node.number(2)) {
        (Some(x), Some(y)) => [x, y],
        _ => default,
    }
}
fn triple(node: Option<&Expr>, default: [f64; 3]) -> [f64; 3] {
    let node = node.and_then(|n| n.child("xyz"));
    match node {
        Some(n) => match (n.number(1), n.number(2), n.number(3)) {
            (Some(x), Some(y), Some(z)) => [x,y,z],
            _ => default,
        },
        None => default,
    }
}
fn graphic(node: &Expr) -> Option<PhysicalGraphic> {
    let (kind, points) = match node.kind() {
        "fp_line" => ("line", vec![pair(node.child("start"), [0.0,0.0]),
                                  pair(node.child("end"), [0.0,0.0])]),
        "fp_rect" => ("rect", vec![pair(node.child("start"), [0.0,0.0]),
                                  pair(node.child("end"), [0.0,0.0])]),
        "fp_circle" => ("circle", vec![pair(node.child("center"), [0.0,0.0]),
                                  pair(node.child("end"), [0.0,0.0])]),
        "fp_arc" => ("arc", vec![pair(node.child("start"), [0.0,0.0]),
                                 pair(node.child("mid"), [0.0,0.0]),
                                 pair(node.child("end"), [0.0,0.0])]),
        "fp_poly" => ("poly", node.child("pts")?.children("xy")
            .filter_map(|n| Some([n.number(1)?,n.number(2)?])).collect()),
        _ => return None,
    };
    if points.len() < 2 { return None; }
    Some(PhysicalGraphic {
        kind: kind.into(), layer: node.field("layer").unwrap_or("").into(),
        points_mm: points,
        stroke_mm: node.child("stroke").and_then(|s| s.child("width"))
            .and_then(|n| n.number(1)).unwrap_or(0.12).max(0.0),
    })
}
fn pad(node: &Expr) -> Option<PhysicalPad> {
    let size_mm = pair(node.child("size"), [0.0,0.0]);
    if size_mm.iter().any(|n| *n <= 0.0) { return None; }
    let at = node.child("at");
    let drill_mm = node.child("drill").and_then(|d| {
        // KiCad uses either (drill 0.8) or (drill oval 0.8 1.0).
        let measures: Vec<f64> = d.values().iter().skip(1)
            .filter_map(|token| token.atom()?.parse::<f64>().ok())
            .filter(|n| n.is_finite() && *n > 0.0)
            .collect();
        let x = *measures.first()?;
        let y = measures.get(1).copied().unwrap_or(x);
        Some([x,y])
    });
    Some(PhysicalPad {
        number: node.arg(1).unwrap_or("").into(),
        kind: node.arg(2).unwrap_or("").into(),
        shape: node.arg(3).unwrap_or("").into(),
        at_mm: pair(at,[0.0,0.0]),
        rotation_deg: at.and_then(|n| n.number(3)).unwrap_or(0.0),
        size_mm, drill_mm,
        layers: node.child("layers").map(|layers| layers.values().iter().skip(1)
            .filter_map(Expr::atom).map(str::to_owned).collect()).unwrap_or_default(),
    })
}
fn include_bounds(extent: &mut [f64; 4], x: f64, y: f64) {
    extent[0] = extent[0].min(x);
    extent[1] = extent[1].min(y);
    extent[2] = extent[2].max(x);
    extent[3] = extent[3].max(y);
}
fn bounds(pads: &[PhysicalPad], graphics: &[PhysicalGraphic]) -> [f64; 4] {
    let mut extent = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    // Courtyard, then fabrication, then pads. Bounding from silkscreen would
    // incorrectly include reference text and graphical decorations.
    let chosen = ["F.CrtYd", "B.CrtYd", "F.Fab", "B.Fab"].iter()
        .find(|layer| graphics.iter().any(|g| g.layer.as_str() == **layer));
    if let Some(layer) = chosen {
        for g in graphics.iter().filter(|g| g.layer == *layer) {
            for p in &g.points_mm { include_bounds(&mut extent,p[0],p[1]); }
        }
    }
    if !extent[0].is_finite() {
        for p in pads {
            let half = p.size_mm[0].max(p.size_mm[1]) / 2.0;
            include_bounds(&mut extent,p.at_mm[0]-half,p.at_mm[1]-half);
            include_bounds(&mut extent,p.at_mm[0]+half,p.at_mm[1]+half);
        }
    }
    if extent[0].is_finite() { extent } else { [-1.27,-1.27,1.27,1.27] }
}
pub fn parse_footprint(id: &str, source: &str) -> Result<PhysicalFootprint, String> {
    let root = parse_kicad_expression(source, "footprint")?;
    let pads: Vec<_> = root.children("pad").filter_map(pad).collect();
    let graphics: Vec<_> = root.values().iter().filter_map(graphic).collect();
    let models: Vec<_> = root.children("model").filter_map(|m| {
        let path = m.arg(1)?.trim();
        if path.is_empty() { return None; }
        Some(PhysicalModel {
            path: path.into(),
            offset_mm: triple(m.child("offset"),[0.0;3]),
            scale: triple(m.child("scale"),[1.0;3]),
            rotation_deg: triple(m.child("rotate"),[0.0;3]),
        })
    }).collect();
    let anchor_pad = pads.iter().find(|pad| pad.number == "1" && pad.drill_mm.is_some())
        .or_else(|| pads.iter().find(|pad| pad.drill_mm.is_some()))
        .or_else(|| pads.first()).map(|pad| pad.number.clone());
    Ok(PhysicalFootprint {
        id: id.into(), bounds_mm: bounds(&pads,&graphics),
        pads, graphics, models, anchor_pad,
    })
}

pub fn find_footprint_path(
    install: &LibraryInstallation, project: &Path, id: &str,
) -> Option<PathBuf> {
    let (library, name) = id.split_once(':')?;
    let allowed = |s: &str| !s.is_empty() && s != "." && s != ".."
        && !s.chars().any(|c| c == '/' || c == '\\' || c == ':');
    if !allowed(library) || !allowed(name) { return None; }
    let root = if project.is_dir() { project } else { project.parent()? };
    let dir = format!("{library}.pretty");
    let filename = format!("{name}.kicad_mod");
    let candidates = [
        root.join(&dir),
        root.join("footprints").join(&dir),
    ].into_iter().chain(install.footprint_roots.iter().map(|p| p.join(&dir)));
    candidates.map(|p| p.join(&filename)).find(|p| p.is_file())
}
pub fn read_project_footprints(
    install: &LibraryInstallation, project: &Path, ids: impl IntoIterator<Item=String>,
) -> (BTreeMap<String, PhysicalFootprint>, Vec<String>) {
    let mut found = BTreeMap::new(); let mut warnings = Vec::new();
    let mut checked = BTreeSet::new();
    for id in ids {
        if id.is_empty() || !checked.insert(id.clone()) { continue; }
        let Some(path) = find_footprint_path(install,project,&id) else {
            warnings.push(format!("Footprint {id} not found in installed or project libraries"));
            continue;
        };
        match fs::read_to_string(&path).map_err(|e| e.to_string())
            .and_then(|content| parse_footprint(&id,&content)) {
            Ok(footprint) => { found.insert(id,footprint); },
            Err(e) => warnings.push(format!("Footprint {id}: {e}")),
        }
    }
    (found,warnings)
}

#[cfg(test)]
mod tests {
    use super::*;
    const DIP: &str = r#"(footprint "DIP-8"
        (layer "F.Cu")
        (fp_rect (start -5 -6) (end 5 6)
          (stroke (width 0.05) (type default)) (layer "F.CrtYd"))
        (pad "1" thru_hole rect (at -3.81 -3.81 90) (size 1.6 1.6)
          (drill 0.8) (layers "*.Cu" "*.Mask"))
        (pad "2" thru_hole oval (at -3.81 -1.27) (size 1.6 1.6)
          (drill oval 0.8 1.0) (layers "*.Cu" "*.Mask"))
        (model "${KICAD9_3DMODEL_DIR}/Package_DIP.3dshapes/DIP-8.step"
          (offset (xyz 0 0 1.5)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 90)))
    )"#;
    #[test]
    fn reads_pads_geometry_and_model_transforms() {
        let item = parse_footprint("Package_DIP:DIP-8", DIP).unwrap();
        assert_eq!(item.pads.len(),2);
        assert_eq!(item.pads[0].at_mm,[-3.81,-3.81]);
        assert_eq!(item.pads[0].rotation_deg,90.0);
        assert_eq!(item.pads[1].drill_mm,Some([0.8,1.0]));
        assert_eq!(item.anchor_pad.as_deref(),Some("1"));
        assert_eq!(item.bounds_mm,[-5.0,-6.0,5.0,6.0]);
        assert_eq!(item.models[0].offset_mm,[0.0,0.0,1.5]);
        assert_eq!(item.models[0].rotation_deg,[0.0,0.0,90.0]);
    }
    #[test]
    fn rejects_directory_traversal() {
        let install=LibraryInstallation { cli:PathBuf::new(),version:"9".into(),
            symbol_roots:vec![],footprint_roots:vec![],model_roots:vec![] };
        assert!(find_footprint_path(&install,Path::new("."),"../../../x").is_none());
    }
}
