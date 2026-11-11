//! Physical perfboard autorouter. No UI/Three.js dependency.
//! A bounded parallel, topology-first multistart optimizer plans shared
//! electrical forks before laying wires. Physical feedback then revises
//! failed or expensive tree edges; the ten best plans are retained.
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
pub struct Weights{
    pub sides:f64,pub levels:f64,pub bends:f64,pub transitions:f64,
    pub congestion:f64,pub length:f64,
}
fn default_techniques()->Vec<String>{
    ["bareWire","solderBridge","sharedJoint"].iter().map(|s|s.to_string()).collect()
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct Settings{
    pub side:String,pub max_levels:usize,pub maximum_height_mm:f64,
    pub diameter_mm:f64,pub clearance_mm:f64,pub alternatives:usize,
    pub budget_seconds:u64,pub deep_search:bool,pub weights:Weights,
    #[serde(default="default_techniques")]pub technique_order:Vec<String>,
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub struct NetPad{pub board_id:String,pub hole:Hole,pub net_id:String}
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
}
#[derive(Debug,Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct Progress{
    pub phase:&'static str,pub completed_attempts:u64,pub total_attempts:u64,
    pub current_link:usize,pub total_links:usize,pub net_id:Option<String>,
    pub candidates_found:usize,pub expanded_nodes:u64,
    pub elapsed_ms:u64,pub budget_ms:u64,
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
struct Plan{wires:Vec<Routed>,remaining:usize,score:f64,stats:Stats,signature:String,unrouted_nets:Vec<String>}
#[derive(Clone)]
struct Shared{
    top:Arc<Mutex<Vec<Plan>>>,attempts:Arc<AtomicU64>,nodes:Arc<AtomicU64>,
    last_emit:Arc<AtomicU64>,deadline:Instant,start:Instant,
    token:Arc<AtomicU64>,run_id:u64,app:AppHandle,request_id:u64,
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
        let _=self.app.emit("routing:native-progress",ProgressEvent{
            request_id:self.request_id,progress:Progress{
                phase,completed_attempts:self.attempts.load(Ordering::Relaxed),
                total_attempts:0,current_link:link,total_links:self.requested,
                net_id:net.map(str::to_owned),candidates_found:best,
                expanded_nodes:self.nodes.load(Ordering::Relaxed),
                elapsed_ms:ms,budget_ms:self.budget_ms,
            },
        });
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
fn segment_valid(board:&[Board],obstacles:&[Box3],wires:&[Wire],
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
    for obstacle in obstacles{
        let collar=diam+2.*clearance;
        let (mut aa,mut bb)=(a,b);
        if terminal&&axis(a,b)==Some(1)&&d(a,b)>collar{
            // The solder/lead collar at a terminal may sit inside its own
            // component model; all remaining length must clear geometry.
            let anchor=anchor_point(board,start).is_some_and(|p|d(p,a)<EPS);
            let ratio=collar/d(a,b);
            if anchor{
                aa=[a[0]+(b[0]-a[0])*ratio,a[1]+(b[1]-a[1])*ratio,
                    a[2]+(b[2]-a[2])*ratio];
            }else{
                bb=[b[0]-(b[0]-a[0])*ratio,b[1]-(b[1]-a[1])*ratio,
                    b[2]-(b[2]-a[2])*ratio];
            }
        }else if terminal&&d(a,b)<=collar{continue}
        if segment_box(aa,bb,obstacle.min,obstacle.max,radius){return false}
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
fn full_valid(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],w:&Wire,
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
// For a constant-elevation shortcut, descend near the ends when its clear
// final corridors are long enough to justify a real bend. A topology planner
// must not equate "crossed one obstruction" with "fly above the entire board".
fn settle_elevated_ends(boards:&[Board],obstacles:&[Box3],
    occupied:&[Wire],settings:&Settings,w:&Wire)->Option<Wire>{
    if w.points.len()<4||w.solder_bridge_start.is_some(){return None}
    let pitch=boards.iter().map(|b|b.pitch_mm).fold(f64::INFINITY,f64::min);
    if !pitch.is_finite(){return None}
    let first=max_y(boards,w.start.face,0,settings);
    let core=&w.points[1..w.points.len()-1];
    if core.len()<2{return None}
    let a=core[0];let b=core[1];
    let c=core[core.len()-2];let d=core[core.len()-1];
    let t=2.*pitch;
    let length_start=(a[0]-b[0]).abs()+(a[2]-b[2]).abs();
    let length_end=(c[0]-d[0]).abs()+(c[2]-d[2]).abs();
    let first_leg=length_start>=3.*pitch;
    let last_leg=length_end>=3.*pitch;
    if !first_leg&&!last_leg{return None}
    let along=|a:P,b:P,t:f64,y:f64|->P{
        let l=(a[0]-b[0]).abs()+(a[2]-b[2]).abs();
        let f=if l<=EPS{0.}else{t/l};
        [a[0]+(b[0]-a[0])*f,y,a[2]+(b[2]-a[2])*f]
    };
    for (low_first,low_last) in [(true,true),(false,true),(true,false)]{
        if low_first&&!first_leg||low_last&&!last_leg{continue}
        if low_first&&low_last&&core.len()==2&&length_start<5.*pitch{continue}
        let mut path=Vec::<P>::new();
        path.push(w.points[0]);
        if low_first{
            path.push([a[0],first,a[2]]);
            let low=along(a,b,t,first);
            path.push(low);
            path.push([low[0],a[1],low[2]]);
        }else{path.push(a)}
        if core.len()>2{
            path.extend(core.iter().skip(1).take(core.len()-2).copied());
        }
        if low_last{
            let high=along(d,c,t,d[1]);
            path.push(high);
            path.push([high[0],first,high[2]]);
            path.push([d[0],first,d[2]]);
        }else{path.push(d)}
        path.push(*w.points.last().unwrap());
        let mut candidate=w.clone();
        candidate.points=simplify(path);
        if full_valid(boards,obstacles,occupied,
            &candidate,settings.clearance_mm){return Some(candidate)}
    }
    None
}
fn direct_at_level(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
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
                return Some(if level>0{
                    settle_elevated_ends(boards,obstacles,occupied,settings,&candidate)
                        .unwrap_or(candidate)
                }else{candidate})
            }
        }
    }
    None
}
#[cfg(test)]
fn straightforward(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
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
/// Search full board-width and board-height corridors before accepting an
/// elevated shortcut. Five-pitch offsets miss simple valid perimeter routes
/// on larger perfboards. Rank inexpensive geometric proposals first, then
/// apply the exact conductor and component collision validator.
fn dogleg_at_level(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str,
    level:usize)->Option<Wire>{
    if level>=available_levels(settings){return None}
    let mut best:Option<(f64,Wire)>=None;
    for face in faces(settings,seed){
        let sa=anchor_point(boards,&Anchor{face,..from.clone()})?;
        let sb=anchor_point(boards,&Anchor{face,..to.clone()})?;
        let y=max_y(boards,face,level,settings);
        let s=[sa[0],y,sa[2]];let t=[sb[0],y,sb[2]];
        // All real hole-aligned lanes plus the outer four-pitch margins.
        // These include paths beyond either terminal's five nearest cells.
        let (xs,zs)=grid(boards,sa,sb);
        let mut options=Vec::<(f64,Vec<P>)>::new();
        for x in xs{
            if (x-sa[0]).abs()<EPS||(x-sb[0]).abs()<EPS{continue}
            let points=vec![s,[x,y,sa[2]],[x,y,sb[2]],t];
            let distance=2.*(x-sa[0]).abs().min((x-sb[0]).abs())+
                (sa[0]-sb[0]).abs()+(sa[2]-sb[2]).abs();
            options.push((distance,points));
        }
        for z in zs{
            if (z-sa[2]).abs()<EPS||(z-sb[2]).abs()<EPS{continue}
            let points=vec![s,[sa[0],y,z],[sb[0],y,z],t];
            let distance=2.*(z-sa[2]).abs().min((z-sb[2]).abs())+
                (sa[0]-sb[0]).abs()+(sa[2]-sb[2]).abs();
            options.push((distance,points));
        }
        options.sort_by(|a,b|a.0.total_cmp(&b.0));
        for (_,points) in options{
            let Some(w)=wire(boards,from,to,face,points,id,settings.diameter_mm)
                else{continue};
            let length=wire_length(&w);
            let turns=w.points.len().saturating_sub(2) as f64;
            let score=length+turns*(0.6+settings.weights.bends/100.*2.4);
            if best.as_ref().is_some_and(|(cost,_)|score>=*cost){continue}
            if full_valid(boards,obstacles,occupied,&w,settings.clearance_mm){
                best=Some((score,w));
            }
        }
    }
    best.map(|(_,w)|w)
}
/// A cheap three-turn planar corridor can skirt a cluster of small wires
/// without any unnecessary vertical climbing. Pick near-terminal lanes for
/// its first and last legs, including the board edges, and try shortest
/// candidates first. Multi-obstacle shapes still belong to the full A*.
fn contour_three_turn(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str)->Option<Wire>{
    if available_levels(settings)==0{return None}
    for face in faces(settings,seed){
        let sa=anchor_point(boards,&Anchor{face,..from.clone()})?;
        let sb=anchor_point(boards,&Anchor{face,..to.clone()})?;
        let y=max_y(boards,face,0,settings);
        let s=[sa[0],y,sa[2]];let t=[sb[0],y,sb[2]];
        let (xs,zs)=grid(boards,sa,sb);
        let lanes=|coords:&[f64],reference:f64|->Vec<f64>{
            let mut sorted=coords.to_vec();
            sorted.sort_by(|a,b|
                (a-reference).abs().total_cmp(&(b-reference).abs()));
            // Six nearby lanes in either direction, plus outer lanes for
            // routing around a long obstacle rather than over it.
            let mut choice=sorted.into_iter().take(13).collect::<Vec<_>>();
            if let (Some(lo),Some(hi))=(coords.first(),coords.last()){
                choice.push(*lo);choice.push(*hi);
            }
            choice.sort_by(f64::total_cmp);
            choice.dedup_by(|a,b|(*a-*b).abs()<EPS);
            choice
        };
        let near_sx=lanes(&xs,sa[0]);
        let near_sz=lanes(&zs,sa[2]);
        let near_tx=lanes(&xs,sb[0]);
        let near_tz=lanes(&zs,sb[2]);
        let mut options=Vec::<(f64,Vec<P>)>::new();
        for &x in &near_sx{
            for &z in &near_tz{
                if (x-sa[0]).abs()<EPS||(z-sb[2]).abs()<EPS{continue}
                let path=vec![s,[x,y,sa[2]],[x,y,z],[sb[0],y,z],t];
                let length=path.windows(2).map(|p|d(p[0],p[1])).sum::<f64>();
                options.push((length,path));
            }
        }
        for &z in &near_sz{
            for &x in &near_tx{
                if (z-sa[2]).abs()<EPS||(x-sb[0]).abs()<EPS{continue}
                let path=vec![s,[sa[0],y,z],[x,y,z],[x,y,sb[2]],t];
                let length=path.windows(2).map(|p|d(p[0],p[1])).sum::<f64>();
                options.push((length,path));
            }
        }
        options.sort_by(|a,b|a.0.total_cmp(&b.0));
        // One candidate is always validated with production collision rules.
        // Keeping this an inexpensive probe avoids starving other nets.
        for (_,points) in options.into_iter().take(
            if settings.deep_search{160}else{72}){
            let Some(w)=wire(boards,from,to,face,points,id,settings.diameter_mm)
                else{continue};
            if full_valid(boards,obstacles,occupied,&w,settings.clearance_mm){
                return Some(w)
            }
        }
    }
    None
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
    // With quarter-turn boards, each axis depends on only one lattice
    // coordinate. Scanning the columns and rows separately gives exactly
    // the same search lanes as the Cartesian product, in O(C+R) rather
    // than O(C*R). This matters when probing many contour alternatives.
    for board in boards{
        for i in 0..board.columns{
            let [x,z]=board.xz(&Hole{column:i,row:0});
            xs.push(x);zs.push(z);
        }
        for j in 0..board.rows{
            let [x,z]=board.xz(&Hole{column:0,row:j});
            xs.push(x);zs.push(z);
        }
    }
    xs.sort_by(f64::total_cmp);xs.dedup_by(|x,y|(*x-*y).abs()<EPS);
    zs.sort_by(f64::total_cmp);zs.dedup_by(|x,y|(*x-*y).abs()<EPS);
    (xs,zs)
}
fn maze(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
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
        let bend=0.6+settings.weights.bends/100.*2.4;
        // Both upward and downward transitions cost construction effort.
        // Remaining at a higher level also costs per horizontal millimetre,
        // so a long clear corridor rewards returning to board height.
        // The fixed transition cost prevents small, wavy oscillations.
        let rise=3.+settings.weights.levels/100.*5.;
        let descend=2.+settings.weights.levels/100.*3.;
        let elevated_travel=0.85+settings.weights.levels/100.*1.0;
        let length_weight=1.+settings.weights.length/200.;
        let cap=if levels==1 {
            if settings.deep_search{75_000}else{12_000}
        }else if settings.deep_search{350_000}else{26_000};
        let mut best:Option<(f64,Wire)>=None;
        for iteration in 0..cap{
            if iteration%256==0{
                shared.nodes.fetch_add(256,Ordering::Relaxed);
                if !shared.active(){break}
                if iteration%2048==0{shared.progress("searching",0,None);}
            }
            let Some(Heap{cost,g,s})=heap.pop()else{break};
            // A target reached at an elevated level is not automatically
            // the best route. Keep exploring while the A* lower bound can
            // still improve the total cost, including final descent.
            if best.as_ref().is_some_and(|(v,_)|cost+EPS>=*v){break}
            if g>distance.get(&s).copied().unwrap_or(f64::INFINITY)+EPS{continue}
            if s.ix==tx&&s.iz==tz{
                let mut poly=vec![coord(s)];let mut cur=s;
                while let Some(p)=previous.get(&cur){
                    cur=*p;poly.push(coord(cur));
                }
                poly.reverse();
                if let Some(w)=wire(boards,from,to,face,poly,id,settings.diameter_mm){
                    if full_valid(boards,obstacles,occupied,&w,settings.clearance_mm){
                        let terminal_cost=(coord(s)[1]-target[1]).abs()*length_weight+
                            s.level as f64*(descend+2.*bend);
                        let total=g+terminal_cost;
                        if best.as_ref().is_none_or(|(prior,_)|total<*prior){
                            best=Some((total,w));
                        }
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
                let transition=if s.dir!=dir{bend}else{0.};
                let lift=if dl>0{rise}else if dl<0{descend}else{0.};
                let high_run=if dir!=2{
                    delta*s.level as f64*elevated_travel
                }else{0.};
                let new_g=g+delta*length_weight+
                    transition+lift+high_run;
                if new_g+EPS>=distance.get(&next).copied().unwrap_or(f64::INFINITY){continue}
                distance.insert(next,new_g);
                previous.insert(next,s);
                heap.push(Heap{cost:new_g+h(next)*length_weight,g:new_g,s:next});
            }
        }
        if let Some((_,w))=best{return Some(w)}
    }
    None
}
fn preferred_flat_route(boards:&[Board],obstacles:&[Box3],
    occupied:&[Wire],settings:&Settings,from:&Anchor,to:&Anchor,
    seed:u64,id:&str)->Option<Wire>{
    direct_at_level(boards,obstacles,occupied,settings,from,to,seed,id,0)
        .or_else(||dogleg_at_level(boards,obstacles,occupied,
            settings,from,to,seed,id,0))
}
/// A wire may rise only over an obstruction and return to board height
/// for a sustained clear run. These direct aligned candidates avoid the
/// excessive cost of invoking 3D A* for every straightforward overpass.
fn rise_cross_settle(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str)->Option<Wire>{
    if available_levels(settings)<2{return None}
    let pitch=boards.iter().map(|b|b.pitch_mm).fold(f64::INFINITY,f64::min);
    if !pitch.is_finite()||pitch<=EPS{return None}
    for face in faces(settings,seed){
        if from.board_id!=to.board_id{continue}
        let a=anchor_point(boards,&Anchor{face,..from.clone()})?;
        let b=anchor_point(boards,&Anchor{face,..to.clone()})?;
        let straight_x=(a[2]-b[2]).abs()<EPS;
        let straight_z=(a[0]-b[0]).abs()<EPS;
        if !straight_x&&!straight_z{continue}
        let distance=(a[0]-b[0]).abs()+(a[2]-b[2]).abs();
        // Leave at least two pitches of low wire either side of a lift.
        // This is intentional hysteresis, not a repeated one-hole wave.
        // Cap the cheap pass. The deeper grid search remains responsible
        // for arbitrary long-span routing and precision obstacle weaving.
        let steps=((distance/pitch).floor() as usize).min(16);
        if steps<6{continue}
        let low=max_y(boards,face,0,settings);
        for level in 1..available_levels(settings).min(3){
            let high=max_y(boards,face,level,settings);
            let coord=|index:usize,y:f64|->P{
                let t=index as f64/steps as f64;
                [a[0]+(b[0]-a[0])*t,y,a[2]+(b[2]-a[2])*t]
            };
            // Try the smallest elevated section first, with no more than
            // 2*board cells of height changes in a short corridor.
            for elevated_steps in 2..=steps-4{
                for takeoff in 2..=steps-2-elevated_steps{
                    let landing=takeoff+elevated_steps;
                    let points=vec![
                        coord(0,low),coord(takeoff,low),
                        coord(takeoff,high),coord(landing,high),
                        coord(landing,low),coord(steps,low),
                    ];
                    let Some(w)=wire(boards,from,to,face,points,id,
                        settings.diameter_mm)else{continue};
                    if full_valid(boards,obstacles,occupied,
                        &w,settings.clearance_mm){return Some(w)}
                }
            }
        }
    }
    None
}
/// Cheap global-sweep probe: test uncomplicated paths without entering A*.
/// Running it across every net first avoids exhausting the search budget on
/// 24 unrouteable near-neighbor pairs while missing a trivial later pair.
fn quick_route(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str)->Option<Wire>{
    preferred_flat_route(boards,obstacles,occupied,settings,from,to,seed,id)
        .or_else(||contour_three_turn(boards,obstacles,occupied,
            settings,from,to,seed,id))
        .or_else(||rise_cross_settle(boards,obstacles,occupied,
            settings,from,to,seed,id))
        .or_else(||(1..available_levels(settings)).find_map(|level|
            direct_at_level(boards,obstacles,occupied,settings,
                from,to,seed,id,level)))
}
fn route_one(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
    settings:&Settings,from:&Anchor,to:&Anchor,seed:u64,id:&str,
    shared:&Shared)->Option<Wire>{
    // Low board-hugging routes first, then obstacle-local overpasses.
    // A permanent elevated run is a fallback, not an early preferred path.
    preferred_flat_route(boards,obstacles,occupied,settings,from,to,seed,id)
        .or_else(||contour_three_turn(boards,obstacles,occupied,
            settings,from,to,seed,id))
        .or_else(||rise_cross_settle(boards,obstacles,occupied,
            settings,from,to,seed,id))
        .or_else(||maze(boards,obstacles,occupied,
            settings,from,to,seed,id,shared,1)
            .filter(|w|{
                let a=w.points[0];let b=*w.points.last().unwrap();
                let direct=(a[0]-b[0]).abs()+(a[2]-b[2]).abs();
                wire_length(w)<=direct*1.8+16.
            }))
        .or_else(||maze(boards,obstacles,occupied,settings,
            from,to,seed,id,shared,available_levels(settings)))
        .or_else(||(1..available_levels(settings)).find_map(|level|
            direct_at_level(boards,obstacles,occupied,
                settings,from,to,seed,id,level)))
}

fn bare_route(boards:&[Board],obstacles:&[Box3],occupied:&[Wire],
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
    for (dc,dr) in [(-1isize,0isize),(1,0),(0,-1),(0,1)]{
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
                    quick_route(&input.boards,&input.obstacles,occupied,
                        &settings,from,&neighbour,seed,id)
                }else{
                    route_one(&input.boards,&input.obstacles,occupied,
                        &settings,from,&neighbour,seed,id,shared)
                }
            };
            let Some(mut result)=candidate else{continue};
            if !anchor_eq(from,&neighbour){result.points.push(target_point)}
            result.end=Endpoint::Connected{anchor:target};
            result.solder_bridge_start=Some(neighbour);
            if !full_valid(&input.boards,&input.obstacles,occupied,
              &result,input.settings.clearance_mm){continue}
            let cost=wire_length(&result);
            if best.as_ref().is_none_or(|(score,_)|cost<*score){
                best=Some((cost,result));
            }
        }
    }
    best.map(|(_,w)|w)
}
/// Preferred techniques lead most searches, while other searches deliberately
/// explore construction alternatives rather than stopping on the first type.
fn technique_schedule(settings:&Settings,seed:u64)->Vec<String>{
    let order=if settings.technique_order.is_empty(){
        default_techniques()
    }else{settings.technique_order.clone()};
    let shift=(if order.len()<2{0}else if settings.deep_search{
        match seed%8{0..=3=>0,4..=5=>1,_=>2}
    }else{
        match seed%12{0..=8=>0,9..=10=>1,_=>2}
    })%order.len();
    order.iter().cycle().skip(shift).take(order.len()).cloned().collect()
}
fn connect_method(input:&Request,occupied:&[Wire],from:&Anchor,to:&Anchor,
    seed:u64,id:&str,quick:bool,shared:&Shared,net_id:&str)->Option<Wire>{
    for method in technique_schedule(&input.settings,seed){
        let result=match method.as_str(){
            "bareWire"=>bare_route(&input.boards,&input.obstacles,occupied,
                &input.settings,from,to,seed,id),
            "solderBridge"=>bridge_route(input,occupied,from,to,seed,id,
                quick,shared,net_id),
            "sharedJoint"=>if quick{
                quick_route(&input.boards,&input.obstacles,occupied,
                    &input.settings,from,to,seed,id)
            }else{
                route_one(&input.boards,&input.obstacles,occupied,
                    &input.settings,from,to,seed,id,shared)
            },
            _=>None,
        };
        if result.is_some(){return result}
    }
    None
}
fn signature(wires:&[Routed])->String{
    let mut parts=wires.iter().map(|r|{
        let w=&r.wire;format!("{}:{}:{}:{}:{:?}:{:?}:{:?}",r.net,w.start.board_id,
           w.start.hole.column,w.start.hole.row,w.points,w.construction,w.solder_bridge_start)
    }).collect::<Vec<_>>();
    parts.sort();parts.join("|")
}
// Route extensions may start on an intermediate pad created by a previous
// solder bridge. Count connectivity transitively, not just wires whose two
// endpoints happen to be original KiCad terminals.
#[derive(Default)]
struct ElectricalGroups{
    parents:Vec<usize>,
    sites:HashMap<(String,usize,usize),usize>,
}
impl ElectricalGroups{
    fn node(&mut self,anchor:&Anchor)->usize{
        let key=(anchor.board_id.clone(),anchor.hole.column,anchor.hole.row);
        if let Some(&index)=self.sites.get(&key){return index}
        let index=self.parents.len();
        self.parents.push(index);self.sites.insert(key,index);index
    }
    fn root(&self,mut index:usize)->usize{
        while self.parents[index]!=index{index=self.parents[index]}
        index
    }
    fn join(&mut self,a:usize,b:usize){
        let root_a=self.root(a);let root_b=self.root(b);
        if root_a!=root_b{self.parents[root_b]=root_a}
    }
    fn join_anchors(&mut self,anchors:&[Anchor]){
        let mut iter=anchors.iter();
        let Some(first)=iter.next()else{return};
        let base=self.node(first);
        for anchor in iter{let next=self.node(anchor);self.join(base,next)}
    }
}
fn assess(input:&Request,wires:&[Routed])->Plan{
    let mut sides=HashSet::new();let mut levels:HashMap<Face,HashSet<i64>>=HashMap::new();
    let mut transitions=HashMap::<String,HashSet<Face>>::new();
    let mut length=0.;let mut bends=0;
    let mut elevated_level_cost=0.;
    let mut elevated_run_cost=0.;
    let mut method_cost=0.;
    for route in wires{
        let w=&route.wire;sides.insert(w.start.face);
        let kind=if w.solder_bridge_start.is_some(){"solderBridge"}
          else if w.construction.as_deref()==Some("bareWire"){"bareWire"}
          else{"sharedJoint"};
        let rank=input.settings.technique_order.iter().position(|m|m==kind)
          .unwrap_or_else(||default_techniques().iter().position(|m|m==kind).unwrap_or(2));
        method_cost+=rank as f64*12.;
        length+=w.points.windows(2).map(|p|d(p[0],p[1])).sum::<f64>();
        bends+=w.points.len().saturating_sub(2);
        // Using a higher elevation is still an assembly cost when a wire
        // uses only that one level. Distinct-level counts alone miss it.
        let first_level=max_y(&input.boards,w.start.face,0,&input.settings);
        let step=(input.settings.diameter_mm+2.*input.settings.clearance_mm)
            .max(0.78);
        let surface=anchor_point(&input.boards,&w.start)
            .map(|p|p[1]).unwrap_or(0.);
        let max_extra=w.points.iter().skip(1)
            .take(w.points.len().saturating_sub(2))
            .filter(|p|(p[1]-surface).abs()>EPS)
            .map(|p|((p[1]-first_level).abs()/step).round() as usize)
            .max().unwrap_or(0);
        // A modest lower-level detour is easier to build than lifting a
        // straight run to the next height. Charge for elevation even when
        // only one physical level is used.
        elevated_level_cost+=max_extra as f64*(12.+input.settings.weights.levels*2.0);
        // Long unsupported overpasses are physically harder to assemble.
        // A return to board clearance should win when it gives a sustained
        // level-zero run, not after a single pad pitch.
        for span in w.points.windows(2){
            let horizontal=(span[0][0]-span[1][0]).abs()+
                (span[0][2]-span[1][2]).abs();
            if horizontal<EPS{continue}
            let middle=(span[0][1]+span[1][1])/2.;
            let extra=((middle-first_level).abs()/step).round() as usize;
            elevated_run_cost+=horizontal*extra as f64*
                (2.+input.settings.weights.levels*0.03);
        }
        for p in w.points.iter().skip(1).take(w.points.len().saturating_sub(2))
          .filter(|p|(p[1]-surface).abs()>EPS){
            levels.entry(w.start.face).or_default().insert((p[1]*100.).round() as i64);
        }
        for a in w.anchors(){
            transitions.entry(format!("{}:{}:{}",a.board_id,a.hole.column,a.hole.row))
               .or_default().insert(w.start.face);
        }
    }
    let mut completed=0;let mut unrouted=Vec::new();
    for (n,net) in input.nets.iter().enumerate(){
        let mut connectivity=ElectricalGroups::default();
        for group in &net.groups{connectivity.join_anchors(group)}
        // Include all generated contact sites, including pads only introduced
        // by a bridge that were not terminals in the original net graph.
        for route in wires.iter().filter(|r|r.net==n){
            connectivity.join_anchors(&route.wire.anchors());
        }
        let nsets=net.groups.iter().filter_map(|group|
            group.first().map(|anchor|{
                let node=connectivity.node(anchor);
                connectivity.root(node)
            })).collect::<HashSet<_>>().len();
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
    let w=&input.settings.weights;
    let score=remaining as f64*1_000_000.+
        stats.sides.saturating_sub(1) as f64*w.sides*3.+
        stats.levels.saturating_sub(1) as f64*w.levels*1.7+
        elevated_level_cost+elevated_run_cost+method_cost+
        bends as f64*w.bends*0.48+
        stats.transitions as f64*w.transitions*2.2+
        length*w.length*0.045;
    Plan{wires:wires.to_vec(),remaining,score,stats,signature:signature(wires),unrouted_nets:unrouted}
}
fn candidate(p:&Plan,seed:u64)->Candidate{
    Candidate{id:format!("rust-{}-{}",seed,p.signature.len()),
        wires:p.wires.iter().map(|r|r.wire.clone()).collect(),
        stats:p.stats.clone(),score:p.score,unrouted_nets:p.unrouted_nets.clone(),
        signature:p.signature.clone()}
}
// A route starts as an electrical tree, not as a sequence of wire guesses.
// Terminal nodes represent whole electrically connected groups; fork nodes
// represent deliberate shared physical contacts on unused board pads.
#[derive(Clone)]
struct TopologyNode {
    net:usize,
    anchors:Vec<Anchor>,
    terminal:bool,
}
#[derive(Clone,Copy)]
struct TopologyEdge {net:usize,a:usize,b:usize}
#[derive(Clone,Default)]
struct Topology {
    nodes:Vec<TopologyNode>,
    edges:Vec<TopologyEdge>,
}
fn topo_root(parent:&[usize],mut i:usize)->usize{
    while parent[i]!=i{i=parent[i]}
    i
}
fn planar_distance(boards:&[Board],a:&Anchor,b:&Anchor)->f64{
    match (anchor_point(boards,a),anchor_point(boards,b)){
        (Some(a),Some(b))=>(a[0]-b[0]).abs()+(a[2]-b[2]).abs(),
        _=>f64::INFINITY,
    }
}
fn node_distance(boards:&[Board],a:&TopologyNode,b:&TopologyNode)->f64{
    a.anchors.iter().flat_map(|x|b.anchors.iter().map(move |y|
        planar_distance(boards,x,y))).fold(f64::INFINITY,f64::min)
}
fn closest_pair(boards:&[Board],a:&TopologyNode,b:&TopologyNode)
    ->Option<(Anchor,Anchor)>{
    let mut best:Option<(f64,Anchor,Anchor)>=None;
    for x in &a.anchors{
        for y in &b.anchors{
            if x.board_id!=y.board_id{continue}
            let cost=planar_distance(boards,x,y);
            if best.as_ref().is_none_or(|(v,_,_)|cost<*v){
                best=Some((cost,x.clone(),y.clone()));
            }
        }
    }
    best.map(|(_,a,b)|(a,b))
}
fn reserved_pad(a:&Anchor)->(String,usize,usize){
    (a.board_id.clone(),a.hole.column,a.hole.row)
}
fn fork_pad(input:&Request,a:&Anchor,b:&Anchor,seed:u64,
    reserved:&HashSet<(String,usize,usize)>)->Option<Anchor>{
    if a.board_id!=b.board_id{return None}
    let board=input.boards.iter().find(|board|board.id==a.board_id)?;
    let p=board.xz(&a.hole);let q=board.xz(&b.hole);
    let (wx,wz)=((p[0]+q[0])*0.5,(p[1]+q[1])*0.5);
    let (dx,dz)=(wx-board.position_mm[0],wz-board.position_mm[1]);
    let (lx,lz)=match board.rotation_quarter_turns%4{
        1=>(-dz,dx),2=>(-dx,-dz),3=>(dz,-dx),_=>(dx,dz),
    };
    let column=(lx/board.pitch_mm+(board.columns as f64-1.)*0.5).round() as isize;
    let row=(lz/board.pitch_mm+(board.rows as f64-1.)*0.5).round() as isize;
    let mut possible=Vec::<(f64,Anchor)>::new();
    for radius in [3isize,7]{
        for dr in -radius..=radius{
            for dc in -radius..=radius{
                let col=column+dc;let r=row+dr;
                if col<0||r<0||col>=board.columns as isize||
                    r>=board.rows as isize{continue}
                let site=Anchor{board_id:board.id.clone(),
                    hole:Hole{column:col as usize,row:r as usize},face:Face::Bottom};
                let key=reserved_pad(&site);
                if reserved.contains(&key)||
                    input.pin_pads.iter().any(|pad|
                        pad.board_id==site.board_id&&pad.hole==site.hole)||
                    input.existing_wires.iter().any(|wire|
                        wire.anchors().iter().any(|anchor|anchor_eq(anchor,&site))){continue}
                let pos=board.xz(&site.hole);
                let mut cost=(pos[0]-wx).abs()+(pos[1]-wz).abs();
                let y=-board.thickness_mm-0.06;
                if input.obstacles.iter().any(|obs|
                    pos[0]>=obs.min[0]-0.5&&pos[0]<=obs.max[0]+0.5&&
                    pos[1]>=obs.min[2]-0.5&&pos[1]<=obs.max[2]+0.5&&
                    y>=obs.min[1]-0.5&&y<=obs.max[1]+0.5){cost+=board.pitch_mm*20.}
                possible.push((cost,site));
            }
        }
        if possible.len()>=4{break}
    }
    possible.sort_by(|a,b|a.0.total_cmp(&b.0));
    possible.dedup_by(|a,b|anchor_eq(&a.1,&b.1));
    let sample=possible.len().min(4);
    if sample==0{None}else{Some(possible[(seed as usize)%sample].1.clone())}
}
fn plan_topology(input:&Request,seed:u64)->Topology{
    let mut result=Topology::default();
    let mut reserved=HashSet::<(String,usize,usize)>::new();
    for (net_index,net) in input.nets.iter().enumerate(){
        let mut terminals=Vec::new();
        for group in &net.groups{
            if group.is_empty(){continue}
            let index=result.nodes.len();
            result.nodes.push(TopologyNode{
                net:net_index,anchors:group.clone(),terminal:true,
            });
            terminals.push(index);
        }
        if terminals.len()<2{continue}
        let mode=seed%6;
        let mut pending=terminals.clone();
        let mut hubs=Vec::new();
        let mut created=0usize;
        // Place physical forks BEFORE searching any conductor. In particular,
        // they are not contingent on a successful solder-bridge wire.
        if mode!=0&&terminals.len()>=3{
            while pending.len()>2{
                let position=((seed as usize).wrapping_add(created*7))%pending.len();
                let left=pending.remove(position);
                let mut choices=pending.iter().enumerate().filter_map(|(index,&right)|{
                    closest_pair(&input.boards,&result.nodes[left],&result.nodes[right])
                        .map(|(a,b)|(node_distance(&input.boards,
                            &result.nodes[left],&result.nodes[right]),index,right,a,b))
                }).collect::<Vec<_>>();
                choices.sort_by(|a,b|a.0.total_cmp(&b.0));
                if choices.is_empty(){hubs.push(left);continue}
                let choice=((seed as usize/6)+created)%choices.len().min(3);
                let (_,position,right,a,b)=choices.remove(choice);
                let Some(site)=fork_pad(input,&a,&b,seed+created as u64,
                    &reserved)else{hubs.push(left);continue};
                pending.remove(position);
                reserved.insert(reserved_pad(&site));
                let fork=result.nodes.len();
                result.nodes.push(TopologyNode{
                    net:net_index,anchors:vec![site],terminal:false,
                });
                result.edges.push(TopologyEdge{net:net_index,a:left,b:fork});
                result.edges.push(TopologyEdge{net:net_index,a:right,b:fork});
                hubs.push(fork);
                created+=1;
                if mode==1&&created>=1{break}
                if mode==3&&created>=terminals.len()/5+1{break}
            }
        }
        hubs.extend(pending);
        // Kruskal backbone with physical fork capacity included in its node
        // degree. Every terminal group belongs to exactly one planned tree.
        let mut degree=vec![0usize;result.nodes.len()];
        for edge in result.edges.iter().filter(|e|e.net==net_index){
            degree[edge.a]+=1;degree[edge.b]+=1;
        }
        let mut candidate_edges=Vec::<(f64,usize,usize)>::new();
        for (i,&a) in hubs.iter().enumerate(){
            for &b in hubs.iter().skip(i+1){
                let dist=node_distance(&input.boards,&result.nodes[a],&result.nodes[b]);
                if !dist.is_finite(){continue}
                let jitter=((seed.wrapping_mul(37)+a as u64*17+b as u64*23)%31)
                    as f64*0.05;
                candidate_edges.push((dist+jitter,a,b));
            }
        }
        candidate_edges.sort_by(|a,b|a.0.total_cmp(&b.0));
        let mut parent=(0..result.nodes.len()).collect::<Vec<_>>();
        for (_,a,b) in candidate_edges{
            let ra=topo_root(&parent,a);let rb=topo_root(&parent,b);
            if ra==rb||degree[a]>=4||degree[b]>=4{continue}
            result.edges.push(TopologyEdge{net:net_index,a,b});
            parent[rb]=ra;degree[a]+=1;degree[b]+=1;
        }
    }
    result
}
// Stage 2: materialize a complete topology on the board, retaining the
// actual electrical tree even when individual geometry probes fail.
struct Realized {
    plan:Plan,
    failed:Vec<usize>,
    costly:Vec<usize>,
}
fn route_cost(input:&Request,w:&Wire)->f64{
    let mut cost=wire_length(w)*0.08+
        w.points.len().saturating_sub(2) as f64*input.settings.weights.bends*0.32;
    let base=max_y(&input.boards,w.start.face,0,&input.settings);
    let step=(input.settings.diameter_mm+
        2.*input.settings.clearance_mm).max(0.78);
    let height=w.points.iter().skip(1)
        .take(w.points.len().saturating_sub(2))
        .map(|p|((p[1]-base).abs()/step).round() as usize)
        .max().unwrap_or(0);
    cost+=height as f64*(12.+input.settings.weights.levels*1.6);
    for span in w.points.windows(2){
        let horizontal=(span[0][0]-span[1][0]).abs()+
            (span[0][2]-span[1][2]).abs();
        if horizontal<EPS{continue}
        let average_y=(span[0][1]+span[1][1])/2.;
        let extra=((average_y-base).abs()/step).round() as usize;
        cost+=horizontal*extra as f64*
            (2.+input.settings.weights.levels*0.03);
    }
    let method=if w.solder_bridge_start.is_some(){"solderBridge"}
        else if w.construction.as_deref()==Some("bareWire"){"bareWire"}
        else{"sharedJoint"};
    let rank=input.settings.technique_order.iter().position(|v|v==method)
        .unwrap_or(2);
    cost+rank as f64*12.
}
fn route_edge(input:&Request,topology:&Topology,edge:&TopologyEdge,
    occupied:&[Wire],seed:u64,id:&str,shared:&Shared,
    complex:bool)->Option<Wire>{
    let a=&topology.nodes[edge.a];let b=&topology.nodes[edge.b];
    let mut contacts=Vec::<(f64,&Anchor,&Anchor)>::new();
    for from in &a.anchors{
        for to in &b.anchors{
            if anchor_eq(from,to){continue}
            let valid_pad=|site:&Anchor|!input.pin_pads.iter().any(|pad|
                pad.board_id==site.board_id&&pad.hole==site.hole&&
                pad.net_id!=input.nets[edge.net].id);
            if !valid_pad(from)||!valid_pad(to){continue}
            contacts.push((planar_distance(&input.boards,from,to),from,to));
        }
    }
    contacts.sort_by(|a,b|a.0.total_cmp(&b.0));
    let max_pairs=if complex{if input.settings.deep_search{3}else{2}}
        else if input.settings.deep_search{8}else{5};
    let mut best:Option<(f64,Wire)>=None;
    for (index,(_,from,to)) in contacts.iter().take(max_pairs).enumerate(){
        if !shared.active(){break}
        for variation in 0..(if !complex&&input.settings.deep_search{2}else{1}){
            if !shared.active(){break}
            let attempt_seed=seed.wrapping_add(index as u64*13+variation*3);
            let Some(w)=connect_method(input,occupied,from,to,attempt_seed,id,
                !complex,shared,&input.nets[edge.net].id)else{continue};
            let cost=route_cost(input,&w);
            if best.as_ref().is_none_or(|(prior,_)|cost<*prior){
                best=Some((cost,w));
            }
        }
    }
    best.map(|(_,w)|w)
}
fn prune_unproductive(input:&Request,routes:&[(usize,Routed)])->Vec<(usize,Routed)>{
    let mut useful=HashSet::<(usize,String,usize,usize)>::new();
    for (net_index,net) in input.nets.iter().enumerate(){
        let mut graph=ElectricalGroups::default();
        for group in &net.groups{graph.join_anchors(group)}
        for (_,route) in routes.iter().filter(|(_,r)|r.net==net_index){
            graph.join_anchors(&route.wire.anchors());
        }
        let mut counts=HashMap::<usize,usize>::new();
        for group in &net.groups{
            if let Some(anchor)=group.first(){
                let site=graph.node(anchor);let root=graph.root(site);
                *counts.entry(root).or_insert(0)+=1;
            }
        }
        for (_,route) in routes.iter().filter(|(_,r)|r.net==net_index){
            let anchor=&route.wire.start;
            let node=graph.node(anchor);
            let root=graph.root(node);
            if counts.get(&root).copied().unwrap_or(0)>=2{
                useful.insert((net_index,anchor.board_id.clone(),
                    anchor.hole.column,anchor.hole.row));
            }
        }
    }
    routes.iter().filter(|(_,r)|{
        let a=&r.wire.start;
        useful.contains(&(r.net,a.board_id.clone(),a.hole.column,a.hole.row))
    }).cloned().collect()
}
fn realize_topology(input:&Request,topology:&Topology,seed:u64,
    shared:&Shared)->Realized{
    let mut occupied=input.existing_wires.clone();
    let mut placed=Vec::<(usize,Routed)>::new();
    let mut failed=Vec::new();
    let mut costed=Vec::<(f64,usize)>::new();
    let mut order=(0..topology.edges.len()).collect::<Vec<_>>();
    // The full fork tree already exists. Materialize the short local legs
    // first, then the inter-fork backbone and long terminal connections.
    order.sort_by(|&i,&j|{
        let cost=|index:usize|{
            let e=&topology.edges[index];
            let distance=node_distance(&input.boards,
                &topology.nodes[e.a],&topology.nodes[e.b]);
            let fork=(!topology.nodes[e.a].terminal||
                !topology.nodes[e.b].terminal) as u8;
            distance+(fork as f64)*0.03+
                ((seed+index as u64*7)%11) as f64*0.06
        };
        cost(i).total_cmp(&cost(j))
    });
    for index in order{
        if !shared.active(){break}
        let edge=&topology.edges[index];
        shared.progress("searching",placed.len()+1,Some(&input.nets[edge.net].id));
        let id=format!("rust-fork-{}-{}-{}",seed,edge.net,index);
        if let Some(wire)=route_edge(input,topology,edge,&occupied,
            seed.wrapping_add(index as u64*29),&id,shared,false){
            let cost=route_cost(input,&wire);
            costed.push((cost,index));
            occupied.push(wire.clone());
            placed.push((index,Routed{net:edge.net,wire}));
        }else{
            failed.push(index);
        }
    }
    // Complete the inexpensive global pass BEFORE expanding any expensive
    // search maze. A difficult edge cannot starve an otherwise easy circuit.
    let retry_count=if input.settings.deep_search{5}else{2};
    let mut unresolved=Vec::new();
    let mut failed_iter=failed.into_iter();
    for index in failed_iter.by_ref().take(retry_count){
        if !shared.active(){unresolved.push(index);continue}
        let edge=&topology.edges[index];
        let id=format!("rust-fork-deep-{}-{}-{}",seed,edge.net,index);
        if let Some(wire)=route_edge(input,topology,edge,&occupied,
            seed.wrapping_add(index as u64*41+5),&id,shared,true){
            let cost=route_cost(input,&wire);
            costed.push((cost,index));
            occupied.push(wire.clone());
            placed.push((index,Routed{net:edge.net,wire}));
        }else{unresolved.push(index)}
    }
    // Keep unsolved edges past the A* probe cap in topology feedback.
    let mut all_unresolved=unresolved;
    // Unattempted edges still feed back into the next topology mutation.
    all_unresolved.extend(failed_iter);
    costed.sort_by(|a,b|b.0.total_cmp(&a.0));
    let placed=prune_unproductive(input,&placed);
    Realized{
        plan:assess(input,&placed.iter().map(|(_,r)|r.clone()).collect::<Vec<_>>()),
        failed:all_unresolved,
        costly:costed.into_iter().map(|(_,index)|index).collect(),
    }
}
// Stage 3: use geometry failures and expensive physical paths to revise
// existing fork locations or replace a tree edge. This is feedback-driven
// topology optimization, not a solder-bridge-specific routing fallback.
fn refine_topology(input:&Request,topology:&Topology,feedback:&Realized,
    seed:u64)->Topology{
    let mut next=topology.clone();
    let focus=if !feedback.failed.is_empty(){
        feedback.failed[(seed as usize)%feedback.failed.len()]
    }else if !feedback.costly.is_empty(){
        feedback.costly[(seed as usize)%feedback.costly.len().min(3)]
    }else{return next};
    let edge=next.edges[focus];
    let candidates=[edge.a,edge.b];
    for &node in &candidates{
        if next.nodes[node].terminal{continue}
        let old=next.nodes[node].anchors[0].clone();
        let Some(board)=input.boards.iter().find(|board|board.id==old.board_id)
            else{continue};
        let mut options=Vec::<(f64,Anchor)>::new();
        for (dc,dr) in [(-2isize,0isize),(-1,0),(1,0),(2,0),
            (0,-2),(0,-1),(0,1),(0,2),(-1,-1),(-1,1),(1,-1),(1,1)]{
            let c=old.hole.column as isize+dc;
            let r=old.hole.row as isize+dr;
            if c<0||r<0||c>=board.columns as isize||
                r>=board.rows as isize{continue}
            let pad=Anchor{board_id:old.board_id.clone(),
                hole:Hole{column:c as usize,row:r as usize},face:old.face};
            if input.pin_pads.iter().any(|pin|pin.board_id==pad.board_id&&
                pin.hole==pad.hole)||
                input.existing_wires.iter().any(|wire|wire.anchors().iter()
                    .any(|anchor|anchor_eq(anchor,&pad)))||
                next.nodes.iter().enumerate().any(|(i,n)|i!=node&&
                    n.anchors.iter().any(|anchor|anchor_eq(anchor,&pad))){continue}
            let mut cost=0.;
            for e in next.edges.iter().filter(|e|e.a==node||e.b==node){
                let other=if e.a==node{e.b}else{e.a};
                let neighbour=&next.nodes[other];
                let spatial=neighbour.anchors.iter()
                    .map(|a|planar_distance(&input.boards,&pad,a))
                    .fold(f64::INFINITY,f64::min);
                cost+=spatial*if e.a==edge.a&&e.b==edge.b{1.6}else{1.};
            }
            options.push((cost,pad));
        }
        if options.is_empty(){continue}
        options.sort_by(|a,b|a.0.total_cmp(&b.0));
        let index=(seed as usize)%options.len().min(4);
        next.nodes[node].anchors=vec![options[index].1.clone()];
        return next
    }
    // The failing link may not touch a fork. Remove that proposed tree edge,
    // then search a new connection across its two resulting components.
    let mut parents=(0..next.nodes.len()).collect::<Vec<_>>();
    let mut degree=vec![0usize;next.nodes.len()];
    for (i,e) in next.edges.iter().enumerate(){
        if i==focus{continue}
        let a=topo_root(&parents,e.a);let b=topo_root(&parents,e.b);
        parents[b]=a;degree[e.a]+=1;degree[e.b]+=1;
    }
    let mut alternatives=Vec::<(f64,usize,usize)>::new();
    for (i,a) in next.nodes.iter().enumerate(){
        if a.net!=edge.net||degree[i]>=4{continue}
        for (j,b) in next.nodes.iter().enumerate().skip(i+1){
            if b.net!=edge.net||degree[j]>=4||
                topo_root(&parents,i)==topo_root(&parents,j){continue}
            if (i==edge.a&&j==edge.b)||(i==edge.b&&j==edge.a){continue}
            let dist=node_distance(&input.boards,a,b);
            if dist.is_finite(){alternatives.push((dist,i,j))}
        }
    }
    alternatives.sort_by(|a,b|a.0.total_cmp(&b.0));
    if !alternatives.is_empty(){
        let choice=(seed as usize)%alternatives.len().min(8);
        let (_,a,b)=alternatives[choice];
        next.edges[focus]=TopologyEdge{net:edge.net,a,b};
    }
    next
}
fn search_topologies(input:&Request,seed:u64,shared:&Shared)->Plan{
    let mut topology=plan_topology(input,seed);
    let mut result=realize_topology(input,&topology,seed,shared);
    let mut best=result.plan.clone();
    // Publish a useful partial result before optional local refinement,
    // so deep search never delays every candidate until budget expiry.
    offer(shared,best.clone(),seed);
    let passes=if input.settings.deep_search{4}else{2};
    for pass in 0..passes{
        if !shared.active(){break}
        let mutated=refine_topology(input,&topology,&result,
            seed.wrapping_add(pass as u64*17+1));
        let attempted=realize_topology(input,&mutated,
            seed.wrapping_mul(11).wrapping_add(pass as u64*53+7),shared);
        let improved=attempted.plan.remaining<best.remaining||
            (attempted.plan.remaining==best.remaining&&
             attempted.plan.score<best.score);
        // Competing local topology revisions are genuine alternatives,
        // even when they are not the final winner of this search attempt.
        offer(shared,attempted.plan.clone(),
            seed.wrapping_add(pass as u64*131+1));
        if improved{best=attempted.plan.clone()}
        // Continue the local refinement from accepted changes, with a
        // small exploratory escape probability to avoid a fixed topology.
        if improved||pass==0&&seed%3==0{
            topology=mutated;result=attempted;
        }
    }
    best
}
fn offer(shared:&Shared,p:Plan,seed:u64){
    if p.wires.is_empty(){return}
    let mut top=match shared.top.lock(){Ok(g)=>g,Err(_)=>return};
    if top.iter().any(|o|o.signature==p.signature){return}
    let qualifies=top.len()<shared.limit||
        top.iter().any(|o|p.remaining<o.remaining||
            (p.remaining==o.remaining&&p.score<o.score));
    if !qualifies{return}
    let c=candidate(&p,seed);
    top.push(p);
    top.sort_by(|a,b|a.remaining.cmp(&b.remaining)
        .then_with(||a.score.total_cmp(&b.score)));
    top.truncate(shared.limit);
    drop(top);
    let _=shared.app.emit("routing:native-candidate",
        CandidateEvent{request_id:shared.request_id,candidate:c});
}
pub fn solve(input:Request,app:AppHandle,token:Arc<AtomicU64>,run_id:u64)->ResultSet{
    let start=Instant::now();
    let budget_ms=input.settings.budget_seconds.clamp(5,3600)*1000;
    let requested=input.nets.iter().map(|n|n.groups.len().saturating_sub(1)).sum();
    let shared=Shared{
        top:Arc::new(Mutex::new(Vec::new())),attempts:Arc::new(AtomicU64::new(0)),
        nodes:Arc::new(AtomicU64::new(0)),last_emit:Arc::new(AtomicU64::new(0)),
        deadline:start+Duration::from_millis(budget_ms),start,
        token,run_id,app,request_id:input.request_id,budget_ms,
        requested,limit:input.settings.alternatives.clamp(1,10),
    };
    if requested==0{return ResultSet{
        candidates:vec![],missing_contacts:vec![],limited:false,
        reason:Some("No disconnected physical nets in this routing scope.".to_owned()),attempts:0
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
                    // Parallel workers explore complete electrical trees
                    // and then physically reroute/refine their fork locations.
                    let p=search_topologies(request,seed,&shared);
                    offer(&shared,p,seed);
                    if seed%8==0{shared.progress("validating",0,None);}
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
        limited:!complete,attempts:shared.attempts.load(Ordering::Relaxed),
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
        solve(input,app,token,run_id))
        .await.map_err(|e|format!("Native routing worker failed: {e}"))
}
#[tauri::command]
pub fn cancel_autorouter(runtime:tauri::State<'_,RoutingRuntime>){
    runtime.generation.fetch_add(1,Ordering::SeqCst);
}

/// Diagnose a native candidate using the SAME Rust geometry and collision
/// rules as the actual router. UI code must not attempt alternative paths.
fn physical_fork_count(wires:&[Wire])->usize{
    let mut contacts=HashMap::<(String,usize,usize),HashSet<&str>>::new();
    for wire in wires{
        for anchor in wire.anchors(){
            contacts.entry(reserved_pad(&anchor))
                .or_default().insert(&wire.id);
        }
    }
    contacts.values().filter(|ids|ids.len()>=3).count()
}
fn native_diagnostics(input:&Request,candidate:&Candidate,
    document_name:&str,progress:serde_json::Value)->serde_json::Value{
    use serde_json::json;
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
        let mut connectivity=ElectricalGroups::default();
        for group in &net.groups{connectivity.join_anchors(group)}
        for wire in &candidate.wires{
            connectivity.join_anchors(&wire.anchors());
        }
        let roots=net.groups.iter().map(|group|{
            let anchor=group.first().expect("electrical group has at least one contact");
            let node=connectivity.node(anchor);
            connectivity.root(node)
        }).collect::<Vec<_>>();
        for i in 0..net.groups.len(){
            for j in i+1..net.groups.len(){
                if roots[i]==roots[j]{continue}
                let mut without=false;
                let mut with=false;
                let mut isolated_attempts=0usize;
                let mut congested_attempts=0usize;
                let mut valid_face:Option<String>=None;
                let mut valid_level:Option<usize>=None;
                let mut contact_found=false;
                let limit=available_levels(&input.settings);
                for from in net.groups[i].iter().take(8){
                    for to in net.groups[j].iter().take(8){
                        contact_found=true;
                        for level in 0..limit{
                            isolated_attempts+=1;congested_attempts+=1;
                            if !without&&direct_at_level(
                                &input.boards,&input.obstacles,
                                &input.existing_wires,&input.settings,
                                from,to,0,"native-probe",level).is_some(){
                                without=true;
                            }
                            if !with&&direct_at_level(
                                &input.boards,&input.obstacles,
                                &existing_plus_candidate,&input.settings,
                                from,to,0,"native-probe",level).is_some(){
                                with=true;
                                valid_face=Some(input.settings.side.clone());
                                valid_level=Some(level+1);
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
                }));
            }
        }
        connected+=net.groups.len().saturating_sub(1)-
            roots.iter().copied().collect::<HashSet<_>>().len().saturating_sub(1);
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
            "physicalForkCount":physical_fork_count(&candidate.wires),
            "techniqueUsage":{
                "bareWire":candidate.wires.iter()
                    .filter(|w|w.construction.as_deref()==Some("bareWire")).count(),
                "solderBridge":candidate.wires.iter()
                    .filter(|w|w.solder_bridge_start.is_some()).count(),
                "sharedJoint":candidate.wires.iter()
                    .filter(|w|w.construction.as_deref()!=Some("bareWire")&&
                        w.solder_bridge_start.is_none()).count(),
            },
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
            "Intermediate solder-bridge pads are electrically traversable.",
            "All candidate wires are traversed for transitive connectivity.",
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
        }],nets:vec![Net{id:"SIG".into(),groups:vec![
            vec![anchor(1,1)],vec![anchor(8,9)],vec![anchor(5,2)]]}],
        existing_wires:vec![],obstacles:vec![],pin_pads:vec![],
        settings:Settings{
            side:"bottom".into(),max_levels:2,maximum_height_mm:3.,
            diameter_mm:0.54,clearance_mm:0.12,alternatives:10,
            budget_seconds:5,deep_search:true,
            weights:Weights{sides:80.,levels:80.,bends:90.,transitions:70.,
                congestion:70.,length:15.},technique_order:default_techniques(),
        }}
    }
    #[test] fn topology_plans_explicit_forks_before_any_wire_search(){
        let mut r=request();
        r.nets[0].groups=vec![vec![anchor(1,1)],vec![anchor(2,2)],
            vec![anchor(8,2)],vec![anchor(2,8)],vec![anchor(8,8)]];
        let topology=plan_topology(&r,2);
        let forks=topology.nodes.iter().enumerate().filter_map(|(index,node)|
            (!node.terminal).then_some(index)).collect::<Vec<_>>();
        assert!(!forks.is_empty(),"a multi-terminal net must plan real forks");
        assert_eq!(topology.edges.len(),topology.nodes.len()-1);
        for index in forks{
            let degree=topology.edges.iter().filter(|e|e.a==index||e.b==index)
                .count();
            assert!((3..=4).contains(&degree),
                "forks must join multiple branches, within solder capacity");
            let site=&topology.nodes[index].anchors[0];
            assert!(!r.pin_pads.iter().any(|p|p.board_id==site.board_id&&
                p.hole==site.hole));
        }
    }
    #[test] fn topology_revision_changes_failed_forks_and_preserves_all_nets(){
        let mut r=request();
        r.nets[0].groups=vec![vec![anchor(1,1)],vec![anchor(2,2)],
            vec![anchor(8,2)],vec![anchor(2,8)],vec![anchor(8,8)]];
        r.nets.push(Net{id:"OTHER".into(),groups:vec![
            vec![anchor(5,6)],vec![anchor(10,10)]]});
        r.pin_pads.push(NetPad{board_id:"b".into(),
            hole:Hole{column:5,row:5},net_id:"OTHER".into()});
        let topology=plan_topology(&r,2);
        let fork=topology.nodes.iter().position(|n|!n.terminal)
            .expect("fork exists");
        let index=topology.edges.iter().position(|e|e.a==fork||e.b==fork)
            .expect("a fork has a planned wire");
        let feedback=Realized{plan:assess(&r,&[]),
            failed:vec![index],costly:vec![]};
        let revised=refine_topology(&r,&topology,&feedback,0);
        assert_ne!(topology.nodes[fork].anchors[0].hole,
            revised.nodes[fork].anchors[0].hole);
        assert_eq!(topology.edges.len(),revised.edges.len());
        assert_eq!(topology.nodes.len(),revised.nodes.len());
        assert!(revised.nodes[fork].anchors[0].hole!=Hole{column:5,row:5},
            "fork must not move onto a foreign net pad");
    }
    #[test] fn topology_baseline_has_no_artificial_forks(){
        let mut r=request();
        r.nets[0].groups=vec![vec![anchor(1,1)],vec![anchor(2,2)],
            vec![anchor(8,2)],vec![anchor(2,8)]];
        let baseline=plan_topology(&r,0);
        assert!(baseline.nodes.iter().all(|node|node.terminal));
        assert_eq!(baseline.edges.len(),3);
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
    #[test] fn intermediate_bridge_contact_is_a_reusable_net_branch(){
        let mut r=request();
        let first=anchor(1,1);
        let second=anchor(5,1);
        let third=anchor(4,5);
        let intermediary=anchor(4,1);
        r.nets[0].groups=vec![vec![first.clone()],vec![second.clone()],
            vec![third.clone()]];
        let a=anchor_point(&r.boards,&first).unwrap();
        let mid=anchor_point(&r.boards,&intermediary).unwrap();
        let y=max_y(&r.boards,Face::Bottom,0,&r.settings);
        let mut bridge=wire(&r.boards,&first,&intermediary,Face::Bottom,
            vec![[a[0],y,a[2]],[mid[0],y,mid[2]]],"bridge",0.54).unwrap();
        bridge.points.push(anchor_point(&r.boards,&second).unwrap());
        bridge.end=Endpoint::Connected{anchor:second};
        bridge.solder_bridge_start=Some(intermediary.clone());
        assert!(valid_bridge(&r.boards,&bridge));
        assert!(full_valid(&r.boards,&[],&[],&bridge,r.settings.clearance_mm));
        let end=anchor_point(&r.boards,&third).unwrap();
        let extension=wire(&r.boards,&intermediary,&third,Face::Bottom,
            vec![[mid[0],y,mid[2]],[end[0],y,end[2]]],
            "extension",0.54).unwrap();
        assert!(full_valid(&r.boards,&[],&[bridge.clone()],&extension,
            r.settings.clearance_mm));
        let plan=assess(&r,&[Routed{net:0,wire:bridge.clone()},
            Routed{net:0,wire:extension.clone()}]);
        assert_eq!(plan.remaining,0,
            "an explicit solder-bridge pad connects later routes transitively");
        let candidate=Candidate{id:"tapped".into(),
            wires:vec![bridge,extension],stats:plan.stats.clone(),
            score:plan.score,unrouted_nets:vec![],signature:"tapped".into()};
        let report=native_diagnostics(&r,&candidate,"Test",serde_json::Value::Null);
        assert_eq!(report["remainingAirwireCount"],0);
        assert_eq!(report["candidate"]["techniqueUsage"]["solderBridge"],1);
    }
    #[test] fn deep_search_explores_all_methods_without_discarding_priority(){
        let r=request();
        assert_eq!(technique_schedule(&r.settings,0)[0],"bareWire");
        assert_eq!(technique_schedule(&r.settings,4)[0],"solderBridge");
        assert_eq!(technique_schedule(&r.settings,6)[0],"sharedJoint");
        let mut preference=r.settings;
        preference.technique_order=vec!["sharedJoint".into(),
            "bareWire".into(),"solderBridge".into()];
        assert_eq!(technique_schedule(&preference,0)[0],"sharedJoint");
        assert_eq!(technique_schedule(&preference,4)[0],"bareWire");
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
            &r.settings,&a,&b,0,"planar")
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
    #[test] fn sparse_grid_preserves_every_pad_on_quarter_turn_boards(){
        let mut r=request();
        r.boards[0].columns=35;
        r.boards[0].rows=55;
        let a=anchor(1,1);
        let b=anchor(28,40);
        for turns in 0..4{
            r.boards[0].rotation_quarter_turns=turns;
            let pa=anchor_point(&r.boards,&a).unwrap();
            let pb=anchor_point(&r.boards,&b).unwrap();
            let (xs,zs)=grid(&r.boards,pa,pb);
            for col in 0..r.boards[0].columns{
                for row in 0..r.boards[0].rows{
                    let [x,z]=r.boards[0].xz(&Hole{column:col,row});
                    assert!(xs.iter().any(|v|(x-v).abs()<EPS));
                    assert!(zs.iter().any(|v|(z-v).abs()<EPS));
                }
            }
        }
    }
    #[test] fn full_board_contour_escapes_obstacle_beyond_five_pitches(){
        let mut r=request();
        r.boards[0].columns=35;
        r.boards[0].rows=55;
        r.boards[0].width_mm=100.;
        r.boards[0].depth_mm=150.;
        let from=anchor(10,19);
        let to=anchor(20,5);
        let b=&r.boards[0];
        let left=b.xz(&Hole{column:3,row:8})[0];
        let right=b.xz(&Hole{column:31,row:8})[0];
        let near=b.xz(&Hole{column:3,row:16})[1];
        let far=b.xz(&Hole{column:3,row:8})[1];
        let blocker=Box3{
            min:[left,-2.35,far],
            max:[right,-1.5,near],
        };
        assert!(direct_at_level(&r.boards,&[blocker.clone()],&[],
            &r.settings,&from,&to,0,"direct",0).is_none());
        let w=dogleg_at_level(&r.boards,&[blocker.clone()],&[],
            &r.settings,&from,&to,0,"contour",0)
            .expect("full width corridor must beat giving up on the low level");
        assert!(full_valid(&r.boards,&[blocker],&[],&w,
            r.settings.clearance_mm));
        let baseline=max_y(&r.boards,Face::Bottom,0,&r.settings);
        assert!(w.points.iter().skip(1).take(w.points.len()-2)
            .all(|p|(p[1]-baseline).abs()<EPS));
        assert!(w.points.iter().any(|p|
            p[0]<left-1.||p[0]>right+1.),
            "the safe route must go beyond the wide obstacle");
        let elevated=direct_at_level(&r.boards,&[Box3{
            min:[left,-2.35,far],max:[right,-1.5,near],
        }],&[],&r.settings,&from,&to,0,"elevated",1)
            .expect("raising the whole wire is also physically possible");
        r.nets[0].groups=vec![vec![from],vec![to]];
        let low_score=assess(&r,&[Routed{net:0,wire:w}]).score;
        let high_score=assess(&r,&[Routed{net:0,wire:elevated}]).score;
        assert!(low_score<high_score,
            "a longer but board-hugging contour should beat a full-height overpass");
    }
    #[test] fn three_turn_contour_can_remain_low_over_multiple_pitches(){
        let mut r=request();
        r.boards[0].columns=35;r.boards[0].rows=55;
        r.boards[0].width_mm=100.;r.boards[0].depth_mm=150.;
        let from=anchor(32,7);
        let to=anchor(22,22);
        let w=contour_three_turn(&r.boards,&[],&[],
            &r.settings,&from,&to,0,"three")
            .expect("a three-turn low-level contour should be searchable");
        assert!(full_valid(&r.boards,&[],&[],&w,r.settings.clearance_mm));
        assert!(w.points.len()>=5);
        let baseline=max_y(&r.boards,Face::Bottom,0,&r.settings);
        assert!(w.points.iter().skip(1).take(w.points.len()-2)
            .all(|p|(p[1]-baseline).abs()<EPS));
    }
    #[test] fn level_zero_sits_near_board_without_intersecting_solid(){
        let r=request();
        let clearance=r.settings.diameter_mm/2.+r.settings.clearance_mm;
        let board=&r.boards[0];
        let y=max_y(&r.boards,Face::Bottom,0,&r.settings);
        assert!((y-(-board.thickness_mm-0.06-clearance)).abs()<EPS);
        let above=max_y(&r.boards,Face::Bottom,1,&r.settings);
        assert!(above<y,"higher levels move away from the substrate");
    }
    #[test] fn clears_local_obstacle_then_returns_to_board_without_waves(){
        let r=request();
        let a=anchor(1,4);
        let b=anchor(10,4);
        let start=anchor_point(&r.boards,&a).unwrap();
        let end=anchor_point(&r.boards,&b).unwrap();
        let mid=(start[0]+end[0])/2.;
        let blocker=Box3{
            min:[mid-0.2,-2.35,start[2]-0.2],
            max:[mid+0.2,-1.5,start[2]+0.2],
        };
        assert!(direct_at_level(&r.boards,&[blocker.clone()],&[],
            &r.settings,&a,&b,0,"low",0).is_none());
        let w=rise_cross_settle(&r.boards,&[blocker.clone()],&[],
            &r.settings,&a,&b,0,"relief")
            .expect("a temporary high section must clear the obstacle");
        assert!(full_valid(&r.boards,&[blocker],&[],
            &w,r.settings.clearance_mm));
        let low=max_y(&r.boards,Face::Bottom,0,&r.settings);
        let high=max_y(&r.boards,Face::Bottom,1,&r.settings);
        assert!(w.points.windows(2).any(|p|
            (p[0][1]-low).abs()<EPS&&(p[1][1]-low).abs()<EPS&&
            (p[0][0]-p[1][0]).abs()>r.boards[0].pitch_mm));
        assert!(w.points.iter().any(|p|(p[1]-high).abs()<EPS));
        let vertical=w.points.windows(2).filter(|p|
            (p[0][1]-p[1][1]).abs()>EPS).count();
        assert_eq!(vertical,4,"pad leads plus one rise and one descent");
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
    #[test] fn bare_wire_is_available_for_cardinal_runs_only(){
        let r=request();
        let w=bare_route(&r.boards,&[],&[],&r.settings,
            &anchor(1,1),&anchor(5,1),0,"bare")
            .expect("aligned straight run");
        assert_eq!(w.construction.as_deref(),Some("bareWire"));
        assert!(bare_route(&r.boards,&[],&[],&r.settings,
            &anchor(1,1),&anchor(5,2),0,"diagonal").is_none());
    }
    #[test] fn four_cardinal_bridges_form_a_five_pad_cross(){
        let r=request();
        let centre=anchor(5,5);
        let neighbours=[anchor(4,5),anchor(6,5),anchor(5,4),anchor(5,6)];
        let mut occupied=Vec::<Wire>::new();
        for (i,neighbour) in neighbours.iter().enumerate(){
            let mut candidate=wire(&r.boards,neighbour,&centre,Face::Bottom,
                vec![],&format!("bridge-{i}"),r.settings.diameter_mm).unwrap();
            candidate.solder_bridge_start=Some(neighbour.clone());
            assert!(valid_bridge(&r.boards,&candidate));
            assert!(full_valid(&r.boards,&[],&occupied,&candidate,r.settings.clearance_mm),
                "bridge {} of four should fit",i+1);
            occupied.push(candidate);
        }
        assert_eq!(occupied.len(),4);
        let extra=wire(&r.boards,&anchor(3,5),&centre,Face::Bottom,
            vec![], "fifth",r.settings.diameter_mm).unwrap();
        assert!(!joint_capacity_ok(&occupied,&extra),
            "a fifth shared-pad cable exceeds the four-direction limit");
        let diagonal=wire(&r.boards,&anchor(4,4),&centre,Face::Bottom,
            vec![], "diagonal",r.settings.diameter_mm).unwrap();
        let mut invalid=diagonal;
        invalid.solder_bridge_start=Some(anchor(4,4));
        assert!(!valid_bridge(&r.boards,&invalid),
            "diagonal adjacent-pad bridges must never be allowed");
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

}
