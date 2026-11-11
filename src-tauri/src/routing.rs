//! Physical perfboard autorouter. No UI/Three.js dependency.
//! A bounded parallel multistart search retains the best ten plans, even if
//! millions of candidates are explored over a long user-selected budget.
use serde::{Deserialize, Serialize};
use std::cmp::Ordering as Cmp;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

type P = [f64; 3];
const EPS: f64 = 1e-5;
fn d(a:P,b:P)->f64 { ((a[0]-b[0]).powi(2)+(a[1]-b[1]).powi(2)+(a[2]-b[2]).powi(2)).sqrt() }
fn axis(a:P,b:P)->Option<usize> {
    let n=(0..3).filter(|&k|(a[k]-b[k]).abs()>EPS).collect::<Vec<_>>();
    if n.len()==1 {Some(n[0])} else {None}
}
fn simplify(p:Vec<P>)->Vec<P>{
    let mut out:Vec<P>=Vec::new();
    for a in p {
        if out.last().is_some_and(|b|d(a,*b)<EPS){continue;}
        out.push(a);
        while out.len()>=3 {
            let n=out.len();let (x,y,z)=(out[n-3],out[n-2],out[n-1]);
            let (Some(i),Some(j))=(axis(x,y),axis(y,z)) else {break};
            if i!=j || (y[i]-x[i])*(z[i]-y[i])<0. {break}
            out.remove(n-2);
        }
    }
    out
}
fn segment_distance(a:P,b:P,c:P,d_:P)->f64 {
    let sub=|a:P,b:P|[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
    let dot=|a:P,b:P|a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
    let u=sub(b,a);let v=sub(d_,c);let w=sub(a,c);
    let aa=dot(u,u);let bb=dot(u,v);let cc=dot(v,v);
    if aa<EPS*EPS||cc<EPS*EPS{return f64::INFINITY}
    let dd=dot(u,w);let ee=dot(v,w);let den=aa*cc-bb*bb;
    let mut s=if den>EPS{((bb*ee-cc*dd)/den).clamp(0.,1.)}else{0.};
    let mut t=((bb*s+ee)/cc).clamp(0.,1.);
    s=((bb*t-dd)/aa).clamp(0.,1.);t=((bb*s+ee)/cc).clamp(0.,1.);
    d([a[0]+s*u[0],a[1]+s*u[1],a[2]+s*u[2]],
      [c[0]+t*v[0],c[1]+t*v[1],c[2]+t*v[2]])
}
#[derive(Debug,Clone,Copy,Serialize,Deserialize,PartialEq,Eq,Hash)]
#[serde(rename_all="lowercase")]
pub enum Face{Top,Bottom}
#[derive(Debug,Clone,Serialize,Deserialize,PartialEq,Eq,Hash)]
#[serde(rename_all="camelCase")]
pub struct Hole{pub column:usize,pub row:usize}
#[derive(Debug,Clone,Serialize,Deserialize,PartialEq,Eq,Hash)]
#[serde(rename_all="camelCase")]
pub struct Anchor{pub board_id:String,pub hole:Hole,pub face:Face}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(tag="kind",rename_all="camelCase")]
pub enum Endpoint{Open,Connected{anchor:Anchor}}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Wire{
    pub id:String,pub diameter_mm:f64,pub start:Anchor,pub end:Endpoint,pub points:Vec<P>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub construction:Option<String>,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub solder_bridge_start:Option<Anchor>,
}
impl Wire{
    fn anchors(&self)->Vec<Anchor>{
        let mut a=vec![self.start.clone()];
        if let Endpoint::Connected{anchor}= &self.end{a.push(anchor.clone())}
        if let Some(anchor)=&self.solder_bridge_start{a.push(anchor.clone())}
        a
    }
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Board{
    pub id:String,pub columns:usize,pub rows:usize,pub pitch_mm:f64,
    pub thickness_mm:f64,pub hole_radius_mm:f64,pub width_mm:f64,pub depth_mm:f64,
    pub position_mm:[f64;2],pub rotation_quarter_turns:u8,
}
impl Board {
    fn xz(&self,h:&Hole)->[f64;2]{
        let x=(h.column as f64-(self.columns as f64-1.)/2.)*self.pitch_mm;
        let z=(h.row as f64-(self.rows as f64-1.)/2.)*self.pitch_mm;
        let (x,z)=match self.rotation_quarter_turns%4 {
            1=>(z,-x),2=>(-x,-z),3=>(-z,x),_=>(x,z),
        };
        [x+self.position_mm[0],z+self.position_mm[1]]
    }
    fn bounds(&self)->[f64;4]{
        let (w,h)=if self.rotation_quarter_turns%2==0
            {(self.width_mm,self.depth_mm)}else{(self.depth_mm,self.width_mm)};
        [self.position_mm[0]-w/2.,self.position_mm[0]+w/2.,
         self.position_mm[1]-h/2.,self.position_mm[1]+h/2.]
    }
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Box3{pub min:P,pub max:P}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Net{pub id:String,pub groups:Vec<Vec<Anchor>>}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct NetPad{pub board_id:String,pub hole:Hole,pub net_id:String}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Settings{
    pub side:String,pub max_levels:usize,pub maximum_height_mm:f64,
    pub diameter_mm:f64,pub clearance_mm:f64,pub alternatives:usize,
    pub budget_seconds:u64,pub congestion_avoidance:f64,
    pub detour_tolerance:f64,
    #[serde(default="default_flat_search_effort")]
    pub flat_search_effort:f64,
    #[serde(default="default_bare_wire_power_ground")]
    pub bare_wire_power_ground:bool,
    #[serde(default)]
    pub bare_wire_other_nets:bool,
}
fn default_flat_search_effort()->f64{60.}
fn default_bare_wire_power_ground()->bool{true}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Request{
    pub request_id:u64,pub boards:Vec<Board>,pub nets:Vec<Net>,
    pub existing_wires:Vec<Wire>,pub obstacles:Vec<Box3>,pub settings:Settings,
    #[serde(default)]pub pin_pads:Vec<NetPad>,
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Stats{
    pub sides:usize,pub levels:usize,pub bends:usize,pub transitions:usize,
    pub congestion:f64,pub length:f64,pub connected:usize,pub unrouted:usize,
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Candidate{
    pub id:String,pub wires:Vec<Wire>,pub stats:Stats,pub score:f64,
    pub unrouted_nets:Vec<String>,pub signature:String,
}
#[derive(Debug,Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct ResultSet{
    pub candidates:Vec<Candidate>,pub missing_contacts:Vec<String>,
    pub limited:bool,pub reason:Option<String>,pub attempts:u64,
    pub expanded_nodes:u64,pub route_probes:u64,pub ripup_attempts:u64,pub ripup_successes:u64,
    pub provisional_conflicts:usize,
}
#[derive(Debug,Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct Progress{
    pub phase:&'static str,pub completed_attempts:u64,pub total_attempts:u64,
    pub current_link:usize,pub total_links:usize,pub net_id:Option<String>,
    pub candidates_found:usize,pub expanded_nodes:u64,pub route_probes:u64,
    pub elapsed_ms:u64,pub budget_ms:u64,
    pub ripup_attempts:u64,pub ripup_successes:u64,
    pub provisional_conflicts:usize,pub flat_stage:bool,
}
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
struct ProgressEvent{request_id:u64,progress:Progress}
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
struct CandidateEvent{request_id:u64,candidate:Candidate}
#[derive(Clone)]
struct Routed{net:usize,wire:Wire}
#[derive(Clone)]
struct Plan{wires:Vec<Routed>,remaining:usize,score:f64,stats:Stats,signature:String,unrouted_nets:Vec<String>,
    peak_level:usize,raised_distance:f64,raised_segments:usize}
#[derive(Clone)]
struct Shared{
    top:Arc<Mutex<Vec<Plan>>>,attempts:Arc<AtomicU64>,completed:Arc<AtomicU64>,
    nodes:Arc<AtomicU64>,
    route_probes:Arc<AtomicU64>,
    ripup_attempts:Arc<AtomicU64>,ripup_successes:Arc<AtomicU64>,
    priorities:Arc<Vec<f64>>,provisional_conflicts:usize,
    provisional_corridors:Arc<Vec<HashSet<CorridorCell>>>,
    history:Arc<Mutex<HashMap<CorridorCell,u16>>>,
    obstacle_grid:Arc<ObstacleGrid>,
    flat_budget_ms:u64,
    last_emit:Arc<AtomicU64>,deadline:Instant,start:Instant,
    token:Arc<AtomicU64>,run_id:u64,app:Option<AppHandle>,request_id:u64,
    budget_ms:u64,requested:usize,limit:usize,
}
impl Shared{
    fn active(&self)->bool{
        self.token.load(Ordering::Relaxed)==self.run_id&&Instant::now()<self.deadline
    }
    fn progress(&self,phase:&'static str,link:usize,net:Option<&str>){
        let ms=self.start.elapsed().as_millis() as u64;
        let last=self.last_emit.load(Ordering::Relaxed);
        if phase=="searching"&&ms.saturating_sub(last)<250{return}
        self.last_emit.store(ms,Ordering::Relaxed);
        let best=self.top.lock().map(|g|g.len()).unwrap_or_default();
        if let Some(app)=&self.app{let _=app.emit("routing:native-progress",ProgressEvent{
            request_id:self.request_id,progress:Progress{
                phase,completed_attempts:self.completed.load(Ordering::Relaxed),
                total_attempts:0,current_link:link,total_links:self.requested,
                net_id:net.map(str::to_owned),candidates_found:best,
                expanded_nodes:self.nodes.load(Ordering::Relaxed),
                route_probes:self.route_probes.load(Ordering::Relaxed),
                elapsed_ms:ms,budget_ms:self.budget_ms,
                ripup_attempts:self.ripup_attempts.load(Ordering::Relaxed),
                ripup_successes:self.ripup_successes.load(Ordering::Relaxed),
                provisional_conflicts:self.provisional_conflicts,
                flat_stage:ms<self.flat_budget_ms,
            },
        });}
    }
}
fn anchor_eq(a:&Anchor,b:&Anchor)->bool{
    a.board_id==b.board_id&&a.hole==b.hole
}
fn anchor_point(boards:&[Board],a:&Anchor)->Option<P>{
    let b=boards.iter().find(|b|b.id==a.board_id)?;
    if a.hole.column>=b.columns||a.hole.row>=b.rows{return None}
    let [x,z]=b.xz(&a.hole);
    Some([x,if a.face==Face::Top{0.06}else{-b.thickness_mm-0.06},z])
}
/** The bridge is a genuine solder-only surface segment between neighbouring pads. */
fn valid_bridge(boards:&[Board],w:&Wire)->bool{
    let Some(from)=&w.solder_bridge_start else{return true};
    let Endpoint::Connected{anchor:to}=&w.end else{return false};
    if from.board_id!=to.board_id||from.face!=to.face{return false}
    if (from.hole.column as isize-to.hole.column as isize).abs()+
       (from.hole.row as isize-to.hole.row as isize).abs()!=1{return false}
    let Some(a)=anchor_point(boards,from)else{return false};
    let Some(b)=anchor_point(boards,to)else{return false};
    if w.points.len()<2{return false}
    d(w.points[w.points.len()-2],a)<EPS && d(*w.points.last().unwrap(),b)<EPS
}
fn approach(w:&Wire,at:&Anchor)->Option<usize>{
    let reverse=if anchor_eq(&w.start,at){false}
      else if matches!(&w.end,Endpoint::Connected{anchor} if anchor_eq(anchor,at)){true}
      else{return None};
    let pts=if reverse {w.points.iter().rev().copied().collect::<Vec<_>>()}
      else{w.points.clone()};
    for pair in pts.windows(2){
        let dx=pair[1][0]-pair[0][0];let dz=pair[1][2]-pair[0][2];
        if dx.abs()>EPS&&dz.abs()>EPS{return None}
        if dx.abs()>EPS{return Some(if dx>0.{0}else{1})}
        if dz.abs()>EPS{return Some(if dz>0.{2}else{3})}
    }
    None
}
fn joint_capacity_ok(occupied:&[Wire],w:&Wire)->bool{
    for anchor in std::iter::once(&w.start).chain(
        match &w.end{Endpoint::Connected{anchor}=>Some(anchor),_=>None}){
        let others=occupied.iter().filter(|o|
            o.anchors().iter().any(|a|anchor_eq(a,anchor))).collect::<Vec<_>>();
        if others.is_empty(){continue}
        let Some(direction)=approach(w,anchor)else{return false};
        if others.len()>=4||others.iter().any(|o|approach(o,anchor)==Some(direction)){
            return false
        }
    }
    true
}
fn edge_box(a:P,b:P,min:P,max:P,pad:f64)->bool{
    (0..3).all(|i|a[i].min(b[i])<=max[i]+pad&&a[i].max(b[i])>=min[i]-pad)
}
fn segment_box(a:P,b:P,min:P,max:P,pad:f64)->bool{
    let mut lo:f64=0.;let mut hi:f64=1.;
    for i in 0..3{
        let lower=min[i]-pad;let upper=max[i]+pad;
        let delta=b[i]-a[i];
        if delta.abs()<EPS{
            if a[i]<lower||a[i]>upper{return false}
        }else{
            let l=(lower-a[i])/delta;let u=(upper-a[i])/delta;
            lo=lo.max(l.min(u));hi=hi.min(l.max(u));
            if lo>hi{return false}
        }
    }
    true
}
/// Independent physical obstacle lookup for exact segment-vs-box tests.
/// The uniform X/Z grid only narrows which original boxes need testing.
/// The final 3D slab intersection remains identical to the old validator.
trait ObstacleLookup {
    fn intersects(&self,a:P,b:P,radius:f64)->bool;
}
impl ObstacleLookup for [Box3]{
    fn intersects(&self,a:P,b:P,radius:f64)->bool{
        let min_y=a[1].min(b[1])-radius;
        let max_y=a[1].max(b[1])+radius;
        self.iter().any(|o|o.max[1]>=min_y&&o.min[1]<=max_y&&
            segment_box(a,b,o.min,o.max,radius))
    }
}
impl ObstacleLookup for Vec<Box3>{
    fn intersects(&self,a:P,b:P,radius:f64)->bool{
        self.as_slice().intersects(a,b,radius)
    }
}
impl<const N:usize> ObstacleLookup for [Box3;N]{
    fn intersects(&self,a:P,b:P,radius:f64)->bool{
        self.as_slice().intersects(a,b,radius)
    }
}
struct ObstacleGrid{
    boxes:Vec<Box3>,
    cells:HashMap<(i32,i32),Vec<usize>>,
    pitch:f64,
}
impl ObstacleGrid{
    fn new(boxes:&[Box3])->Self{
        let pitch=5.08_f64; // two standard perfboard pitches per bin
        let mut cells=HashMap::<(i32,i32),Vec<usize>>::new();
        for (i,o) in boxes.iter().enumerate(){
            let x0=(o.min[0]/pitch).floor() as i32;
            let x1=(o.max[0]/pitch).floor() as i32;
            let z0=(o.min[2]/pitch).floor() as i32;
            let z1=(o.max[2]/pitch).floor() as i32;
            for x in x0..=x1{
                for z in z0..=z1{
                    cells.entry((x,z)).or_default().push(i);
                }
            }
        }
        Self{boxes:boxes.to_vec(),cells,pitch}
    }
}
impl ObstacleLookup for ObstacleGrid{
    fn intersects(&self,a:P,b:P,radius:f64)->bool{
        let x0=((a[0].min(b[0])-radius)/self.pitch).floor() as i32;
        let x1=((a[0].max(b[0])+radius)/self.pitch).floor() as i32;
        let z0=((a[2].min(b[2])-radius)/self.pitch).floor() as i32;
        let z1=((a[2].max(b[2])+radius)/self.pitch).floor() as i32;
        let ymin=a[1].min(b[1])-radius;
        let ymax=a[1].max(b[1])+radius;
        let mut seen=HashSet::<usize>::new();
        for x in x0..=x1{
            for z in z0..=z1{
                let Some(indices)=self.cells.get(&(x,z))else{continue};
                for &idx in indices{
                    if !seen.insert(idx){continue}
                    let o=&self.boxes[idx];
                    if o.max[1]<ymin||o.min[1]>ymax{continue}
                    if segment_box(a,b,o.min,o.max,radius){return true}
                }
            }
        }
        false
    }
}
fn segment_valid(board:&[Board],obstacles:&impl ObstacleLookup,wires:&[Wire],
    start:&Anchor,end:&Anchor,face:Face,diam:f64,clearance:f64,
    a:P,b:P,terminal:bool,bridge_site:Option<&Anchor>)->bool{
    if d(a,b)<EPS||axis(a,b).is_none(){return false}
    let radius=diam/2.+clearance;
    for substrate in board{
        if bridge_site.is_some_and(|v|v.board_id==substrate.id) && axis(a,b)!=Some(1){continue}
        let bounds=substrate.bounds();
        if segment_box(a,b,[bounds[0],-substrate.thickness_mm,bounds[2]],
            [bounds[1],0.,bounds[3]],radius){
            // Only the vertical lead at a declared drilled terminal is allowed
            // to overlap the substrate expansion envelope.
            if !terminal||axis(a,b)!=Some(1)||
                !(anchor_point(board,start).is_some_and(|p|
                    (p[0]-a[0]).abs()<EPS&&(p[2]-a[2]).abs()<EPS)||
                  anchor_point(board,end).is_some_and(|p|
                    (p[0]-a[0]).abs()<EPS&&(p[2]-a[2]).abs()<EPS)||
                  bridge_site.and_then(|site|anchor_point(board,site))
                    .is_some_and(|p|
                      (p[0]-a[0]).abs()<EPS&&(p[2]-a[2]).abs()<EPS)) {
                return false;
            }
        }
    }
    // Terminal collars are exempt only from component boxes, never from
    // the board substrate or other conductors.
    let collar=diam+2.*clearance;
    let (mut aa,mut bb)=(a,b);
    let skip_obstacles=terminal&&d(a,b)<=collar;
    if !skip_obstacles{
        if terminal&&axis(a,b)==Some(1){
            let anchor=anchor_point(board,start).is_some_and(|p|d(p,a)<EPS);
            let ratio=collar/d(a,b);
            if anchor{
                aa=[a[0]+(b[0]-a[0])*ratio,a[1]+(b[1]-a[1])*ratio,
                    a[2]+(b[2]-a[2])*ratio];
            }else{
                bb=[b[0]-(b[0]-a[0])*ratio,b[1]-(b[1]-a[1])*ratio,
                    b[2]-(b[2]-a[2])*ratio];
            }
        }
        if obstacles.intersects(aa,bb,radius){return false}
    }
    for other in wires{
        let pad=(diam+other.diameter_mm)/2.+clearance;
        if other.points.len()<2{continue}
        let shared=other.anchors().iter().any(|v|
            anchor_eq(v,start)||anchor_eq(v,end)||
            bridge_site.is_some_and(|site|anchor_eq(v,site)));

        for (j,w) in other.points.windows(2).enumerate(){
            if !edge_box(a,b,
                [w[0][0].min(w[1][0]),w[0][1].min(w[1][1]),w[0][2].min(w[1][2])],
                [w[0][0].max(w[1][0]),w[0][1].max(w[1][1]),w[0][2].max(w[1][2])],
                pad){continue}
            // Cardinal bridge arms may meet at the same solder pad.
            // Capacity and directional uniqueness are verified by full_valid.
            if shared&&bridge_site.is_some()&&other.solder_bridge_start.is_some()&&
               j+2==other.points.len()&&
               [a,b].iter().any(|p|w.iter().any(|q|d(*p,*q)<EPS)){
                continue
            }
            if shared&&bridge_site.is_some()&&axis(a,b)!=Some(1)&&
               axis(w[0],w[1])==Some(1)&&terminal&&
               [a,b].iter().any(|p| (p[0]-w[0][0]).abs()<EPS&&
                 (p[2]-w[0][2]).abs()<EPS)&&
               (j==0||matches!(&other.end,Endpoint::Connected{..})&&
                  j+2==other.points.len()){
                continue
            }
            if shared&&terminal&&axis(a,b)==Some(1)&&axis(w[0],w[1])==Some(1)
               &&(j==0||matches!(&other.end,Endpoint::Connected{..})&&j+2==other.points.len()){
                continue
            }
            // A physical solder joint can accommodate different wires on
            // distinct cardinal approaches. The allowance is local to the
            // solder-pad collar and never permits arbitrary wire crossings.
            let site=other.anchors().into_iter().find(|site|
                anchor_eq(site,start)||anchor_eq(site,end)||
                bridge_site.is_some_and(|b|anchor_eq(site,b)));
            if site.as_ref().and_then(|site|anchor_point(board,site)).is_some_and(|p|{
                let near=|v:P|(v[0]-p[0]).abs()<EPS&&
                    (v[2]-p[2]).abs()<EPS&&(v[1]-p[1]).abs()<2.5;
                [a,b].iter().any(|v|near(*v))&&w.iter().any(|v|near(*v))
            }){continue}
            if segment_distance(a,b,w[0],w[1])<pad-EPS{return false}
        }
    }
    let _=face;
    true
}
fn full_valid(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],w:&Wire,
  clearance:f64)->bool{
    if w.points.len()<2||!valid_bridge(boards,w)||!joint_capacity_ok(occupied,w){return false}
    let Some(a)=anchor_point(boards,&w.start)else{return false};
    let end=match &w.end{
        Endpoint::Connected{anchor}=>anchor,
        Endpoint::Open=>return false,
    };
    let Some(b)=anchor_point(boards,end)else{return false};
    if d(w.points[0],a)>EPS||d(*w.points.last().unwrap(),b)>EPS{return false}
    if end.face!=w.start.face{return false}
    for (i,p) in w.points.windows(2).enumerate(){
        // The editor rejects an immediate reversal along the same axis.
        // Reject it here as well so Rust never offers a self-overlapping
        // conductor simply because its non-adjacent checks pass.
        if i>0{
            if let Some(direction)=axis(p[0],p[1]){
                let before=w.points[i-1];
                if (0..3).all(|k|k==direction||(before[k]-p[0][k]).abs()<EPS)
                    && (p[0][direction]-before[direction])*
                       (p[1][direction]-p[0][direction]) < -EPS{
                    return false
                }
            }
        }
        // An explicit solder bridge can descend at a drilled intermediate
        // pad before making its last adjacent-pad surface connection.
        // Never treat any undeclared mid-wire descent as a terminal.
        let handoff=w.solder_bridge_start.as_ref().and_then(|site|{
            let point=anchor_point(boards,site)?;
            if i+3==w.points.len()&&axis(p[0],p[1])==Some(1)&&
                d(p[1],point)<EPS{Some(site)}else{None}
        });
        let bridge=if i+2==w.points.len(){
            w.solder_bridge_start.as_ref()
        }else{handoff};
        if !segment_valid(boards,obstacles,occupied,&w.start,end,
          w.start.face,w.diameter_mm,clearance,p[0],p[1],
          i==0||i+2==w.points.len()||handoff.is_some(),bridge){return false}
        for j in 0..i.saturating_sub(1){
            let q=&w.points[j..j+2];
            // The incoming raised corridor and outgoing surface solder arm
            // share only their declared pad collar. Backtracking is forbidden.
            let legal_handoff=w.solder_bridge_start.as_ref()
                .and_then(|site|anchor_point(boards,site))
                .is_some_and(|pad|
                    i+2==w.points.len()&&j+4==w.points.len()&&
                    (q[1][0]-pad[0]).abs()<EPS&&
                    (q[1][2]-pad[2]).abs()<EPS&&
                    d(p[0],pad)<EPS&&
                    (q[1][0]-q[0][0])*(p[1][0]-p[0][0])+
                    (q[1][2]-q[0][2])*(p[1][2]-p[0][2])>=-EPS);
            if !legal_handoff&&segment_distance(p[0],p[1],q[0],q[1])<
              w.diameter_mm+clearance-EPS{return false}
        }
    }
    true
}
fn max_y(boards:&[Board],face:Face,level:usize,settings:&Settings)->f64{
    // Level zero hugs the substrate without intersecting its expanded
    // clearance envelope. Higher levels are genuine obstacle clearances,
    // not a permanent choice for the whole length of the conductor.
    let baseline=settings.diameter_mm/2.+settings.clearance_mm;
    let step=(settings.diameter_mm+2.*settings.clearance_mm).max(0.78);
    let height=baseline+step*level as f64;
    if face==Face::Top{0.06+height}
    else{-boards.iter().map(|b|b.thickness_mm).fold(0.,f64::max)-0.06-height}
}
fn wire(boards:&[Board],from:&Anchor,to:&Anchor,face:Face,
    mut points:Vec<P>,id:&str,diam:f64)->Option<Wire>{
    let mut a=from.clone();a.face=face;
    let mut b=to.clone();b.face=face;
    let start=anchor_point(boards,&a)?;let end=anchor_point(boards,&b)?;
    points.insert(0,start);points.push(end);
    Some(Wire{id:id.to_owned(),diameter_mm:diam,start:a,
        end:Endpoint::Connected{anchor:b},points:simplify(points),
         construction:None,solder_bridge_start:None})
}
fn available_levels(settings:&Settings)->usize{
    let step=(settings.diameter_mm+2.*settings.clearance_mm).max(0.78);
    ((settings.maximum_height_mm/step).floor() as usize)
        .min(settings.max_levels).min(12)
}
fn direct_at_level(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str,
    level:usize)->Option<Wire>{
    if level>=available_levels(settings){return None}
    for face in faces(settings,seed){
        let sa=anchor_point(boards,&Anchor{face,..from.clone()})?;
        let sb=anchor_point(boards,&Anchor{face,..to.clone()})?;
        let y=max_y(boards,face,level,settings);
        let s=[sa[0],y,sa[2]];let t=[sb[0],y,sb[2]];
        let corners=if seed%2==0{
            vec![[sb[0],y,sa[2]],[sa[0],y,sb[2]]]
        }else{vec![[sa[0],y,sb[2]],[sb[0],y,sa[2]]]};
        for corner in corners{
            let Some(candidate)=wire(boards,from,to,face,
                vec![s,corner,t],id,settings.diameter_mm)else{continue};
            if full_valid(boards,obstacles,occupied,&candidate,settings.clearance_mm){
                return Some(candidate)
            }
        }
    }
    None
}
#[cfg(test)]
fn straightforward(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],
  settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str)->Option<Wire>{
    // Try LOWER elevations first. Higher levels must not win only because
    // the random seed happened to reverse the iteration order.
    for level in 0..available_levels(settings){
        if let Some(w)=direct_at_level(boards,obstacles,occupied,
            settings,from,to,seed,id,level){return Some(w)}
    }
    None
}
fn wire_length(w:&Wire)->f64{
    w.points.windows(2).map(|p|d(p[0],p[1])).sum()
}
fn dogleg_at_level(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str,
    level:usize,max_detour_steps:usize)->Option<Wire>{
    if level>=available_levels(settings){return None}
    let mut best:Option<(f64,Wire)>=None;
    for face in faces(settings,seed){
        let sa=anchor_point(boards,&Anchor{face,..from.clone()})?;
        let sb=anchor_point(boards,&Anchor{face,..to.clone()})?;
        let y=max_y(boards,face,level,settings);
        let s=[sa[0],y,sa[2]];let t=[sb[0],y,sb[2]];
        let pitch=boards.iter().map(|b|b.pitch_mm)
            .fold(f64::INFINITY,f64::min).max(0.5);
        // Flat detours are not rejected by an arbitrary local length ratio.
        let mut routes:Vec<Vec<P>>=Vec::new();
        for step in 1..=max_detour_steps{
            let offset=step as f64*pitch;
            for dir in [-1.,1.]{
                for center in [sa[0],sb[0]]{
                    let x=center+dir*offset;
                    routes.push(vec![s,[x,y,sa[2]],[x,y,sb[2]],t]);
                }
                for center in [sa[2],sb[2]]{
                    let z=center+dir*offset;
                    routes.push(vec![s,[sa[0],y,z],[sb[0],y,z],t]);
                }
            }
        }
        for points in routes{
            let Some(w)=wire(boards,from,to,face,points,id,settings.diameter_mm)
                else{continue};
            let length=wire_length(&w);
            if !full_valid(boards,obstacles,occupied,&w,settings.clearance_mm){
                continue
            }
            let turns=w.points.len().saturating_sub(2) as f64;
            let score=length+turns*(0.6+(100.-settings.detour_tolerance).clamp(0.,100.)/100.*2.4);
            if best.as_ref().is_none_or(|(cost,_)|score<*cost){
                best=Some((score,w));
            }
        }
    }
    best.map(|(_,w)|w)
}
fn faces(settings:&Settings,seed:u64)->Vec<Face>{
    match settings.side.as_str(){
        "top"=>vec![Face::Top],"bottom"=>vec![Face::Bottom],
        _=>if seed%2==0{vec![Face::Bottom,Face::Top]}else{vec![Face::Top,Face::Bottom]},
    }
}
#[derive(Clone,Copy,Eq,PartialEq,Hash)]
struct State{ix:usize,iz:usize,level:usize,dir:usize}
#[derive(Clone,Copy)]
struct Heap{cost:f64,g:f64,s:State}
impl Eq for Heap{}
impl PartialEq for Heap{fn eq(&self,o:&Self)->bool{self.cost==o.cost}}
impl Ord for Heap {
    fn cmp(&self,o:&Self)->Cmp{o.cost.total_cmp(&self.cost)}
}
impl PartialOrd for Heap{fn partial_cmp(&self,o:&Self)->Option<Cmp>{Some(self.cmp(o))}}
fn grid(boards:&[Board],a:P,b:P)->(Vec<f64>,Vec<f64>){
    let mut xs=vec![a[0],b[0]];let mut zs=vec![a[2],b[2]];
    let margin=boards.iter().map(|b|b.pitch_mm).fold(2.54,f64::min)*4.;
    xs.extend([a[0].min(b[0])-margin,a[0].max(b[0])+margin]);
    zs.extend([a[2].min(b[2])-margin,a[2].max(b[2])+margin]);
    for board in boards{
        for i in 0..board.columns{
            for j in 0..board.rows{
                let [x,z]=board.xz(&Hole{column:i,row:j});
                xs.push(x);zs.push(z);
            }
        }
    }
    xs.sort_by(f64::total_cmp);xs.dedup_by(|x,y|(*x-*y).abs()<EPS);
    zs.sort_by(f64::total_cmp);zs.dedup_by(|x,y|(*x-*y).abs()<EPS);
    (xs,zs)
}
fn maze(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str,
    shared:&Shared,level_limit:usize)->Option<Wire>{
    let levels=available_levels(settings).min(level_limit);
    if levels==0{return None}
    for face in faces(settings,seed){
        if !shared.active(){return None}
        let source=anchor_point(boards,&Anchor{face,..from.clone()})?;
        let target=anchor_point(boards,&Anchor{face,..to.clone()})?;
        let (xs,zs)=grid(boards,source,target);
        let sx=xs.iter().position(|x|(*x-source[0]).abs()<EPS)?;
        let sz=zs.iter().position(|z|(*z-source[2]).abs()<EPS)?;
        let tx=xs.iter().position(|x|(*x-target[0]).abs()<EPS)?;
        let tz=zs.iter().position(|z|(*z-target[2]).abs()<EPS)?;
        // Begin beside the board. Randomly starting high is never evidence
        // that a higher layer is actually needed.
        let start=State{ix:sx,iz:sz,level:0,dir:2};
        let coord=|s:State|[xs[s.ix],max_y(boards,face,s.level,settings),zs[s.iz]];
        let mut heap=BinaryHeap::new();let mut distance=HashMap::new();
        let mut previous:HashMap<State,State>=HashMap::new();
        let h=|s:State|(xs[s.ix]-target[0]).abs()+(zs[s.iz]-target[2]).abs();
        heap.push(Heap{cost:h(start),g:0.,s:start});distance.insert(start,0.);
        let bend=0.6+(100.-settings.detour_tolerance).clamp(0.,100.)/100.*2.4;
        // Climbing costs more than a few extra horizontal bends.
        // A* still uses higher levels when ground-level paths are blocked.
        let elevation=8.+settings.flat_search_effort.clamp(10.,90.)/100.*10.;
        let length_weight=1.+(100.-settings.detour_tolerance).clamp(0.,100.)/200.;
        let cap=if levels==1 {
            45_000
        }else{110_000};
        for iteration in 0..cap{
            if iteration%256==0{
                if !shared.active(){break}
                if iteration%2048==0{shared.progress("searching",0,None);}
            }
            let Some(Heap{g,s,..})=heap.pop()else{break};
            shared.nodes.fetch_add(1,Ordering::Relaxed);
            if g>distance.get(&s).copied().unwrap_or(f64::INFINITY)+EPS{continue}
            if s.ix==tx&&s.iz==tz{
                let mut poly=vec![coord(s)];let mut cur=s;
                while let Some(p)=previous.get(&cur){
                    cur=*p;poly.push(coord(cur));
                }
                poly.reverse();
                if let Some(w)=wire(boards,from,to,face,poly,id,settings.diameter_mm){
                    if full_valid(boards,obstacles,occupied,&w,settings.clearance_mm){
                        return Some(w)
                    }
                }
                continue
            }
            let moves=[(1_i32,0_i32,0_i32,0usize),(-1,0,0,0),
                (0,1,0,1),(0,-1,0,1),(0,0,1,2),(0,0,-1,2)];
            for &(dx,dz,dl,dir) in &moves{
                let nx=s.ix as i32+dx;let nz=s.iz as i32+dz;
                let nl=s.level as i32+dl;
                if nx<0||nz<0||nl<0||nx as usize>=xs.len()||
                    nz as usize>=zs.len()||nl as usize>=levels{continue}
                let next=State{ix:nx as usize,iz:nz as usize,
                    level:nl as usize,dir};
                let a=coord(s);let b=coord(next);
                if !segment_valid(boards,obstacles,occupied,from,to,face,
                  settings.diameter_mm,settings.clearance_mm,a,b,false,None){continue}
                let delta=d(a,b);
                let extra=if s.dir!=dir{bend}else{0.}+
                    if dir==2{elevation}else{0.};
                let new_g=g+delta*length_weight+extra;
                if new_g+EPS>=distance.get(&next).copied().unwrap_or(f64::INFINITY){continue}
                distance.insert(next,new_g);
                previous.insert(next,s);
                heap.push(Heap{cost:new_g+h(next)*length_weight,g:new_g,s:next});
            }
        }
    }
    None
}
fn preferred_flat_route(boards:&[Board],obstacles:&impl ObstacleLookup,
    occupied:&[Wire],settings:&Settings,from:&Anchor,to:&Anchor,
    seed:u64,id:&str,max_detour_steps:usize)->Option<Wire>{
    direct_at_level(boards,obstacles,occupied,settings,from,to,seed,id,0)
        .or_else(||dogleg_at_level(boards,obstacles,occupied,
            settings,from,to,seed,id,0,max_detour_steps))
}
/// Cheap global-sweep probe: test uncomplicated paths without entering A*.
/// Running it across every net first avoids exhausting the search budget on
/// 24 unrouteable near-neighbor pairs while missing a trivial later pair.
fn quick_route(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str)->Option<Wire>{
    // Quick sweep tries nearby 1-2-pitch detours; the deep search retains
    // the full five-pitch contour and A* fallback.
    preferred_flat_route(boards,obstacles,occupied,settings,from,to,seed,id,2)
        .or_else(||(1..available_levels(settings)).find_map(|level|
            direct_at_level(boards,obstacles,occupied,settings,
                from,to,seed,id,level)))
}
fn route_one(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str,
    shared:&Shared)->Option<Wire>{
    // Do not climb over an obstacle before trying to bend around it:
    // level-0 direct, level-0 Z/dogleg, planar A*, then elevated routing.
    preferred_flat_route(boards,obstacles,occupied,settings,from,to,seed,id,5)
        .or_else(||maze(boards,obstacles,occupied,
            settings,from,to,seed,id,shared,1))
        .or_else(||(1..available_levels(settings)).find_map(|level|
            direct_at_level(boards,obstacles,occupied,
                settings,from,to,seed,id,level)))
        .or_else(||maze(boards,obstacles,occupied,settings,
            from,to,seed,id,shared,available_levels(settings)))
}
/// Power/ground classification uses the KiCad net label available to the
/// router. Unnamed power connections can be opted in via "Other nets".
fn is_power_ground_net(net_id:&str)->bool{
    let name=net_id.rsplit('/').next().unwrap_or(net_id).trim().to_ascii_uppercase();
    let name=name.as_str();
    if ["GND","AGND","DGND","PGND","SGND","VSS","VEE",
        "VCC","VDD","VIN","VOUT","VBAT","VSYS","VREF","VUSB","VCORE",
        "VMOT","VMOTOR","PWR","POWER","SUPPLY"].iter()
        .any(|prefix|name.starts_with(prefix)){
        return true
    }
    if name=="V+"||name=="V-"||name.starts_with("V_"){return true}
    let voltage=name.trim_start_matches(|c|c=='+'||c=='-');
    let first=voltage.chars().next();
    if first.is_some_and(|c|c.is_ascii_digit()){
        return voltage.find('V').is_some_and(|at|at>0&&
            voltage[..at].chars().all(|c|c.is_ascii_digit()||c=='.'))
    }
    name.strip_prefix('V').is_some_and(|suffix|
        suffix.chars().next().is_some_and(|c|c.is_ascii_digit()))
}
fn bare_wire_allowed(settings:&Settings,net_id:&str)->bool{
    if is_power_ground_net(net_id){settings.bare_wire_power_ground}
    else{settings.bare_wire_other_nets}
}
fn bare_route(boards:&[Board],obstacles:&impl ObstacleLookup,occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str)->Option<Wire>{
    if from.board_id!=to.board_id{return None}
    for face in faces(settings,seed){
        let a=anchor_point(boards,&Anchor{face,..from.clone()})?;
        let b=anchor_point(boards,&Anchor{face,..to.clone()})?;
        if !((a[0]-b[0]).abs()<EPS||(a[2]-b[2]).abs()<EPS){continue}
        let y=max_y(boards,face,0,settings);
        let Some(mut w)=wire(boards,from,to,face,
          vec![[a[0],y,a[2]],[b[0],y,b[2]]],id,settings.diameter_mm)
          else{continue};
        w.construction=Some("bareWire".to_owned());
        if full_valid(boards,obstacles,occupied,&w,settings.clearance_mm){
            return Some(w)
        }
    }
    None
}
/** Cardinal bridges can connect the centre pad to all four neighbours. */
fn bridge_route(input:&Request,occupied:&[Wire],from:&Anchor,to:&Anchor,
    seed:u64,id:&str,quick:bool,shared:&Shared,net_id:&str)->Option<Wire>{
    let board=input.boards.iter().find(|b|b.id==to.board_id)?;
    let mut best:Option<(f64,Wire)>=None;
    // The fast pass samples a rotating pair of bridge entrances.
    // The deep pass still evaluates all four cardinal directions.
    let directions=[(-1isize,0isize),(1,0),(0,-1),(0,1)];
    let start=(seed as usize)%directions.len();
    for offset in 0..(if quick{2}else{4}){
        let (dc,dr)=directions[(start+offset)%directions.len()];
        for face in faces(&input.settings,seed){
            let target=Anchor{face,..to.clone()};
            let c=target.hole.column as isize+dc;
            let r=target.hole.row as isize+dr;
            if c<0||r<0||c as usize>=board.columns||r as usize>=board.rows{continue}
            let neighbour=Anchor{board_id:target.board_id.clone(),
                hole:Hole{column:c as usize,row:r as usize},face};
            if input.pin_pads.iter().any(|pad|pad.board_id==neighbour.board_id&&
                pad.hole==neighbour.hole&&pad.net_id!=net_id){continue}
            let Some(target_point)=anchor_point(&input.boards,&target)else{continue};
            let candidate=if anchor_eq(from,&neighbour){
                wire(&input.boards,from,&target,face,
                    vec![],id,input.settings.diameter_mm)
            }else{
                let mut settings=input.settings.clone();
                settings.side=(if face==Face::Top{"top"}else{"bottom"}).to_owned();
                if quick {
                    quick_route(&input.boards,&*shared.obstacle_grid,occupied,
                        &settings,from,&neighbour,seed,id)
                }else{
                    route_one(&input.boards,&*shared.obstacle_grid,occupied,
                        &settings,from,&neighbour,seed,id,shared)
                }
            };
            let Some(mut result)=candidate else{continue};
            if !anchor_eq(from,&neighbour){result.points.push(target_point)}
            result.end=Endpoint::Connected{anchor:target};
            result.solder_bridge_start=Some(neighbour);
            if !full_valid(&input.boards,&*shared.obstacle_grid,occupied,
              &result,input.settings.clearance_mm){continue}
            let cost=wire_length(&result);
            if best.as_ref().is_none_or(|(score,_)|cost<*score){
                best=Some((cost,result));
            }
        }
    }
    best.map(|(_,w)|w)
}

