const TrackAuthor=(()=>{
  let placing='',first=null,item='',swatchKey=null;
  const fields=['elevation','edgeLeft','edgeRight'];
  function setPlacing(kind){
    placing=kind;first=null;
    $('placementHint').textContent=kind==='prop'?'Click the plan to place the selected model. Escape cancels.':kind==='barrier'?'Click the first end of the barrier. Escape cancels.':'Place an object or draw a barrier on the plan.';
    $('placeProp').setAttribute('aria-pressed',kind==='prop');$('placeBarrier').setAttribute('aria-pressed',kind==='barrier');
    if(kind){TrackWorld.plan();setMode('select');map.style.cursor='crosshair';}
  }
  function selection(){
    const [kind,i]=item.split('/');return {kind,index:Number(i),o:kind==='p'?track.props?.[i]:track.barriers?.[i]};
  }
  function objectFields(){
    const {kind,o}=selection();$('objectFields').hidden=!o;
    if(!o)return;
    const prop=kind==='p',p=prop?o.p:o[0];$('objX').value=p[0];$('objZ').value=p[1];
    $('secondA').textContent=prop?'Yaw (°)':'End X (m)';$('secondB').textContent=prop?'Lift (m)':'End Z (m)';
    $('objA').value=prop?o.yaw:o[1][0];$('objB').value=prop?o.lift:o[1][1];$('flipBarrier').hidden=prop;
  }
  async function stockTexture(g){
    const data=await SCR.load('data/tex_MAP1.js','tex:MAP1');
    const slot=data.tex[0],pixels=atob(slot.f[0]),palette=atob(data.pal),im=g.createImageData(64,64);
    for(let y=0;y<64;y++)for(let x=0;x<64;x++){
      const i=y*64+x,idx=pixels.charCodeAt(Math.floor(y*slot.h/64)*slot.w+Math.floor(x*slot.w/64))*3;
      for(let k=0;k<3;k++)im.data[i*4+k]=palette.charCodeAt(idx+k);im.data[i*4+3]=255;
    }
    return im;
  }
  function swatch(){
    const key=track.roadImage||'';if(swatchKey===key)return;swatchKey=key;
    const cv=$('roadSwatch'),g=cv.getContext('2d');
    if(key){
      const rgb=TrackDetails.rgb(key),im=g.createImageData(64,64);
      for(let i=0;i<4096;i++){im.data.set(rgb.subarray(i*3,i*3+3),i*4);im.data[i*4+3]=255;}
      g.putImageData(im,0,0);
    }else{
      g.fillStyle='#525555';g.fillRect(0,0,64,64);
      stockTexture(g).then(im=>{if(swatchKey==='')g.putImageData(im,0,0);}).catch(()=>{});
    }
    $('resetRoad').disabled=!key;
  }
  let listKey='';
  function sync(){
    $('profileControls').hidden=$('objectInspector').hidden=!!track.original;
    if(track.original){setPlacing('');return;}
    fields.forEach((id,i)=>$(id).value=track.profile?.[sel]?.[i]??0);
    const labels=[...(track.props||[]).map((o,i)=>['p/'+i,(i+1)+' · '+TrackDetails.models[o.model][0]]),...(track.barriers||[]).map((_,i)=>['b/'+i,'Barrier '+(i+1)])];
    const key=JSON.stringify(labels);
    if(key!==listKey){const list=$('objectList');list.replaceChildren();for(const [k,label] of labels)list.add(new Option(label,k));listKey=key;}
    if(!labels.some(([k])=>k===item))item=labels[0]?.[0]||'';
    $('objectList').value=item;$('objectList').hidden=!labels.length;objectFields();swatch();
  }
  function click(p){
    if(!placing||track.original)return false;
    p=p.map(coord);
    if(placing==='barrier'&&!first){first=p;$('placementHint').textContent='Click the other end. Reverse direction to flip the collision side.';draw();return true;}
    if(first&&dist(first,p)<1)return true;
    const kind=placing,start=first;
    if((kind==='prop'?track.props.length:track.barriers.length)>=(kind==='prop'?256:128)){say('Placement limit reached');setPlacing('');return true;}
    setPlacing('');
    change(()=>{if(kind==='prop'){item='p/'+track.props.length;track.props.push({p,model:$('propType').value,yaw:0,lift:0});}
      else{item='b/'+track.barriers.length;track.barriers.push([start,p]);}});
    return true;
  }
  function pick(p,pos){
    if(track.original||mode!=='select')return false;
    let best=10/scale,hit=null;
    function test(target,key,end){
      const d=dist(p,target);
      if(d<=best){best=d;hit={key,end,initial:[...target]};}
    }
    track.props.forEach((o,i)=>test(o.p,'p/'+i,0));
    track.barriers.forEach((b,i)=>b.forEach((pt,end)=>test(pt,'b/'+i,end)));
    if(!hit)return false;
    item=hit.key;drag={type:'object',pos,...hit,moved:false};sync();draw();return true;
  }
  function move(dx,dz){
    const {kind,o}=selection(),next=[coord(drag.initial[0]+dx),coord(drag.initial[1]+dz)];
    if(!o)return;
    if(kind==='p')o.p=next;else if(dist(next,o[1-drag.end])>=1)o[drag.end]=next;
    recalc();
  }
  function overlay(){
    if(track.original)return;
    if($('edgeDetails').open||track.profile?.some(p=>p[1]||p[2])){
      ctx.strokeStyle='#7ce0d1';ctx.lineWidth=1.5;ctx.setLineDash([4,4]);
      for(const side of [1,-1]){
        const pts=course.samples.filter((_,i)=>i%4===0).map(q=>{
          const f=course.frame(q.length),offset=side*(track.width/2+course.profile(q.length)[side===1?2:1]);
          return toScreen(q.p.map((v,i)=>v+offset*f.normal[i]));
        });if(pts.length){path(ctx,pts);ctx.stroke();}
      }ctx.setLineDash([]);
    }
    track.barriers?.forEach(([a,b],i)=>{ctx.strokeStyle=item==='b/'+i?'#fff1b5':'#f89264';ctx.lineWidth=3;const start=toScreen(a),end=toScreen(b);line(ctx,start,end);
      const angle=Math.atan2(end[1]-start[1],end[0]-start[0]),mid=TrackGeometry.mix(start,end,.5);
      for(const turn of [-.55,.55])line(ctx,mid,[mid[0]-7*Math.cos(angle+turn),mid[1]-7*Math.sin(angle+turn)]);
      if(item==='b/'+i){ctx.fillStyle='#fff1b5';for(const p of [start,end])ctx.fillRect(p[0]-3,p[1]-3,6,6);}});
    track.props?.forEach((o,i)=>{const [x,y]=toScreen(o.p);ctx.fillStyle=item==='p/'+i?'#ffc260':'#8bcaa3';ctx.fillRect(x-4,y-4,8,8);});
    if(first){const [x,y]=toScreen(first);ctx.fillStyle='#ffbe68';ctx.fillRect(x-4,y-4,8,8);}
  }
  function readCanvas(cv){
    const rgba=cv.getContext('2d').getImageData(0,0,64,64).data,rgb=new Uint8Array(12288);
    for(let i=0;i<4096;i++)rgb.set(rgba.subarray(i*4,i*4+3),3*i);
    return btoa(String.fromCharCode(...rgb));
  }
  async function painter(){
    modal('Paint road texture','<canvas id="paintRoad" width="64" height="64" aria-label="Road texture painting canvas"></canvas><div class="paint-controls"><label>Colour <input type="color" id="brushColour" value="#eec15c"></label><label>Brush <select id="brushWidth"><option>1</option><option selected>3</option><option>8</option></select> px</label><button id="undoPaint" type="button" disabled>Undo stroke</button></div><button id="applyPaint" class="primary" type="button">Apply texture</button>');
    const cv=$('paintRoad'),g=cv.getContext('2d'),apply=$('applyPaint');let last=null;
    g.imageSmoothingEnabled=false;g.drawImage($('roadSwatch'),0,0);
    if(!track.roadImage){
      apply.disabled=true;
      try{
        const im=await stockTexture(g);
        if($('paintRoad')!==cv||!$('dialog').open)return;
        g.putImageData(im,0,0);
      }catch{say('Stock texture unavailable. Painting starts with the road swatch.');}
      apply.disabled=false;
    }
    const undo=[];
    const paint=e=>{
      const r=cv.getBoundingClientRect(),x=Math.floor((e.clientX-r.left)*64/r.width),y=Math.floor((e.clientY-r.top)*64/r.height);
      const a=last||[x,y],steps=Math.max(1,Math.abs(x-a[0]),Math.abs(y-a[1])),w=Number($('brushWidth').value);
      g.fillStyle=$('brushColour').value;
      for(let i=1;i<=steps;i++)g.fillRect(Math.round(a[0]+(x-a[0])*i/steps)-Math.floor(w/2),Math.round(a[1]+(y-a[1])*i/steps)-Math.floor(w/2),w,w);
      last=[x,y];
    };
    cv.onpointerdown=e=>{if(e.button!==0)return;cv.setPointerCapture(e.pointerId);undo.push(g.getImageData(0,0,64,64));if(undo.length>40)undo.shift();$('undoPaint').disabled=false;last=null;paint(e);};
    cv.onpointermove=e=>{if(last)paint(e);};cv.onpointerup=cv.onpointercancel=cv.onlostpointercapture=()=>last=null;
    $('undoPaint').onclick=()=>{if(undo.length)g.putImageData(undo.pop(),0,0);$('undoPaint').disabled=!undo.length;};
    apply.onclick=()=>{change(()=>track.roadImage=readCanvas(cv));$('dialog').close();};
  }
  function bind(){
    for(const [k,[name]] of Object.entries(TrackDetails.models))$('propType').add(new Option(name,k));
    fields.forEach((id,i)=>$(id).onchange=e=>{
      const v=e.target.valueAsNumber;if(!Number.isFinite(v)||!e.target.validity.valid){sync();return;}
      change(()=>track.profile[sel][i]=v);
    });
    $('edgeDetails').ontoggle=draw;
    $('placeProp').onclick=()=>setPlacing(placing==='prop'?'':'prop');
    $('placeBarrier').onclick=()=>setPlacing(placing==='barrier'?'':'barrier');
    $('objectList').onchange=e=>{item=e.target.value;objectFields();draw();};
    $('deleteObject').onclick=()=>{const {kind,index,o}=selection();if(o)change(()=>(kind==='p'?track.props:track.barriers).splice(index,1));};
    $('flipBarrier').onclick=()=>{const {kind,o}=selection();if(kind==='b'&&o)change(()=>o.reverse());};
    ['objX','objZ','objA','objB'].forEach((id,i)=>$(id).onchange=e=>{
      const {kind,o}=selection(),v=e.target.valueAsNumber;if(!o)return;
      const prop=kind==='p',limit=prop&&i>=2?(i===2?360:100):1800;
      if(!Number.isFinite(v)||Math.abs(v)>limit){objectFields();say('Enter a value between '+(-limit)+' and '+limit+'.');return;}
      if(!prop){const b=copy(o);b[i>>1][i%2]=v;if(dist(...b)<1){objectFields();return;}}
      change(()=>{if(prop&&i>=2)o[i===2?'yaw':'lift']=v;else (prop?o.p:o[i>>1])[i%2]=v;});
    });
    $('editRoad').onclick=painter;
    $('chooseRoad').onclick=()=>$('roadFile').click();$('resetRoad').onclick=()=>change(()=>track.roadImage='');
    $('roadFile').onchange=async e=>{
      const f=e.target.files[0],owner=track;if(!f)return;
      const url=URL.createObjectURL(f);
      try{
        const img=new Image();img.src=url;await img.decode();if(track!==owner)return;
        const cv=document.createElement('canvas');cv.width=cv.height=64;const g=cv.getContext('2d');
        g.fillStyle='#505050';g.fillRect(0,0,64,64);g.drawImage(img,0,0,64,64);
        change(()=>track.roadImage=readCanvas(cv));
      }catch{say('Choose a readable road texture image.');}finally{URL.revokeObjectURL(url);e.target.value='';}
    };
  }
  return {bind,sync,overlay,click,pick,move,cancel:()=>setPlacing('')};
})();
