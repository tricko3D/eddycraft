//! Replays the exact native routing request saved in a ProtoCAD diagnostic.
//! No window, webview, or JavaScript router is used.
use protocad_lib::routing::{solve,Request};
use serde_json::{json,Value};
use std::fs;
use std::io::Read;
use std::path::PathBuf;
use std::sync::{atomic::AtomicU64,Arc};
use std::time::Instant;

fn run() -> Result<(),String> {
    let mut args=std::env::args().skip(1);
    let path=args.next().ok_or_else(||"Usage: npm run benchmark:route -- <diagnostic.json or -> [--seconds 90] [--output report.json]".to_string())?;
    if path=="--help"||path=="-h" {
        println!("Usage: npm run benchmark:route -- <diagnostic.json or -> [--seconds 90] [--output report.json]");
        println!("Export a new 'Copy diagnostic report' from ProtoCAD p7 and save its JSON to a file.");
        return Ok(());
    }
    let mut seconds=90_u64;
    let mut output=PathBuf::from(".verification/routing-benchmark-result.json");
    while let Some(flag)=args.next(){
        match flag.as_str(){
            "--seconds"=>seconds=args.next().ok_or("Missing --seconds value")?
                .parse().map_err(|_|"--seconds must be an integer".to_string())?,
            "--output"=>output=PathBuf::from(args.next().ok_or("Missing --output path")?),
            _=>return Err(format!("Unknown option: {flag}")),
        }
    }
    if !(5..=3600).contains(&seconds){
        return Err("--seconds must be between 5 and 3600".into());
    }
    let text=if path=="-" {
        let mut text=String::new();
        std::io::stdin().read_to_string(&mut text)
            .map_err(|e|format!("Cannot read benchmark JSON from stdin: {e}"))?;
        text
    }else{
        fs::read_to_string(&path).map_err(|e|format!("Cannot open {path}: {e}"))?
    };
    let json:Value=serde_json::from_str(&text)
        .map_err(|e|format!("Invalid JSON: {e}"))?;
    let source=json.get("benchmarkRequest").unwrap_or(&json);
    let mut request:Request=serde_json::from_value(source.clone())
        .map_err(|e|format!("Missing or invalid benchmarkRequest: {e}. Export a new diagnostic from the updated p7 app."))?;
    request.settings.budget_seconds=seconds;
    let requested:usize=request.nets.iter().map(|n|n.groups.len().saturating_sub(1)).sum();
    let board_count=request.boards.len();
    let nets=request.nets.len();
    println!("Rust routing benchmark: {requested} links / {nets} nets / {board_count} boards, {seconds} s budget");
    println!("Existing wires: {} | obstacles: {} | parallel Rust workers: up to 8",
        request.existing_wires.len(),request.obstacles.len());
    let started=Instant::now();
    let result=solve(request,None,Arc::new(AtomicU64::new(1)),1);
    let elapsed=started.elapsed().as_secs_f64();
    let best=result.candidates.first();
    let connected=best.map(|v|v.stats.connected).unwrap_or(0);
    let unresolved=best.map(|v|v.stats.unrouted).unwrap_or(requested);
    let report=json!({
        "format":"protocad-routing-benchmark-v1",
        "inputFile":path,
        "requestedLinks":requested,
        "boardCount":board_count,
        "netCount":nets,
        "budgetSeconds":seconds,
        "elapsedSeconds":elapsed,
        "attempts":result.attempts,
        "expandedNodes":result.expanded_nodes,
        "routeProbes":result.route_probes,
        "expandedNodesPerSecond":if elapsed>0.{result.expanded_nodes as f64/elapsed}else{0.},
        "ripupAttempts":result.ripup_attempts,
        "ripupSuccesses":result.ripup_successes,
        "provisionalConflicts":result.provisional_conflicts,
        "alternatives":result.candidates.len(),
        "bestConnected":connected,
        "bestUnresolved":unresolved,
        "bestScore":best.map(|v|v.score),
        "bestStats":best.map(|v|&v.stats),
        "bestWireCount":best.map(|v|v.wires.len()),
        "bestCandidate":best,
        "alternativeSummaries":result.candidates.iter().map(|c|json!({
            "id":c.id,"stats":c.stats,"wireCount":c.wires.len(),
            "unroutedNets":c.unrouted_nets,
        })).collect::<Vec<_>>(),
        "remainingNets":best.map(|v|&v.unrouted_nets),
        "complete":unresolved==0&&requested>0,
        "baseline36of43Delta":if requested==43{Some(connected as i64-36)}else{None},
        "limited":result.limited,
        "reason":result.reason,
        "note":"Rust search metrics only. A route must also pass the editor's independent physical and electrical validator before application."
    });
    if let Some(parent)=output.parent(){
        if !parent.as_os_str().is_empty(){
            fs::create_dir_all(parent).map_err(|e|format!("Cannot create output folder: {e}"))?;
        }
    }
    fs::write(&output,serde_json::to_string_pretty(&report).unwrap()+"\n")
        .map_err(|e|format!("Cannot save {}: {e}",output.display()))?;
    println!("Completed {connected}/{requested}, unresolved {unresolved}, attempts {}, elapsed {:.1} s",
        result.attempts,elapsed);
    println!("{} route probes | Expanded {} A* nodes ({:.0}/s), rip-up {}/{}",
        result.route_probes,result.expanded_nodes,
        if elapsed>0.{result.expanded_nodes as f64/elapsed}else{0.},
        result.ripup_successes,result.ripup_attempts);
    if requested==43{println!("Change against old 36/43 baseline: {:+}",connected as i64-36);}
    println!("Report saved: {}",output.display());
    Ok(())
}
fn main(){
    if let Err(error)=run(){eprintln!("{error}");std::process::exit(1);}
}