fn signature(wires:&[Routed])->String{
    let mut parts=wires.iter().map(|r|{
        let w=&r.wire;format!("{}:{}:{}:{}:{:?}:{:?}:{:?}",r.net,w.start.board_id,
           w.start.hole.column,w.start.hole.row,w.points,w.construction,w.solder_bridge_start)
    }).collect::<Vec<_>>();
    parts.sort();parts.join("|")
}
fn assess(input:&Request,wires:&[Routed])->Plan{
    let mut sides=HashSet::new();let mut levels:HashMap<Face,HashSet<i64>>=HashMap::new();
    let mut transitions=HashMap::<String,HashSet<Face>>::new();
    let mut length=0.;let mut bends=0;
    let mut peak_level=0usize;
    let mut raised_distance=0.;
    let mut raised_segments=0usize;
    for route in wires{
        let w=&route.wire;sides.insert(w.start.face);
        length+=w.points.windows(2).map(|p|d(p[0],p[1])).sum::<f64>();
        bends+=w.points.len().saturating_sub(2);
        // Using a higher elevation is still an assembly cost when a wire
        // uses only that one level. Distinct-level counts alone miss it.
        let first_level=max_y(&input.boards,w.start.face,0,&input.settings);
        let step=(input.settings.diameter_mm+2.*input.settings.clearance_mm)
            .max(0.78);
        // A solder bridge is closer to the board than level zero; it is
        // not an additional elevation. Count only distance AWAY from the face.
        let outward=if w.start.face==Face::Top{1.}else{-1.};
        let extra_height=|p:P|((p[1]-first_level)*outward).max(0.);
        let max_extra=w.points.iter().skip(1)
            .take(w.points.len().saturating_sub(2))
            .map(|p|(extra_height(*p)/step).round() as usize)
            .max().unwrap_or(0);
        peak_level=peak_level.max(max_extra);
        for (i,segment) in w.points.windows(2).enumerate(){
            // Ignore legal vertical endpoint leads, even when the first route
            // plane is below the solder surface.
            if i==0||i+2==w.points.len(){continue}
            let above=|p:P|extra_height(p)>step*0.5;
            if above(segment[0])||above(segment[1]){
                raised_distance+=d(segment[0],segment[1]);
                raised_segments+=1;
            }
        }
        for p in w.points.iter().skip(1).take(w.points.len().saturating_sub(2)){
            levels.entry(w.start.face).or_default().insert((p[1]*100.).round() as i64);
        }
        for a in w.anchors(){
            transitions.entry(format!("{}:{}:{}",a.board_id,a.hole.column,a.hole.row))
               .or_default().insert(w.start.face);
        }
    }
    let mut completed=0;let mut unrouted=Vec::new();
    for (n,net) in input.nets.iter().enumerate(){
        let mut parent=(0..net.groups.len()).collect::<Vec<_>>();
        let root=|mut i:usize,p:&Vec<usize>|{
            while p[i]!=i{i=p[i]};i
        };
        for route in wires.iter().filter(|r|r.net==n){
            let candidates=net.groups.iter().enumerate().filter_map(|(idx,g)|{
                let hit=g.iter().any(|a|route.wire.anchors().iter().any(|b|anchor_eq(a,b)));
                hit.then_some(idx)
            }).collect::<Vec<_>>();
            if candidates.len()>1{
                let leader=root(candidates[0],&parent);
                for &x in &candidates[1..]{
                    let r=root(x,&parent);parent[r]=leader;
                }
            }
        }
        let nsets=(0..parent.len()).map(|i|root(i,&parent))
            .collect::<HashSet<_>>().len();
        let needed=net.groups.len().saturating_sub(1);
        let remaining=nsets.saturating_sub(1);
        completed+=needed.saturating_sub(remaining);
        if remaining>0{unrouted.extend(std::iter::repeat(net.id.clone()).take(remaining))}
    }
    let remaining=unrouted.len();
    let stats=Stats{
        sides:sides.len(),levels:levels.values().map(HashSet::len).max().unwrap_or(0),bends,
        transitions:transitions.values().filter(|s|s.len()>1).count(),
        congestion:0.,length,connected:completed,unrouted:remaining,
    };
    let score=stats.sides.saturating_sub(1) as f64*25.+
        bends as f64*(4.-input.settings.detour_tolerance.clamp(0.,100.)/50.)+
        stats.transitions as f64*30.+length*0.08;
    Plan{wires:wires.to_vec(),remaining,score,stats,signature:signature(wires),
        unrouted_nets:unrouted,peak_level,raised_distance,raised_segments}
}
fn plan_order(a:&Plan,b:&Plan)->Cmp{
    a.remaining.cmp(&b.remaining)
        .then_with(||a.peak_level.cmp(&b.peak_level))
        .then_with(||a.raised_distance.total_cmp(&b.raised_distance))
        .then_with(||a.raised_segments.cmp(&b.raised_segments))
        .then_with(||a.score.total_cmp(&b.score))
}
fn candidate(p:&Plan,seed:u64)->Candidate{
    Candidate{id:format!("rust-{}-{}",seed,p.signature.len()),
        wires:p.wires.iter().map(|r|r.wire.clone()).collect(),
        stats:p.stats.clone(),score:p.score,unrouted_nets:p.unrouted_nets.clone(),
        signature:p.signature.clone()}
}
fn pairs(net:&Net,parents:&[usize])->Vec<(usize,usize,Anchor,Anchor,f64)>{
    let root=|mut i:usize|{while parents[i]!=i{i=parents[i]};i};
    let mut result=Vec::new();
    for i in 0..net.groups.len(){
        for j in i+1..net.groups.len(){
            if root(i)==root(j){continue}
            for a in &net.groups[i]{
                for b in &net.groups[j]{
                    if anchor_eq(a,b){continue}
                    // Distances only used for ordering: precise geometry is
                    // tested by the pathfinder with the actual board layout.
                    result.push((i,j,a.clone(),b.clone(),0.));
                }
            }
        }
    }
    result
}


