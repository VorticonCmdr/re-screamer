// Native MAP1 archive writer. Keep untouched members compressed exactly as supplied by the game.
const TrackNative = (() => {
  const files=['GFX/MAP1H.DAT','GFX/MAP1L.DAT','DATA/MAP1.DAT','DATA/MAP1I.DAT'];
  const {dv,concat,words,archive,unpack,repack,zip}=ScreamerArchive;
  function layout(track){
    const c=TrackGeometry.curve(track),start=c.frame(0);
    function native(p){
      const x=p[0]-start.p[0],y=p[1]-start.p[1];
      return [Math.round(-(x*start.normal[0]+y*start.normal[1])*200),Math.round((x*start.t[0]+y*start.t[1])*200)];
    }
    function point(s,side=0){
      const f=c.frame(s);return native(f.p.map((x,i)=>x+side*f.normal[i]));
    }
    const nodes=track.profile?.some(p=>p.some(Boolean))?c.starts:[0],sections=[];
    for(let j=0;j<nodes.length;j++){
      const from=nodes[j],span=(nodes[j+1]??c.length)-from,count=Math.ceil(span/18),step=span/count;
      for(let i=0;i<count;i++){
        const s=from+i*step,a=point(s),b=point(s+step);
        const [y,left,right]=c.profile(s),[Y,L,R]=c.profile(s+step),half=track.width/2;
        sections.push({y:y*200,Y:Y*200,height:Math.round((y+Y)*100),edges:[point(s,half+right),point(s,-half-left),point(s+step,half+R),point(s+step,-half-L)],a,b,origin:TrackGeometry.mix(a,b,.5).map(Math.round),corners:[point(s,track.width/2),point(s,-track.width/2),point(s+step,track.width/2),point(s+step,-track.width/2)]});
      }
    }
    const scenery=[{model:'astart',p:point(0),height:1689+c.profile(0)[0]*200},{model:'asemaf',p:point(0),height:652+c.profile(0)[0]*200}];
    for(const tree of TrackGeometry.trees(track,c)){
      scenery.push({model:'afor',p:point(tree.s,tree.side),height:2048+c.profile(tree.s)[0]*200});
    }
    const yaw=Math.atan2(start.t[0],start.t[1]);
    for(const o of track.props||[]){
      const near=c.samples.reduce((best,q)=>TrackGeometry.dist(q.p,o.p)<TrackGeometry.dist(best.p,o.p)?q:best,c.samples[0]);
      scenery.push({model:o.model,p:native(o.p),height:TrackDetails.models[o.model][1]+200*(c.profile(near.length)[0]+o.lift),angle:Math.round((yaw+o.yaw*Math.PI/180)*1024/Math.PI)});
    }
    const barriers=[],walls=[];
    for(const [a,b] of track.barriers||[]){
      walls.push(TrackCollision.strip(native(a),native(b)));
      const n=Math.max(1,Math.ceil(TrackGeometry.dist(a,b)/12));
      for(let i=0;i<n;i++)barriers.push([native(TrackGeometry.mix(a,b,i/n)),native(TrackGeometry.mix(a,b,(i+1)/n))]);
    }
    return {point,native,c,sections,scenery,barriers,walls};
  }
  function roadVertex(section,x,z){
    const u=(x+3079)/6158,t=(z+2053)/4106,{mix}=TrackGeometry,k=section.corners;
    const p=mix(mix(k[0],k[1],u),mix(k[2],k[3],u),t);
    return [Math.round(p[0]-section.origin[0]),Math.round(section.y+(section.Y-section.y)*t)-section.height,Math.round(p[1]-section.origin[1])];
  }
  function meshes(template,sections,scenery,walls,customSurface){
    const v=dv(template),base=8+4*v.getUint32(4,true),tile=template.subarray(base,base+v.getUint32(12,true));
    const originalCount=v.getUint32(4,true);
    const sourceSection=i=>template.subarray(base+v.getUint32(8+i*4,true),i+1===originalCount?template.length:base+v.getUint32(12+i*4,true));
    const name=b=>{const p=dv(b).getUint32(0x18,true)+0x68;return String.fromCharCode(...b.subarray(p,p+16)).split('\0')[0];};
    if(name(tile)!=='ax1sa'||tile.length!==7216||originalCount<190)throw Error('Choose the original, unmodified SCREAMER folder.');
    const chunks=sections.map(section=>{
      const {y,Y}=section;
      const b=tile.slice(),d=dv(b);
      for(const entry of [0x18,0x11c,0x220]){
        const o=d.getUint32(entry,true),n=d.getUint32(o+16,true),verts=d.getUint32(o+28,true);
        let radius=0;
        for(let i=0;i<n;i++){
          const p=verts+i*6,[x,localY,z]=roadVertex(section,d.getInt16(p,true),d.getInt16(p+4,true));
          if(Math.abs(localY)>32767)throw Error('Reduce the elevation change between neighbouring points.');
          d.setInt16(p,x,true);d.setInt16(p+2,localY,true);d.setInt16(p+4,z,true);radius=Math.max(radius,Math.hypot(x,localY,z));
        }
        if(customSurface){
          for(let j=0;j<d.getUint32(o+20,true);j++){
            const material=o+120+j*36+4,old=d.getUint16(material,true);
            if(entry!==0x18||(old>>4)===0)d.setUint16(material,customSurface.slot*16+(old&15),true);
          }
        }
        if(y!==Y){
          for(let j=0;j<d.getUint32(o+20,true);j++){
            const face=o+120+j*36,vertex=k=>{const addr=verts+d.getUint16(face+8+2*k,true);return [0,2,4].map(off=>d.getInt16(addr+off,true));};
            const a=vertex(0),b=vertex(1).map((v,i)=>v-a[i]),c=vertex(2).map((v,i)=>v-a[i]);
            const normal=[b[1]*c[2]-b[2]*c[1],b[2]*c[0]-b[0]*c[2],b[0]*c[1]-b[1]*c[0]];
            const scale=(normal[1]>0?-1:1)*16383/(Math.hypot(...normal)||1);
            normal.forEach((v,i)=>d.setInt32(face+20+4*i,Math.round(v*scale),true));
          }
        }
        d.setInt32(o,Math.ceil(radius)+1,true);if(entry===0x18)d.setInt32(0,Math.ceil(radius)+1,true);
      }
      return b;
    });
    const ground=sections.map(s=>{
      const patches=TrackCollision.ground(s,walls);
      return patches?.map(poly=>{const id=chunks.length;chunks.push(TrackCollision.model(tile,poly,s.origin,s.height));return id;});
    });
    const ids=new Map(),needed=new Set(scenery.map(o=>o.model));
    for(let i=0;i<originalCount&&ids.size<needed.size;i++){
      const b=sourceSection(i),model=name(b);
      if(needed.has(model)&&!ids.has(model)){ids.set(model,chunks.length);chunks.push(b);}
    }
    if(ids.size!==needed.size)throw Error('Missing original trackside models.');
    let size=0;const offsets=chunks.map(b=>{const off=size;size+=b.length;return off;});
    return {unr:concat([words([size,chunks.length,...offsets]),...chunks]),ids,ground};

  }
  function mapGrid(sections,scenery,ids,barriers,ground){
    const rows=new Map(),cellAt=([x,z])=>{
      const i=128+Math.floor(z/8192),j=128+Math.floor(x/8192);
      if(Math.min(i,j)<0||Math.max(i,j)>255)throw Error('Circuit exceeds the native map grid.');
      if(!rows.has(i))rows.set(i,new Map());const row=rows.get(i);
      if(!row.has(j))row.set(j,{pieces:[],scenery:[],centre:[],edges:[]});return row.get(j);
    };
    const vector=(a,b,list)=>{const mid=TrackGeometry.mix(a,b,.5).map(Math.round),bytes=words(list?[0,...mid,...a,...b]:[0,...mid]);dv(bytes).setFloat32(0,(Math.atan2(b[0]-a[0],b[1]-a[1])+Math.PI*2)%(Math.PI*2),true);(list?cellAt(mid).edges:cellAt(mid).centre).push(bytes);};
    sections.forEach(({a,b,origin,height,edges:k},i)=>{
      const cell=cellAt(origin),place=(model,solid)=>words([model,solid,origin[0],height,origin[1],0,0,0,-1,0,0,0,0,0,0,0]);
      if(ground[i]){
        cell.scenery.push(place(i,0));
        for(const model of ground[i])cell.pieces.push(place(model,1));
      }else cell.pieces.push(place(i,1));
      vector(a,b,false);vector(k[0],k[2],true);vector(k[3],k[1],true);
    });
    for(const [a,b] of barriers)vector(a,b,true);
    for(const {model,p,height,angle=0} of scenery){
      cellAt(p).scenery.push(words([ids.get(model),0,p[0],height,p[1],0,angle,0,-1,0,0,0,0,0,0,0]));
    }
    const root=new Uint8Array(1024).fill(255),parts=[root];let pos=1024;
    for(const [i,row] of rows){
      const table=new Uint8Array(1024).fill(255);dv(root).setUint32(4*i,pos,true);parts.push(table);pos+=1024;
      for(const [j,c] of row){
        dv(table).setUint32(4*j,pos,true);const h=new Uint8Array(40),v=dv(h);parts.push(h);pos+=40;
        const x=(j-128)*8192,z=(i-128)*8192;
        const lists=[c.pieces,c.scenery,c.centre,c.edges,[words([x-42000,-42000,z-42000,x+50000,42000,z+50000])]];
        lists.forEach((list,k)=>{v.setUint32(4*k,list.length||k<2?pos:0,true);v.setUint32(20+k*4,list.length,true);for(const b of list){parts.push(b);pos+=b.length;}});
      }
    }
    return concat(parts);
  }
  function gameplay({c,point},track,entries,reverse){
    const sign=reverse?-1:1,len=c.length,changes={};
    const spline=(points,third)=>concat([words([points.length,0]),...points.map((p,i)=>{
      const n=points.length,prev=points[(i+n-1)%n],next=points[(i+1)%n],t=p.map((_,k)=>(next[k]-prev[k])/6);
      return words([1,...p,third(i),(i+1)%n,p[0]-t[0],p[1]-t[1],0,p[0]+t[0],p[1]+t[1],0,0,0,0]);
    })]);
    const n=Math.ceil(len/12);
    for(const e of entries.filter(e=>e.name.endsWith('.SPL'))){
      const chunks=[],src=unpack(e),v=dv(src);let pos=0,line=0;
      while(pos+8<=src.length){
        const knots=v.getUint32(pos,true);if(!knots||pos+8+56*knots>src.length)break;
        const opp=e.name.includes('OPP'),traffic=e.name.includes('ANM'),quantity=opp||traffic?n:knots;
        const grid=opp?-(10+Math.floor(line/2)*12):traffic?(line+1)*len/6:len/15;
        const side=opp?(line%2?1:-1)*track.width*.22:traffic?track.width*.34:0;
        const pts=Array.from({length:quantity},(_,i)=>{const verge=e.name.includes('OST')?(i%2?1:-1)*track.width*.46:0;return point(sign*(grid+i*len/quantity),side+verge);});
        const raised=traffic||/CAM|RPL/.test(e.name);
        chunks.push(spline(pts,i=>{
          if(opp)return 0;
          const original=v.getInt32(pos+8+56*(i%knots)+12,true);
          return original+(raised?Math.round(200*c.profile(sign*(grid+i*len/quantity))[0]):0);
        }));pos+=8+56*knots;line++;
      }
      changes[e.name]=concat(chunks);
    }
    for(const e of entries.filter(e=>e.name.endsWith('.MRK'))){
      const src=unpack(e),v=dv(src),count=v.getUint32(0,true),b=src.slice();
      for(let i=0;i<count;i++){const p=4+i*32,[x,z]=point(sign*i*len/count);dv(b).setInt32(p+20,x,true);dv(b).setInt32(p+24,Math.round(c.profile(sign*i*len/count)[0]*200),true);dv(b).setInt32(p+28,z,true);}
      changes[e.name]=b;
    }
    return changes;
  }
  function build(track,sources){
    const geometry=layout(track),issue=TrackGeometry.validate(track,geometry.c);if(issue)throw Error(issue);

    return zip(files.map(path=>{
      const entries=archive(sources[path]),find=name=>{const e=entries.find(e=>e.name===name);if(!e)throw Error('Missing '+name+' in '+path);return e;};
      const gfx=path.startsWith('GFX');find(gfx?'MAP1.MMP':'MAP1OPP.SPL');
      let changes;
      if(gfx){
        const surface=track.roadImage?TrackDetails.paint(unpack(find('MAP1.MLB')),unpack(find('MAP1.COL')),track.roadImage):null;
        const {unr,ids,ground}=meshes(unpack(find('MAP1.UNR')),geometry.sections,geometry.scenery,geometry.walls,surface);
        changes={'MAP1.MMP':mapGrid(geometry.sections,geometry.scenery,ids,geometry.barriers,ground),'MAP1.UNR':unr};
        if(surface)changes['MAP1.MLB']=surface.bytes;
      }else changes=gameplay(geometry,track,entries,path.includes('1I'));
      return [path,repack(entries,changes)];
    }));
  }
  return {files,build,layout,roadVertex};
})();
