// Custom-circuit authoring data, stored alongside the layout in workshop projects.
const TrackDetails=(()=>{
  const models={afor:['Tree',2048],a1tow:['Tower',2048],ascreen:['Video screen',1151],asemaf:['Starting lights',652],astart:['Start gantry',1689],a1ccrt:['Trackside structure',512]};
  const within=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
  const position=p=>Array.isArray(p)&&p.length===2&&p.every(v=>within(v,-1800,1800));
  function checked(t){
    const profile=t.profile??t.points.map(()=>[0,0,0]),props=t.props??[],barriers=t.barriers??[],roadImage=t.roadImage??'';
    if(!Array.isArray(profile)||profile.length!==t.points.length||!profile.every(p=>Array.isArray(p)&&p.length===3&&within(p[0],-100,100)&&p.slice(1).every(v=>within(v,-5,35)))||
      !Array.isArray(props)||props.length>256||!props.every(o=>o&&Object.hasOwn(models,o.model)&&position(o.p)&&within(o.yaw,-360,360)&&within(o.lift,-100,100))||
      !Array.isArray(barriers)||barriers.length>128||!barriers.every(b=>Array.isArray(b)&&b.length===2&&b.every(position)&&TrackGeometry.dist(...b)>=1)||
      typeof roadImage!=='string'||(roadImage&&(roadImage.length!==16384||!/^[A-Za-z0-9+/]+$/.test(roadImage))))throw Error('Invalid custom track details.');
    return {profile,props,barriers,roadImage};
  }
  function rgb(image){return Uint8Array.from(atob(image),c=>c.charCodeAt(0));}
  function quantize(image,pal){
    const pixels=rgb(image),indexed=new Uint8Array(4096);
    for(let i=0;i<4096;i++){
      let best=Infinity;
      for(let j=1;j<256;j++){
        const d=(pixels[3*i]-pal[3*j])**2+(pixels[3*i+1]-pal[3*j+1])**2+(pixels[3*i+2]-pal[3*j+2])**2;
        if(d<best){best=d;indexed[i]=j;}
      }
    }
    return indexed;
  }
  function paint(raw,palette,image){
    const {dv}=ScreamerArchive,src=dv(raw);
    let slot=0;while(src.getUint32(16*slot,true)||src.getUint32(16*slot+4,true))slot++;
    const shift=256,descriptor=Math.ceil((raw.length+shift)/4)*4,page=Math.ceil((descriptor+12)/256)*256;
    const w=src.getUint32(8,true),h=src.getUint32(12,true),result=new Uint8Array(page+256*h),v=dv(result);
    result.set(raw,shift);result.set(raw.subarray(0,slot*16));result.fill(0,slot*16,(slot+2)*16);
    const seen=new Set();
    for(let i=0;i<slot;i++){
      const desc=src.getUint32(16*i+4,true);if(!desc)continue;
      v.setUint32(16*i+4,desc+shift,true);if(seen.has(desc))continue;seen.add(desc);
      for(let j=0;j<src.getUint32(desc,true);j++){
        const ptr=desc+8+4*j;v.setUint32(shift+ptr,shift+src.getUint32(ptr,true),true);
      }
    }
    [16,descriptor,w,h].forEach((n,i)=>v.setUint32(16*slot+4*i,n,true));
    v.setUint32(descriptor,1,true);v.setUint32(descriptor+4,src.getUint32(src.getUint32(4,true)+4,true),true);v.setUint32(descriptor+8,page,true);
    const indexed=quantize(image,palette.map(v=>(v<<2)|(v>>4)));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)result[page+y*256+x]=indexed[Math.floor(y*64/h)*64+Math.floor(x*64/w)];
    return {bytes:result,slot};
  }
  return {models,checked,rgb,quantize,paint};
})();