#[derive(Debug,Clone,Copy,Hash,PartialEq,Eq)]
struct CorridorCell{face:Face,level:i16,x:i32,z:i32}

/** Samples corridor space at half a pad pitch. These are *soft* negotiation
 * buckets, never a replacement for exact physical/collision validation.
 */
fn wire_corridors(boards:&[Board],settings:&Settings,w:&Wire)->HashSet<CorridorCell>{
    let pitch=boards.iter().map(|b|b.pitch_mm)
        .fold(2.54,f64::min).max(0.2)/2.;
    let level_zero=max_y(boards,w.start.face,0,settings);
    let rise=(settings.diameter_mm+2.*settings.clearance_mm).max(0.78);
    let mut result=HashSet::new();
    for pair in w.points.windows(2){
        if axis(pair[0],pair[1])==Some(1){continue}
        let steps=(d(pair[0],pair[1])/pitch).ceil() as usize;
        let steps=steps.clamp(1,256);
        for t in 0..=steps{
            let u=t as f64/steps as f64;
            let p=[
                pair[0][0]+u*(pair[1][0]-pair[0][0]),
                pair[0][1]+u*(pair[1][1]-pair[0][1]),
                pair[0][2]+u*(pair[1][2]-pair[0][2]),
            ];
            result.insert(CorridorCell{
                face:w.start.face,
                level:((p[1]-level_zero).abs()/rise).round() as i16,
                x:(p[0]/pitch).round() as i32,
                z:(p[2]/pitch).round() as i32,
            });
        }
    }
    result
}
fn corridor_cost(input:&Request,shared:&Shared,history:&HashMap<CorridorCell,u16>,
    pending:&HashSet<usize>,net:usize,w:&Wire)->f64{
    let cells=wire_corridors(&input.boards,&input.settings,w);
    let history_penalty=cells.iter().map(|c|history.get(c).copied().unwrap_or(0) as f64)
        .sum::<f64>();
    let mut future_conflicts=0usize;
    for (n,route) in shared.provisional_corridors.iter().enumerate(){
        if n==net||!pending.contains(&n){continue}
        future_conflicts+=cells.intersection(route).count();
    }
    let congestion=input.settings.congestion_avoidance.clamp(0.,100.)/100.;
    let detour=input.settings.detour_tolerance.clamp(0.,100.)/100.;
    wire_length(w)*(2.-detour)*0.2+
        (history_penalty*3.+future_conflicts as f64*8.)*congestion+
        w.points.len().saturating_sub(2) as f64*(2.-detour)
}
/** The accepted physical candidate remains hard-valid. Only provisional
 * routes and corridor history may conflict, and only inside search.
 */
