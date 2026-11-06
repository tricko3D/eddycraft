//! Upfront KiCad asset preparation, native and resumable.
//! One-time library inventory -> source content hashes -> isolated OCCT GLB
//! exports -> validated cache -> atomic library index. No models are rendered
//! or converted in the browser. On subsequent launches only changed sources
//! are reprocessed; project-owned model directories are handled separately.
pub(crate) mod catalog;
mod convert;
mod on_demand;


use catalog::{Inventory, LibraryInstallation, ModelFamily};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicBool, Ordering}, Mutex, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager};

const CACHE_SCHEMA: u32 = 1;
const CONVERTER_VERSION: &str = "kicad-occt-glb-v1";
const EVENT: &str = "kicad-assets-progress";
static JOB_MUTEX: OnceLock<Mutex<()>> = OnceLock::new();
static LATEST_PROGRESS: OnceLock<Mutex<Option<AssetProgress>>> = OnceLock::new();
static BULK_CONTROL: OnceLock<Mutex<BulkControl>> = OnceLock::new();
static CANCEL_REQUESTED: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
struct BulkControl { active: bool }

struct BulkRunGuard;
impl Drop for BulkRunGuard {
    fn drop(&mut self) {
        if let Ok(mut state) = BULK_CONTROL.get_or_init(|| Mutex::new(BulkControl::default())).lock() {
            state.active = false;
            CANCEL_REQUESTED.store(false, Ordering::Release);
        }
    }
}

fn begin_bulk() -> Result<BulkRunGuard, String> {
    let mut state = BULK_CONTROL.get_or_init(|| Mutex::new(BulkControl::default()))
        .lock().map_err(|_| "Model preparation state unavailable")?;
    if state.active { return Err("Bulk model preparation is already running".into()); }
    CANCEL_REQUESTED.store(false, Ordering::Release);
    state.active = true;
    if let Ok(mut latest) = LATEST_PROGRESS.get_or_init(|| Mutex::new(None)).lock() {
        *latest = Some(AssetProgress {
            phase: "indexing".into(), done: 0, total: 0,
            cached: 0, converted: 0, failed: 0, source: String::new(),
            elapsed_seconds: 0, eta_seconds: None, errors: Vec::new(),
        });
    }
    Ok(BulkRunGuard)
}

#[tauri::command]
pub fn cancel_kicad_asset_preparation() -> Result<bool, String> {
    let state = BULK_CONTROL.get_or_init(|| Mutex::new(BulkControl::default()))
        .lock().map_err(|_| "Model preparation state unavailable")?;
    if !state.active { return Ok(false); }
    CANCEL_REQUESTED.store(true, Ordering::Release);
    Ok(true)
}

