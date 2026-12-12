//! Usage: cargo run --release -- <request.json>
use std::sync::{atomic::AtomicU64, Arc};
use std::time::Instant;
fn main() {
    let path = std::env::args().nth(1).expect("request json path");
    let input: protobo_routing::Request =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    let t = Instant::now();
    let events = std::sync::atomic::AtomicUsize::new(0);
    let result = protobo_routing::solve(input, Arc::new(AtomicU64::new(1)), 1, |_| {
        events.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    });
    let v = serde_json::to_value(&result).unwrap();
    let best = v["candidates"].get(0);
    println!("{}", serde_json::json!({
        "request": path,
        "wallSeconds": t.elapsed().as_secs_f64(),
        "events": events.load(std::sync::atomic::Ordering::Relaxed),
        "candidates": v["candidates"].as_array().map(|a| a.len()),
        "limited": v["limited"], "reason": v["reason"], "attempts": v["attempts"],
        "bestStats": best.map(|b| b["stats"].clone()),
        "expandedNodes": v["expandedNodes"], "routeProbes": v["routeProbes"], "ripups": v["ripupAttempts"], "missingContacts": v["missingContacts"],
    }));
}