fn accumulate_negotiated_history(input:&Request,shared:&Shared,plan:&Plan){
    let unresolved=plan.unrouted_nets.iter().filter_map(|name|
        input.nets.iter().position(|n|n.id==*name))
        .collect::<HashSet<_>>();
    if unresolved.is_empty(){return}
    let Ok(mut history)=shared.history.lock()else{return};
    for generated in &plan.wires{
        let cells=wire_corridors(&input.boards,&input.settings,&generated.wire);
        for &net in &unresolved{
            if generated.net==net{continue}
            for cell in cells.intersection(&shared.provisional_corridors[net]){
                let visits=history.entry(*cell).or_insert(0u16);
                *visits=visits.saturating_add(1).min(32);
            }
        }
    }
}

/** Plan low-level corridor demand for *every* net before placing a conductor.
 * This pass treats other generated nets as soft occupancy, while fixed wires
 * and component/board geometry remain hard constraints. The conflict count
 * helps give scarce corridors to the least flexible net first.
 */
fn global_corridor_priorities(input:&Request,seed:u64,obstacles:&impl ObstacleLookup)->(Vec<f64>,usize,Vec<HashSet<CorridorCell>>){
    let mut representatives:Vec<Option<Wire>>=Vec::new();
    let mut possibilities=Vec::new();
    for (n,net) in input.nets.iter().enumerate(){
        let parents=(0..net.groups.len()).collect::<Vec<_>>();
        let mut edges=pairs(net,&parents);
        edges.sort_by(|a,b|{
            let distance=|v:&(usize,usize,Anchor,Anchor,f64)|{
                match (anchor_point(&input.boards,&v.2),anchor_point(&input.boards,&v.3)){
                    (Some(x),Some(y))=>(x[0]-y[0]).abs()+(x[2]-y[2]).abs(),
                    _=>f64::INFINITY,
                }
            };
            distance(a).total_cmp(&distance(b))
        });
        let mut count=0usize;
        let mut example=None;
        // Cap fixed-geometry probes. The global planning pass must never
        // consume most of a 90-second interactive search.
        for (index,(_,_,a,b,_)) in edges.iter().take(3).enumerate(){
            for direction in 0..2 {
                let id=format!("preflight-{n}-{index}-{direction}");
                if let Some(w)=direct_at_level(&input.boards,obstacles,
                    &input.existing_wires,&input.settings,a,b,
                    seed+direction,&id,0){
                    count+=1;
                    if example.is_none(){example=Some(w)}
                }
            }
        }
        representatives.push(example);
        possibilities.push(count);
    }
    let mut conflicts=vec![0usize;input.nets.len()];
    let mut provisional_conflicts=0usize;
    for a in 0..representatives.len(){
        let Some(first)=&representatives[a] else{continue};
        for b in a+1..representatives.len(){
            let Some(second)=&representatives[b] else{continue};
            // Overlaps are allowed in this *provisional* pass only.
            if !full_valid(&input.boards,obstacles,
                std::slice::from_ref(first),second,input.settings.clearance_mm)
                || first.anchors().iter().any(|x|
                    second.anchors().iter().any(|y|anchor_eq(x,y))){
                conflicts[a]+=1;conflicts[b]+=1;
                provisional_conflicts+=1;
            }
        }
    }
    let priorities=possibilities.iter().enumerate().map(|(n,&count)|{
        // Zero simple candidates means this net needs an expensive contour,
        // not permission to starve every cheap, already feasible connection.
        let scarcity=if count==0{12.}else{count as f64};
        let jitter=((seed.wrapping_mul(6364136223846793005)
            .wrapping_add((n as u64).wrapping_mul(1442695040888963407)))%97) as f64/970.;
        scarcity*20.-conflicts[n] as f64*3.*
            input.settings.congestion_avoidance.clamp(0.,100.)/50.+jitter
    }).collect();
    let provisional_corridors=representatives.iter()
        .map(|w|w.as_ref().map(|wire|
            wire_corridors(&input.boards,&input.settings,wire))
            .unwrap_or_default()).collect();
    (priorities,provisional_conflicts,provisional_corridors)
}

