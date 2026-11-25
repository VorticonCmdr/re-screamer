// The OPP spline follows linked knots. Each knot owns two quadratic control points.
const TrackOriginal = (() => {
  function ordered(line) {
    const order=[], seen=new Set();
    let i=line.flag;
    while(!seen.has(i)){
      if(!line.knots[i])throw Error('Invalid opponent racing line.');
      order.push(i);seen.add(i);i=line.knots[i][4];
    }
    if(i!==line.flag||order.length<4)throw Error('Incomplete racing line.');
    return order;
  }
  function create(entry,reverse,line,data){
    const spline=data.splines.OPP[line], knots=spline.knots;
    return {name:entry.name+(reverse?' · Reverse':''),width:22,smooth:1,scenery:'open',
      original:{slot:entry.key,reverse,line,knots,start:spline.flag},
      points:ordered(spline).map(i=>[knots[i][1]/200,knots[i][2]/200])};
  }
  function validate(src,points){
    if(!/^MAP[1-6]$/.test(src.slot)||typeof src.reverse!=='boolean'||!Number.isInteger(src.line)||src.line<0||src.line>9||
      !Number.isInteger(src.start)||!Array.isArray(src.knots)||src.knots.length>64||
      !src.knots.every(k=>Array.isArray(k)&&k.length===11&&k.every(v=>Number.isInteger(v)&&Math.abs(v)<2147483648))||
      ordered({flag:src.start,knots:src.knots}).length!==points.length)throw Error('Invalid original circuit project.');
    for(const [detail,edits] of Object.entries(src.placements||{})){
      if(!['H','L'].includes(detail)||!edits||typeof edits!=='object')throw Error('Invalid scene edits.');
      for(const [index,e] of Object.entries(edits)){
        if(!/^\d+$/.test(index)||!e||!Array.isArray(e.base)||e.base.length!==6||!e.base.every(Number.isInteger)||
          !Number.isInteger(e.height)||Math.abs(e.height)>1000000||!Number.isInteger(e.angle)||Math.abs(e.angle)>65536)throw Error('Invalid scene placement.');
      }
    }
    for(const [detail,edits] of Object.entries(src.vertices||{})){
      if(!['H','L'].includes(detail)||!edits||typeof edits!=='object')throw Error('Invalid model edits.');
      for(const [key,e] of Object.entries(edits)){
        if(!/^\d+:\d+:\d+$/.test(key)||![e?.base,e?.value].every(a=>Array.isArray(a)&&a.length===3&&a.every(v=>Number.isInteger(v)&&v>=-32768&&v<=32767)))throw Error('Invalid model vertex.');
      }
    }
    return src;
  }
  function controls(track){
    const src=track.original;
    return ordered({flag:src.start,knots:src.knots}).map((i,j)=>{
      const k=src.knots[i],delta=track.points[j].map((v,axis)=>Math.round(v*200)-k[1+axis]);
      return [5,8].map(o=>delta.map((d,a)=>(k[o+a]+d)/200));
    });
  }
  function sample(controls,i,t){
    const [a,b]=controls[i],[c,d]=controls[(i+1)%controls.length];
    const h=t<.5?[a,b,c]:[b,c,d],u=t*2%1,left=.5*(1-u)**2,right=.5*u*u;
    return h[0].map((v,k)=>left*v+(1-left-right)*h[1][k]+right*h[2][k]);
  }
  function file(src){return 'DATA/'+src.slot+(src.reverse?'I':'')+'.DAT';}
  function files(src){
    return ['GFX/'+src.slot+'H.DAT','GFX/'+src.slot+'L.DAT','DATA/'+src.slot+'.DAT','DATA/'+src.slot+'I.DAT'];
  }
  function editLine(track,bytes){
    const {archive,unpack,repack,dv}=ScreamerArchive,src=track.original,path=file(src);
    const entries=archive(bytes),member=entries.find(e=>e.name===src.slot+'OPP.SPL');
    if(!member)throw Error('Missing opponent spline in '+path);
    const raw=unpack(member).slice(),v=dv(raw);
    let offset=0,changed=false;
    for(let n=0;n<src.line;n++)offset+=8+56*v.getUint32(offset,true);
    if(v.getUint32(offset,true)!==src.knots.length||v.getUint32(offset+4,true)!==src.start)throw Error('The source racing line differs from this project.');
    ordered({knots:src.knots,flag:src.start}).forEach((i,j)=>{
      const base=offset+8+i*56,k=src.knots[i];
      if(k.some((x,a)=>v.getInt32(base+4*a,true)!==x))throw Error('The source racing line differs from this project.');
      track.points[j].forEach((value,axis)=>{
        const delta=Math.round(value*200)-k[1+axis];
        if(delta){changed=true;for(const o of [1,5,8])v.setInt32(base+4*(o+axis),k[o+axis]+delta,true);}
      });
    });
    return changed?repack(entries,{[member.name]:raw}):bytes;
  }
  function placementRecords(bytes){
    const v=ScreamerArchive.dv(bytes),records=[],read=off=>v.getUint32(off,true);
    for(let row=0;row<256;row++){
      const table=read(4*row);if(table===0xffffffff)continue;
      for(let col=0;col<256;col++){
        const cell=read(table+4*col);if(cell===0xffffffff)continue;
        for(let list=0;list<2;list++){
          const ptr=read(cell+4*list),count=read(cell+20+4*list);
          if(count && (ptr>bytes.length||count>(bytes.length-ptr)/64))throw Error('Invalid placement list.');
          for(let i=0;i<count;i++)records.push(ptr+64*i);
        }
      }
    }
    return records;
  }
  function editScene(src,detail,bytes){
    const edits=src.placements?.[detail]||{};
    const vertices=src.vertices?.[detail]||{};
    if(!Object.keys(edits).length&&!Object.keys(vertices).length)return bytes;
    const {archive,unpack,repack,dv}=ScreamerArchive,entries=archive(bytes),member=entries.find(e=>e.name===src.slot+'.MMP');
    const raw=unpack(member).slice(),v=dv(raw),records=placementRecords(raw);
    for(const [index,edit] of Object.entries(edits)){
      const off=records[index];
      if(off===undefined||edit.base.some((x,i)=>v.getInt32(off+[0,4,8,12,16,24][i],true)!==x))
        throw Error('Original placement differs from the project.');
      v.setInt32(off+12,edit.height,true);v.setInt32(off+24,edit.angle,true);
    }
    const changes={};
    if(Object.keys(edits).length)changes[member.name]=raw;
    if(Object.keys(vertices).length){
      const unr=entries.find(e=>e.name===src.slot+'.UNR'),models=unpack(unr).slice(),d=dv(models);
      const u32=off=>d.getUint32(off,true),count=u32(4),data=8+4*count;
      for(const [key,edit] of Object.entries(vertices)){
        const [section,part,vertex]=key.split(':').map(Number);
        if(section>=count)throw Error('Unknown section model.');
        const base=data+u32(8+4*section),end=section+1<count?data+u32(12+4*section):models.length;
        if(part>=u32(base+20))throw Error('Unknown model part.');
        const obj=base+u32(base+24+4*part),pos=base+u32(obj+28)+6*vertex;
        if(vertex>=u32(obj+16)||pos+6>end||edit.base.some((v,i)=>d.getInt16(pos+2*i,true)!==v))throw Error('Original vertex differs from the project.');
        edit.value.forEach((v,i)=>d.setInt16(pos+2*i,v,true));
        const radius=Math.ceil(Math.hypot(...edit.value));
        d.setInt32(obj,Math.max(radius,d.getInt32(obj,true)),true);
        const transform=base+u32(obj+12),world=edit.value.map((v,i)=>v+d.getInt32(transform+16+4*i,true));
        d.setInt32(base,Math.max(Math.ceil(Math.hypot(...world)),d.getInt32(base,true)),true);
      }
      changes[unr.name]=models;
    }
    return repack(entries,changes);
  }
  function verifySources(src,sources){
    for(const path of files(src)){
      const b=sources[path];if(!(b instanceof Uint8Array))throw Error('Missing '+path);
      const names=ScreamerArchive.archive(b).map(e=>e.name);
      const required=path.startsWith('GFX')?['.MMP','.UNR']:['OPP.SPL'];
      if(required.some(ext=>!names.includes(src.slot+ext)))throw Error('Incorrect archive for '+path);
    }
  }
  function build(track,sources){
    const src=track.original;
    verifySources(src,sources);
    return ScreamerArchive.zip(files(src).map(path=>{
      let b=sources[path];
      if(path===file(src))b=editLine(track,b);
      if(path.startsWith('GFX'))b=editScene(src,path.endsWith('H.DAT')?'H':'L',b);
      return [path,b];
    }));
  }
  function encode(bytes){
    let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(s);
  }
  function portable(track,sources){
    verifySources(track.original,sources);
    const archives={};
    for(const path of files(track.original)){
      const bytes=sources[path],entries=ScreamerArchive.archive(bytes);
      const directory=bytes.length-4-ScreamerArchive.dv(bytes).getUint32(bytes.length-4,true);
      let pos=0;
      const members=entries.map(e=>{
        const offset=ScreamerArchive.dv(e.head).getUint32(16,true),gap=bytes.subarray(pos,offset);
        if(offset<pos)throw Error('Overlapping native archive members in '+path);
        pos=offset+e.raw.length;
        return {name:e.name,...(gap.length?{padding:encode(gap)}:{}),packed:encode(e.raw)};
      });
      archives[path]={members,tail:encode(bytes.subarray(pos,directory)),directory:encode(bytes.subarray(directory))};
    }
    return {version:2,...track,archives};
  }
  function restore(src,archives){
    const sources={};
    for(const path of files(src)){
      const a=archives[path],decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
      if(!a||!Array.isArray(a.members))throw Error('Incomplete project archive set.');
      const parts=[];
      for(const m of a.members){if(m.padding)parts.push(decode(m.padding));parts.push(decode(m.packed));}
      parts.push(decode(a.tail),decode(a.directory));
      sources[path]=ScreamerArchive.concat(parts);
      const entries=ScreamerArchive.archive(sources[path]);
      if(entries.length!==a.members.length||entries.some((e,i)=>e.name!==a.members[i].name))throw Error('Invalid project directory for '+path);
    }
    verifySources(src,sources);return sources;
  }
  return {create,validate,controls,sample,file,files,build,portable,restore,verifySources,placementRecords};
})();