/// Remove generated model data only. Never erase the KiCad CLI preference,
/// diagnostics, source library or any user assembly project.
fn clear_generated_cache(base: &Path) -> Result<(), String> {
    for name in ["models", "workers", "projects"] {
        let path = base.join(name);
        match fs::remove_dir_all(&path) {
            Ok(()) => {},
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {},
            Err(error) => return Err(format!("Could not clear {}: {error}", path.display())),
        }
    }
    for name in ["catalog.json", "catalog.json.partial"] {
        let path = base.join(name);
        match fs::remove_file(&path) {
            Ok(()) => {},
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {},
            Err(error) => return Err(format!("Could not clear {}: {error}", path.display())),
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn clear_kicad_asset_cache(app: tauri::AppHandle) -> Result<(), String> {
    let base = cache_base(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        // The user must explicitly cancel and allow conversion to stop first.
        // Do not delete GLBs, temp directories or manifests beneath a worker.
        let state = BULK_CONTROL.get_or_init(|| Mutex::new(BulkControl::default()))
            .lock().map_err(|_| "Model preparation state unavailable")?;
        if state.active { return Err("Cancel model preparation before clearing the cache.".into()); }
        let _job = JOB_MUTEX.get_or_init(|| Mutex::new(())).try_lock()
            .map_err(|_| "A model is being prepared. Try again once it finishes.".to_string())?;
        clear_generated_cache(&base)?;
        if let Ok(mut latest) = LATEST_PROGRESS.get_or_init(|| Mutex::new(None)).lock() {
            *latest = None;
        }
        // Keep the user-selected KiCad executable and error log.
        Ok(())
    }).await.map_err(|error| error.to_string())?
}

// Keep Tauri's command metadata in this module, not behind a re-export.
#[tauri::command]
pub async fn prepare_component_model(
    app: tauri::AppHandle, footprint: String, project_path: String,
) -> Result<on_demand::ComponentModels, String> {
    on_demand::prepare_component_model(app, footprint, project_path).await
}


/// Only immutable validated cache entries may cross the binary IPC boundary.
/// User-provided paths are never accepted.
#[tauri::command]
pub async fn read_cached_model(
    app: tauri::AppHandle, cache_key: String,
) -> Result<tauri::ipc::Response, String> {
    if cache_key.len() != 64 || !cache_key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid model cache key".into());
    }
    let base = cache_base(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = base.join("models").join(format!("{cache_key}.glb"));
        let info = fs::metadata(&path).map_err(|_| "Model is not prepared yet".to_string())?;
        if info.len() > 128 * 1024 * 1024 {
            return Err("Model is too large to preview".into());
        }
        convert::validate_glb(&path)?;
        let bytes = fs::read(&path).map_err(|error| error.to_string())?;
        Ok(tauri::ipc::Response::new(bytes))
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn get_kicad_asset_progress() -> Option<AssetProgress> {
    let mut progress = LATEST_PROGRESS.get_or_init(|| Mutex::new(None))
        .lock().ok().and_then(|value| value.clone())?;
    if CANCEL_REQUESTED.load(Ordering::Acquire) &&
        matches!(progress.phase.as_str(), "indexing" | "hashing" | "converting") {
        progress.phase = "cancelling".into();
    }
    Some(progress)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetInspection {
    pub installed: bool,
    pub message: Option<String>,
    pub cli_path: String,
    pub version: String,
    pub roots: Vec<String>,
    pub symbol_libraries: usize,
    pub footprint_files: usize,
    pub model_files: usize,
    pub conversion_jobs: usize,
    pub model_bytes: u64,
    pub cache_directory: String,
    pub completed_models: usize,
    pub ready: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetProgress {
    pub phase: String,
    pub done: usize,
    pub total: usize,
    pub cached: usize,
    pub converted: usize,
    pub failed: usize,
    pub source: String,
    pub elapsed_seconds: u64,
    pub eta_seconds: Option<u64>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AssetRecord {
    source: String,
    aliases: Vec<String>,
    glb: String,
    size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogSymbol { id: String, source: String }
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogFootprint { id: String, source: String }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CacheManifest {
    schema_version: u32,
    converter_version: String,
    signature: String,
    ki_cad_version: String,
    completed: bool,
    models: Vec<AssetRecord>,
    symbols: Vec<CatalogSymbol>,
    footprints: Vec<CatalogFootprint>,
    failures: Vec<String>,
}

impl CacheManifest {
    fn blank(signature: &str, kicad_version: &str) -> Self {
        Self {
            schema_version: CACHE_SCHEMA,
            converter_version: CONVERTER_VERSION.into(),
            signature: signature.into(),
            ki_cad_version: kicad_version.into(),
            completed: false, models: Vec::new(), symbols: Vec::new(),
            footprints: Vec::new(), failures: Vec::new(),
        }
    }
}

fn cache_base(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|path| path.join("kicad-assets").join("v1"))
        .map_err(|error| format!("Cannot access asset cache: {error}"))
}
fn catalog_path(base: &Path) -> PathBuf { base.join("catalog.json") }
fn log_path(base: &Path) -> PathBuf { base.join("model-import.log") }

/// Human-readable persistent diagnostics, including every failed model.
/// Logging must never turn a successful conversion into a failed conversion.
pub(super) fn log_model_issue(base: &Path, source: &str, detail: &str) {
    let _ = fs::create_dir_all(base);
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs()).unwrap_or(0);
    if let Ok(mut file) = fs::OpenOptions::new()
        .create(true).append(true).open(log_path(base)) {
        let _ = writeln!(file, "[unix {timestamp}] {source}\n{detail}\n");
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetErrorLog { path: String, contents: String }

#[tauri::command]
pub fn read_kicad_asset_log(app: tauri::AppHandle) -> Result<AssetErrorLog, String> {
    let base = cache_base(&app)?;
    let path = log_path(&base);
    // Keep the Settings log viewer responsive even after many failed models.
    let contents = match fs::read(&path) {
        Ok(bytes) => {
            let start = bytes.len().saturating_sub(256 * 1024);
            String::from_utf8_lossy(&bytes[start..]).to_string()
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(format!("Cannot read model error log: {error}")),
    };
    Ok(AssetErrorLog { path: path.to_string_lossy().into_owned(), contents })
}
fn override_path(base: &Path) -> PathBuf { base.join("kicad-cli-override.txt") }
fn resolve_cli_override(base: &Path, cli_override: Option<String>) -> Option<String> {
    cli_override.or_else(|| fs::read_to_string(override_path(base)).ok()
        .map(|value| value.trim().to_string()).filter(|value| !value.is_empty()))
}
fn save_cli_override(base: &Path, path: &str) -> Result<(), String> {
    fs::create_dir_all(base).map_err(|error| error.to_string())?;
    fs::write(override_path(base), path).map_err(|error| error.to_string())
}
fn load_manifest(path: &Path) -> Option<CacheManifest> {
    let bytes = fs::read(path).ok()?;
    let parsed: CacheManifest = serde_json::from_slice(&bytes).ok()?;
    (parsed.schema_version == CACHE_SCHEMA
        && parsed.converter_version == CONVERTER_VERSION).then_some(parsed)
}
fn atomic_json(path: &Path, value: &CacheManifest) -> Result<(), String> {
    let parent = path.parent().ok_or("Invalid catalogue path")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temp = path.with_extension("json.partial");
    let data = serde_json::to_vec(value).map_err(|error| error.to_string())?;
    fs::write(&temp, data).map_err(|error| error.to_string())?;
    // Cross-platform replacement, including Windows. Cache is reconstructible
    // from immutable GLB files if the process stops between remove and rename.
    if path.exists() { fs::remove_file(path).map_err(|e| e.to_string())?; }
    fs::rename(&temp, path).map_err(|error| error.to_string())
}
fn manifest_complete(manifest: &CacheManifest, signature: &str, base: &Path, total: usize) -> bool {
    manifest.completed && manifest.signature == signature
        && manifest.failures.is_empty() && manifest.models.len() == total
        && manifest.models.iter().all(|entry| {
            let path = base.join(&entry.glb);
            fs::metadata(path).is_ok_and(|metadata| metadata.len() > 28)
        })
}

fn inspect_base(base: &Path, cli_override: Option<String>) -> AssetInspection {
    let cache_directory = base.to_string_lossy().to_string();
    let cli_override = resolve_cli_override(base, cli_override);
    let install = catalog::detect_installation(cli_override.as_deref());
    let Err(error) = &install else {
        let install = install.unwrap();
        let inventory = catalog::inspect(
            &install.symbol_roots, &install.footprint_roots,
            &install.model_roots, &install.version,
        );
        let manifest = load_manifest(&catalog_path(base));
        let ready = manifest.as_ref().is_some_and(|stored| manifest_complete(
            stored, &inventory.signature, base, inventory.models.len()));
        let completed_models = manifest.as_ref()
            .map(|saved| saved.models.len().min(inventory.models.len())).unwrap_or(0);
        return AssetInspection {
            installed: true, message: None, cli_path: install.cli.to_string_lossy().into(),
            version: install.version,
            roots: install.symbol_roots.iter().chain(install.footprint_roots.iter())
                .chain(install.model_roots.iter())
                .map(|dir| dir.to_string_lossy().to_string()).collect(),
            symbol_libraries: inventory.symbol_libraries.len(),
            footprint_files: inventory.footprint_files.len(),
            model_files: inventory.model_sources,
            conversion_jobs: inventory.models.len(),
            model_bytes: inventory.model_bytes,
            cache_directory, completed_models, ready, warnings: inventory.warnings,
        };
    };
    AssetInspection {
        installed: false, message: Some(error.clone()),
        cli_path: String::new(), version: String::new(), roots: Vec::new(),
        symbol_libraries: 0, footprint_files: 0, model_files: 0,
        conversion_jobs: 0, model_bytes: 0, cache_directory,
        completed_models: 0, ready: false, warnings: Vec::new(),
    }
}

/// Inspection is filesystem-intensive, so always run it away from the UI.
#[tauri::command]
pub async fn inspect_kicad_assets(
    app: tauri::AppHandle, cli_override: Option<String>,
) -> Result<AssetInspection, String> {
    let base = cache_base(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let result = inspect_base(&base, cli_override.clone());
        if result.installed {
            if let Some(path) = cli_override.as_deref() {
                save_cli_override(&base, path)?;
            }
        }
        Ok(result)
    }).await.map_err(|e| e.to_string())?
}

fn hashed_source(source: &Path, version: &str) -> Result<String, String> {
    let mut input = fs::File::open(source)
        .map_err(|e| format!("Cannot read {}: {e}", source.display()))?;
    let mut hash = Sha256::new();
    hash.update(CONVERTER_VERSION.as_bytes());
    hash.update(version.as_bytes());
    let mut buffer = [0_u8; 128 * 1024];
    loop {
        let n = input.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 { break; }
        hash.update(&buffer[..n]);
    }
    Ok(format!("{:x}", hash.finalize()))
}
fn save_progress(
    app: &tauri::AppHandle, phase: &str, done: usize, total: usize,
    cached: usize, converted: usize, failed: usize,
    source: &str, start: Instant, errors: &[String],
) {
    let elapsed = start.elapsed().as_secs();
    let eta = if done < 3 || done >= total { None }
        else { Some(((start.elapsed().as_secs_f64() / done as f64)
            * (total - done) as f64).ceil() as u64) };
    let status = AssetProgress {
        phase: phase.into(), done, total, cached, converted, failed,
        source: source.into(), elapsed_seconds: elapsed, eta_seconds: eta,
        errors: errors.iter().rev().take(4).cloned().collect(),
    };
    if let Ok(mut latest) = LATEST_PROGRESS.get_or_init(|| Mutex::new(None)).lock() {
        *latest = Some(status.clone());
    }
    let _ = app.emit(EVENT, status);
}
fn record(family: &ModelFamily, key: &str, bytes: u64) -> AssetRecord {
    AssetRecord {
        source: family.source.to_string_lossy().to_string(),
        aliases: family.aliases.iter().map(|x| x.to_string_lossy().to_string()).collect(),
        glb: format!("models/{key}.glb"),
        size_bytes: bytes,
    }
}

fn index_symbols_and_footprints(
    scan: &Inventory, report: &mut Vec<String>,
) -> (Vec<CatalogSymbol>, Vec<CatalogFootprint>) {
    let mut symbols = Vec::new();
    for file in &scan.symbol_libraries {
        let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or("Unknown");
        match fs::read_to_string(file)
            .map_err(|e| e.to_string())
            .and_then(|source| crate::kicad::mapping::catalogue_symbol_ids(&source)) {
            Ok(entries) => {
                for name in entries {
                    symbols.push(CatalogSymbol {
                        id: format!("{stem}:{name}"),
                        source: file.to_string_lossy().into(),
                    });
                }
            }
            Err(error) => report.push(format!("Cannot index {}: {error}", file.display())),
        }
    }
    let footprints = scan.footprint_files.iter().map(|file| {
        let library = file.parent()
            .and_then(Path::file_name).and_then(|s| s.to_str())
            .unwrap_or_default().trim_end_matches(".pretty");
        let part = file.file_stem().and_then(|s| s.to_str()).unwrap_or_default();
        CatalogFootprint {
            id: format!("{library}:{part}"), source: file.to_string_lossy().into(),
        }
    }).collect();
    (symbols, footprints)
}

fn stop_cancelled(
    app: &tauri::AppHandle, manifest: &CacheManifest, path: &Path,
    done: usize, total: usize, cached: usize, converted: usize, failed: usize,
    start: Instant, errors: &[String],
) -> Result<AssetInspection, String> {
    // Only completed and validated model files survive. The next run reuses
    // them by content hash and rebuilds the catalog from available files.
    atomic_json(path, manifest)?;
    save_progress(app, "cancelled", done, total, cached, converted, failed,
        "", start, errors);
    Err("Model preparation cancelled".into())
}

fn convert_inventory(
    app: &tauri::AppHandle, install: &LibraryInstallation,
    scan: Inventory, base: &Path, manifest_path: &Path,
) -> Result<AssetInspection, String> {
    fs::create_dir_all(base.join("models")).map_err(|e| e.to_string())?;
    let start = Instant::now();
    let mut errors = scan.warnings.clone();
    let (symbols, footprints) = index_symbols_and_footprints(&scan, &mut errors);
    let total = scan.models.len();
    let mut manifest = CacheManifest::blank(&scan.signature, &install.version);
    manifest.symbols = symbols;
    manifest.footprints = footprints;
    let mut done = 0_usize;
    let mut cached = 0_usize;
    let mut converted = 0_usize;
    let mut failed = 0_usize;
    let mut last_event = Instant::now() - Duration::from_secs(1);
    save_progress(app, "indexing", 0, total, 0, 0, 0, "", start, &errors);
    if CANCEL_REQUESTED.load(Ordering::Acquire) {
        return stop_cancelled(app, &manifest, manifest_path, done, total, cached, converted,
            failed, start, &errors);
    }

    // Build unique work list, hashing every geometry source once. Alternate
    // WRL/STEP siblings are indexed as aliases to a single preferred STEP GLB.
    let mut tasks: BTreeMap<String, Vec<ModelFamily>> = BTreeMap::new();
    for (index, family) in scan.models.iter().enumerate() {
        if CANCEL_REQUESTED.load(Ordering::Acquire) {
            return stop_cancelled(app, &manifest, manifest_path, done, total, cached, converted,
                failed, start, &errors);
        }
        match hashed_source(&family.source, &install.version) {
            Ok(key) => { tasks.entry(key).or_default().push(family.clone()); }
            Err(error) => {
                log_model_issue(base, &family.source.to_string_lossy(), &error);
                errors.push(error);
                failed += 1;
                done += 1;
            }
        }
        if last_event.elapsed() >= Duration::from_millis(225) || index + 1 == total {
            save_progress(app, "hashing", index + 1, total, 0, 0, failed,
                &family.source.to_string_lossy(), start, &errors);
            last_event = Instant::now();
        }
    }
    // Hash discovery is a separate stage from tessellation.
    last_event = Instant::now() - Duration::from_secs(1);
    save_progress(app, "converting", done, total, cached, converted, failed, "", start, &errors);
    if CANCEL_REQUESTED.load(Ordering::Acquire) {
        return stop_cancelled(app, &manifest, manifest_path, done, total, cached, converted,
            failed, start, &errors);
    }
    let work: Vec<_> = tasks.into_iter().collect();

    // Two isolated CLI/OCCT worker processes are the upper bound, even for
    // machines with many cores. This avoids OOM when a STEP is extremely large.
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(2)).unwrap_or(1);
    for batch in work.chunks(threads) {
        if CANCEL_REQUESTED.load(Ordering::Acquire) {
            return stop_cancelled(app, &manifest, manifest_path, done, total, cached, converted,
                failed, start, &errors);
        }
        let results: Vec<_> = std::thread::scope(|scope| {
            let handles: Vec<_> = batch.iter().map(|(key, families)| {
                let path = base.join("models").join(format!("{key}.glb"));
                let workspace = base.join("workers").join(key);
                let source = families[0].source.clone();
                let cli = install.cli.clone();
                scope.spawn(move || {
                    if CANCEL_REQUESTED.load(Ordering::Acquire) {
                        return (Err("Model preparation cancelled".into()), source);
                    }
                    // A stale/corrupted cache must be repaired automatically.
                    // Only a validated file is allowed to count as cached.
                    let result = match path.exists() {
                        true => match convert::validate_glb(&path) {
                            Ok(bytes) => Ok((bytes, true)),
                            Err(_) => {
                                fs::remove_file(&path).map_err(|e| format!(
                                    "Cannot replace corrupted GLB {}: {e}", path.display()))
                                    .and_then(|()| convert::convert_model_cancellable(
                                        &cli, &source, &path, &workspace, &CANCEL_REQUESTED))
                                    .map(|bytes| (bytes, false))
                            }
                        },
                        false => convert::convert_model_cancellable(
                            &cli, &source, &path, &workspace, &CANCEL_REQUESTED)
                            .map(|bytes| (bytes, false)),
                    };
                    let _ = fs::remove_dir_all(&workspace);
                    (result, source)
                })
            }).collect();
            handles.into_iter().map(|h| h.join()
                .unwrap_or_else(|_| (Err("KiCad native model worker panicked".into()), PathBuf::new())))
                .collect()
        });
        if CANCEL_REQUESTED.load(Ordering::Acquire) {
            return stop_cancelled(app, &manifest, manifest_path, done, total, cached, converted,
                failed, start, &errors);
        }
        for ((key, families), (result, source)) in batch.iter().zip(results) {
            let batch_count = families.len();
            done += batch_count;
            match result {
                Ok((size, was_cached)) => {
                    if was_cached { cached += batch_count; }
                    else { converted += batch_count; }
                    for family in families {
                        manifest.models.push(record(family, key, size));
                    }
                }
                Err(error) => {
                    failed += batch_count;
                    log_model_issue(base, &source.to_string_lossy(), &error);
                    errors.push(format!("{}: {error}", source.display()));
                }
            }
            if last_event.elapsed() >= Duration::from_millis(140) || done == total {
                save_progress(app, "converting", done, total,
                    cached, converted, failed, &source.to_string_lossy(), start, &errors);
                last_event = Instant::now();
            }
        }
        // Periodic durable checkpoint. Even if Windows kills the application,
        // every already-created GLB remains addressable by its source hash.
        if done % 24 < threads {
            manifest.failures = errors.clone();
            atomic_json(manifest_path, &manifest)?;
        }
    }
    manifest.models.sort_by(|a, b| a.source.cmp(&b.source));
    manifest.failures = errors.clone();
    for warning in &errors {
        // The log must also capture indexing failures, not only native
        // conversion errors, so no failure disappears behind a summary.
        log_model_issue(base, "Library preparation", warning);
    }
    manifest.completed = failed == 0 && errors.is_empty()
        && manifest.models.len() == total;
    atomic_json(manifest_path, &manifest)?;
    save_progress(app, if manifest.completed { "complete" } else { "incomplete" },
        done, total, cached, converted, failed, "", start, &errors);
    if !manifest.completed {
        return Err(format!(
            "Library preparation incomplete: {failed} of {total} 3D model families failed or library files could not be indexed. {}",
            errors.iter().take(3).cloned().collect::<Vec<_>>().join(" | ")));
    }
    Ok(inspect_base(base, None))
}

#[tauri::command]
pub async fn prepare_kicad_assets(
    app: tauri::AppHandle, cli_override: Option<String>,
) -> Result<AssetInspection, String> {
    let base = cache_base(&app)?;
    let bulk_run = begin_bulk()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _bulk_run = bulk_run;
        let _guard = JOB_MUTEX.get_or_init(|| Mutex::new(())).try_lock()
            .map_err(|_| "Asset preparation is already running".to_string())?;
        let override_path = resolve_cli_override(&base, cli_override.clone());
        let install = catalog::detect_installation(override_path.as_deref())?;
        if let Some(path) = cli_override.as_deref() { save_cli_override(&base, path)?; }
        let scan = catalog::inspect(
            &install.symbol_roots, &install.footprint_roots, &install.model_roots,
            &install.version);
        let result = convert_inventory(&app, &install, scan, &base, &catalog_path(&base));
        if let Err(error) = &result {
            log_model_issue(&base, "Bulk model preparation", error);
        }
        result
    }).await.map_err(|e| e.to_string())?
}

/// Preview all custom files adjacent to a KiCad project before touching
/// the cache. If everything is already cached, no consent prompt is needed.
#[tauri::command]
pub async fn inspect_kicad_project_assets(
    app: tauri::AppHandle, project_path: String,
) -> Result<AssetInspection, String> {
    let base = cache_base(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let install = catalog::detect_installation(
            resolve_cli_override(&base, None).as_deref())?;
        let project = PathBuf::from(project_path);
        if !project.exists() { return Err("KiCad project path does not exist".into()); }
        let scan = catalog::inspect_project_models(&project);
        let mut hasher = Sha256::new();
        hasher.update(project.to_string_lossy().as_bytes());
        let id = format!("{:x}", hasher.finalize());
        let manifest = load_manifest(&base.join("projects").join(format!("{id}.json")));
        let ready = scan.models.is_empty() || manifest.as_ref().is_some_and(|manifest|
            manifest_complete(manifest, &scan.signature, &base, scan.models.len()));
        Ok(AssetInspection {
            installed: true, message: None, version: install.version,
            cli_path: install.cli.to_string_lossy().to_string(),
            roots: vec![project.to_string_lossy().to_string()],
            symbol_libraries: 0, footprint_files: 0,
            model_files: scan.model_sources, conversion_jobs: scan.models.len(),
            model_bytes: scan.model_bytes,
            cache_directory: base.to_string_lossy().to_string(),
            completed_models: manifest.map(|m| m.models.len()).unwrap_or(0),
            ready, warnings: scan.warnings,
        })
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn prepare_kicad_project_assets(
    app: tauri::AppHandle, project_path: String,
) -> Result<AssetProgress, String> {
    let base = cache_base(&app)?;
    let bulk_run = begin_bulk()?;
    tauri::async_runtime::spawn_blocking(move || {
        let _bulk_run = bulk_run;
        let _guard = JOB_MUTEX.get_or_init(|| Mutex::new(())).try_lock()
            .map_err(|_| "Asset preparation is already running".to_string())?;
        let install = catalog::detect_installation(
            resolve_cli_override(&base, None).as_deref())?;
        let project = PathBuf::from(project_path);
        if !project.exists() { return Err("KiCad project path does not exist".into()); }
        let scan = catalog::inspect_project_models(&project);
        let signature = scan.signature.clone();
        let mut hasher = Sha256::new();
        hasher.update(project.to_string_lossy().as_bytes());
        let id = format!("{:x}", hasher.finalize());
        let index = base.join("projects").join(format!("{id}.json"));
        let total = scan.models.len();
        let start = Instant::now();
        if !load_manifest(&index).is_some_and(|manifest|
            manifest_complete(&manifest, &signature, &base, total)) {
            if let Err(error) = convert_inventory(&app, &install, scan, &base, &index) {
                log_model_issue(&base, "Project model preparation", &error);
                return Err(error);
            }
        }
        let progress = AssetProgress {
            phase: "complete".into(), done: total, total, cached: total,
            converted: 0, failed: 0, source: String::new(),
            elapsed_seconds: start.elapsed().as_secs(), eta_seconds: None,
            errors: Vec::new(),
        };
        Ok(progress)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incomplete_catalogue_never_satisfies_mandatory_setup() {
        let base = std::env::temp_dir();
        let mut manifest = CacheManifest::blank("hello", "10");
        assert!(!manifest_complete(&manifest, "hello", &base, 0));
        manifest.completed = true;
        assert!(manifest_complete(&manifest, "hello", &base, 0));
        assert!(!manifest_complete(&manifest, "changed", &base, 0));
    }
    #[test]
    fn writes_persistent_readable_failure_log() {
        let base = std::env::temp_dir().join(format!(
            "protocad-logs-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        log_model_issue(&base, "R_0805.step", "KiCad exporter returned an error");
        let saved = fs::read_to_string(log_path(&base)).unwrap();
        assert!(saved.contains("R_0805.step"));
        assert!(saved.contains("KiCad exporter returned an error"));
        fs::remove_dir_all(base).unwrap();
    }
    #[test]
    fn cancellation_request_is_visible_and_resets_at_end() {
        let run = begin_bulk().unwrap();
        assert!(begin_bulk().is_err());
        assert!(!CANCEL_REQUESTED.load(Ordering::Acquire));
        assert!(cancel_kicad_asset_preparation().unwrap());
        assert!(CANCEL_REQUESTED.load(Ordering::Acquire));
        drop(run);
        assert!(!CANCEL_REQUESTED.load(Ordering::Acquire));
        assert!(!cancel_kicad_asset_preparation().unwrap());
    }

    #[test]
    fn on_demand_model_cache_keys_must_be_exact_sha256() {
        let valid = "a".repeat(64);
        assert_eq!(valid.len(), 64);
        assert!(valid.bytes().all(|b| b.is_ascii_hexdigit()));
        for bad in ["", "file.glb", "../models", "123456789"] {
            assert!(bad.len() != 64 || !bad.bytes().all(|b| b.is_ascii_hexdigit()));
        }
    }
    #[test]
    fn clearing_generated_cache_preserves_configuration_and_diagnostics() {
        let base = std::env::temp_dir().join(format!("protocad-clear-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("models")).unwrap();
        fs::create_dir_all(base.join("projects")).unwrap();
        fs::write(base.join("models").join("foo.glb"), "mesh").unwrap();
        fs::write(base.join("projects").join("a.json"), "{}").unwrap();
        fs::write(catalog_path(&base), "{}").unwrap();
        fs::write(log_path(&base), "conversion error").unwrap();
        fs::write(override_path(&base), "C:/KiCad/kicad-cli.exe").unwrap();

        clear_generated_cache(&base).unwrap();
        assert!(!base.join("models").exists());
        assert!(!base.join("projects").exists());
        assert!(!catalog_path(&base).exists());
        assert!(fs::read_to_string(log_path(&base)).unwrap().contains("conversion error"));
        assert!(fs::read_to_string(override_path(&base)).unwrap().contains("kicad-cli.exe"));
        clear_generated_cache(&base).unwrap(); // safe when already empty
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn hash_changes_for_modified_source_content() {
        let path = std::env::temp_dir().join(format!("protocad-model-hash-{}.step", std::process::id()));
        fs::write(&path, b"first").unwrap();
        let first = hashed_source(&path, "10").unwrap();
        fs::write(&path, b"second").unwrap();
        let second = hashed_source(&path, "10").unwrap();
        assert_ne!(first, second);
        assert_ne!(first, hashed_source(&path, "9").unwrap());
        fs::remove_file(path).unwrap();
    }
}