/** Replace an actual obstructing *generated* route. User-authored wires are
 * never removed. A trial first reserves the previously blocked connection,
 * then re-solves the displaced connection and accepts only a better, fully
 * legalized candidate. One obstruction trial is intentionally bounded.
 */
fn repair_generated_blockers(input:&Request,shared:&Shared,seed:u64,base:Plan)->Plan{
    let mut best=base;
    // Run no more than six local repair attempts per search history.
    let mut attempted=0usize;
    for (n,net) in input.nets.iter().enumerate(){
        if !shared.active()||attempted>=6||best.remaining==0{break}
        let mut parents=(0..net.groups.len()).collect::<Vec<_>>();
        let root=|p:&[usize],mut i:usize|{
            while p[i]!=i{i=p[i]};i
        };
        for route in best.wires.iter().filter(|r|r.net==n){
            let hits=net.groups.iter().enumerate().filter_map(|(i,g)|
                g.iter().any(|a|route.wire.anchors().iter()
                    .any(|b|anchor_eq(a,b))).then_some(i)).collect::<Vec<_>>();
            if let Some(&first)=hits.first(){
                let a=root(&parents,first);
                for &other in hits.iter().skip(1){
                    let b=root(&parents,other);parents[b]=a;
                }
            }
        }
        let mut missing=pairs(net,&parents);
        missing.sort_by(|a,b|{
            let distance=|v:&(usize,usize,Anchor,Anchor,f64)|{
                match (anchor_point(&input.boards,&v.2),anchor_point(&input.boards,&v.3)){
                    (Some(x),Some(y))=>d(x,y),_=>f64::INFINITY,
                }
            };
            distance(a).total_cmp(&distance(b))
        });
        for (_,_,from,to,_) in missing.iter().take(4){
            if !shared.active()||attempted>=6{break}
            // Only investigate a real blocked, fixed-geometry-feasible path.
            let id=format!("repair-{seed}-{n}-{attempted}");
            if direct_at_level(&input.boards,&*shared.obstacle_grid,
                &input.existing_wires,&input.settings,from,to,seed,&id,0).is_none(){
                continue
            }
            let mut blockers=(0..best.wires.len()).collect::<Vec<_>>();
            // Try the generated routes closest to either endpoint first.
            blockers.sort_by(|&a,&b|{
                let near=|i:usize|{
                    let w=&best.wires[i].wire;
                    let p=anchor_point(&input.boards,from).unwrap_or([0.;3]);
                    let q=anchor_point(&input.boards,to).unwrap_or([0.;3]);
                    w.points.iter().map(|&v|d(v,p).min(d(v,q)))
                        .fold(f64::INFINITY,f64::min)
                };
                near(a).total_cmp(&near(b))
            });
            for blocker in blockers.into_iter().take(12){
                if !shared.active()||attempted>=6{break}
                let mut keep=best.wires.clone();
                keep.remove(blocker);
                let mut occupied=input.existing_wires.clone();
                occupied.extend(keep.iter().map(|r|r.wire.clone()));
                let Some(replacement)=direct_at_level(&input.boards,&*shared.obstacle_grid,
                    &occupied,&input.settings,from,to,
                    seed+attempted as u64,&id,0) else {continue};
                // From here the reserved route is guaranteed to have been
                // checked against *all* retained geometry, not just the blocker.
                keep.push(Routed{net:n,wire:replacement});
                attempted+=1;
                shared.ripup_attempts.fetch_add(1,Ordering::Relaxed);
                let trial=connect(input,seed+attempted as u64+31,shared,&keep);
                if plan_order(&trial,&best)==Cmp::Less{
                    best=trial;
                    shared.ripup_successes.fetch_add(1,Ordering::Relaxed);
                    break
                }
            }
        }
    }
    best
}

