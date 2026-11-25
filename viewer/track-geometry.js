// Plan coordinates are metres. A closed cardinal spline is shared by the plan and native exporter.
const TrackGeometry = (() => {
  const presets = [
    {name:'Alpine Ring', points:[[-300,85],[-286,-73],[-179,-151],[-72,-110],[34,-157],[188,-137],[300,-52],[273,25],[117,39],[50,119],[-87,144],[-200,100]]},
    {name:'Coastal Run', points:[[-302,85],[-286,-93],[-138,-135],[-31,-55],[88,-121],[269,-85],[295,58],[164,106],[30,65],[-117,134]]},
    {name:'Club Oval', points:[[-238,85],[-265,-49],[-155,-115],[153,-115],[265,-49],[238,85],[134,112],[-134,112]]}
  ];
  const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  function curve(track) {
    const pts=track.points, n=pts.length, result=[];
    const controls=track.original ? TrackOriginal.controls(track) : null;
    let length=0;const starts=[];
    for(let i=0;i<n;i++){
      const a=pts[(i+n-1)%n], b=pts[i], c=pts[(i+1)%n], d=pts[(i+2)%n];
      const steps=Math.max(12,Math.ceil(dist(b,c)/2));
      const tangent=(p,q,r)=>r.map((v,k)=>(v-p[k])*track.smooth*dist(b,c)/Math.max(1,dist(p,q)+dist(q,r)));
      const m=tangent(a,b,c),v=tangent(b,c,d);
      for(let j=0;j<steps;j++){
        const t=j/steps,u=1-t;
        const p=controls ? TrackOriginal.sample(controls,i,t) : b.map((x,k)=>u*u*(1+2*t)*x+t*t*(3-2*t)*c[k]+t*u*u*m[k]-t*t*u*v[k]);
        if(result.length) length+=dist(result.at(-1).p,p);
        if(j===0)starts.push(length);
        result.push({p,length,seg:i});
      }
    }
    length+=dist(result.at(-1).p,result[0].p);
    result.push({p:result[0].p,length,seg:n-1});
    function at(s){
      if(!length)return pts[0].slice();
      s=((s%length)+length)%length;
      let lo=0,hi=result.length-1;
      while(hi-lo>1){const mid=(lo+hi)>>1;if(result[mid].length<=s)lo=mid;else hi=mid;}
      const a=result[lo],b=result[hi],span=b.length-a.length||1;
      return mix(a.p,b.p,(s-a.length)/span);
    }
    function frame(s){
      const p=at(s),a=at(s-.4),b=at(s+.4),l=dist(a,b)||1;
      const tx=(b[0]-a[0])/l,ty=(b[1]-a[1])/l;
      return {p,t:[tx,ty],normal:[-ty,tx]};
    }
    function profile(s){
      if(!track.profile||!length)return [0,0,0];
      s=((s%length)+length)%length;
      let i=starts.length-1;while(i>0&&starts[i]>s)i--;
      const t=(s-starts[i])/((starts[i+1]??length)-starts[i]||1);
      return mix(track.profile[i],track.profile[(i+1)%n],t);
    }
    return {samples:result,length,at,frame,profile,starts};
  }
  function trees(track,c){
    if(track.scenery==='open')return [];
    const result=[],spacing=track.scenery==='woodland'?32:70;
    for(let s=30,i=0;s<c.length-18;s+=spacing,i++){
      const side=(i%2?1:-1)*(track.width/2+31+9*Math.sin(i*2.8));
      const f=c.frame(s),p=f.p.map((v,k)=>v+f.normal[k]*side);
      if(c.samples.every(q=>dist(q.p,p)>track.width/2+20))result.push({s,side,p});
    }
    return result;
  }
  function validate(track,c){
    if(track.points.some((p,i)=>dist(p,track.points[(i+1)%track.points.length])<5))return 'Move neighbouring control points at least 5 m apart.';
    if(!Number.isFinite(c.length)||c.length<180)return 'Lengthen the circuit to at least 180 m.';
    if(c.length>4200)return 'Shorten the circuit to 4.2 km or less.';
    const count=Math.ceil(c.length/4),step=c.length/count, frames=Array.from({length:count},(_,i)=>c.frame(i*step));
    for(let i=0;i<count;i++){
      const a=frames[i],b=frames[(i+1)%count];
      if(Math.hypot(a.t[0]-b.t[0],a.t[1]-b.t[1])*track.width/2>step*.9)return 'Open up the tightest bend or reduce the road width.';
      for(let j=i+1;j<count;j++){
        const gap=Math.min(j-i,count-j+i)*step;
        if(gap>track.width*1.8 && dist(a.p,frames[j].p)<track.width+2)return 'Separate overlapping stretches of road.';
      }
    }
    return '';
  }
  return {presets,curve,dist,mix,trees,validate};
})();
