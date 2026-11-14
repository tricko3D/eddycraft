//! Physical symbol placement metadata from read-only KiCad S-expressions.
//! The SVG has no stable per-component IDs, so symbols are mapped via the source
//! UUID/reference and exported page size. No schematic is modified.

use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, BTreeSet}, fs, path::{Path, PathBuf}};
use super::importer::ImportedComponent;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SymbolLocation {
    pub component_id: String,
    pub reference: String,
    /// Normalized SVG sheet coordinates, relative to the full exported page.
    pub x: f64,
    pub y: f64,
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone)]
pub(crate) enum Expr {
    Atom(String),
    List(Vec<Expr>),
}

impl Expr {
    pub(crate) fn atom(&self) -> Option<&str> {
        if let Self::Atom(value) = self { Some(value) } else { None }
    }
    pub(crate) fn values(&self) -> &[Expr] {
        if let Self::List(items) = self { items } else { &[] }
    }
    pub(crate) fn kind(&self) -> &str {
        self.values().first().and_then(Expr::atom).unwrap_or_default()
    }
    pub(crate) fn child(&self, key: &str) -> Option<&Expr> {
        self.values().iter().find(|expr| expr.kind() == key)
    }
    pub(crate) fn children<'a>(&'a self, key: &'a str) -> impl Iterator<Item = &'a Expr> {
        self.values().iter().filter(move |expr| expr.kind() == key)
    }
    pub(crate) fn arg(&self, index: usize) -> Option<&str> {
        self.values().get(index).and_then(Expr::atom)
    }
    pub(crate) fn field(&self, key: &str) -> Option<&str> {
        self.child(key).and_then(|expr| expr.arg(1))
    }
    pub(crate) fn number(&self, index: usize) -> Option<f64> {
        self.arg(index)?.parse::<f64>().ok().filter(|n| n.is_finite())
    }
}

struct Reader<'a> { data: &'a [u8], index: usize }
impl Reader<'_> {
    fn skip_space(&mut self) {
        loop {
            while self.index < self.data.len() && self.data[self.index].is_ascii_whitespace() {
                self.index += 1;
            }
            if self.data.get(self.index) == Some(&b';') {
                while self.index < self.data.len() && self.data[self.index] != b'\n' { self.index += 1; }
            } else { break; }
        }
    }

    fn parse(&mut self, depth: usize) -> Result<Expr, String> {
        if depth > 128 { return Err("KiCad schematic nesting limit exceeded".into()); }
        self.skip_space();
        let byte = *self.data.get(self.index).ok_or("Incomplete schematic S-expression")?;
        match byte {
            b'(' => {
                self.index += 1;
                let mut items = Vec::new();
                loop {
                    self.skip_space();
                    match self.data.get(self.index) {
                        Some(b')') => { self.index += 1; return Ok(Expr::List(items)); }
                        None => return Err("Unclosed KiCad schematic expression".into()),
                        _ => items.push(self.parse(depth + 1)?),
                    }
                }
            }
            b'"' => {
                self.index += 1;
                let mut out = Vec::new();
                while let Some(&c) = self.data.get(self.index) {
                    self.index += 1;
                    match c {
                        b'"' => return String::from_utf8(out).map(Expr::Atom)
                            .map_err(|_| "Invalid UTF-8 in KiCad quoted string".into()),
                        b'\\' => {
                            let escaped = *self.data.get(self.index)
                                .ok_or("Incomplete KiCad escape sequence")?;
                            self.index += 1;
                            out.push(match escaped {
                                b'n' => b'\n', b'r' => b'\r', b't' => b'\t',
                                other => other,
                            });
                        }
                        other => out.push(other),
                    }
                }
                Err("Unclosed KiCad quoted string".into())
            }
            b')' => Err("Unexpected closing parenthesis in schematic".into()),
            _ => {
                let start = self.index;
                while let Some(&c) = self.data.get(self.index) {
                    if c.is_ascii_whitespace() || c == b'(' || c == b')' { break; }
                    self.index += 1;
                }
                let value = std::str::from_utf8(&self.data[start..self.index])
                    .map_err(|_| "Invalid UTF-8 in KiCad atom")?;
                Ok(Expr::Atom(value.to_string()))
            }
        }
    }
}
/// Resolve the actual symbol catalogue, not only the names of KiCad
/// library files. The same native S-expression reader is used by schematic
/// position mapping and library indexing.
pub(crate) fn catalogue_symbol_ids(source: &str) -> Result<Vec<String>, String> {
    let mut reader = Reader { data: source.as_bytes(), index: 0 };
    let root = reader.parse(0)?;
    if root.kind() != "kicad_symbol_lib" {
        return Err("Invalid KiCad symbol library root".into());
    }
    reader.skip_space();
    if reader.index != reader.data.len() {
        return Err("Trailing tokens in symbol library".into());
    }
    Ok(root.children("symbol")
        .filter_map(|symbol| symbol.arg(1).map(str::to_owned))
        .collect())
}

