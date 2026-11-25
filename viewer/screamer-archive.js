// Shared native DAT directory, LZW reader and ZIP packaging.
const ScreamerArchive = (() => {
  const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
  function concat(parts){const b=new Uint8Array(parts.reduce((s,x)=>s+x.length,0));let p=0;for(const x of parts){b.set(x,p);p+=x.length;}return b;}
  function words(values){const b=new Uint8Array(values.length*4),v=dv(b);values.forEach((x,i)=>v.setInt32(i*4,Math.round(x),true));return b;}
  function archive(b) {
    const v=dv(b),end=b.length-4,size=v.getUint32(end,true),base=end-size,entries=[];
    if(base<0||size%32)throw Error('Invalid DAT directory.');
    for(let p=base;p<end;p+=32){
      const head=b.slice(p,p+32);let name='';
      for(const x of head.subarray(0,16)){if(x===58)break;name+=String.fromCharCode(x^58);}
      if(!name)break;
      const off=v.getUint32(p+16,true),len=v.getUint32(p+20,true);
      if(off+len>base)throw Error('Invalid DAT member.');
      entries.push({name,head,raw:b.subarray(off,off+len),type:v.getUint32(p+28,true),size:v.getUint32(p+24,true)});
    }
    return entries;
  }
  function unpack(e){
    if(!e.type)return e.raw;
    const out=new Uint8Array(e.size),dict=new Array(4096);
    for(let i=0;i<256;i++)dict[i]=Uint8Array.of(i);
    let bits=9,next=258,pos=0,used=0,prev=null;
    while(pos+bits<=e.raw.length*8){
      const i=pos>>3,code=((e.raw[i]|e.raw[i+1]<<8|e.raw[i+2]<<16) >>> (pos%8))&((1<<bits)-1);pos+=bits;
      if(code===257)break;
      if(code===256){bits=9;next=258;prev=null;continue;}
      const row=code<next?dict[code]:code===next&&prev?concat([prev,prev.subarray(0,1)]):null;
      if(!row||used+row.length>out.length)throw Error('Invalid compressed member.');
      out.set(row,used);used+=row.length;
      if(prev&&next<4096){dict[next++]=concat([prev,row.subarray(0,1)]);if(next===1<<bits&&bits<12)bits++;}
      prev=row;
    }
    if(used!==out.length)throw Error('Incomplete compressed member.');
    return out;
  }
  function repack(entries,changes){
    const parts=[],headers=[];let off=0;
    for(const e of entries){
      const b=changes[e.name]||e.raw,h=e.head.slice(),v=dv(h);v.setUint32(16,off,true);
      if(changes[e.name]){v.setUint32(20,b.length,true);v.setUint32(24,b.length,true);v.setUint32(28,0,true);}
      headers.push(h);parts.push(b);off+=b.length;
    }
    const zero=new Uint8Array(32);zero[0]=58;headers.push(zero);
    return concat([...parts,...headers,words([headers.length*32])]);
  }
  const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
  function zip(items){
    const local=[],central=[];let offset=0,size=0;
    for(const [path,b] of items){
      const name=new TextEncoder().encode(path),lh=new Uint8Array(30),ch=new Uint8Array(46),l=dv(lh),c=dv(ch);
      let crc=0xffffffff;for(const x of b)crc=crcTable[(crc^x)&255]^(crc>>>8);crc^=0xffffffff;
      l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,b.length,true);l.setUint32(22,b.length,true);l.setUint16(26,name.length,true);
      c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);ch.set(lh.subarray(4,30),6);c.setUint32(42,offset,true);
      local.push(lh,name,b);central.push(ch,name);offset+=30+name.length+b.length;size+=46+name.length;
    }
    const end=new Uint8Array(22),v=dv(end);v.setUint32(0,0x06054b50,true);v.setUint16(8,items.length,true);v.setUint16(10,items.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);
    return concat([...local,...central,end]);
  }
  return {dv,concat,words,archive,unpack,repack,zip};
})();
