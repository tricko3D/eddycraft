//! Desktop transport for the standalone physical routing core.
pub use protocad_routing::{Candidate, Request, ResultSet};
use std::sync::{Arc,atomic::{AtomicU64,Ordering}};
use tauri::{AppHandle,Emitter};

#[derive(Default)]
pub struct RoutingRuntime {generation:Arc<AtomicU64>}
pub fn solve(input:Request,app:Option<AppHandle>,token:Arc<AtomicU64>,run_id:u64)->ResultSet {
    let request_id=input.request_id;
    protocad_routing::solve(input,token,run_id,|event|{
        let Some(app)=&app else{return};
        match event {
            protocad_routing::Event::Progress(progress)=>{
                let _=app.emit("routing:native-progress",serde_json::json!({"requestId":request_id,"progress":progress}));
            },
            protocad_routing::Event::Candidate(candidate)=>{
                let _=app.emit("routing:native-candidate",serde_json::json!({"requestId":request_id,"candidate":candidate}));
            },
        }
    })
}
#[tauri::command]
pub async fn run_autorouter(app:AppHandle,runtime:tauri::State<'_,RoutingRuntime>,input:Request)->Result<ResultSet,String>{
    let token=runtime.generation.clone();let run_id=token.fetch_add(1,Ordering::SeqCst)+1;
    tauri::async_runtime::spawn_blocking(move||solve(input,Some(app),token,run_id))
        .await.map_err(|e|format!("Routing worker failed: {e}"))
}
#[tauri::command]
pub fn cancel_autorouter(runtime:tauri::State<'_,RoutingRuntime>){runtime.generation.fetch_add(1,Ordering::SeqCst);}
#[tauri::command]
pub async fn diagnose_autorouter(input:Request,candidate:Candidate,document_name:String,progress:serde_json::Value)->Result<serde_json::Value,String>{
    tauri::async_runtime::spawn_blocking(move||{
        let mut report=protocad_routing::diagnose(&input,&candidate);
        report["documentName"]=serde_json::json!(document_name);
        report["progress"]=progress;
        report
    }).await.map_err(|e|e.to_string())
}

#[tauri::command]
pub fn save_routing_session(path:String,contents:String)->Result<(),String>{
    let data:serde_json::Value=serde_json::from_str(&contents).map_err(|e|e.to_string())?;
    if data["format"]!="protocad-routing-test-session-v1" {return Err("Invalid routing session format".into())}
    std::fs::write(path,contents).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn routing_build_info()->serde_json::Value {
    serde_json::json!({"engineVersion":protocad_routing::ENGINE_VERSION,
        "revision":option_env!("PROTOCAD_GIT_REVISION").unwrap_or("unknown"),
        "os":std::env::consts::OS,"arch":std::env::consts::ARCH,
        "debugBuild":cfg!(debug_assertions),
        "logicalProcessors":std::thread::available_parallelism().map(|n|n.get()).unwrap_or(1)})
}