/// Shared lossless-enough KiCad list reader for footprint geometry.
pub(crate) fn parse_kicad_expression(source: &str, expected: &str) -> Result<Expr, String> {
    let mut reader = Reader { data: source.as_bytes(), index: 0 };
    let expr = reader.parse(0)?;
    if expr.kind() != expected { return Err(format!("Unexpected KiCad expression root: {}", expr.kind())); }
    reader.skip_space();
    if reader.index != reader.data.len() { return Err("Trailing KiCad tokens".into()); }
    Ok(expr)
}

fn parse_sexp(source: &str) -> Result<Expr, String> {
    let mut reader = Reader { data: source.as_bytes(), index: 0 };
    let expr = reader.parse(0)?;
    if expr.kind() != "kicad_sch" { return Err("Not a KiCad .kicad_sch schematic".into()); }
    reader.skip_space();
    if reader.index != reader.data.len() { return Err("Trailing KiCad schematic tokens".into()); }
    Ok(expr)
}

#[derive(Debug, Clone, Copy)]
struct Bounds { min_x: f64, min_y: f64, max_x: f64, max_y: f64 }
impl Bounds {
    fn new() -> Self {
        Self { min_x: f64::INFINITY, min_y: f64::INFINITY,
            max_x: f64::NEG_INFINITY, max_y: f64::NEG_INFINITY }
    }
    fn include(&mut self, x: f64, y: f64) {
        self.min_x = self.min_x.min(x); self.max_x = self.max_x.max(x);
        self.min_y = self.min_y.min(y); self.max_y = self.max_y.max(y);
    }
    fn valid(&self) -> bool {
        self.min_x.is_finite() && self.min_y.is_finite()
    }
}
fn include_xy(node: &Expr, bounds: &mut Bounds) {
    if let (Some(x), Some(y)) = (node.number(1), node.number(2)) { bounds.include(x, y); }
}

fn geometry_bounds(node: &Expr, bounds: &mut Bounds) {
    match node.kind() {
        "rectangle" => {
            for key in ["start", "end"] {
                if let Some(point) = node.child(key) { include_xy(point, bounds); }
            }
        }
        "polyline" | "bezier" => {
            if let Some(pts) = node.child("pts") {
                for point in pts.children("xy") { include_xy(point, bounds); }
            }
        }
        "circle" => {
            if let (Some(center), Some(radius)) =
                (node.child("center"), node.field("radius").and_then(|s| s.parse::<f64>().ok())) {
                if let (Some(x), Some(y)) = (center.number(1), center.number(2)) {
                    for (dx, dy) in [(-radius, -radius), (radius, radius)] {
                        bounds.include(x + dx, y + dy);
                    }
                }
            }
        }
        "arc" => {
            for key in ["start", "mid", "end"] {
                if let Some(point) = node.child(key) { include_xy(point, bounds); }
            }
        }
        _ => {}
    }
    // Nested KiCad graphical units, never descend into the library's
    // metadata/description text or unrelated property coordinates.
    for child in node.children("symbol") { geometry_bounds(child, bounds); }
    for child in node.children("rectangle") { geometry_bounds(child, bounds); }
    for child in node.children("polyline") { geometry_bounds(child, bounds); }
    for child in node.children("circle") { geometry_bounds(child, bounds); }
    for child in node.children("arc") { geometry_bounds(child, bounds); }
}
fn transformed_bounds(local: Option<Bounds>, x: f64, y: f64, angle: f64, mirror: &str) -> Bounds {
    let local = local.filter(Bounds::valid).unwrap_or(Bounds {
        min_x: -3.5, min_y: -3.5, max_x: 3.5, max_y: 3.5,
    });
    let radians = angle.to_radians();
    let (sin, cos) = radians.sin_cos();
    let mut result = Bounds::new();
    for lx in [local.min_x, local.max_x] {
        for ly in [local.min_y, local.max_y] {
            let mx = if mirror == "y" { -lx } else { lx };
            let my = if mirror == "x" { -ly } else { ly };
            result.include(x + mx * cos - my * sin, y - (mx * sin + my * cos));
        }
    }
    // Minimum comfortable target, even for narrow passive symbols.
    let mid_x = (result.min_x + result.max_x) / 2.0;
    let mid_y = (result.min_y + result.max_y) / 2.0;
    let half_w = ((result.max_x - result.min_x) / 2.0 + 1.25).max(3.0);
    let half_h = ((result.max_y - result.min_y) / 2.0 + 1.25).max(3.0);
    Bounds { min_x: mid_x - half_w, max_x: mid_x + half_w,
        min_y: mid_y - half_h, max_y: mid_y + half_h }
}

