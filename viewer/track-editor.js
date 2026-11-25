'use strict';
const $=id=>document.getElementById(id);
const icons={plus:'M12 5v14M5 12h14',download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',map:'m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15',pointer:'m5 3 14 9-7 1-3 7z',addpoint:'M4 17 9 8l9 5M17 3v6m-3-3h6M3 17h3v3H3zM8 7h3v3H8z',hand:'M7 12V7a1.5 1.5 0 0 1 3 0v4-6a1.5 1.5 0 0 1 3 0v6-5a1.5 1.5 0 0 1 3 0v5-3a1.5 1.5 0 0 1 3 0v7q0 6-6 6h-1q-3 0-5-3l-4-6q0-3 3-1l1 1z',undo:'m8 4-5 5 5 5M3 9h10q7 0 7 9',redo:'m16 4 5 5-5 5m5-5H11q-7 0-7 9',sliders:'M3 6h6m4 0h8M3 12h10m4 0h4M3 18h3m4 0h11M9 3v6m4 0v6m-7 0v6',play:'m8 4 12 8-12 8z',pause:'M8 5v14m8-14v14',flag:'M5 21V4q4-3 8 0t7 0v10q-4 3-7 0t-8 0',trash:'M3 6h18M8 6V3h8v3M6 6l1 14h10l1-14M10 9v8m4-8v8',camera:'M3 7h4l2-3h6l2 3h4v13H3zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0'};
function icon(name){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>';}
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
const {curve,presets,dist}=TrackGeometry;
const copy=x=>JSON.parse(JSON.stringify(x)),key='screamer.workshop.v1';
function fresh(i=0){return {...TrackDetails.checked(presets[i]),...copy(presets[i]),width:22,smooth:1.15,scenery:"park"};}
function checked(x){
  if(!x||typeof x.name!=='string'||!x.name.trim()||x.name.length>46||!Array.isArray(x.points)||x.points.length<4||x.points.length>48||!x.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1800))||!Number.isFinite(x.width)||x.width<12||x.width>34||!Number.isFinite(x.smooth)||x.smooth<.3||x.smooth>1.7)throw Error('This file is not a valid circuit project.');
  return {...(x.original?{}:TrackDetails.checked(x)),...(x.original?{original:TrackOriginal.validate(x.original,x.points)}:{}),name:x.name.trim(),points:copy(x.points),width:x.width,smooth:x.smooth,scenery:["park","woodland","open"].includes(x.scenery)?x.scenery:"park"};
}
let track=fresh(),status='Draft saved on this device';
try{const saved=localStorage.getItem(key);if(saved)track=checked(JSON.parse(saved));}catch{status='Local draft unavailable · Save project to keep a copy';}
let course=curve(track),sel=0,mode='select',zoom=1,origin=[0,0],playing=false,progress=0,lastTime=0,drag=null,past=[],future=[],W=0,H=0,scale=1;
const map=$('map'),cam=$('camera'),ctx=map.getContext('2d'),cc=cam.getContext('2d'),sky=new Image();
sky.onload=()=>drawCamera();sky.src=SCR.url('img/MAP1H.DAT/MAP1_BCK.png');
function say(s){$('status').textContent=s;}
function remember(){past.push(JSON.stringify(track));if(past.length>80)past.shift();future=[];}
function save(){try{localStorage.setItem(key,JSON.stringify(track));say('Draft saved on this device');}catch{say('Local storage unavailable · Use Save project');}}
function recalc(){course=curve(track);vegetation=TrackGeometry.trees(track,course);transport();sel=Math.min(sel,track.points.length-1);sync();draw();drawCamera();}
function history(undo){
  const src=undo?past:future,dest=undo?future:past;if(!src.length)return;
  dest.push(JSON.stringify(track));track=JSON.parse(src.pop());recalc();save();
}
function setMode(m){if(m==='add'&&track.original)m='select';mode=m;for(const x of ['select','add','pan'])$(x+'Tool').setAttribute('aria-pressed',x===m);
  map.style.cursor={select:'default',add:'crosshair',pan:'grab'}[m];$('mapHint').textContent={select:track.original?'Drag a knot to edit the racing line':'Drag a point to shape the circuit',add:'Click to insert on the nearest stretch',pan:'Drag to move the plan'}[m];}
