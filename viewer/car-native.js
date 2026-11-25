// Build the menu and race variants from the same model. Original wheel-part names
// and ordering double as physics attachment points in the DOS executable.
const CarNative=(()=>{
  const {dv,concat,archive,unpack,repack,zip}=ScreamerArchive;
  const files=['DATA/GEN.DAT','DATA/LOCAL.DAT','GFX/MENU.DAT',...Array.from({length:6},(_,i)=>['H','L'].map(q=>'GFX/MAP'+(i+1)+q+'.DAT')).flat()];
  const align=(n,step=4)=>Math.ceil(n/step)*step;
  const bytesToText=b=>Array.from(b,c=>String.fromCharCode(c)).join('');
  const textToBytes=s=>Uint8Array.from(s,c=>c.charCodeAt(0));
  // Text-table members use type 3, which also selects the game's text loading path.
  function compress(input){
    const out=new Uint8Array(input.length*2+16),dict=new Map();
    let bit=0,width=9,next=258,decoderNext=258,first=true;
    function emit(code){
      const pos=bit>>3,value=code<<(bit&7);
      out[pos]|=value;out[pos+1]|=value>>>8;out[pos+2]|=value>>>16;bit+=width;
    }
    function data(code){
      emit(code);
      if(!first&&decoderNext<4096&&++decoderNext===1<<width&&width<12)width++;
      first=false;
    }
    emit(256);let prefix=input[0];
    for(let i=1;i<input.length;i++){
      const byte=input[i],key=prefix*256+byte,found=dict.get(key);
      if(found!==undefined){prefix=found;continue;}
      data(prefix);
      if(next<4096)dict.set(key,next++);
      else{emit(256);dict.clear();next=decoderNext=258;width=9;first=true;}
      prefix=byte;
    }
    if(input.length)data(prefix);emit(257);return out.slice(0,Math.ceil(bit/8));
  }
  function quantize(pixels,pal){
    const cache=new Map(),indexed=new Uint8Array(pixels.length/3);
    for(let i=0;i<indexed.length;i++){
      const r=pixels[3*i],g=pixels[3*i+1],b=pixels[3*i+2],key=(r<<16)|(g<<8)|b;
      if(!cache.has(key)){
        let best=1,cost=Infinity;
        for(let j=1;j<256;j++){
          const score=2*(r-pal[j*3])**2+3*(g-pal[j*3+1])**2+(b-pal[j*3+2])**2;
          if(score<cost){cost=score;best=j;}
        }
        cache.set(key,best);
      }
      indexed[i]=cache.get(key);
    }
    return indexed;
  }
  function addAtlas(raw,palette,pixels,animated){
    const old=dv(raw);let slot=0;
    while(slot*16+16<=raw.length&&(old.getUint32(slot*16,true)||old.getUint32(slot*16+4,true)))slot++;
    if(!slot||slot>=4095||slot*16+16>raw.length)throw Error('Unsupported MLB texture directory.');
    // Reserve a whole page-width before the original data so packed rows retain their alignment.
    const shift=256,desc=align(shift+raw.length),frameCount=animated?4:1,sequence=animated?[0,1,2,3,0,1,2,3]:[0],page=align(desc+8+4*sequence.length,256),out=new Uint8Array(page+frameCount*128*256),v=dv(out);
    out.set(raw,shift);out.set(raw.subarray(0,slot*16));out.fill(0,slot*16,(slot+2)*16);
    const seen=new Set();
    for(let i=0;i<slot;i++){
      const descriptor=old.getUint32(i*16+4,true);if(!descriptor)continue;
      v.setUint32(i*16+4,descriptor+shift,true);
      if(seen.has(descriptor))continue;seen.add(descriptor);
      const count=old.getUint32(descriptor,true);
      for(let j=0;j<count;j++){const f=descriptor+8+j*4;v.setUint32(f+shift,old.getUint32(f,true)+shift,true);}
    }
    [16,desc,128,128].forEach((n,i)=>v.setUint32(slot*16+i*4,n,true));
    v.setUint32(desc,sequence.length,true);
    sequence.forEach((frame,i)=>v.setUint32(desc+8+i*4,page+frame*32768,true));
    const pal=palette.map(x=>(x<<2)|(x>>4));
    for(let frame=0;frame<frameCount;frame++){
      const rgb=pixels.slice();
      if(animated){
        // The engine selects the frame from transmission, brake state and wheel speed.
        if(frame>=2)for(let y=34;y<=45;y++)for(let x=98;x<=125;x++){
          const i=(y*128+x)*3;for(let k=0;k<3;k++)rgb[i+k]=Math.round(rgb[i+k]*.70);
        }
        if(!(frame&1))for(let y=98;y<=125;y++)for(let x=2;x<=29;x++){
          const cx=15.5,cy=111.5,dx=x-cx,dy=y-cy,r=Math.hypot(dx,dy);if(r<2||r>11)continue;
          const a=Math.atan2(dy,dx);for(let k=0;k<3;k++){
            let total=0;for(const turn of [-.18,-.09,0,.09,.18])total+=pixels[3*(Math.round(cy+r*Math.sin(a+turn))*128+Math.round(cx+r*Math.cos(a+turn)))+k];
            rgb[(y*128+x)*3+k]=Math.round(total/5);
          }
        }
      }
      const indexed=quantize(rgb,pal);
      for(let y=0;y<128;y++)out.set(indexed.subarray(y*128,(y+1)*128),page+frame*32768+y*256);
    }
    return {out,slot};
  }
  function object(part,offset,slot,flags){
    const fs=part.faces,vertices=[],lookup=new Map();
    const indices=fs.map(f=>f.pts.map((pt,i)=>{
      const row=[...pt,...f.uv[i].map(x=>Math.round(x*2))],key=row.join(',');
      if(!lookup.has(key)){lookup.set(key,vertices.length);vertices.push(row);}
      return lookup.get(key);
    }));
    const vp=0x78+36*(fs.length+1),uv=align(vp+vertices.length*6+6)+8,sort=align(uv+vertices.length*6+6)+4,stride=align((fs.length+1)*2),tr=sort+16*stride;
    const b=new Uint8Array(tr+36),v=dv(b),word=(o,n)=>v.setInt32(o,n,true);
    const rad=Math.ceil(Math.max(...vertices.map(q=>Math.hypot(...q.slice(0,3)))));
    word(0,rad);for(let a=0;a<3;a++){const axis=vertices.map(q=>q[a]);v.setInt16(4+2*a,Math.round((Math.min(...axis)+Math.max(...axis))/2),true);}
    word(12,offset+tr);word(16,vertices.length);word(20,fs.length);word(24,flags&0xa01);word(28,offset+vp);word(32,-1);word(36,offset+uv);
    b.set(textToBytes(part.name),0x68);word(tr,1);part.pos.forEach((n,i)=>word(tr+16+4*i,Math.round(n)));
    vertices.forEach((q,i)=>{for(let k=0;k<3;k++)v.setInt16(vp+6*i+2*k,q[k],true);for(let k=0;k<2;k++)v.setUint16(uv+6*i+2*k,q[3+k],true);});
    for(let k=0;k<3;k++){v.setInt16(vp+6*vertices.length+2*k,32767,true);v.setInt16(uv+6*vertices.length+2*k,-1,true);}
    const centres=fs.map((f,i)=>{
      const at=0x78+36*i,idx=indices[i],n=CarModel.normal(...f.pts);
      v.setUint16(at+4,slot*16,true);v.setUint16(at+6,idx.length,true);
      [...idx,idx[0]].forEach((k,j)=>v.setUint16(at+8+2*j,k*6,true));
      n.forEach((x,j)=>word(at+20+4*j,Math.round(-x*16383)));
      word(at+32,2*Math.ceil(Math.max(...f.pts.map(p=>Math.hypot(...p)))));
      return [0,1,2].map(k=>f.pts.reduce((s,p)=>s+p[k],0)/idx.length);
    });
    for(let a=0;a<16;a++){
      const p=sort+a*stride,angle=a*Math.PI/8;word(40+a*4,p);
      const depth=c=>c[0]*Math.sin(angle)+c[2]*Math.cos(angle)+.2*c[1];
      const order=fs.map((_,i)=>i).sort((i,j)=>depth(centres[j])-depth(centres[i]));
      order.forEach((j,i)=>v.setUint16(p+2*i,0x78+36*j,true));v.setUint16(p+2*fs.length,65535,true);
    }
    return b;
  }
  function model(parts,template,slot){
    const header=template.slice(0,0x330),h=dv(header),src=dv(template),count=h.getUint32(0x14,true),chunks=[header];
    const partsByName=new Map(parts.map(p=>[p.name,p]));
    let offset=header.length;const metadata=[];
    for(let i=0;i<count;i++){
      const old=h.getUint32(24+4*i,true),name=bytesToText(template.subarray(old+104,old+120)).split('\0')[0],part=partsByName.get(name);
      if(!part)throw Error('Incompatible AUTO00 model part '+name);
      metadata.push({part,flags:src.getUint32(old+24,true)});
    }
    h.setInt32(0,Math.ceil(Math.max(...parts.flatMap(p=>p.faces.flatMap(f=>f.pts.map(q=>Math.hypot(...q.map((n,i)=>n+p.pos[i]))))))),true);
    for(const base of [24,0x11c,0x220]){
      for(let i=0;i<count;i++){
        if(!src.getUint32(base+4*i,true))continue;
        const {part,flags}=metadata[i],chunk=object(part,offset,slot,flags);
        h.setUint32(base+4*i,offset,true);chunks.push(chunk);offset+=chunk.length;
      }
    }
    return concat(chunks);
  }
  function update(path,bytes,car,parts,pixels){
    const entries=archive(bytes),get=name=>{const e=entries.find(e=>e.name===name);if(!e)throw Error(path+' is missing '+name);return unpack(e);};
    let changes={};
    if(car.stock){
      changes=path.startsWith('GFX/')?CarOriginalNative.graphics(path,get,car,quantize):CarOriginalNative.tables(path,get,car);
      if(!Object.keys(changes).length)return bytes;
    }else if(path==='DATA/LOCAL.DAT'){
      const lines=bytesToText(get('CARDAT.TXT')).split('\r\n');
      for(const i of [0,6]){lines[i]=car.name.trim().toUpperCase();lines[i+2]=String(car.speed);lines[i+3]=String(Math.max(0,Math.min(4,Math.round((car.grip-.75)*5))));lines[i+4]=String(Math.max(0,Math.min(4,Math.round((car.accel-750)/200))));}
      changes['CARDAT.TXT']=textToBytes(lines.join('\r\n'));
    }else if(path==='DATA/GEN.DAT'){
      const text=bytesToText(get('CARS.DTR'));let matches=0;
      const changed=text.replace(/(\bsAUTO00\s+x[0-9a-f]+\s+)f[\d.]+(\s+f[\d.]+\s+)f[\d.]+(\s+)f[\d.]+/gi,(_,a,b,c)=>{matches++;return a+'f'+Math.round(car.speed/.017)+b+'f'+car.grip+c+'f'+car.accel;});
      if(matches!==2)throw Error('Unrecognized Shadow driving table.');changes['CARS.DTR']=textToBytes(changed);
    }else{
      const menu=path==='GFX/MENU.DAT',name=menu?'AAUTO00.3DX':'AUTO00.3DX',key=menu?'MENU':path.slice(4,8);
      const {slot,out}=addAtlas(get(key+'.MLB'),get(key+'.COL'),pixels,!car.shell);
      changes[key+'.MLB']=out;changes[name]=model(parts,get(name),slot);
    }
    for(const e of entries){
      if(!changes[e.name]||!e.type)continue;
      const data=changes[e.name];e.raw=compress(data);
      const v=dv(e.head);v.setUint32(20,e.raw.length,true);v.setUint32(24,data.length,true);
      delete changes[e.name];
    }
    return repack(entries,changes);
  }
  async function build(car,read,onProgress=()=>{}){
    car=CarModel.validate(car);const parts=car.stock?null:CarModel.mesh(car),pixels=car.stock?null:CarModel.texture(car),items=[];
    for(const [i,path] of files.entries()){
      onProgress(i,files.length,path);await new Promise(r=>setTimeout(r,0));
      items.push([path,update(path,await read(path),car,parts,pixels)]);
    }
    onProgress(files.length,files.length,'Packing ZIP');return zip(items);
  }
  return {build,files,quantize};
})();