#[derive(Debug, Clone)]
struct SourceSymbol {
    uuid: String,
    references: Vec<String>,
    center_x: f64, center_y: f64,
    bounds_mm: Bounds,
}

fn extract_symbols(root: &Expr) -> Vec<SourceSymbol> {
    let mut bodies: BTreeMap<String, Bounds> = BTreeMap::new();
    if let Some(library) = root.child("lib_symbols") {
        for definition in library.children("symbol") {
            if let Some(lib_id) = definition.arg(1) {
                let mut bounds = Bounds::new();
                geometry_bounds(definition, &mut bounds);
                if bounds.valid() { bodies.insert(lib_id.to_string(), bounds); }
            }
        }
    }
    let mut results = Vec::new();
    for symbol in root.children("symbol") {
        let Some(at) = symbol.child("at") else { continue };
        let (Some(x), Some(y)) = (at.number(1), at.number(2)) else { continue };
        let angle = at.number(3).unwrap_or(0.0);
        let uuid = symbol.field("uuid").unwrap_or_default().to_string();
        let mirror = symbol.field("mirror").unwrap_or_default();
        let mut references = Vec::new();
        for property in symbol.children("property") {
            if property.arg(1) == Some("Reference") {
                if let Some(reference) = property.arg(2) { references.push(reference.to_string()); }
            }
        }
        if let Some(instances) = symbol.child("instances") {
            for project in instances.children("project") {
                for path in project.children("path") {
                    if let Some(reference) = path.field("reference") {
                        references.push(reference.to_string());
                    }
                }
            }
        }
        references.sort();
        references.dedup();
        let body = symbol.field("lib_id").and_then(|id| bodies.get(id)).copied();
        results.push(SourceSymbol {
            uuid, references, center_x: x, center_y: y,
            bounds_mm: transformed_bounds(body, x, y, angle, mirror),
        });
    }
    results
}

#[derive(Debug, Clone, Copy)]
struct SvgDimensions { width_mm: f64, height_mm: f64, min_x: f64, min_y: f64, svg_w: f64, svg_h: f64 }
fn physical_length(raw: &str) -> Option<f64> {
    let raw = raw.trim();
    let cut = raw.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-' || c == '+'))
        .unwrap_or(raw.len());
    let amount: f64 = raw.get(..cut)?.parse().ok()?;
    let unit = raw.get(cut..)?.trim();
    let scale = match unit {
        "mm" => 1.0, "cm" => 10.0, "in" => 25.4, "pt" => 25.4 / 72.0,
        "px" | "" => 25.4 / 96.0, _ => return None,
    };
    let value = amount * scale;
    (value.is_finite() && value > 0.0).then_some(value)
}
fn svg_dimensions(svg: &str) -> Option<SvgDimensions> {
    // KiCad's SVG 1.1 plotter emits <!DOCTYPE svg PUBLIC ...>.
    // These are CLI-exported pages, so permit the standard declaration but
    // disable any custom entity resolver and bound XML node expansion.
    let xml = roxmltree::Document::parse_with_options(svg, roxmltree::ParsingOptions {
        allow_dtd: true,
        nodes_limit: 300_000,
        ..roxmltree::ParsingOptions::default()
    }).ok()?;
    let root = xml.root_element();
    if root.tag_name().name() != "svg" { return None; }
    let width_mm = physical_length(root.attribute("width")?)?;
    let height_mm = physical_length(root.attribute("height")?)?;
    let viewbox: Vec<f64> = root.attribute("viewBox")?
        .split(|c: char| c == ',' || c.is_ascii_whitespace())
        .filter(|s| !s.is_empty()).map(str::parse::<f64>)
        .collect::<Result<Vec<_>, _>>().ok()?;
    if viewbox.len() != 4 || viewbox[2] <= 0.0 || viewbox[3] <= 0.0 ||
        !viewbox.iter().all(|v| v.is_finite()) {
        return None;
    }
    Some(SvgDimensions { width_mm, height_mm, min_x: viewbox[0], min_y: viewbox[1],
        svg_w: viewbox[2], svg_h: viewbox[3] })
}
fn normalize(mm_x: f64, mm_y: f64, dimensions: SvgDimensions) -> (f64, f64) {
    // KiCad page positions are millimetres. The SVG's physical width/height
    // and viewBox give the corresponding scale, even when viewBox uses mils.
    let x_svg = mm_x * dimensions.svg_w / dimensions.width_mm;
    let y_svg = mm_y * dimensions.svg_h / dimensions.height_mm;
    ((x_svg - dimensions.min_x) / dimensions.svg_w,
        (y_svg - dimensions.min_y) / dimensions.svg_h)
}

