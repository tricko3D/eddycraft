//! Desktop transport for the standalone physical routing core.
//! The routing cache is a disposable temporary file. It never retains a full
//! solution set in the Tauri state or any user project file.
pub use protocad_routing::{Candidate, Request, ResultSet};
use serde::{Deserialize,Serialize};
use std::{fs,path::PathBuf,sync::{Arc,Mutex,atomic::{AtomicU64,Ordering}},
    time::{SystemTime,UNIX_EPOCH}};
use tauri::{AppHandle,Emitter};

#[derive(Default)]
pub struct RoutingRuntime {
    generation:Arc<AtomicU64>,
    cache_file:Mutex<Option<PathBuf>>,
}
impl RoutingRuntime {
    fn file_path(&self)->PathBuf{
        let mut path=self.cache_file.lock().unwrap();
        path.get_or_insert_with(||{
            let nonce=SystemTime::now().duration_since(UNIX_EPOCH)
                .map(|time|time.as_nanos()).unwrap_or_default();
            std::env::temp_dir().join(format!(
                "protocad-routing-{}-{nonce}.json",std::process::id()))
        }).clone()
    }
    fn discard(&self){
        if let Some(path)=self.cache_file.lock().unwrap().take(){
            let _=fs::remove_file(path);
        }
    }
}
impl Drop for RoutingRuntime {
    fn drop(&mut self){
        if let Ok(file)=self.cache_file.get_mut(){
            if let Some(path)=file.take(){let _=fs::remove_file(path);}
        }
    }
}
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct RoutingCache {
    pub key:String,
    pub candidates:Vec<Candidate>,
    pub reason:Option<String>,
    #[serde(default)]
    pub attempts:u64,
}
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
pub async fn run_autorouter(app:AppHandle,runtime:tauri::State<'_,RoutingRuntime>,
    input:Request)->Result<ResultSet,String>{
    runtime.discard();
    let token=runtime.generation.clone();
    let run_id=token.fetch_add(1,Ordering::SeqCst)+1;
    tauri::async_runtime::spawn_blocking(move||solve(input,Some(app),token,run_id))
        .await.map_err(|e|format!("Routing worker failed: {e}"))
}
#[tauri::command]
pub fn cancel_autorouter(runtime:tauri::State<'_,RoutingRuntime>){
    runtime.generation.fetch_add(1,Ordering::SeqCst);
}
#[tauri::command]
pub fn routing_cache_save(runtime:tauri::State<'_,RoutingRuntime>,
    key:String,candidates:Vec<Candidate>,reason:Option<String>,attempts:u64)->Result<(),String>{
    let file=runtime.file_path();
    let temporary=file.with_extension("writing");
    let data=RoutingCache{
        key,candidates:candidates.into_iter().take(10).collect(),reason,attempts,
    };
    let result=(||{
        let output=fs::File::create(&temporary).map_err(|e|e.to_string())?;
        serde_json::to_writer(output,&data).map_err(|e|e.to_string())?;
        // Windows does not replace an existing file with fs::rename.
        // This is a disposable session cache, so removing the old version is safe.
        if file.exists(){fs::remove_file(&file).map_err(|e|e.to_string())?;}
        fs::rename(&temporary,&file).map_err(|e|e.to_string())
    })();
    if result.is_err(){let _=fs::remove_file(temporary);}
    result
}
#[tauri::command]
pub fn routing_cache_load(runtime:tauri::State<'_,RoutingRuntime>)
    ->Result<Option<RoutingCache>,String>{
    let file=runtime.cache_file.lock().unwrap().clone();
    let Some(file)=file else{return Ok(None)};
    let input=match fs::File::open(file){
        Ok(file)=>file,
        Err(error) if error.kind()==std::io::ErrorKind::NotFound=>return Ok(None),
        Err(error)=>return Err(error.to_string()),
    };
    serde_json::from_reader(input).map(Some).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn routing_cache_clear(runtime:tauri::State<'_,RoutingRuntime>){
    runtime.discard();
}
