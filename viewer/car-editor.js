'use strict';
(() => {
const $=id=>document.getElementById(id),key='screamer.car.workshop.v1';
let car=CarModel.fresh(),saved=false,readError='';
try{const value=localStorage.getItem(key);if(value){car=CarModel.validate(JSON.parse(value));saved=true;}}catch{readError='Local draft could not be opened';}
let before=[],after=[],data,cam={...CarRender.studio},wire=false,view='studio',nextFrame=0,working=false,brush=null,folderFiles=null,turn=null,surfaceCar=null,selectedSurface=null;
const note=text=>$('status').textContent=text;
function push(){before.push(JSON.stringify(car));if(before.length>35)before.shift();after=[];}
function persist(){try{localStorage.setItem(key,JSON.stringify(car));note('Draft saved locally');}catch{note('Use Project → Save to keep this draft');}}
function change(fn){push();fn();sync();persist();}
function restore(undo){
  const source=undo?before:after,target=undo?after:before;if(!source.length)return;
  target.push(JSON.stringify(car));car=CarModel.validate(JSON.parse(source.pop()));sync();persist();
}
function download(bytes,name,type){const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function filename(){return car.name.trim().toLowerCase().replace(/\s+/g,'-')||'car';}
function fail(err){dialog('Something needs attention');message(err.message||String(err));}
function dialog(title){$('dialogTitle').textContent=title;$('dialogBody').replaceChildren();if(!$('modal').open)$('modal').showModal();}
function message(text){const p=document.createElement('p');p.className='dialogtext';p.textContent=text;$('dialogBody').append(p);return p;}
function buttons(items){const wrap=document.createElement('div');wrap.className='dialogbuttons';for(const [label,fn,primary] of items){const b=document.createElement('button');b.type='button';b.textContent=label;if(primary)b.className='red';b.onclick=fn;wrap.append(b);}$('dialogBody').append(wrap);}
$('close').onclick=()=>{if(!working)$('modal').close();};$('modal').oncancel=e=>{if(working)e.preventDefault();};
const labels={length:'Overall length',width:'Body width',height:'Roof height',cabin:'Cabin position',wing:'Rear wing height',number:'Race number',speed:'Top speed',grip:'Tyre grip',accel:'Acceleration'};
function formatted(k,v){if(k==='speed')return v+' km/h';if(k==='grip')return v.toFixed(2)+' ×';if(k==='cabin'&&v>0)return '+'+v+' u';return ['length','width','height','cabin','wing'].includes(k)?v+' u':String(v);}
function range(id,parent,step=1){
  const row=document.createElement('div');row.className='range';
  row.innerHTML='<div><label for="'+id+'">'+labels[id]+'</label><output id="'+id+'Value"></output></div><input type="range" id="'+id+'">';
  $(parent).append(row);const el=$(id),[min,max]=CarModel.columns[id];Object.assign(el,{min,max,step});
  let started=false;el.oninput=()=>{if(!started){push();started=true;}car[id]=Number(el.value);sync();};
  el.onchange=()=>{started=false;persist();};
}
for(const k of ['length','width','height','cabin','wing'])range(k,'shapeFields',k==='wing'||k==='cabin'?1:5);
for(const k of ['speed','grip','accel'])range(k,'driveFields',k==='grip'?.01:k==='accel'?10:1);
range('number','numberField');
for(const [id,label] of [['base','Body paint'],['accent','Accent paint']]){
  const el=document.createElement('label');el.className='colorfield';el.innerHTML='<input type="color" id="'+id+'">'+label+'<output id="'+id+'Value"></output>';$('colors').append(el);
  let started=false;$(id).oninput=e=>{if(!started){push();started=true;}car[id]=e.target.value;sync();};$(id).onchange=()=>{started=false;persist();};
}
for(const name of CarModel.patterns)$('pattern').add(new Option(name,name));
$('pattern').onchange=e=>change(()=>car.pattern=e.target.value);
$('name').onchange=e=>{const name=e.target.value.trim();try{CarModel.validate({...car,name});if(name!==car.name)change(()=>car.name=name);}catch(err){e.target.value=car.name;fail(err);}};
function requestDraw(){if(!nextFrame)nextFrame=requestAnimationFrame(()=>{nextFrame=0;const cv=$('model'),r=cv.getBoundingClientRect();if(!r.width||!r.height)return;
  const dpr=Math.min(window.devicePixelRatio||1,1.5,1250/r.width);cv.width=Math.round(r.width*dpr);cv.height=Math.round(r.height*dpr);
  CarRender.draw(cv,data,cam,{ground:true,wire});});}
function atlasPixels(bytes){const ctx=$('atlas').getContext('2d'),img=ctx.createImageData(128,128);for(let i=0;i<128*128;i++){img.data[4*i]=bytes[3*i];img.data[4*i+1]=bytes[3*i+1];img.data[4*i+2]=bytes[3*i+2];img.data[4*i+3]=255;}ctx.putImageData(img,0,0);}
function encodeAtlas(bytes){return btoa(String.fromCharCode(...bytes.subarray(0,24576))+String.fromCharCode(...bytes.subarray(24576)));}
for(const [id,info] of CarOriginal.catalog.entries()){
  const gearbox=info.row.vals[6]==='1'?'Automatic':'Manual';
  $('originalCar').add(new Option(info.name+' · '+gearbox,String(id)));
}
$('loadOriginal').onclick=()=>{const id=Number($('originalCar').value);change(()=>car=CarOriginal.load(id));setCamera('studio');tab('body');};
$('stockSurface').onchange=e=>{selectedSurface=Number(e.target.value);sync();};
function sync(){
  const original=car.stock&&CarOriginal.catalog[car.stock.id];
  if(original){
    $('originalCar').value=String(car.stock.id);
    if(surfaceCar!==car.stock.id){
      $('stockSurface').replaceChildren();const materials=CarOriginal.materials(car.stock.id);
      const names={MV_mauto:'Main body',fauto:'Front body',rauto:'Rear body',fai:'Trim'};
      for(const {slot,part} of materials)$('stockSurface').add(new Option((names[part]||part)+' · texture '+slot,String(slot)));
      selectedSurface=materials[0].slot;$('stockSurface').value=String(selectedSurface);
    }
  }else selectedSurface=null;
  surfaceCar=original?car.stock.id:null;
  $('stockMaterials').hidden=!original;
  $('slotLabel').textContent=original?original.slot:'AUTO00';
  for(const id of ['colors','pattern','numberField','importObj'])$(id).hidden=!!original;
  document.querySelector('label[for="pattern"]').hidden=!!original;
  $('importObj').parentElement.nextElementSibling.hidden=!!original;
  for(const id of ['length','width','height'])$(id).step=original?1:5;
  for(const id of ['height','grip','accel']){
    const [min,max]=CarModel.columns[id];$(id).min=original&&id==='height'?200:min;$(id).max=original?{height:900,grip:2.5,accel:2000}[id]:max;
  }
  document.querySelector('#drive .help').textContent=original?'Handling changes apply to the selected transmission. Body dimensions and the car name are shared across its variants.':'Applied to both the automatic and manual versions of your car.';

  $('name').value=car.name;$('carTitle').textContent=car.name;$('modelId').textContent=original?'ORIGINAL  /  '+original.slot:car.shell?'IMPORTED BODY  /  AUTO00':'CUSTOM GT  /  AUTO00';
  for(const k of Object.keys(CarModel.columns)){$(k).value=car[k];$(k+'Value').textContent=formatted(k,car[k]);}
  for(const k of ['base','accent']){$(k).value=car[k];$(k+'Value').textContent=car[k].toUpperCase();}
  $('pattern').value=car.pattern;
  for(const k of ['pattern','base','accent','number'])$(k).disabled=!!car.atlas;
  for(const k of ['cabin','wing'])$(k).disabled=!!car.shell||!!original;
  $('resetPaint').disabled=original?!car.stock.skins[selectedSurface]:!car.atlas;$('stockBody').hidden=!car.shell;
  $('paintHint').textContent=original?'Choose a factory surface to paint. Reset atlas restores this surface for the selected livery.':car.atlas?'Custom atlas active. Reset the atlas to use procedural paint controls again.':'Draw on the atlas or import a PNG. Paint changes appear on the model immediately.';
  $('undo').disabled=!before.length;$('redo').disabled=!after.length;
  data=CarRender.prepare(car,selectedSurface);$('meshStats').textContent=data.parts+' parts · '+data.faces.length+' faces';atlasPixels(data.tex);requestDraw();
  document.querySelectorAll('.preset').forEach((b,i)=>b.setAttribute('aria-pressed',!car.stock&&!car.shell&&CarModel.presets[i].name===car.name));
}
for(const [i,p] of CarModel.presets.entries()){
  const b=document.createElement('button');b.className='preset';b.title='Start from '+p.name;
  b.innerHTML='<span class="presetnum">0'+(i+1)+'</span><canvas width="285" height="100" aria-hidden="true"></canvas><strong>'+p.name+'</strong>';
  b.onclick=()=>{change(()=>{car=CarModel.fresh(i);});setCamera('studio');};$('presets').append(b);
  CarRender.draw(b.querySelector('canvas'),CarRender.prepare(p),{...CarRender.studio,zoom:1.09});
}
function tab(name){document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===name));for(const k of ['body','paint','drive'])$(k).hidden=k!==name;}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
function viewButtons(){document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));}
function setCamera(name){view=name;cam={...CarRender.studio};if(name==='side'){cam.yaw=-Math.PI/2;cam.pitch=.04;}if(name==='top'){cam.yaw=-Math.PI;cam.pitch=Math.PI/2;}viewButtons();requestDraw();}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>setCamera(b.dataset.view));
$('reset').onclick=()=>setCamera('studio');$('wire').onclick=()=>{wire=!wire;$('wire').setAttribute('aria-pressed',wire);requestDraw();};
function orbit(dx,dy){cam.yaw+=dx;cam.pitch=Math.max(-.12,Math.min(Math.PI/2,cam.pitch+dy));view='free';viewButtons();requestDraw();}
const cv=$('model');cv.onpointerdown=e=>{if(e.button!==0)return;turn=[e.clientX,e.clientY];cv.setPointerCapture(e.pointerId);cv.focus({preventScroll:true});};
cv.onpointermove=e=>{if(!turn)return;orbit((turn[0]-e.clientX)*.009,(e.clientY-turn[1])*.009);turn=[e.clientX,e.clientY];};
cv.onpointerup=cv.onlostpointercapture=()=>turn=null;
function zoom(f){cam.zoom=Math.max(.55,Math.min(1.85,cam.zoom*f));requestDraw();}
cv.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.0015));},{passive:false});
cv.onkeydown=e=>{const keys={ArrowLeft:[-.13,0],ArrowRight:[.13,0],ArrowUp:[0,.1],ArrowDown:[0,-.1]};if(keys[e.key]){e.preventDefault();orbit(...keys[e.key]);}else if(e.key==='+'||e.key==='=')zoom(1.1);else if(e.key==='-')zoom(.9);};
$('undo').onclick=()=>restore(true);$('redo').onclick=()=>restore(false);
document.addEventListener('keydown',e=>{if($('modal').open||/INPUT|SELECT/.test(e.target.tagName))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();restore(!e.shiftKey);}});
$('stockBody').onclick=()=>change(()=>car.shell=null);$('importObj').onclick=()=>$('objFile').click();
$('objFile').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>2e6)throw Error('Choose a low-poly OBJ under 2 MB.');const shell=CarModel.parseOBJ(await f.text());change(()=>car.shell=shell);}catch(err){fail(err);}finally{e.target.value='';}};
const atlas=$('atlas');
function paint(e){
  if(!brush)return;const rect=atlas.getBoundingClientRect(),side=Math.min(rect.width,rect.height);
  const x=Math.floor((e.clientX-rect.left-(rect.width-side)/2)*128/side),y=Math.floor((e.clientY-rect.top-(rect.height-side)/2)*128/side);
  if(Math.min(x,y)<0||Math.max(x,y)>=128)return;
  const start=brush.last||[x,y],steps=Math.max(1,Math.abs(x-start[0]),Math.abs(y-start[1]));
  for(let j=1;j<=steps;j++){
    const cx=Math.round(start[0]+(x-start[0])*j/steps),cy=Math.round(start[1]+(y-start[1])*j/steps),r=brush.radius;
    for(let yy=-r;yy<=r;yy++)for(let xx=-r;xx<=r;xx++){const px=cx+xx,py=cy+yy;if(px>=0&&py>=0&&px<128&&py<128&&xx*xx+yy*yy<=r*r+1)brush.bytes.set(brush.color,(py*128+px)*3);}
  }
  brush.last=[x,y];data.tex=brush.bytes;atlasPixels(brush.bytes);requestDraw();
}
atlas.onpointerdown=e=>{if(e.button!==0)return;const color=$('ink').value;brush={bytes:data.tex.slice(),color:[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)),radius:(Number($('brushSize').value)-1)/2};atlas.setPointerCapture(e.pointerId);paint(e);};
atlas.onpointermove=paint;atlas.onpointerup=atlas.onpointercancel=atlas.onlostpointercapture=()=>{if(!brush)return;const stroke=brush;brush=null;if(stroke.last)setPaint(stroke.bytes);};
function setPaint(bytes){change(()=>{if(car.stock)car.stock.skins[selectedSurface]=encodeAtlas(bytes);else car.atlas=encodeAtlas(bytes);});}
$('resetPaint').onclick=()=>change(()=>{if(car.stock)delete car.stock.skins[selectedSurface];else car.atlas=null;});
$('savePng').onclick=()=>atlas.toBlob(blob=>{if(blob)download(blob,filename()+'-atlas.png','image/png');});
$('importPng').onclick=()=>$('pngFile').click();
$('pngFile').onchange=async e=>{let url;try{const f=e.target.files[0];if(!f)return;url=URL.createObjectURL(f);const im=new Image();im.src=url;await im.decode();const c=document.createElement('canvas');c.width=c.height=128;const ctx=c.getContext('2d');ctx.fillStyle=car.base;ctx.fillRect(0,0,128,128);ctx.drawImage(im,0,0,128,128);const src=ctx.getImageData(0,0,128,128).data,b=new Uint8Array(128*128*3);for(let i=0;i<b.length/3;i++)b.set(src.subarray(i*4,i*4+3),i*3);setPaint(b);}catch{fail(Error('Could not read this PNG image.'));}finally{if(url)URL.revokeObjectURL(url);e.target.value='';}};
$('project').onclick=()=>{dialog('Car project');message('Save an editable copy of the body, paint atlas and handling settings, or open an earlier design.');buttons([['Open project',()=>$('importProject').click()],['Save project',()=>{download(JSON.stringify({version:1,...car}),filename()+'.car.json','application/json');$('modal').close();},true]]);};
$('importProject').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>8e6)throw Error('Project exceeds the supported size.');const p=CarModel.validate(JSON.parse(await f.text()));change(()=>car=p);$('modal').close();setCamera('studio');}catch(err){fail(err);}finally{e.target.value='';}};
function exportDialog(){
  dialog('Export to Screamer');if(car.stock){const info=CarOriginal.catalog[car.stock.id];message('Build a ZIP for '+info.name+' ('+info.slot+'). The selected car is updated in its original menu and circuit slots.');}else message('Build a ZIP for the Shadow slot (AUTO00). It includes the car for the menu, all six circuits at both detail levels, and both transmission variants.');
  message('Extract the ZIP into a copy of your SCREAMER folder. To combine it with custom tracks, use that installation as the source.');
  if(location.protocol==='file:'&&!folderFiles){message('Choose the SCREAMER folder containing GFX and DATA. Its files are read locally.');buttons([['Choose SCREAMER folder',()=>$('folder').click(),true]]);}
  else buttons([['Choose source folder',()=>$('folder').click()],['Build game ZIP',build,true]]);
}
$('export').onclick=exportDialog;
$('folder').onchange=e=>{try{const map=new Map();for(const f of e.target.files){const path=f.webkitRelativePath.toUpperCase().split('/').slice(-2).join('/');if(CarNative.files.includes(path))map.set(path,f);}
  const missing=CarNative.files.find(p=>!map.has(p));if(missing)throw Error('Missing '+missing+'. Choose the SCREAMER installation folder.');
  folderFiles=map;build();}catch(err){dialog('Choose game files');message(err.message);buttons([['Choose folder',()=>$('folder').click(),true]]);}finally{e.target.value='';}};
async function build(){
  if(working)return;working=true;dialog('Building native archives');$('close').disabled=true;
  const label=message('Preparing the car…'),progress=document.createElement('progress');progress.max=CarNative.files.length;progress.value=0;$('dialogBody').append(progress);
  try{
    const blob=await CarNative.build(car,async path=>{
      if(folderFiles)return new Uint8Array(await folderFiles.get(path).arrayBuffer());
      const r=await fetch('../game/SCREAMER/'+path);if(!r.ok)throw Error('Could not read '+path);return new Uint8Array(await r.arrayBuffer());
    },(i,total,path)=>{label.textContent=path;progress.value=i;});
    download(blob,filename()+'-screamer.zip','application/zip');$('modal').close();note('Game ZIP downloaded');
  }catch(err){folderFiles=null;dialog('Export needs game files');message(err.message);buttons([['Choose SCREAMER folder',()=>$('folder').click(),true]]);}
  finally{working=false;$('close').disabled=false;}
}
new ResizeObserver(requestDraw).observe(cv);sync();note(readError||(saved?'Draft saved locally':'Ready to edit'));
})();