fn connect(input:&Request,seed:u64,shared:&Shared,initial:&[Routed])->Plan{
    let corridor_priority=&shared.priorities;
    let history=shared.history.lock().map(|h|h.clone()).unwrap_or_default();
    let mut added=initial.to_vec();
    let mut occupied=input.existing_wires.clone();
    occupied.extend(added.iter().map(|r|r.wire.clone()));
    let mut parent=input.nets.iter().map(|n|(0..n.groups.len()).collect::<Vec<_>>())
        .collect::<Vec<_>>();
    let root=|p:&Vec<usize>,mut i:usize|{
        while p[i]!=i{i=p[i]};i
    };
    // Reconstruct the electrical unions from any retained generated routes.
    for route in initial{
        let net=&input.nets[route.net];let p=&mut parent[route.net];
        let anchored=route.wire.anchors();
        let roots=net.groups.iter().enumerate().filter_map(|(i,g)|
            g.iter().any(|a|anchored.iter().any(|b|anchor_eq(a,b)))
                .then_some(root(p,i))).collect::<Vec<_>>();
        if let Some(&lead)=roots.first(){for &i in &roots[1..]{p[i]=lead}}
    }
    let max_links=input.nets.iter().map(|n|n.groups.len().saturating_sub(1)).sum::<usize>();

    while shared.active()&&added.len()<max_links*2+8{
        let mut options=Vec::new();
        for (n,net) in input.nets.iter().enumerate(){
            let mut choices=pairs(net,&parent[n]);
            if choices.is_empty(){continue}
            // Populate distances and test nearby anchor pairs first.
            for entry in &mut choices{
                if let (Some(a),Some(b))=(anchor_point(&input.boards,&entry.2),
                    anchor_point(&input.boards,&entry.3)){
                    entry.4=(a[0]-b[0]).abs()+(a[2]-b[2]).abs();
                }else{entry.4=f64::INFINITY}
            }
            choices.sort_by(|a,b|a.4.total_cmp(&b.4));
            let density=net.groups.iter().map(Vec::len).sum::<usize>();
            // Different seed strategies explore difficult-first, nearest-first,
            // and long-connection-first priority without a fixed MST order.
            let distance=choices.first().map(|x|x.4).unwrap_or(f64::INFINITY);
            let rank=corridor_priority[n]+match seed%4 {
                0=>-(density as f64)*0.8-distance*0.02,
                1=>distance*0.03,2=>-distance*0.03,
                _=>density as f64*0.3,
            };
            options.push((rank,n,choices));
        }
        if options.is_empty(){break}
        options.sort_by(|a,b|a.0.total_cmp(&b.0));
        let mut success=false;
        let pending=options.iter().map(|(_,n,_)|*n).collect::<HashSet<_>>();
        // Every iteration first scans cheap physical options across nets.
        // A low-price wire may be rejected in favor of another legal corner
        // which preserves a scarce future corridor.
        for quick in [true,false]{
            for (_,n,choices) in &options{
                if !shared.active(){break}
                let limit=if quick{choices.len().min(24)}else{3};
                let skip=if choices.len()>24&&seed%3==2{
                    seed as usize%(choices.len()-limit+1)
                }else if !quick&&seed%7==0{
                    (seed as usize)%choices.len().min(4)
                }else{0};
                let mut chosen:Option<(f64,usize,usize,Wire)>=None;
                let mut viable=0usize;
                for (i,j,from,to,_) in choices.iter().skip(skip).take(limit){
                    if !shared.active(){break}
                    if root(&parent[*n],*i)==root(&parent[*n],*j){continue}
                    shared.progress("searching",added.len()+1,Some(&input.nets[*n].id));
                    let id=format!("rust-route-{}-{}-{}",seed,n,added.len());
                    // Different L corners/faces are genuine alternatives.
                    // The expensive maze is bounded to a single pass per pair.
                    for variant in 0..(if quick{3}else{2}){
                        shared.route_probes.fetch_add(1,Ordering::Relaxed);
                        let direction_seed=seed+added.len() as u64+variant as u64;
                        // Insulated wire, exposed straight wire, solder bridge
                        // and shared cardinal joint are construction primitives
                        // inside this ONE congestion-aware solver.
                        let candidate=if quick{
                            match variant{
                                0=>quick_route(&input.boards,&*shared.obstacle_grid,&occupied,
                                    &input.settings,from,to,direction_seed,&id),
                                1 if bare_wire_allowed(&input.settings,&input.nets[*n].id)=>
                                    bare_route(&input.boards,&*shared.obstacle_grid,&occupied,
                                        &input.settings,from,to,direction_seed,&id),
                                1=>None,
                                _=>bridge_route(input,&occupied,from,to,direction_seed,
                                    &id,true,shared,&input.nets[*n].id),
                            }
                        }else if variant==0{
                            route_one(&input.boards,&*shared.obstacle_grid,&occupied,
                                &input.settings,from,to,direction_seed,&id,shared)
                        }else{
                            bridge_route(input,&occupied,from,to,direction_seed,
                                &id,false,shared,&input.nets[*n].id)
                        };
                        let Some(wire)=candidate else{continue};
                        let fabrication=if wire.solder_bridge_start.is_some(){3.}
                            else if wire.construction.as_deref()==Some("bareWire"){1.}else{0.};
                        let quality=corridor_cost(input,shared,&history,&pending,*n,&wire)
                            +fabrication;
                        if chosen.as_ref().is_none_or(|(best,_,_,_)|quality<*best){
                            chosen=Some((quality,*i,*j,wire));
                        }
                        viable+=1;
                        if !quick||viable>=4{break}
                    }
                    if viable>=4{break}
                }
                if let Some((_,i,j,wire))=chosen{
                    let a=root(&parent[*n],i);let b=root(&parent[*n],j);
                    if a!=b{
                        parent[*n][b]=a;
                        occupied.push(wire.clone());
                        added.push(Routed{net:*n,wire});
                        success=true;break
                    }
                }
            }
            if success||!shared.active(){break}
        }
        if !success{break}
    }
    assess(input,&added)
}
/** Splice physically compatible paths from two successful search histories.
 * This explores the user's requested solution recombination without retaining
 * more than the ten best plans or deleting any manually authored wiring. */
fn recombine(input:&Request,seed:u64,shared:&Shared)->Vec<Routed>{
    let (primary,secondary)={
        let Ok(top)=shared.top.lock()else{return Vec::new()};
        if top.is_empty(){return Vec::new()}
        let first=top[0].wires.clone();
        let second=top[seed as usize%top.len()].wires.clone();
        (first,second)
    };
    let mut kept=Vec::<Routed>::new();
    let mut occupied=input.existing_wires.clone();
    let select_seed=seed as usize;
    for (index,route) in primary.iter().enumerate(){
        // Remove a portion of the initial topology for substantial rerouting.
        if (index+select_seed)%5==0{continue}
        occupied.push(route.wire.clone());
        kept.push(route.clone());
    }
    {
        for (index,route) in secondary.into_iter().enumerate(){
            if (index+select_seed)%3==0{continue}
            if kept.iter().any(|r|r.net==route.net&&
                r.wire.points==route.wire.points){continue}
            // Never join different KiCad nets through a common through-hole.
            if kept.iter().any(|r|r.net!=route.net&&
                r.wire.anchors().iter().any(|a|
                    route.wire.anchors().iter().any(|b|anchor_eq(a,b)))){
                continue
            }
            if !full_valid(&input.boards,&*shared.obstacle_grid,&occupied,
                &route.wire,input.settings.clearance_mm){continue}
            occupied.push(route.wire.clone());
            kept.push(route);
        }
    }
    kept
}
fn offer(shared:&Shared,p:Plan,seed:u64){
    if p.wires.is_empty(){return}
    let mut top=match shared.top.lock(){Ok(g)=>g,Err(_)=>return};
    if top.iter().any(|o|o.signature==p.signature){return}
    let qualifies=top.len()<shared.limit||
        top.iter().any(|o|plan_order(&p,o)==Cmp::Less);
    if !qualifies{return}
    let c=candidate(&p,seed);
    top.push(p);
    top.sort_by(plan_order);
    top.truncate(shared.limit);
    drop(top);
    if let Some(app)=&shared.app{let _=app.emit("routing:native-candidate",
        CandidateEvent{request_id:shared.request_id,candidate:c});}
}
fn flat_stage(elapsed_ms:u64,budget_ms:u64,effort:f64,seed:u64)->bool{
    let reserved=(budget_ms as f64*effort.clamp(10.,90.)/100.) as u64;
    elapsed_ms<reserved||seed%7==0
}
pub fn solve(input:Request,app:Option<AppHandle>,token:Arc<AtomicU64>,run_id:u64)->ResultSet{
    let start=Instant::now();
    let budget_ms=input.settings.budget_seconds.clamp(5,3600)*1000;
    let requested=input.nets.iter().map(|n|n.groups.len().saturating_sub(1)).sum();
    // One spatial index for every worker and every candidate in this run.
    let obstacle_grid=Arc::new(ObstacleGrid::new(&input.obstacles));
    let (priorities,provisional_conflicts,provisional_corridors)=
        global_corridor_priorities(&input,0,&*obstacle_grid);
    let flat_budget_ms=(budget_ms as f64*
        input.settings.flat_search_effort.clamp(10.,90.)/100.) as u64;
    let shared=Shared{
        top:Arc::new(Mutex::new(Vec::new())),attempts:Arc::new(AtomicU64::new(0)),
        completed:Arc::new(AtomicU64::new(0)),
        nodes:Arc::new(AtomicU64::new(0)),route_probes:Arc::new(AtomicU64::new(0)),
        last_emit:Arc::new(AtomicU64::new(0)),
        ripup_attempts:Arc::new(AtomicU64::new(0)),
        ripup_successes:Arc::new(AtomicU64::new(0)),
        priorities:Arc::new(priorities),provisional_conflicts,flat_budget_ms,
        provisional_corridors:Arc::new(provisional_corridors),
        history:Arc::new(Mutex::new(HashMap::new())),
        obstacle_grid,
        deadline:start+Duration::from_millis(budget_ms),start,
        token,run_id,app,request_id:input.request_id,budget_ms,
        requested,limit:input.settings.alternatives.clamp(1,10),
    };
    if requested==0{return ResultSet{
        candidates:vec![],missing_contacts:vec![],limited:false,
        reason:Some("No disconnected physical nets in this routing scope.".to_owned()),attempts:0,
        expanded_nodes:0,route_probes:0,ripup_attempts:0,ripup_successes:0,provisional_conflicts:0
    }}
    shared.progress("preparing",0,None);
    let threads=std::thread::available_parallelism()
        .map(|n|n.get()).unwrap_or(2).clamp(1,8);
    std::thread::scope(|scope|{
        for _ in 0..threads{
            let shared=shared.clone();let request=&input;
            scope.spawn(move||{
                while shared.active(){
                    let seed=shared.attempts.fetch_add(1,Ordering::Relaxed);
                    let elapsed=shared.start.elapsed().as_millis() as u64;
                    // A bounded budget plateau, not a claim of planar impossibility.
                    // Keep revisiting the flat plane after higher levels open.
                    let flat=flat_stage(elapsed,shared.budget_ms,
                        request.settings.flat_search_effort,seed);
                    let mut local=request.clone();
                    if flat{local.settings.max_levels=1;}
                    let inherited=if !flat&&seed%4==3{
                        recombine(&local,seed,&shared)
                    }else{Vec::new()};
                    let p=connect(&local,seed,&shared,&inherited);
                    // Bounded physical rip-up of *generated* wires, not manual work.
                    let p=repair_generated_blockers(&local,&shared,seed,p);
                    accumulate_negotiated_history(&local,&shared,&p);
                    offer(&shared,p,seed);
                    shared.completed.fetch_add(1,Ordering::Relaxed);
                    if seed%8==0{shared.progress("searching",0,None);}
                }
            });
        }
    });
    shared.progress("validating",requested,None);
    let top=shared.top.lock().map(|v|v.clone()).unwrap_or_default();
    let candidates=top.iter().enumerate().map(|(i,p)|candidate(p,i as u64))
        .collect::<Vec<_>>();
    let complete=top.first().is_some_and(|p|p.remaining==0);
    ResultSet{
        candidates,missing_contacts:vec![],
        limited:!complete,attempts:shared.completed.load(Ordering::Relaxed),
        expanded_nodes:shared.nodes.load(Ordering::Relaxed),
        route_probes:shared.route_probes.load(Ordering::Relaxed),
        ripup_attempts:shared.ripup_attempts.load(Ordering::Relaxed),
        ripup_successes:shared.ripup_successes.load(Ordering::Relaxed),
        provisional_conflicts:shared.provisional_conflicts,
        reason:if complete{None}else{
            Some("The search budget ended without a fully connected solution; inspect remaining nets.".to_owned())
        },
    }
}

/// Tauri-managed cancellation token. Re-running or cancelling invalidates
/// every worker from the old search. No TS worker performs routing.
#[derive(Default)]
pub struct RoutingRuntime{generation:Arc<AtomicU64>}

#[tauri::command]
pub async fn run_autorouter(app:AppHandle,runtime:tauri::State<'_,RoutingRuntime>,
    input:Request)->Result<ResultSet,String>{
    let token=runtime.generation.clone();
    let run_id=token.fetch_add(1,Ordering::SeqCst)+1;
    tauri::async_runtime::spawn_blocking(move||
        solve(input,Some(app),token,run_id))
        .await.map_err(|e|format!("Native routing worker failed: {e}"))
}
#[tauri::command]
pub fn cancel_autorouter(runtime:tauri::State<'_,RoutingRuntime>){
    runtime.generation.fetch_add(1,Ordering::SeqCst);
}

