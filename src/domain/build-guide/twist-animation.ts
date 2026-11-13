export function twistDemoFrame(time:number) {
  const ease=(value:number)=>{
    const t=Math.max(0,Math.min(1,value));
    return t*t*(3-2*t);
  };
  return {separation:0.75*(1-ease((time-0.08)/0.32)),
    turns:ease((time-0.42)/0.50)};
}
