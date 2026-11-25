// Render the game's two native graphics variants using the same mesh and texture path as the asset viewer.
const TrackWorld=(()=>{
  let customLayout=null,customDirty=true;
  let part=0,vertex=0,marker=null;
  let scene,geo,textures,bounds,slot='',detail='H',token=0,show=false,index=0,lastEdits='';
  function visible(on){
    show=on;$('nativeViewport').hidden=!on;$('maparea').classList.toggle('world-mode',on);
    $('planTitle').textContent=on?'Circuit scene':'Circuit plan';
    $('worldView').setAttribute('aria-pressed',on);$('planView').setAttribute('aria-pressed',!on);
    if(scene?.gl){scene.opts.anim=on;scene.dirty=on;}
    if(on&&!geo&&slot)load();else if(on&&!track.original&&customDirty)renderCustom(!customLayout);
  }
  function piece(){
    if(!geo)return;
    const p=geo.place[index],edit=track.original?.placements?.[detail]?.[index];
    $('pieceHeight').value=(edit?.height??p[3])/200;
    $('pieceYaw').value=(edit?.angle??p[5])*180/1024;
  }
  function modelParts(){
    if(!geo||!track.original)return [];
    return geo.sections[geo.place[index][0]].filter(o=>o.lod===0);
  }
  function vertexFields(){
    const obj=modelParts()[part];if(!obj)return;
    const section=geo.place[index][0],key=[section,obj.part,vertex].join(':');
    const values=track.original.vertices?.[detail]?.[key]?.value||obj.v.slice(vertex*3,vertex*3+3);
    ['vertexX','vertexY','vertexZ'].forEach((id,i)=>$(id).value=values[i]);
    $('worldVertex').max=obj.v.length/3;$('worldVertex').value=vertex+1;
    if(marker&&scene?.gl){
      const p=geo.place[index],edit=track.original.placements?.[detail]?.[index];
      const a=(edit?.angle??p[5])*Math.PI/1024,q=obj.pos||[0,0,0],x=values[0]+q[0],z=values[2]+q[2];
      const world=[p[2]+x*Math.cos(a)-z*Math.sin(a),(edit?.height??p[3])+values[1]+q[1],p[4]+z*Math.cos(a)+x*Math.sin(a)];
      const gl=scene.gl;gl.bindBuffer(gl.ARRAY_BUFFER,marker.buf);gl.bufferSubData(gl.ARRAY_BUFFER,0,new Float32Array(world));
      marker.on=$('meshEditor').open&&!obj.anim;scene.dirty=true;
    }
  }
  function selectModel(){
    part=0;vertex=0;$('worldPart').replaceChildren();
    modelParts().forEach((o,i)=>$('worldPart').add(new Option(o.name,i)));
    vertexFields();
  }
  function render(fit=false){
    if(!geo||!scene?.gl)return;
    scene.clear();const mesh=new GLV.MeshBuilder(textures),edits=track.original?.placements?.[detail]||{};
    const sections=geo.sections.map(parts=>parts.filter(o=>o.lod===0).map(o=>({...o})));
    for(const [key,edit] of Object.entries(track.original.vertices?.[detail]||{})){
      const [section,part,vertex]=key.split(':').map(Number),obj=sections[section]?.find(o=>o.part===part);
      if(!obj)continue;
      if(!obj.edited){obj.v=obj.v.slice();obj.edited=true;}
      obj.v.splice(3*vertex,3,...edit.value);
    }
    for(const [i,p] of geo.place.entries()){
      const edit=edits[i];
      for(const part of sections[p[0]]||[])
        mesh.add(part,p[2],edit?.height??p[3],p[4],(edit?.angle??p[5])*Math.PI/1024);
    }
    scene.setMesh(mesh);marker=scene.addLines([0,0,0],[1,.7,.2,1],'points');bounds=[mesh.min,mesh.max];
    if(fit)scene.frame(...bounds,true);
    scene.info=geo.place.length+' placements · '+geo.sections.length+' models';
    scene.opts.anim=show;piece();vertexFields();
  }
  function renderCustom(fit){
    if(!geo||!scene?.gl)return;
    const layout=TrackNative.layout(track);customLayout=layout;customDirty=false;
    let ts=textures;
    if(track.roadImage){
      const indexed=TrackDetails.quantize(track.roadImage,textures.pal),rgba=new Uint8ClampedArray(64*64*4);
      for(let i=0;i<4096;i++){rgba.set(textures.pal.subarray(indexed[i]*3,indexed[i]*3+3),4*i);rgba[4*i+3]=255;}
      ts={pal:textures.pal,tex:textures.tex.slice()};ts.tex.push({...ts.tex[0],w:64,h:64,frames:[rgba],seq:null});
    }
    const mesh=new GLV.MeshBuilder(ts),base=geo.sections[0][0];
    const tile=track.roadImage?{...base,f:base.f.map(f=>f[0]===0?[ts.tex.length-1,...f.slice(1)]:f)}:base;
    for(const section of layout.sections){
      const v=[];
      for(let i=0;i<tile.v.length;i+=3)v.push(...TrackNative.roadVertex(section,tile.v[i],tile.v[i+2]));
      mesh.add({...tile,v},section.origin[0],section.height,section.origin[1]);
    }
    for(const o of layout.scenery){
      const parts=geo.sections.find(s=>s[0]?.name===o.model)||[];
      for(const part of parts)if(part.lod===0)mesh.add(part,o.p[0],o.height,o.p[1],(o.angle||0)*Math.PI/1024);
    }
    scene.clear();scene.setMesh(mesh);
    if($('worldCollision').checked){
      const edges=[],walls=[];
      for(const s of layout.sections){
        for(const [i,j] of [[0,2],[1,3]])edges.push(s.edges[i][0],s.y+20,s.edges[i][1],s.edges[j][0],s.Y+20,s.edges[j][1]);
      }
      for(const segment of layout.barriers)for(const p of segment){
        const nearest=layout.sections.reduce((best,s)=>TrackGeometry.dist(s.origin,p)<TrackGeometry.dist(best.origin,p)?s:best,layout.sections[0]);
        walls.push(p[0],nearest.height+100,p[1]);
      }
      scene.addLines(edges,[.35,.94,.85,1],'lines');if(walls.length)scene.addLines(walls,[1,.53,.31,1],'lines');
    }
    bounds=[mesh.min,mesh.max];if(fit)scene.frame(...bounds,true);
    scene.info=layout.sections.length+' road sections · '+layout.scenery.length+' scenery placements';scene.opts.anim=show;scene.dirty=true;
  }
  async function load(){
    const request=++token;
    const assetSlot=slot==='custom'?'MAP1':slot,entry=window.MANIFEST.tracks.find(t=>t.key===assetSlot);
    if(!entry)return;
    geo=null;$('worldPiece').replaceChildren();$('worldStatus').textContent='Loading scene…';
    try{
      const [g,raw,low]=await Promise.all([SCR.load(entry.variants[detail].src,'track:'+assetSlot+detail),
        SCR.load('data/tex_'+assetSlot+'.js','tex:'+assetSlot),detail==='L'?SCR.load(entry.lowTexDiff.src,entry.lowTexDiff.key):null]);
      if(request!==token)return;
      geo=g;textures=GLV.decodeTexSet(raw,low);
      if(!scene)scene=new GLV.Scene($('worldCanvas'),$('worldStatus'));
      if(!track.original){renderCustom(true);return;}
      const options=document.createDocumentFragment();
      for(const [i,p] of g.place.entries()){
        const name=g.sections[p[0]]?.[0]?.name||'Model '+p[0];
        options.append(new Option((i+1)+' · '+name+' · '+(p[1]===1?'Road / solid':'Scenery'),i));
      }
      $('worldPiece').append(options);index=0;piece();selectModel();
      if(scene.gl)render(true);
    }catch(err){if(request===token)$('worldStatus').textContent=err.message;}
  }
  function sync(src){
    const next=src?.slot||'custom',edits=JSON.stringify(src?[src.placements?.[detail],src.vertices?.[detail]]:[track.points,track.profile,track.width,track.smooth,track.scenery,track.props,track.barriers,track.roadImage]);
    $('viewTabs').hidden=false;$('topLabel').hidden=true;$('sceneInspector').hidden=!src;$('flatCamera').hidden=!!src;
    if(slot!==next){
      token++;customLayout=null;customDirty=true;slot=next;geo=null;index=0;marker=null;
      if(scene?.gl){scene.clear();scene.info='';scene.dirty=true;}
      visible(!!src);
    }else if(edits!==lastEdits){if(src){render();piece();}else{customDirty=true;if(show)renderCustom(false);}}
    lastEdits=edits;
  }
  function follow(frame){
    if(!show||!geo||!scene?.gl)return;
    if(!track.original){
      if(!customLayout)return;
      const s=course.length*progress,[x,z]=customLayout.point(s),[X,Z]=customLayout.point(s+1);
      scene.cam.t=[x,course.profile(s)[0]*200+250,z];scene.cam.dist=3000;scene.cam.pitch=.24;scene.cam.yaw=Math.atan2(x-X,z-Z);scene.dirty=true;return;
    }
    const [x,z]=frame.p.map(v=>v*200);let closest=Infinity,height=0;
    geo.place.forEach((p,i)=>{
      if(p[1]!==1)return;
      const distance=(p[2]-x)**2+(p[4]-z)**2;
      if(distance<closest){closest=distance;height=track.original.placements?.[detail]?.[i]?.height??p[3];}
    });
    scene.cam.t=[x,height+250,z];scene.cam.dist=3000;scene.cam.pitch=.24;
    scene.cam.yaw=Math.atan2(-frame.t[0],-frame.t[1]);scene.dirty=true;
  }
  function bind(){
    new ResizeObserver(()=>{if(show&&scene?.gl)scene.dirty=true;}).observe($('worldCanvas'));
    $('worldCollision').onchange=()=>{customDirty=true;visible(true);};
    $('worldView').onclick=()=>visible(true);$('planView').onclick=()=>visible(false);
    $('worldDetail').onchange=e=>{detail=e.target.value;load();};
    $('worldPiece').onchange=e=>{index=Number(e.target.value);piece();selectModel();};
    $('meshEditor').ontoggle=vertexFields;
    $('worldPart').onchange=e=>{part=Number(e.target.value);vertex=0;vertexFields();};
    $('worldVertex').onchange=e=>{if(e.target.validity.valid&&e.target.value)vertex=Number(e.target.value)-1;vertexFields();};
    ['vertexX','vertexY','vertexZ'].forEach((id,axis)=>$(id).onchange=e=>{
      if(!geo||!e.target.validity.valid||e.target.value===''){vertexFields();return;}
      const obj=modelParts()[part],base=obj.v.slice(vertex*3,vertex*3+3),key=[geo.place[index][0],obj.part,vertex].join(':');
      change(()=>{
        const all=track.original.vertices||={},edits=all[detail]||={};
        const value=(edits[key]?.value||base).slice();value[axis]=Number(e.target.value);
        if(value.every((v,i)=>v===base[i]))delete edits[key];else edits[key]={base,value};
      });
    });
    $('fitWorld').onclick=()=>{visible(true);if(scene?.gl&&bounds)scene.frame(...bounds,true);};
    $('focusPiece').onclick=()=>{
      visible(true);if(!geo||!scene?.gl)return;
      const p=geo.place[index],edit=track.original.placements?.[detail]?.[index];
      scene.cam.t=[p[2],edit?.height??p[3],p[4]];
      scene.cam.dist=Math.max(2000,...geo.sections[p[0]].map(o=>o.r*3));scene.dirty=true;
    };
    for(const id of ['pieceHeight','pieceYaw'])$(id).onchange=e=>{
      if(!geo||!track.original)return;
      const n=e.target.valueAsNumber;if(!Number.isFinite(n)||!e.target.validity.valid){piece();return;}
      const base=geo.place[index],saved=track.original.placements?.[detail]?.[index];
      const edit={base,height:saved?.height??base[3],angle:saved?.angle??base[5]};
      if(id==='pieceHeight')edit.height=Math.round(n*200);else edit.angle=Math.round((n%360)*1024/180);
      change(()=>{
        const all=track.original.placements||={},variant=all[detail]||={};
        if(edit.height===base[3]&&edit.angle===base[5])delete variant[index];else variant[index]=edit;
      });
    };
  }
  return {sync,bind,follow,plan:()=>visible(false)};
})();