/// Diagnose a native candidate using the SAME Rust geometry and collision
/// rules as the actual router. UI code must not attempt alternative paths.
fn native_diagnostics(input:&Request,candidate:&Candidate,
    document_name:&str,progress:serde_json::Value)->serde_json::Value{
    use serde_json::json;
    let obstacle_grid=ObstacleGrid::new(&input.obstacles);
    let mut detail=Vec::new();
    let mut blocked_by_generated=0usize;
    let mut missed_simple=0usize;
    let mut no_simple_route=0usize;
    let mut missing_contact=0usize;
    let mut connected=0usize;
    let mut existing_plus_candidate=input.existing_wires.clone();
    existing_plus_candidate.extend(candidate.wires.iter().cloned());
    let mut original=0usize;
    for net in &input.nets{
        if net.groups.is_empty(){continue}
        original+=net.groups.len().saturating_sub(1);
        let mut parent=(0..net.groups.len()).collect::<Vec<_>>();
        fn root(p:&[usize],mut x:usize)->usize{
            while p[x]!=x{x=p[x]}
            x
        }
        for wire in &candidate.wires{
            let contact_groups=net.groups.iter().enumerate()
                .filter_map(|(index,g)|g.iter().any(|a|
                    wire.anchors().iter().any(|b|anchor_eq(a,b)))
                    .then_some(index)).collect::<Vec<_>>();
            if let Some(&first)=contact_groups.first(){
                let leader=root(&parent,first);
                for &i in contact_groups.iter().skip(1){
                    let follower=root(&parent,i);parent[follower]=leader;
                }
            }
        }
        for i in 0..net.groups.len(){
            for j in i+1..net.groups.len(){
                if root(&parent,i)==root(&parent,j){continue}
                let mut without=false;
                let mut with=false;
                let mut isolated_attempts=0usize;
                let mut congested_attempts=0usize;
                let mut valid_face:Option<String>=None;
                let mut valid_level:Option<usize>=None;
                let mut contact_found=false;
                let mut blocking_wire_ids=HashSet::<String>::new();
                let limit=available_levels(&input.settings);
                for from in net.groups[i].iter().take(8){
                    for to in net.groups[j].iter().take(8){
                        contact_found=true;
                        for level in 0..limit{
                            isolated_attempts+=1;congested_attempts+=1;
                            if !without&&direct_at_level(
                                &input.boards,&obstacle_grid,
                                &input.existing_wires,&input.settings,
                                from,to,0,"native-probe",level).is_some(){
                                without=true;
                            }
                            if !with&&direct_at_level(
                                &input.boards,&obstacle_grid,
                                &existing_plus_candidate,&input.settings,
                                from,to,0,"native-probe",level).is_some(){
                                with=true;
                                valid_face=Some(input.settings.side.clone());
                                valid_level=Some(level+1);
                            }
                        }
                    }
                }
                if without&&!with {
                    for from in net.groups[i].iter().take(3){
                        for to in net.groups[j].iter().take(3){
                            for level in 0..limit {
                                let Some(simple)=direct_at_level(&input.boards,
                                    &obstacle_grid,&input.existing_wires,
                                    &input.settings,from,to,0,"blocker-check",level)
                                else {continue};
                                for generated in &candidate.wires {
                                    let mut occupied=input.existing_wires.clone();
                                    occupied.push(generated.clone());
                                    if !full_valid(&input.boards,&obstacle_grid,&occupied,
                                        &simple,input.settings.clearance_mm){
                                        blocking_wire_ids.insert(generated.id.clone());
                                    }
                                }
                                break
                            }
                        }
                    }
                }
                let finding=if !contact_found {
                    missing_contact+=1;"missing-physical-contact"
                }else if with{
                    missed_simple+=1;"simple-route-missed"
                }else if without{
                    blocked_by_generated+=1;"blocked-by-generated-wiring"
                }else{
                    no_simple_route+=1;"no-simple-route"
                };
                detail.push(json!({
                    "netId":net.id,
                    "fromGroup":i,"toGroup":j,
                    "fromHoles":net.groups[i],
                    "toHoles":net.groups[j],
                    "withoutGeneratedWires":{
                        "viable":without,"combinationsTried":isolated_attempts,
                    },
                    "withGeneratedWires":{
                        "viable":with,"combinationsTried":congested_attempts,
                        "validFace":valid_face,"validLevel":valid_level,
                    },
                    "finding":finding,
                    "potentialBlockingGeneratedWireIds":blocking_wire_ids.into_iter().collect::<Vec<_>>(),
                }));
            }
        }
        connected+=net.groups.len().saturating_sub(1)-
            (0..parent.len()).map(|i|root(&parent,i))
            .collect::<HashSet<_>>().len().saturating_sub(1);
    }
    let remaining=original.saturating_sub(connected);
    json!({
        "format":"protocad-rust-route-diagnostics-v2",
        "document":{
            "name":document_name,
            "boardCount":input.boards.len(),"netCount":input.nets.len(),
            "existingWireCount":input.existing_wires.len(),
            "generatedWireCount":candidate.wires.len(),
        },
        "candidate":{
            "id":candidate.id,"stats":candidate.stats,
            "score":candidate.score,"unroutedNets":candidate.unrouted_nets,
        },
        "settings":input.settings,
        "progress":progress,
        "initialAirwireCount":original,
        "remainingAirwireCount":remaining,
        "summary":{
            "blockedByGenerated":blocked_by_generated,
            "missedSimple":missed_simple,
            "noSimpleRoute":no_simple_route,
            "missingContact":missing_contact,
        },
        "links":detail,
        "notes":[
            "All routing probes execute in Rust using the production collision rules.",
            "A simple L is tried over configured faces and elevation levels.",
            "A failed L does not prove a multi-bend route is impossible.",
            "The original electrical groups are used to attribute candidate wires to nets.",
            "This report does not modify the circuit.",
        ],
    })
}
#[tauri::command]
pub async fn diagnose_autorouter(input:Request,candidate:Candidate,
    document_name:String,progress:serde_json::Value)->Result<serde_json::Value,String>{
    tauri::async_runtime::spawn_blocking(move||
        native_diagnostics(&input,&candidate,&document_name,progress))
        .await.map_err(|e|format!("Rust diagnostic worker failed: {e}"))
}

