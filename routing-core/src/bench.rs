use protocad_routing::{solve, Request};
use std::{
    fs,
    sync::{atomic::AtomicU64, Arc},
};
fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}
fn run() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let file = args.next().ok_or(
        "Usage: route_bench <session.json> [--run 1] [--seconds 90] [--output result.json]",
    )?;
    let mut seconds = None;
    let mut selected_run = None;
    let mut output = "routing-result.json".to_string();
    while let Some(flag) = args.next() {
        match flag.as_str() {
            "--run" => {
                selected_run = Some(
                    args.next()
                        .ok_or("Missing run number")?
                        .parse::<usize>()
                        .map_err(|e| e.to_string())?,
                )
            }
            "--seconds" => {
                seconds = Some(
                    args.next()
                        .ok_or("Missing seconds")?
                        .parse::<u64>()
                        .map_err(|e| e.to_string())?,
                )
            }
            "--output" => output = args.next().ok_or("Missing output path")?,
            _ => return Err(format!("Unknown flag {flag}")),
        }
    }
    let value: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(file).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    let source = if let Some(number) = selected_run {
        value
            .get("runs")
            .and_then(|r| r.as_array())
            .and_then(|r| number.checked_sub(1).and_then(|i| r.get(i)))
            .and_then(|r| r.get("benchmarkRequest"))
            .ok_or("Run number not found (numbering starts at 1)")?
    } else {
        value
            .get("benchmarkRequest")
            .or_else(|| {
                value
                    .get("runs")
                    .and_then(|r| r.as_array())
                    .and_then(|r| r.last())
                    .and_then(|r| r.get("benchmarkRequest"))
            })
            .or_else(|| {
                value
                    .get("currentInput")
                    .and_then(|r| r.get("benchmarkRequest"))
            })
            .unwrap_or(&value)
    };
    let mut input: Request = serde_json::from_value(source.clone()).map_err(|e| e.to_string())?;
    if let Some(seconds) = seconds {
        input.settings.budget_seconds = seconds;
    }
    let result = solve(input, Arc::new(AtomicU64::new(1)), 1, |_| {});
    println!(
        "Engine {} | {:.2} seconds | {} attempts | {} expanded nodes",
        protocad_routing::ENGINE_VERSION,
        result.diagnostics["elapsedSeconds"].as_f64().unwrap_or(0.),
        result.attempts,
        result.expanded_nodes
    );
    if let Some(c) = result.candidates.first() {
        println!(
            "Connected {}, remaining {}",
            c.stats.connected, c.stats.unrouted
        )
    }
    if let Some(parent) = std::path::Path::new(&output).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    fs::write(output, serde_json::to_string_pretty(&result).unwrap()).map_err(|e| e.to_string())
}