let currentSlot='',edgeSegments=[];
function syncOriginal(){
  const src=track.original,slot=src?.slot||'';
  $('customSettings').hidden=!!src;$('originalSettings').hidden=!src;
  $('addTool').disabled=!!src;$('start').hidden=!!src;$('remove').hidden=!!src;
  $('cameraTitle').textContent=src?'Racing line preview':'Track preview';
  $('roadLegend').textContent=src?'Road edges':'Road';
  if(src){
    $('widthStat').textContent='Variable';
    $('originalInfo').textContent=slot+' · '+(src.reverse?'Reverse':'Normal')+' · Opponent '+(src.line+1)+'. Drag a knot to change this racing line. The 3D scene includes the original road and scenery. Export packages both graphics detail levels and both directions.';
  }
  if(currentSlot!==slot){
    currentSlot=slot;edgeSegments=[];
    const entry=window.MANIFEST.tracks.find(t=>t.key===slot);
    sky.src=SCR.url((entry||window.MANIFEST.tracks[0]).bck);
    if(entry)SCR.load(entry.variants.H.src,'track:'+slot+'H').then(geo=>{
      if(currentSlot===slot){edgeSegments=geo.edge;draw();}
    }).catch(()=>{say('Road edge overlay unavailable');});
  }
  TrackWorld.sync(src);setMode(mode);
}
function sync(){
  $('scenery').value=track.scenery;$('title').textContent=track.name;$('name').value=track.name;$('width').value=track.width;$('smooth').value=Math.round(track.smooth*100);
  $('widthValue').textContent=track.width+' m';$('smoothValue').textContent=Math.round(track.smooth*100)+'%';
  $('length').innerHTML=(course.length/1000).toFixed(2)+' <em>km</em>';$('widthStat').innerHTML=track.width+' <em>m</em>';$('count').textContent=String(track.points.length).padStart(2,'0');
  $('pointId').textContent=String(sel+1).padStart(2,'0');$('px').value=track.points[sel][0];$('pz').value=track.points[sel][1];
  $('undo').disabled=!past.length;$('redo').disabled=!future.length;$('start').disabled=sel===0||!!track.original;$('remove').disabled=track.points.length<=4||!!track.original;syncOriginal();TrackAuthor.sync();
}
function change(fn){remember();fn();recalc();save();}
function bounds(){return course.samples.reduce(([x,y,X,Y],{p})=>[Math.min(x,p[0]),Math.min(y,p[1]),Math.max(X,p[0]),Math.max(Y,p[1])],[Infinity,Infinity,-Infinity,-Infinity]);}
let fitScale=1;
let vegetation=TrackGeometry.trees(track,course);
function fit(){const [x,y,X,Y]=bounds();origin=[(x+X)/2,(y+Y)/2];zoom=1;fitScale=Math.min((W-82)/(X-x+track.width),(H-105)/(Y-y+track.width));draw();}
function toScreen(p){return [(p[0]-origin[0])*scale+W/2,(p[1]-origin[1])*scale+H/2];}
function toWorld(x,y){return [(x-W/2)/scale+origin[0],(y-H/2)/scale+origin[1]];}
function line(g,a,b){g.beginPath();g.moveTo(...a);g.lineTo(...b);g.stroke();}
function path(g,ps){g.beginPath();ps.forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.closePath();}
function terrain(x,y){return 32*Math.sin(x*.009+y*.004)+23*Math.cos(y*.012-x*.006)+12*Math.sin(x*.021+y*.018)+7*Math.cos(y*.028-x*.014);}
const terrainTile=document.createElement('canvas');terrainTile.width=900;terrainTile.height=640;
function makeTerrain(){
  const g=terrainTile.getContext('2d'),s=9;g.fillStyle='#27382e';g.fillRect(0,0,900,640);
  for(let y=0;y<640;y+=s)for(let x=0;x<900;x+=s){
    const p=[[x,y],[x+s,y],[x+s,y+s],[x,y+s]],v=p.map(([x,y])=>terrain(x,y)),min=Math.min(...v),max=Math.max(...v);
    g.fillStyle='rgba(8,21,15,'+(0.07+(v[0]+75)/700)+')';g.fillRect(x,y,s,s);
    for(let level=Math.ceil(min/4)*4;level<=max;level+=4){
      const hits=[];for(let k=0;k<4;k++){const j=(k+1)%4;if((v[k]<level)!==(v[j]<level))hits.push(TrackGeometry.mix(p[k],p[j],(level-v[k])/(v[j]-v[k])));}
      g.strokeStyle=level%16?'#73826738':'#89967a55';g.lineWidth=level%16?.65:1;
      for(let i=1;i<hits.length;i+=2)line(g,hits[i-1],hits[i]);
    }
  }
}
makeTerrain();
function draw(){
  if(!W||!H)return;scale=Math.max(.025,fitScale*zoom);ctx.clearRect(0,0,W,H);
  ctx.drawImage(terrainTile,0,0,W,H);
  const tick=50*scale,zero=toScreen([0,0]);ctx.strokeStyle='#bbcca512';ctx.lineWidth=1;
  for(let x=zero[0]%tick;x<W;x+=tick)line(ctx,[x,0],[x,H]);
  for(let y=zero[1]%tick;y<H;y+=tick)line(ctx,[0,y],[W,y]);
  for(const tree of vegetation){const [x,y]=toScreen(tree.p);ctx.fillStyle='#17291d77';ctx.beginPath();ctx.ellipse(x,y,9*scale,6*scale,-.4,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#89947850';ctx.lineWidth=1;ctx.stroke();}
  const p=course.samples.map(s=>toScreen(s.p)),rw=track.width*scale;
  if(track.original){
    ctx.lineWidth=1.4;ctx.strokeStyle='#d7ddc5';ctx.beginPath();
    for(const [x,z,X,Z] of edgeSegments){ctx.moveTo(...toScreen([x/200,z/200]));ctx.lineTo(...toScreen([X/200,Z/200]));}
    ctx.stroke();path(ctx,p);ctx.lineWidth=2;ctx.strokeStyle='#edaa54';ctx.stroke();
  }else{
  ctx.lineJoin='round';ctx.lineCap='round';path(ctx,p);
  for(const [w,col] of [[rw+9,'#12231ba1'],[rw+4,'#aeb79e'],[rw+1,'#d8d9bd'],[Math.max(1,rw-2),'#414747']]){ctx.lineWidth=w;ctx.strokeStyle=col;ctx.stroke();}
  ctx.strokeStyle='#dedcc380';ctx.lineWidth=1;ctx.setLineDash([5*scale,7*scale]);ctx.stroke();ctx.setLineDash([]);
  // Alternating painted kerbs follow the inside edge of each bend.
  for(let s=0;s<course.length;s+=6){
    const f=course.frame(s),g=course.frame(s+4),turn=f.t[0]*g.t[1]-f.t[1]*g.t[0];if(Math.abs(turn)<.038)continue;
    const side=Math.sign(turn)*(track.width/2-.7);
    ctx.lineWidth=Math.max(1.5,2.1*scale);ctx.strokeStyle=(s%12===0)?'#da8b60':'#ebe3bf';ctx.lineCap='butt';
    line(ctx,toScreen(f.p.map((v,i)=>v+side*f.normal[i])),toScreen(g.p.map((v,i)=>v+side*g.normal[i])));
  }
  }
  TrackAuthor.overlay();
  const f=course.frame(0),start=toScreen(f.p);ctx.save();ctx.translate(...start);ctx.rotate(Math.atan2(f.t[1],f.t[0]));
  const cell=rw/8;for(let j=0;j<8;j++)for(let i=0;i<2;i++){ctx.fillStyle=(i+j)%2?'#232b27':'#f6f3d8';ctx.fillRect(i*cell,-rw/2+j*cell,cell+.35,cell+.35);}ctx.restore();
  track.points.forEach((pt,i)=>{const [x,y]=toScreen(pt);ctx.beginPath();ctx.arc(x,y,i===sel?5.6:3.8,0,Math.PI*2);ctx.fillStyle=i===sel?'#ffc260':'#353e37';ctx.fill();ctx.strokeStyle=i===sel?'#28291f':'#e4ddbd';ctx.lineWidth=1.6;ctx.stroke();
    if(i===sel){ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.strokeStyle='#ffca70aa';ctx.lineWidth=1;ctx.stroke();}
  });
  const [sx,sy]=toScreen(track.points[sel]),tag=track.original?'KNOT '+String(sel+1).padStart(2,'0'):sel===0?'01  START / FINISH':'POINT '+String(sel+1).padStart(2,'0');
  ctx.font='bold 9px Menlo, monospace';const tw=ctx.measureText(tag).width+14;
  const tx=Math.max(3,Math.min(W-tw-3,sx+15)),ty=Math.max(65,Math.min(H-40,sy-27));
  ctx.fillStyle='#ffc260';ctx.fillRect(tx,ty,tw,18);ctx.fillStyle='#302619';ctx.fillText(tag,tx+7,ty+12);
  if(playing||progress>0){const f=course.frame(progress*course.length);ctx.save();ctx.translate(...toScreen(f.p));ctx.rotate(Math.atan2(f.t[1],f.t[0]));ctx.fillStyle='#ffd377';ctx.strokeStyle='#292b22';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(7,0);ctx.lineTo(-5,-4);ctx.lineTo(-5,4);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();}
  const bar=[5,10,25,50,100,250,500].filter(n=>n*scale<=95).at(-1)||1;
  $('scale').textContent=bar+' m';$('scale').style.width=(bar*scale)+'px';
}
function drawCamera(){
  if(track.original||!cam.width)return;const w=cam.width,h=cam.height,horizon=h*.40,fl=w*.78,s=progress*course.length,f=course.frame(s);
  cc.fillStyle='#9dbcb9';cc.fillRect(0,0,w,h);
  if(sky.complete&&sky.naturalWidth){const shift=((Math.atan2(...f.t)/(Math.PI*2)+1)%1)*sky.width;cc.save();cc.beginPath();cc.rect(0,0,w,horizon+2);cc.clip();for(let i=-1;i<=1;i++)cc.drawImage(sky,(i*sky.width-shift)*w/180,0,sky.width*w/180,horizon*1.2);cc.restore();}
  cc.fillStyle='#596646';cc.fillRect(0,horizon,w,h-horizon);
  const project=(pt,height=course.profile(s)[0])=>{const dx=pt[0]-f.p[0],dy=pt[1]-f.p[1];const z=dx*f.t[0]+dy*f.t[1];if(z<1)return null;return [w/2+(dx*f.normal[0]+dy*f.normal[1])*fl/z,horizon+fl*(3.8+course.profile(s)[0]-height)/z];};
  const cross=(d,side)=>{const a=course.frame(s+d);return project(a.p.map((v,i)=>v+a.normal[i]*side),course.profile(s+d)[0]);};
  const fill=(pts,col)=>{if(pts.every(Boolean)){path(cc,pts);cc.fillStyle=col;cc.fill();}};
  for(const tree of vegetation){
    const p=project(tree.p,course.profile(tree.s)[0]);if(!p||p[1]>h*1.3)continue;
    const height=Math.max(1,(p[1]-horizon)*2.8);cc.fillStyle='#414b32';cc.fillRect(p[0]-height*.045,p[1]-height*.4,height*.09,height*.4);
    cc.fillStyle='#394e3c';cc.beginPath();cc.ellipse(p[0],p[1]-height*.62,height*.44,height*.4,0,0,2*Math.PI);cc.fill();
  }
  for(let d=Math.min(245,course.length*.4);d>2;d-=3){
    const near=Math.max(1.2,d-3),r=track.width/2;
    const strip=(l,h,col)=>fill([cross(d,l),cross(d,h),cross(near,h),cross(near,l)],col);
    strip(-r-.7,r+.7,Math.floor((s+d)/5)%2?'#dfd7ad':'#b46c4e');strip(-r,r,Math.floor((s+d)/7)%2?'#515452':'#535653');
    if(Math.floor((s+d)/7)%2)strip(-.12,.12,'#ddd6bb');
  }
}
function resize(){
  const rect=map.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),old=W>0;
  const previous=[W,H];W=rect.width;H=rect.height;map.width=Math.round(W*dpr);map.height=Math.round(H*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
  if(!old||previous[0]!==W||previous[1]!==H)fit();else draw();
  cam.width=Math.max(1,Math.round(cam.clientWidth));cam.height=Math.max(1,Math.round(cam.clientHeight));drawCamera();
}
new ResizeObserver(resize).observe($('maparea'));new ResizeObserver(resize).observe(cam);
function pointer(e){const r=map.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
function select(i){sel=(i+track.points.length)%track.points.length;sync();draw();}
function nearest(p,list){let best=Infinity,index=0;list.forEach((v,i)=>{const d=dist(p,v);if(d<best){best=d;index=i;}});return {index,best};}
function clamp(v,lo,hi){return Math.max(lo,Math.min(hi,v));}
const coord=v=>clamp(Math.round(v),-1800,1800);
map.onpointerdown=e=>{
  if(e.button!==0&&e.button!==1)return;
  const pos=pointer(e),p=toWorld(...pos);map.focus({preventScroll:true});map.setPointerCapture(e.pointerId);
  if(mode==='pan'||e.button===1||e.altKey){drag={type:'pan',pos,origin:[...origin]};return;}
  if(TrackAuthor.click(p))return;
  if(mode==='add'){
    if(track.points.length>=48){say('A circuit can have up to 48 control points.');return;}
    const sample=course.samples[nearest(p,course.samples.map(s=>s.p)).index],i=sample.seg+1;change(()=>{track.profile.splice(i,0,course.profile(sample.length));track.points.splice(i,0,p.map(coord));sel=i;});return;
  }
  if(TrackAuthor.pick(p,pos))return;
  const hit=nearest(p,track.points);
  if(hit.best*scale<=16){select(hit.index);drag={type:'point',pos,initial:track.points[sel].slice(),moved:false};}
};
map.onpointermove=e=>{
  if(!drag)return;const pos=pointer(e),dx=(pos[0]-drag.pos[0])/scale,dy=(pos[1]-drag.pos[1])/scale;
  if(drag.type==='pan'){origin=[drag.origin[0]-dx,drag.origin[1]-dy];draw();return;}
  if(!drag.moved){if(dist(pos,drag.pos)<2)return;remember();drag.moved=true;}
  if(drag.type==='object'){TrackAuthor.move(dx,dy);return;}
  track.points[sel]=[coord(drag.initial[0]+dx),coord(drag.initial[1]+dy)];recalc();
};
map.onpointerup=map.onpointercancel=map.onlostpointercapture=()=>{if(drag?.moved)save();drag=null;};
function zoomAt(factor,pos=[W/2,H/2]){const old=toWorld(...pos);zoom=clamp(zoom*factor,.35,6);scale=fitScale*zoom;const now=toWorld(...pos);origin=origin.map((v,i)=>v+old[i]-now[i]);draw();}
map.onwheel=e=>{e.preventDefault();zoomAt(Math.exp(-e.deltaY*.0015),pointer(e));};
$('zoomIn').onclick=()=>zoomAt(1.25);$('zoomOut').onclick=()=>zoomAt(.8);$('fit').onclick=fit;
for(const m of ['select','add','pan'])$(m+'Tool').onclick=()=>{TrackAuthor.cancel();setMode(m);};
$('prev').onclick=()=>select(sel-1);$('next').onclick=()=>select(sel+1);
$('start').onclick=()=>change(()=>{track.profile=[...track.profile.slice(sel),...track.profile.slice(0,sel)];track.points=[...track.points.slice(sel),...track.points.slice(0,sel)];sel=0;progress=0;transport();});
$('remove').onclick=()=>{if(track.points.length>4)change(()=>{track.profile.splice(sel,1);track.points.splice(sel,1);});};
$('name').onchange=e=>{const s=e.target.value.trim();if(s&&s!==track.name)change(()=>track.name=s);else sync();};
for(const [i,id] of ['px','pz'].entries())$(id).onchange=e=>{if(e.target.value!==''&&Number.isFinite(e.target.valueAsNumber))change(()=>track.points[sel][i]=coord(e.target.valueAsNumber));else sync();};
$('scenery').onchange=e=>change(()=>track.scenery=e.target.value);
for(const id of ['width','smooth']){
  let pending=false;$(id).oninput=e=>{if(!pending){remember();pending=true;}track[id]=Number(e.target.value)/(id==='smooth'?100:1);recalc();};
  $(id).onchange=()=>{pending=false;save();};
}
$('undo').onclick=()=>history(true);$('redo').onclick=()=>history(false);
function transport(){$('play').disabled=course.length<1;$('play').innerHTML=icon(playing?'pause':'play');$('play').setAttribute('aria-label',playing?'Pause lap preview':'Play lap preview');$('play').title=$('play').getAttribute('aria-label');$('progress').value=progress*1000;$('progressText').textContent=Math.round(progress*100)+'%';}
function animate(time){if(!playing)return;if(course.length<1){stop();return;}progress=(progress+Math.min(.1,(time-lastTime)/1000)*42/course.length)%1;lastTime=time;TrackWorld.follow(course.frame(progress*course.length));transport();draw();drawCamera();requestAnimationFrame(animate);}
function stop(){playing=false;transport();}
$('play').onclick=()=>{if(playing)stop();else{playing=true;lastTime=performance.now();transport();requestAnimationFrame(animate);}};
$('progress').oninput=e=>{progress=Number(e.target.value)/1000;TrackWorld.follow(course.frame(progress*course.length));stop();draw();drawCamera();};
document.onkeydown=e=>{
  if(e.target===$('worldCanvas')||$('dialog').open||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  const k=e.key.toLowerCase();if(k==='escape'){TrackAuthor.cancel();draw();return;}if((e.ctrlKey||e.metaKey)&&k==='z'){e.preventDefault();history(!e.shiftKey);return;}if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(['v','a','h'].includes(k))setMode({v:'select',a:'add',h:'pan'}[k]);
  if(k==='delete'||k==='backspace'){e.preventDefault();$('remove').click();}if(k==='f')fit();
};
function filename(){return track.name.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^-|-$/g,'')||'circuit';}
function download(b,name,type){const url=URL.createObjectURL(new Blob([b],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
$('saveDraft').onclick=()=>{if(track.original){exportTrack(true);return;}download(JSON.stringify({version:1,...track},null,2),filename()+'.json','application/json');say('Project downloaded');};
$('loadDraft').onclick=()=>$('projectFile').click();
$('projectFile').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;const document=JSON.parse(await f.text()),x=checked(document);if(x.original&&document.archives){const input=TrackOriginal.restore(x.original,document.archives);Object.assign(sources,input);}replace(x);}catch(err){say(err.message);}finally{e.target.value='';}};
function replace(x){TrackAuthor.cancel();stop();progress=0;transport();change(()=>{track=x;sel=0;});setMode('select');fit();}
function modal(title,html){stop();$('dialogTitle').textContent=title;$('dialogBody').innerHTML=html;if(!$('dialog').open)$('dialog').showModal();}
$('new').onclick=()=>{
  modal('New circuit','<p>Choose a starting layout. Every point can be moved, added, or removed.</p><div class="presets"></div><label for="newName">Circuit name</label><input id="newName" type="text" maxlength="46"><button type="button" class="primary" id="create">Create circuit</button>');
  let chosen=0;const buttons=[];presets.forEach((preset,i)=>{
    const b=document.createElement('button');b.type='button';b.innerHTML='<svg viewBox="-340 -190 680 380"><polygon points="'+preset.points.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="currentColor" stroke-width="13" stroke-linejoin="round"/></svg>'+preset.name;
    b.onclick=()=>{chosen=i;buttons.forEach((el,j)=>el.classList.toggle('active',i===j));$('newName').value=preset.name;};buttons.push(b);document.querySelector('.presets').append(b);
  });buttons[0].click();$('create').onclick=()=>{const x=fresh(chosen);x.name=$('newName').value.trim()||x.name;replace(x);$('dialog').close();};
};
$('original').onclick=()=>{
  const tracks=window.MANIFEST.tracks;
  modal('Load original track','<div class="original-picker"><p>Load the complete circuit with its original road, elevation, textures and scenery. Choose a racing line for the plan view.</p><label>Circuit<select id="factorySlot"></select></label><label>Direction<select id="factoryDirection"><option value="normal">Normal</option><option value="mirrored">Reverse</option></select></label><label>Racing line<select id="factoryLine"></select></label><svg id="factoryMap" aria-hidden="true"><polygon id="factoryPreview" vector-effect="non-scaling-stroke"/></svg><p id="factoryStatus" role="status"></p><button type="button" class="primary" id="factoryLoad">Load track</button></div>');
  for(const entry of tracks)$('factorySlot').add(new Option(entry.name,entry.key));
  for(let i=0;i<10;i++)$('factoryLine').add(new Option('Opponent '+(i+1),i));
  const load=$('factoryLoad'),status=$('factoryStatus'),preview=$('factoryPreview');
  let selection=null,request=0;
  async function previewLayout(){
    const sequence=++request,entry=tracks.find(t=>t.key===$('factorySlot').value);
    const reverse=$('factoryDirection').value==='mirrored',line=Number($('factoryLine').value);
    const asset=entry.data[reverse?'mirrored':'normal'];
    selection=null;load.disabled=true;load.textContent='Load track';preview.setAttribute('points','');status.textContent='Loading '+entry.name+'…';
    try{
      const data=await SCR.load(asset.src,asset.key);
      if(sequence!==request||$('factoryLoad')!==load||!$('dialog').open)return;
      selection=checked(TrackOriginal.create(entry,reverse,line,data));
      const route=curve(selection),pts=route.samples.map(s=>s.p);
      const xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]);
      const x=Math.min(...xs),z=Math.min(...zs),w=Math.max(...xs)-x,h=Math.max(...zs)-z,pad=Math.max(w,h)*.07;
      $('factoryMap').setAttribute('viewBox',[x-pad,z-pad,w+2*pad,h+2*pad].join(' '));
      preview.setAttribute('points',pts.filter((_,i)=>i%5===0).map(p=>p.join(',')).join(' '));
      status.textContent=entry.key+' · '+(route.length/1000).toFixed(2)+' km · '+selection.points.length+' racing-line knots';
      load.disabled=false;
    }catch(err){if(sequence===request){status.textContent=err.message;load.disabled=false;load.textContent='Retry loading';}}
  }
  for(const id of ['factorySlot','factoryDirection','factoryLine'])$(id).onchange=previewLayout;
  load.onclick=()=>{if(!selection){previewLayout();return;}replace(selection);$('dialog').close();say('Original circuit loaded · '+selection.original.slot);};
  previewLayout();
};
$('convert').onclick=()=>{
  modal('Create a custom circuit','<p>Use this racing line as the centre of a flat, editable road. The custom circuit exports to slot 1 with workshop scenery. Layouts longer than 4 km are scaled to fit.</p><button class="primary" type="button" id="makeCustom">Create custom circuit</button>');
  $('makeCustom').onclick=()=>{
    const factor=Math.min(1,4000/course.length);
    const points=Array.from({length:48},(_,i)=>course.at(course.length*i/48).map(v=>coord(v*factor)));
    replace({...fresh(),...TrackDetails.checked({points}),name:track.name.slice(0,39)+' custom',points,width:12,smooth:1});$('dialog').close();
  };
};
function sourcePaths(){return track.original?TrackOriginal.files(track.original):TrackNative.files;}
let sources={},busy=false;
let savingProject=false;
async function exportTrack(project=false){
  savingProject=project;
  if(busy)return;const issue=!track.original&&TrackGeometry.validate(track,course);if(issue){modal('Check circuit geometry','<p class="error"></p>');$('dialogBody').querySelector('p').textContent=issue;return;}
  const description=project?'The project includes all four native source archives and your edits. Reopen it in the workshop to export without selecting the game folder again.':track.original?'This ZIP recreates '+track.original.slot+' in its original slot. It contains the SVGA and VGA graphics, both race directions, road collision, scenery, textures and gameplay data. Extract it into a copy of SCREAMER.':'The ZIP contains four DOS archives for circuit slot 1, including its reverse layout. Extract the ZIP into a copy of <code>SCREAMER/</code> and select the first circuit in the game.';
  modal(project?'Save complete project':'Export native track','<p>'+description+'</p><p id="exportInfo" role="status"></p><button class="primary" type="button" id="build">'+(project?'Download project':'Download track ZIP')+'</button>');
  $('build').onclick=async()=>{
    busy=true;$('build').disabled=true;
    try{
      if(sourcePaths().some(p=>!sources[p])){
        if(location.protocol==='file:'){folderPrompt();$('sourceFolder').click();return;}
        $('exportInfo').textContent='Reading the original circuit archives…';
        try{await Promise.all(sourcePaths().map(async p=>{const r=await fetch('../game/SCREAMER/'+p);if(!r.ok)throw Error();const b=new Uint8Array(await r.arrayBuffer());if(b.length<36||b[0]===60)throw Error();sources[p]=b;}));}catch{folderPrompt();return;}
      }
      $('exportInfo').textContent='Building road geometry and race data…';await new Promise(r=>setTimeout(r,35));
      if(project){
        const doc=TrackOriginal.portable(track,sources);download(JSON.stringify(doc),filename()+'.json','application/json');
        $('dialog').close();say('Complete circuit project downloaded');return;
      }
      const zip=track.original?TrackOriginal.build(track,sources):TrackNative.build(track,sources);download(zip,filename()+'-'+(track.original?.slot||'MAP1')+'.zip','application/zip');$('dialog').close();say('Native circuit package downloaded');
    }catch(err){$('exportInfo').textContent='Export failed. '+err.message;folderPrompt(true);}finally{busy=false;if($('build'))$('build').disabled=false;}
  };
}
function folderPrompt(keepError=false){const info=$('exportInfo');info.textContent=(keepError?info.textContent+' ':'')+'Choose your SCREAMER folder containing the original '+sourcePaths().join(', ')+'.';$('build').textContent='Choose SCREAMER folder';$('build').onclick=()=>$('sourceFolder').click();}
$('sourceFolder').onchange=async e=>{
  try{const picked=Array.from(e.target.files);const input={};
    for(const path of sourcePaths()){const f=picked.find(f=>f.webkitRelativePath.toUpperCase().endsWith('/'+path));if(!f)throw Error('Missing '+path+'. Choose the SCREAMER folder.');input[path]=new Uint8Array(await f.arrayBuffer());}
    Object.assign(sources,input);await exportTrack(savingProject);$('build').click();
  }catch(err){$('exportInfo').textContent=err.message;}finally{e.target.value='';}
};
$('export').onclick=()=>exportTrack();
TrackWorld.bind();TrackAuthor.bind();
setMode('select');sync();say(status);resize();