#[cfg(test)]
mod tests{
    use super::*;
    fn anchor(col:usize,row:usize)->Anchor{
        Anchor{board_id:"b".into(),hole:Hole{column:col,row},face:Face::Bottom}
    }
    fn request()->Request{
        Request{request_id:1,boards:vec![Board{
            id:"b".into(),columns:12,rows:12,pitch_mm:2.54,
            thickness_mm:1.6,hole_radius_mm:0.5,width_mm:35.,depth_mm:35.,
            position_mm:[0.,0.],rotation_quarter_turns:0,
        }],pin_pads:vec![],nets:vec![Net{id:"SIG".into(),groups:vec![
            vec![anchor(1,1)],vec![anchor(8,9)],vec![anchor(5,2)]]}],
        existing_wires:vec![],obstacles:vec![],
        settings:Settings{
            side:"bottom".into(),max_levels:2,maximum_height_mm:3.,
            diameter_mm:0.54,clearance_mm:0.12,alternatives:10,
            budget_seconds:5,flat_search_effort:60.,
            congestion_avoidance:70.,detour_tolerance:70.,
            bare_wire_power_ground:true,bare_wire_other_nets:false,
        }}
    }
    #[test] fn bare_wire_net_eligibility_only_changes_eligible_nets(){
        let mut settings=request().settings;
        for power in ["GND","/AGND","VCC","VDD_3V3","+24V","3V3","V_BAT"] {
            assert!(is_power_ground_net(power),"{power}");
            assert!(bare_wire_allowed(&settings,power),"{power}");
        }
        for ordinary in ["SIGNAL","/SDA","MOTOR_EN","VIDEO"] {
            assert!(!is_power_ground_net(ordinary),"{ordinary}");
            assert!(!bare_wire_allowed(&settings,ordinary),"{ordinary}");
        }
        settings.bare_wire_other_nets=true;
        assert!(bare_wire_allowed(&settings,"SIGNAL"));
        settings.bare_wire_power_ground=false;
        assert!(!bare_wire_allowed(&settings,"GND"));
        settings.bare_wire_other_nets=false;
        assert!(!bare_wire_allowed(&settings,"SIGNAL"));
    }
    #[test] fn multi_terminal_connectivity_is_counted_from_native_wire_endpoints(){
        let mut req=request();
        req.nets[0].groups=vec![
            vec![anchor(1,1)],vec![anchor(4,1)],
            vec![anchor(7,1)],vec![anchor(10,1)],
        ];
        let mut routed=Vec::new();
        for i in 0..3{
            let from=&req.nets[0].groups[i][0];
            let to=&req.nets[0].groups[i+1][0];
            let p=anchor_point(&req.boards,from).expect("valid start");
            let q=anchor_point(&req.boards,to).expect("valid end");
            let h=-req.boards[0].thickness_mm-0.06-0.78;
            let w=wire(&req.boards,from,to,Face::Bottom,
                vec![[p[0],h,p[2]],[q[0],h,q[2]]],
                &format!("route-{i}"),0.54).expect("physical anchors");
            routed.push(Routed{net:0,wire:w});
        }
        let result=assess(&req,&routed);
        assert_eq!(result.remaining,0);
        assert_eq!(result.stats.connected,3);
        assert_eq!(result.unrouted_nets.len(),0);
    }
    #[test] fn board_hole_world_coordinates_match_circuit_quarter_turns(){
        let mut r=request();
        let b=&mut r.boards[0];
        let p=b.xz(&Hole{column:1,row:2});
        b.rotation_quarter_turns=1;
        let rotated=b.xz(&Hole{column:1,row:2});
        assert!((rotated[0]-p[1]).abs()<EPS);
        assert!((rotated[1]+p[0]).abs()<EPS);
    }
    #[test] fn native_diagnostics_reports_unconnected_groups_without_ts_solver(){
        let req=request();
        let empty=Candidate{
            id:"unrouted".into(),wires:vec![],
            stats:Stats{sides:0,levels:0,bends:0,transitions:0,
                congestion:0.,length:0.,connected:0,unrouted:2},
            score:2_000_000.,unrouted_nets:vec!["SIG".into()],
            signature:"empty".into(),
        };
        let report=native_diagnostics(&req,&empty,"Test circuit",
            serde_json::Value::Null);
        assert_eq!(report["format"],"protocad-rust-route-diagnostics-v2");
        assert_eq!(report["remainingAirwireCount"],2);
        assert!(report["links"].as_array().is_some_and(|links|!links.is_empty()));
        assert_eq!(report["document"]["name"],"Test circuit");
    }
    #[test] fn same_height_bend_is_preferred_over_unnecessary_second_level(){
        let r=request();
        // A solder-side conductor across the direct corridor blocks the
        // lower L, but leaves a legal detour one board-hole row away.
        let blocking=straightforward(&r.boards,&[],&[],&r.settings,
            &anchor(5,3),&anchor(5,5),0,"blocker").expect("blocking wire");
        let existing=vec![blocking];
        let (a,b)=(anchor(1,4),anchor(9,4));
        assert!(direct_at_level(&r.boards,&[],&existing,
            &r.settings,&a,&b,0,"low",0).is_none());
        assert!(direct_at_level(&r.boards,&[],&existing,
            &r.settings,&a,&b,0,"high",1).is_some());
        let preferred=preferred_flat_route(&r.boards,&[],&existing,
            &r.settings,&a,&b,0,"planar",5)
            .expect("the production path must prefer a same-level detour");
        let y=max_y(&r.boards,Face::Bottom,0,&r.settings);
        assert!(preferred.points.iter().skip(1)
            .take(preferred.points.len()-2)
            .all(|p|(p[1]-y).abs()<EPS));
        assert!(full_valid(&r.boards,&[],&existing,&preferred,
            r.settings.clearance_mm));
        let elevated=direct_at_level(&r.boards,&[],&existing,
            &r.settings,&a,&b,0,"over",1).expect("higher straight route");
        let mut comparison=request();
        comparison.nets[0].groups=vec![vec![a.clone()],vec![b.clone()]];
        let flat_score=assess(&comparison,&[Routed{net:0,wire:preferred}]).score;
        let raised_score=assess(&comparison,&[Routed{net:0,wire:elevated}]).score;
        assert!(flat_score<raised_score,
            "a modest level-zero bend should rank ahead of an elevated crossing");
    }
    #[test] fn direct_route_is_collision_free(){
        let r=request();let w=straightforward(
            &r.boards,&r.obstacles,&[],&r.settings,
            &r.nets[0].groups[0][0],&r.nets[0].groups[1][0],0,"test");
        assert!(w.is_some());
    }
    #[test] fn crossing_insulated_wires_at_same_height_is_rejected(){
        let r=request();let a=straightforward(
            &r.boards,&[],&[],&r.settings,
            &anchor(2,2),&anchor(9,2),0,"a").unwrap();
        assert!(segment_valid(&r.boards,&[],&[a],&anchor(5,1),
            &anchor(5,4),Face::Bottom,0.54,0.12,
            [r.boards[0].xz(&Hole{column:5,row:1})[0],-2.44,
              r.boards[0].xz(&Hole{column:5,row:1})[1]],
            [r.boards[0].xz(&Hole{column:5,row:4})[0],-2.44,
              r.boards[0].xz(&Hole{column:5,row:4})[1]],false,None)==false);
    }

    #[test] fn budget_plateau_is_not_a_proof_that_flat_routing_is_impossible(){
        assert!(flat_stage(0,90_000,60.,1));
        assert!(flat_stage(53_999,90_000,60.,1));
        assert!(!flat_stage(54_000,90_000,60.,1));
        assert!(flat_stage(80_000,90_000,60.,7),
            "lower-level searches must continue after higher levels open");
    }
    #[test] fn complete_plan_beats_incomplete_and_flat_beats_raised(){
        let mut req=request();
        req.nets[0].groups=vec![
            vec![anchor(1,1)],vec![anchor(9,1)],vec![anchor(9,8)]];
        let a=&req.nets[0].groups[0][0];
        let b=&req.nets[0].groups[1][0];
        let c=&req.nets[0].groups[2][0];
        let low=direct_at_level(&req.boards,&[],&[],&req.settings,
            a,b,0,"low",0).expect("low direct");
        let raised=direct_at_level(&req.boards,&[],&[],&req.settings,
            a,b,0,"raised",1).expect("high direct");
        let flat=assess(&req,&[Routed{net:0,wire:low.clone()}]);
        let elevated=assess(&req,&[Routed{net:0,wire:raised}]);
        assert_eq!(flat.remaining,elevated.remaining);
        assert_eq!(plan_order(&flat,&elevated),Cmp::Less);
        let second=direct_at_level(&req.boards,&[],&[low.clone()],
            &req.settings,b,c,0,"second",0).expect("second link");
        let complete=assess(&req,&[
            Routed{net:0,wire:low},Routed{net:0,wire:second}]);
        assert_eq!(complete.remaining,0);
        assert_eq!(plan_order(&complete,&flat),Cmp::Less);
    }
    #[test] fn nonterminal_descent_to_the_substrate_is_not_a_solder_joint(){
        let req=request();
        let a=anchor(1,1);let b=anchor(9,1);
        let pa=anchor_point(&req.boards,&a).unwrap();
        let pb=anchor_point(&req.boards,&b).unwrap();
        let y=max_y(&req.boards,Face::Bottom,0,&req.settings);
        let middle=[(pa[0]+pb[0])/2.,y,pa[2]];
        let illegal=[middle[0],-req.boards[0].thickness_mm,middle[2]];
        let w=wire(&req.boards,&a,&b,Face::Bottom,
            vec![[pa[0],y,pa[2]],middle,illegal,middle,[pb[0],y,pb[2]]],
            "phantom",req.settings.diameter_mm).unwrap();
        assert!(!full_valid(&req.boards,&[],&[],&w,req.settings.clearance_mm));
    }


    #[test] fn bare_wire_uses_one_cardinal_copper_corridor(){
        let req=request();
        let a=anchor(2,2);let b=anchor(2,7);
        let candidate=bare_route(&req.boards,&req.obstacles,&[],
            &req.settings,&a,&b,0,"bare").expect("cardinal bare route");
        assert_eq!(candidate.construction.as_deref(),Some("bareWire"));
        assert!(full_valid(&req.boards,&[],&[],&candidate,
            req.settings.clearance_mm));
        assert!(bare_route(&req.boards,&[],&[],&req.settings,
            &a,&anchor(8,7),0,"diagonal").is_none());
    }
    #[test] fn cardinal_solder_cross_accepts_four_distinct_approaches(){
        let req=request();
        let center=anchor(5,5);
        let mut occupied=Vec::new();
        for (i,(c,r)) in [(4,5),(6,5),(5,4),(5,6)].iter().enumerate(){
            let from=anchor(*c,*r);
            let mut bridge=wire(&req.boards,&from,&center,Face::Bottom,
                vec![],&format!("bridge-{i}"),req.settings.diameter_mm)
                .expect("adjacent pad anchors");
            bridge.solder_bridge_start=Some(from);
            assert!(full_valid(&req.boards,&[],&occupied,&bridge,
                req.settings.clearance_mm),"four cardinal bridges must meet");
            occupied.push(bridge);
        }
        let from=anchor(3,5);
        let fifth=wire(&req.boards,&from,&center,Face::Bottom,
            vec![], "fifth",req.settings.diameter_mm).unwrap();
        assert!(!joint_capacity_ok(&occupied,&fifth),
            "the fifth approach must be rejected");
        let serialized=serde_json::to_string(&occupied).unwrap();
        let restored:Vec<Wire>=serde_json::from_str(&serialized).unwrap();
        assert_eq!(restored[0].solder_bridge_start.as_ref().unwrap().hole.column,4);
    }
    #[test] fn diagonal_or_wrong_face_solder_bridges_cannot_leave_the_solver(){
        let req=request();
        let from=anchor(4,4);let diagonal=anchor(5,5);
        let mut candidate=wire(&req.boards,&from,&diagonal,Face::Bottom,
            vec![],"diagonal",req.settings.diameter_mm).unwrap();
        candidate.solder_bridge_start=Some(from.clone());
        assert!(!full_valid(&req.boards,&[],&[],&candidate,
            req.settings.clearance_mm));
        candidate.end=Endpoint::Connected{anchor:Anchor{
            face:Face::Top,..anchor(5,4)}};
        assert!(!valid_bridge(&req.boards,&candidate));
    }
    #[test] fn exposed_bridge_never_counts_as_higher_wire_elevation(){
        let mut req=request();
        req.nets[0].groups=vec![vec![anchor(4,4)],vec![anchor(5,4)]];
        let a=anchor(4,4);let b=anchor(5,4);
        let mut bridge=wire(&req.boards,&a,&b,Face::Bottom,
            vec![],"bridge",req.settings.diameter_mm).unwrap();
        bridge.solder_bridge_start=Some(a);
        let plan=assess(&req,&[Routed{net:0,wire:bridge}]);
        assert_eq!(plan.remaining,0);
        assert_eq!(plan.peak_level,0);
        assert_eq!(plan.raised_segments,0);
    }

    #[test] fn declared_intermediate_solder_pad_allows_a_reusable_branch(){
        let mut req=request();
        let first=anchor(1,1);let second=anchor(5,1);
        let third=anchor(4,5);let intermediate=anchor(4,1);
        req.nets[0].groups=vec![vec![first.clone()],vec![second.clone()],
            vec![third.clone()]];
        let a=anchor_point(&req.boards,&first).unwrap();
        let mid=anchor_point(&req.boards,&intermediate).unwrap();
        let y=max_y(&req.boards,Face::Bottom,0,&req.settings);
        let mut bridge=wire(&req.boards,&first,&intermediate,Face::Bottom,
            vec![[a[0],y,a[2]],[mid[0],y,mid[2]]],
            "bridge",req.settings.diameter_mm).unwrap();
        bridge.points.push(anchor_point(&req.boards,&second).unwrap());
        bridge.end=Endpoint::Connected{anchor:second};
        bridge.solder_bridge_start=Some(intermediate.clone());
        assert!(valid_bridge(&req.boards,&bridge));
        assert!(full_valid(&req.boards,&[],&[],&bridge,req.settings.clearance_mm));
        let dest=anchor_point(&req.boards,&third).unwrap();
        let extension=wire(&req.boards,&intermediate,&third,Face::Bottom,
            vec![[mid[0],y,mid[2]],[dest[0],y,dest[2]]],
            "extension",req.settings.diameter_mm).unwrap();
        assert!(full_valid(&req.boards,&[],&[bridge.clone()],&extension,
            req.settings.clearance_mm));
        let plan=assess(&req,&[Routed{net:0,wire:bridge},
            Routed{net:0,wire:extension}]);
        assert_eq!(plan.remaining,0);
    }

    #[test] fn solder_pad_handoff_must_not_backtrack_over_incoming_wire(){
        let req=request();
        let first=anchor(1,1);let intermediary=anchor(4,1);let end=anchor(3,1);
        let a=anchor_point(&req.boards,&first).unwrap();
        let mid=anchor_point(&req.boards,&intermediary).unwrap();
        let y=max_y(&req.boards,Face::Bottom,0,&req.settings);
        let mut bridge=wire(&req.boards,&first,&intermediary,Face::Bottom,
            vec![[a[0],y,a[2]],[mid[0],y,mid[2]]],"backtrack",0.54).unwrap();
        bridge.points.push(anchor_point(&req.boards,&end).unwrap());
        bridge.end=Endpoint::Connected{anchor:end};
        bridge.solder_bridge_start=Some(intermediary);
        assert!(valid_bridge(&req.boards,&bridge));
        assert!(!full_valid(&req.boards,&[],&[],&bridge,req.settings.clearance_mm),
            "a solder joint cannot excuse a conductor doubling back through its own corridor");
    }

    #[test] fn indexed_component_obstacles_match_full_scan(){
        let mut boxes=vec![
            Box3{min:[-2.54,-1.78,5.0],max:[0.0,-1.52,19.0]},
            Box3{min:[5.08,1.62,-7.62],max:[16.0,10.01,-7.62]},
            Box3{min:[-25.0,0.0,-25.0],max:[25.0,0.0,25.0]},
        ];
        for x in -16_i32..=16_i32{
            for z in -20_i32..=20_i32{
                if (x+3*z).rem_euclid(11)!=0{continue}
                let xx=x as f64*2.54;
                let zz=z as f64*2.54;
                let y=if z%2==0{-1.8}else{2.4};
                boxes.push(Box3{min:[xx-0.41,y,zz-0.51],
                    max:[xx+0.41,y+0.85,zz+0.51]});
            }
        }
        let indexed=ObstacleGrid::new(&boxes);
        for x in -20..=20{
            for z in (-24..=24).step_by(3){
                for y in [-2.2,-1.66,-1.27,0.06,0.45,3.0]{
                    let a=[x as f64*2.54,y,z as f64*2.54];
                    for b in [[a[0]+17.78,y,a[2]],
                        [a[0],y,a[2]-27.94],[a[0],y+3.5,a[2]]]{
                        for radius in [0.12,0.39,0.82]{
                            assert_eq!(boxes.intersects(a,b,radius),
                                indexed.intersects(a,b,radius),
                                "index differs from exact scan for {a:?} -> {b:?}");
                        }
                    }
                }
            }
        }
    }

}
