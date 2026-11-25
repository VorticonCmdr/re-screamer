// Ground polygons drive the original corner test. MMP edge segments supply its rebound direction.
const TrackCollision=(()=>{
  const signed=(a,b,p)=>(b[0]-a[0])*(p[2]-a[2])-(b[2]-a[2])*(p[0]-a[0]);
  function clip(poly,a,b,inside){
    const out=[];
    for(let i=0;i<poly.length;i++){
      const p=poly[i],q=poly[(i+1)%poly.length],u=signed(a,b,p),v=signed(a,b,q);
      const keep=inside?u>=0:u<=0,next=inside?v>=0:v<=0;
      if(keep)out.push(p);
      if(keep!==next)out.push(TrackGeometry.mix(p,q,u/(u-v)));
    }
    return out;
  }
  function strip(a,b){
    const dx=b[0]-a[0],dz=b[1]-a[1],n=Math.hypot(dx,dz),x=-dz*200/n,z=dx*200/n;
    return [[a[0]-x,0,a[1]-z],[b[0]-x,0,b[1]-z],[b[0]+x,0,b[1]+z],[a[0]+x,0,a[1]+z]];
  }
  function subtract(poly,box){
    // Skip distant barriers before splitting a ground face into convex pieces.
    if([0,2].some(k=>Math.max(...poly.map(p=>p[k]))<=Math.min(...box.map(p=>p[k]))||
      Math.min(...poly.map(p=>p[k]))>=Math.max(...box.map(p=>p[k]))))return [poly];
    const pieces=[];let inner=poly;
    for(let i=0;i<4&&inner.length;i++){
      const a=box[i],b=box[(i+1)%4],outer=clip(inner,a,b,false);
      if(outer.length>=3)pieces.push(outer);
      inner=clip(inner,a,b,true);
    }
    return inner.length<3?[poly]:pieces;
  }
  function ground(s,walls){
    const face=[0,1,3,2].map(i=>[s.edges[i][0],i<2?s.y:s.Y,s.edges[i][1]]);
    let shapes=[face];
    for(const wall of walls)shapes=shapes.flatMap(poly=>subtract(poly,wall));
    if(shapes.length===1&&shapes[0]===face&&s.edges.every((p,i)=>p.every((v,k)=>v===s.corners[i][k])))return null;
    const patches=[];
    for(const poly of shapes){
      // The original ground query reads convex faces. Keep full quads where possible.
      if(poly.length===4)patches.push(poly);
      else for(let j=1;j<poly.length-1;j++)patches.push([poly[0],poly[j],poly[j+1]]);
    }
    return patches.filter(p=>Math.abs(signed(p[0],p[1],p[2]))>2);
  }
  function model(tile,points,origin,height){
    const {dv,concat}=ScreamerArchive,v=dv(tile),old=v.getUint32(0x220,true);
    // Reuse the native one-face LOD with its UVs, sentinel records and 16 draw lists.
    const header=tile.slice(0,0x330),part=tile.slice(old),transform=v.getUint32(old+12,true);
    const bytes=concat([header,part,tile.slice(transform,transform+36)]),d=dv(bytes),o=header.length;
    for(const lod of [24,0x11c,0x220])d.setUint32(lod,o,true);
    d.setUint32(o+12,o+part.length,true);
    for(const field of [28,36])d.setUint32(o+field,o+v.getUint32(old+field,true)-old,true);
    const pts=points.map(([x,y,z])=>[Math.round(x-origin[0]),Math.round(y-height)-4,Math.round(z-origin[1])]);
    if(signed(pts[0],pts[1],pts[2])>0)pts.reverse();
    const verts=d.getUint32(o+28,true),face=o+120,r=Math.ceil(Math.max(...pts.map(p=>Math.hypot(...p))))+1;
    d.setUint16(face+6,pts.length,true);
    for(let i=0;i<4;i++){
      const p=pts[i]||pts[0];p.forEach((v,j)=>d.setInt16(verts+6*i+2*j,v,true));
      d.setUint16(face+8+2*i,i<pts.length?6*i:0,true);
    }
    d.setUint16(face+8+2*pts.length,0,true);
    const a=pts[1].map((v,k)=>v-pts[0][k]),b=pts[2].map((v,k)=>v-pts[0][k]);
    const n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
    n.forEach((v,i)=>d.setInt32(face+20+4*i,Math.round(-16383*v/(Math.hypot(...n)||1)),true));
    d.setInt32(0,r,true);d.setInt32(o,r,true);d.setInt32(face+32,2*r,true);
    return bytes;
  }
  return {strip,ground,model};
})();