pub fn map_symbols(
    source: &str, svg: &str, components: &[ImportedComponent],
) -> Result<Vec<SymbolLocation>, String> {
    let root = parse_sexp(source)?;
    let page = svg_dimensions(svg).ok_or("Unsupported KiCad SVG page dimensions")?;
    let source_symbols = extract_symbols(&root);
    let mut found = Vec::new();
    for symbol in source_symbols {
        // UUID wins over the displayed annotation; references are only a
        // fallback for schematics with pre-annotated/legacy instance paths.
        let mut matching: Vec<&ImportedComponent> = components.iter().filter(|component|
            !symbol.uuid.is_empty() && component.id.ends_with(&symbol.uuid)
        ).collect();
        if matching.is_empty() {
            matching = components.iter().filter(|component|
                symbol.references.iter().any(|reference| reference == &component.reference)
            ).collect();
        }
        // Never guess if multiple hierarchical instances have the same
        // reference/UUID but cannot be disambiguated on this rendered page.
        if matching.len() != 1 { continue; }
        let component = matching[0];
        let (x, y) = normalize(symbol.center_x, symbol.center_y, page);
        let (left, top) = normalize(symbol.bounds_mm.min_x, symbol.bounds_mm.min_y, page);
        let (right, bottom) = normalize(symbol.bounds_mm.max_x, symbol.bounds_mm.max_y, page);
        let width = right - left;
        let height = bottom - top;
        if ![x, y, left, top, width, height].iter().all(|n| n.is_finite()) ||
            width <= 0.0 || height <= 0.0 { continue; }
        found.push(SymbolLocation {
            component_id: component.id.clone(),
            reference: component.reference.clone(),
            x, y, left, top, width, height,
        });
    }
    Ok(found)
}

