// Factory cars use the same extracted geometry, paint phases and palettes as the asset viewer.
const CarOriginal=(()=>{
  const rows=window.MANIFEST.cars.rows,models=SCR._d['models:MAP1'],textures=SCR._d['tex:MAP1'];
  const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),pal=decode(textures.pal),cache=new Map();
  function info(id){
    const row=rows[id],slot=row.vals[0],parts=models[slot].filter(o=>o.lod===0);
    const xyz=[[],[],[]];
    for(const o of parts)for(let i=0;i<o.v.length;i++)xyz[i%3].push(o.v[i]+(o.pos?.[i%3]||0));
    const [width,height,length]=xyz.map(a=>Math.max(...a)-Math.min(...a));
    return {row,slot,parts,width,height,length,name:row.menu[0],speed:+row.menu[2],grip:+row.vals[4],accel:+row.vals[5]};
  }
  const catalog=rows.map((_,i)=>info(i));
  function load(id){const {name,length,width,height,speed,grip,accel}=catalog[id];return {...CarModel.fresh(),name,length,width,height,speed,grip,accel,stock:{id,skins:{}}};}
  function scales(p){const o=catalog[p.stock.id];return [p.width/o.width,p.height/o.height,p.length/o.length];}
  function materials(id){
    const all=new Map();
    for(const o of catalog[id].parts)for(const [slot] of o.f){const t=textures.tex[slot];if(!t.f.length||t.t===160)continue;
      if(!all.has(slot))all.set(slot,{slot,part:o.name,faces:0});all.get(slot).faces++;}
    return [...all.values()].sort((a,b)=>b.faces-a.faces);
  }
  function surface(id,slot){
    const key=id+'/'+slot;if(cache.has(key))return cache.get(key);
    const t=textures.tex[slot],phase=(parseInt(rows[id].vals[1],16)/65536+.375)%1;
    const frame=t.q?t.q[Math.floor((t.t===160?0:phase)*t.q.length)]:0,src=decode(t.f[frame]);
    const rgb=new Uint8Array(128*128*3),alpha=new Uint8Array(128*128);
    for(let y=0;y<128;y++)for(let x=0;x<128;x++){
      const i=y*128+x,c=src[Math.floor(y*t.h/128)*t.w+Math.floor(x*t.w/128)];
      rgb.set(pal.subarray(c*3,c*3+3),i*3);alpha[i]=c!==0;
    }
    const value={rgb,alpha};cache.set(key,value);return value;
  }
  function prepare(p,selected){
    const {id,skins}=p.stock,{parts}=catalog[id],scale=scales(p),faces=[],surfaces=new Map();
    selected=selected??materials(id)[0].slot;
    for(const o of parts)for(const [slot,color,flags,...idx] of o.f){
      const pts=idx.map(i=>scale.map((s,k)=>Math.round(o.v[i*3+k]*s)+Math.round((o.pos?.[k]||0)*s)));
      const t=textures.tex[slot],uv=idx.map(i=>[0,1].map(k=>Math.min(127,o.uv[2*i+k]*127/255)));
      if(t.f.length&&!surfaces.has(slot)){const source=surface(id,slot);surfaces.set(slot,{rgb:skins[slot]?decode(skins[slot]):source.rgb,alpha:source.alpha});}
      const normals=t.t===160&&o.n?idx.map(i=>{const n=scale.map((s,k)=>o.n[3*i+k]/s),len=Math.hypot(...n)||1;return n.map(x=>x/len);}):null;
      faces.push({pts,uv,normals,n:CarModel.normal(...pts),slot,surface:surfaces.get(slot),color:pal.subarray(color*3,color*3+3)});
    }
    return {parts:parts.length,faces,tex:surfaces.get(selected).rgb,selected};
  }
  function validate(stock){
    if(!Number.isInteger(stock?.id)||!catalog[stock.id]||!stock.skins||typeof stock.skins!=='object'||Array.isArray(stock.skins))throw Error('Invalid original car project.');
    const slots=new Set(materials(stock.id).map(t=>String(t.slot)));
    for(const [key,s] of Object.entries(stock.skins))if(!slots.has(key)||typeof s!=='string'||s.length!==65536||!/^[a-z0-9+/]+$/i.test(s))throw Error('Invalid original car paint.');
    return {id:stock.id,skins:{...stock.skins}};
  }
  return {catalog,models,materials,load,scales,surface,prepare,validate,decode};
})();
