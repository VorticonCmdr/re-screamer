// Edit factory records in place. New paint gets private MLB slots so a shared tyre,
// window or trim texture can still be used unchanged by another car.
const CarOriginalNative=(()=>{
  const {dv,concat}=ScreamerArchive;
  const align=(n,a)=>Math.ceil(n/a)*a;
  function extendLibrary(raw,palette,edits,car,quantize){
    const old=dv(raw);let count=0;
    while(old.getUint32(count*16,true)||old.getUint32(count*16+4,true))count++;
    const shift=align((edits.size+1)*16,256),prefix=new Uint8Array(shift+raw.length),v=dv(prefix);
    prefix.set(raw,shift);prefix.set(raw.subarray(0,count*16));prefix.fill(0,count*16,(count+edits.size+1)*16);
    const seen=new Set();
    for(let i=0;i<count;i++){
      const d=old.getUint32(i*16+4,true);if(!d)continue;
      v.setUint32(i*16+4,d+shift,true);if(seen.has(d))continue;seen.add(d);
      for(let j=0;j<old.getUint32(d,true);j++)v.setUint32(d+shift+8+j*4,old.getUint32(d+8+j*4,true)+shift,true);
    }
    const blocks=[prefix],ids=new Map();let end=prefix.length;
    for(const [native,canonical] of edits){
      const entry=native*16,d=old.getUint32(entry+4,true),w=old.getUint32(entry+8,true),h=old.getUint32(entry+12,true);
      if(!d||!w||!h||w>256)throw Error('Incompatible factory texture in the source installation.');
      const rgb=CarOriginal.decode(car.stock.skins[canonical]),base=CarOriginal.surface(car.stock.id,canonical).rgb;
      const paint=quantize(rgb,palette.map(x=>(x<<2)|(x>>4))),n=old.getUint32(d,true),bullet=car.stock.id===12,frames=bullet?n:Math.max(2,n);
      const desc=align(end,4),head=new Uint8Array(8+frames*4),hd=dv(head);
      blocks.push(new Uint8Array(desc-end),head);end=desc+head.length;
      const target=count+ids.size;ids.set(native,target);
      prefix.set(raw.subarray(entry,entry+16),target*16);v.setUint32(target*16+4,desc,true);
      hd.setUint32(0,frames,true);hd.setUint32(4,old.getUint32(d+4,true),true);
      const painted=new Map();
      for(let f=0;f<frames;f++){
        const source=old.getUint32(d+8+4*Math.floor(f*n/frames),true);
        let pointer=source+shift;
        if(bullet||Math.floor(2*f/frames)===(car.stock.id%2)){
          if(!painted.has(source)){
            const page=new Uint8Array(256*h);
            for(let y=0;y<h;y++)for(let x=0;x<w;x++){
              const pixel=raw[source+256*y+x],i=Math.min(127,Math.floor((y+.5)*128/h))*128+Math.min(127,Math.floor((x+.5)*128/w)),j=3*i;
              const changed=rgb[j]!==base[j]||rgb[j+1]!==base[j+1]||rgb[j+2]!==base[j+2];
              page[256*y+x]=pixel&&changed?paint[i]:pixel;
            }
            const at=align(end,256);blocks.push(new Uint8Array(at-end),page);end=at+page.length;painted.set(source,at);
          }
          pointer=painted.get(source);
        }
        hd.setUint32(8+f*4,pointer,true);
      }
    }
    return {raw:concat(blocks),ids};
  }
  function graphics(path,get,car,quantize){
    const info=CarOriginal.catalog[car.stock.id],scale=CarOriginal.scales(car),resize=scale.some(v=>v!==1),skins=car.stock.skins;
    if(!resize&&!Object.keys(skins).length)return {};
    const menu=path==='GFX/MENU.DAT',key=menu?'MENU':path.slice(4,8),name=(menu?'A':'')+info.slot+'.3DX';
    const raw=get(name).slice(),v=dv(raw),model=CarOriginal.models[info.slot],edits=new Map(),refs=[],objects=new Set(),transforms=new Set();
    const radiusScale=Math.max(...scale);
    function stretch(at){for(let k=0;k<3;k++)v.setInt16(at+2*k,Math.round(v.getInt16(at+2*k,true)*scale[k]),true);}
    function scaleNormal(at,float){
      const get=float?'getFloat32':'getInt32',set=float?'setFloat32':'setInt32';
      const orig=scale.map((s,k)=>v[get](at+4*k,true)),vec=orig.map((n,k)=>n/scale[k]),factor=Math.hypot(...orig)/(Math.hypot(...vec)||1);
      vec.forEach((n,k)=>v[set](at+4*k,float?n*factor:Math.round(n*factor),true));
    }
    if(resize)v.setInt32(0,Math.ceil(v.getInt32(0,true)*radiusScale),true);
    for(const part of model){
      const at=v.getUint32([24,0x11c,0x220][part.lod]+part.part*4,true);
      if(!at||objects.has(at))continue;objects.add(at);
      const nv=v.getUint32(at+16,true),nf=v.getUint32(at+20,true);
      const nightLights=key==='MAP4'&&nf===part.f.length+12&&nv*3===part.v.length+48;
      if(!nightLights&&(nf!==part.f.length||nv*3!==part.v.length))throw Error('Source model differs from the factory '+info.name+'. Choose the original game installation.');
      if(resize){
        const vp=v.getUint32(at+28,true),tr=v.getUint32(at+12,true);
        v.setInt32(at,Math.ceil(v.getInt32(at,true)*radiusScale),true);stretch(at+4);
        for(let i=0;i<nv;i++)stretch(vp+6*i);
        if(!transforms.has(tr)){transforms.add(tr);for(let k=0;k<3;k++)v.setInt32(tr+16+4*k,Math.round(v.getInt32(tr+16+4*k,true)*scale[k]),true);}
        if(v.getUint32(at+24,true)&0x2000){const ptr=v.getUint32(at+32,true);if(v.getUint32(ptr,true)===nv)for(let i=0;i<nv;i++)scaleNormal(ptr+4+i*12,true);}
      }
      for(let i=0;i<nf;i++){
        const canonical=part.f[i]?.[0];
        const f=at+120+i*36,tex=v.getUint16(f+4,true),native=tex>>4;
        if(skins[canonical]){edits.set(native,canonical);refs.push([f+4,tex]);}
        if(resize){scaleNormal(f+20,false);v.setInt32(f+32,Math.ceil(v.getInt32(f+32,true)*radiusScale),true);}
      }
    }
    const changes={[name]:raw};
    if(edits.size){
      const library=extendLibrary(get(key+'.MLB'),get(key+'.COL'),edits,car,quantize);changes[key+'.MLB']=library.raw;
      for(const [at,tex] of refs)v.setUint16(at,library.ids.get(tex>>4)*16+(tex&15),true);
    }
    return changes;
  }
  function tables(path,get,p){
    const {row,slot,name,speed,accel,grip}=CarOriginal.catalog[p.stock.id];
    const encode=s=>Uint8Array.from(s,c=>c.charCodeAt(0)),decode=b=>Array.from(b,c=>String.fromCharCode(c)).join('');
    if(path==='DATA/LOCAL.DAT'){
      const original=decode(get('CARDAT.TXT')),lines=original.split('\r\n'),start=p.stock.id*6;
      if(p.name!==name){const base=(p.stock.id>>1)*12;lines[base]=lines[base+6]=p.name.toUpperCase();}
      if(p.speed!==speed)lines[start+2]=String(p.speed);
      if(p.grip!==grip)lines[start+3]=String(Math.max(0,Math.min(4,Math.round((p.grip-.75)*5))));
      if(p.accel!==accel)lines[start+4]=String(Math.max(0,Math.min(4,Math.round((p.accel-750)/200))));
      if(p.stock.id===12)for(let k=2;k<=4;k++)lines[start+6+k]=lines[start+k];
      const result=lines.join('\r\n');return result===original?{}:{'CARDAT.TXT':encode(result)};
    }
    if(p.speed===speed&&p.grip===grip&&p.accel===accel)return {};
    const original=decode(get('CARS.DTR')),pattern=new RegExp('(\\bs'+slot+'\\s+x'+row.vals[1]+'\\s+)f([\\d.]+)(\\s+f[\\d.]+\\s+)f([\\d.]+)(\\s+)f([\\d.]+)','i');
    if(!pattern.test(original))throw Error('Missing factory handling row for '+name);
    return {'CARS.DTR':encode(original.replace(pattern,(_,a,b,c,d,e,f)=>a+'f'+(p.speed===speed?b:Math.round(Number(b)*p.speed/speed))+c+'f'+(p.grip===grip?d:p.grip)+e+'f'+(p.accel===accel?f:p.accel)))};
  }
  return {graphics,tables};
})();