fn source_files_inner(
    path: &Path, visited: &mut BTreeSet<PathBuf>,
    files: &mut Vec<(PathBuf, String)>, level: usize,
) {
    if level > 16 { return; }
    let canonical = path.canonicalize().unwrap_or_else(|_| path.to_owned());
    if !visited.insert(canonical) { return; }
    let Ok(content) = fs::read_to_string(path) else { return };
    let Ok(root) = parse_sexp(&content) else { return };
    let mut children = Vec::new();
    for sheet in root.children("sheet") {
        for property in sheet.children("property") {
            if matches!(property.arg(1), Some("Sheetfile" | "Sheet file")) {
                if let Some(relative) = property.arg(2) {
                    if !relative.is_empty() {
                        let child = path.parent().unwrap_or(Path::new(".")).join(relative);
                        children.push(child);
                    }
                }
            }
        }
    }
    files.push((path.to_owned(), content));
    for child in children { source_files_inner(&child, visited, files, level + 1); }
}
/// Read the root and any referenced subsidiary schematic files. SVG pages
/// are associated by unique file-stem matches; ambiguous pages are omitted.
pub fn source_files(root: &Path) -> Vec<(PathBuf, String)> {
    let mut visited = BTreeSet::new();
    let mut files = Vec::new();
    source_files_inner(root, &mut visited, &mut files, 0);
    files
}
pub fn match_svg_source<'a>(
    svg_name: &str, files: &'a [(PathBuf, String)],
) -> Option<&'a str> {
    let normalized = |s: &str| s.to_ascii_lowercase()
        .chars().filter(char::is_ascii_alphanumeric).collect::<String>();
    let svg = normalized(svg_name);
    let mut matching: Vec<(&str, usize)> = files.iter().filter_map(|(path, content)| {
        let stem = normalized(path.file_stem()?.to_str()?);
        if stem.is_empty() || !svg.ends_with(&stem) { return None; }
        Some((content.as_str(), stem.len()))
    }).collect();
    matching.sort_by(|a, b| b.1.cmp(&a.1));
    let best = matching.first()?;
    if matching.get(1).is_some_and(|next| next.1 == best.1) { return None; }
    Some(best.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn component(id: &str, reference: &str) -> ImportedComponent {
        ImportedComponent { id: id.into(), reference: reference.into(), value: "V".into(),
            footprint: "".into(), library_id: "".into(), sheet_path: "/".into(),
            pins: BTreeMap::new(), pin_labels: BTreeMap::new() }
    }
    const SVG: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" width="297mm" height="210mm" viewBox="0 0 2970 2100"/>"#;
    const SCH: &str = r#"
(kicad_sch (version 20250101)
    (lib_symbols
        (symbol "MCU:ESP32" (symbol "ESP32_1_1"
            (rectangle (start -10 12) (end 10 -12)))))
    (uuid root-uuid)
    (symbol (lib_id "MCU:ESP32") (at 100 70 0) (unit 1)
        (uuid component-uuid)
        (property "Reference" "U1" (at 100 70 0))
        (instances (project "Controller" (path "/root-uuid"
            (reference "U1") (unit 1)))))
)"#;
    #[test]
    fn finds_reference_uuid_and_large_symbol_body() {
        let symbols = map_symbols(SCH, SVG, &[component("/root:component-uuid", "U1")]).unwrap();
        assert_eq!(symbols.len(), 1);
        let selected = &symbols[0];
        assert_eq!(selected.component_id, "/root:component-uuid");
        assert!((selected.x - 100.0 / 297.0).abs() < 1e-8);
        assert!((selected.y - 70.0 / 210.0).abs() < 1e-8);
        assert!(selected.width > 20.0 / 297.0);
        assert!(selected.height > 24.0 / 210.0);
    }
    #[test]
    fn resolves_hierarchical_instance_reference_without_uuid_in_netlist() {
        let sheet = SCH.replace("component-uuid", "local-uuid")
            .replace("(reference \"U1\")", "(reference \"J5\")")
            .replace("\"U1\" (at", "\"U1\" (at");
        let found = map_symbols(&sheet, SVG, &[component("/sheet:J5", "J5")]).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].reference, "J5");
    }
    #[test]
    fn accepts_kicad_svg_11_doctype_and_mm_dimensions() {
        let svg = r#"<?xml version="1.0" standalone="no"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN"
 "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg"
 width="297.0000mm" height="210.0000mm" viewBox="0 0 297.000 210.000"></svg>"#;
        let locations = map_symbols(SCH, svg, &[component("root:component-uuid", "U1")])
            .expect("KiCad's normal SVG 1.1 export must support source mapping");
        assert_eq!(locations.len(), 1);
        assert!((locations[0].x - 100.0 / 297.0).abs() < 1e-8);
    }
    #[test]
    fn normalizes_inches_and_offset_viewbox_coordinates() {
        let svg = r#"<svg width="11.692913in" height="8.267717in" viewBox="1 2 2971 2102"/>"#;
        let result = map_symbols(SCH, svg, &[component("x:component-uuid", "U1")]).unwrap();
        assert_eq!(result.len(), 1);
        assert!((result[0].x - (100.0 / 297.0 - 1.0 / 2971.0)).abs() < 1e-3);
    }
    #[test]
    fn rejects_unsupported_pages_instead_of_inventing_coordinates() {
        assert!(map_symbols(SCH, "<svg/>", &[component("x", "U1")]).is_err());
        assert!(parse_sexp("(broken)").is_err());
    }
    #[test]
    fn indexes_top_level_symbols_without_including_graphical_units() {
        let source = r#"(kicad_symbol_lib (version 20250101)
            (symbol "R" (symbol "R_1_1" (rectangle (start 0 0) (end 1 1))))
            (symbol "C" (symbol "C_1_1" (polyline (pts (xy 0 0)))))
        )"#;
        assert_eq!(catalogue_symbol_ids(source).unwrap(), vec!["R", "C"]);
    }
    #[test]
    fn handles_escaped_schematic_properties() {
        let raw = r#"(kicad_sch (property "Description" "A \"quoted\" value") (uuid root))"#;
        assert!(parse_sexp(raw).is_ok());
    }
}
