// Axes match the DOS car models: vertical Y and the nose towards negative Z.
const CarModel = (() => {
  const presets=[
    {name:'Strada RS',base:'#df5136',accent:'#ffda99',pattern:'Twin stripe',length:1530,width:740,height:375,cabin:0,wing:72,speed:342,grip:1.08,accel:1050,number:27},
    {name:'Veloce LM',base:'#277879',accent:'#ffd170',pattern:'Sweep',length:1660,width:785,height:315,cabin:65,wing:119,speed:354,grip:1.17,accel:1110,number:8},
    {name:'Corsa Sprint',base:'#e9dfbb',accent:'#345c9b',pattern:'Club band',length:1380,width:695,height:425,cabin:-55,wing:0,speed:314,grip:1.26,accel:1370,number:54}
  ];
  const columns={length:[1250,1800],width:[620,840],height:[285,465],cabin:[-95,100],wing:[0,140],speed:[230,385],grip:[.75,1.5],accel:[750,1550],number:[0,99]};
  const patterns=['Twin stripe','Sweep','Club band','Solid'];
  const tile={paint:[2,2,61,61],side:[2,66,125,93],glass:[66,2,93,29],rubber:[98,2,125,29],lamp:[66,34,93,45],tail:[98,34,125,45],grille:[66,50,93,61],metal:[98,50,125,61],wheel:[2,98,29,125],trim:[34,98,61,125]};
  const size=128;
  function fresh(i=0){return {...presets[i],atlas:null};}
  function validate(p){
    if(!p||typeof p.name!=='string'||!/^[ A-Za-z0-9_-]{1,12}$/.test(p.name)||!p.name.trim())throw Error('Use a car name of 1–12 letters, numbers, spaces, dashes or underscores.');
    const stock=p.stock?CarOriginal.validate(p.stock):null;
    const limits=stock?{...columns,height:[200,900],grip:[.75,2.5],accel:[750,2000]}:columns;
    for(const [k,[lo,hi]] of Object.entries(limits))if(!Number.isFinite(p[k])||p[k]<lo||p[k]>hi||k!=='grip'&&!Number.isInteger(p[k]))throw Error('Invalid car setting: '+k);
    if(![p.base,p.accent].every(c=>/^#[a-f0-9]{6}$/i.test(c))||!patterns.includes(p.pattern))throw Error('Invalid paint settings.');
    if(p.atlas!=null&&(typeof p.atlas!=='string'||p.atlas.length!==65536||!/^[a-z0-9+/]+$/i.test(p.atlas)))throw Error('Invalid texture atlas.');
    if(p.shell){
      if(!Array.isArray(p.shell)||p.shell.length<4||p.shell.length>480||!p.shell.every(f=>Array.isArray(f)&&f.length===3&&f.every(v=>Array.isArray(v)&&v.length===5&&v.every(Number.isFinite)&&Math.abs(v[0])<=1.001&&v[1]>=0&&v[1]<=1.001&&Math.abs(v[2])<=1.001&&v[3]>=0&&v[3]<=127&&v[4]>=0&&v[4]<=127)))throw Error('Invalid imported body mesh.');
    }
    return {...(stock?{stock}:{}),...Object.fromEntries(Object.keys(presets[0]).map(k=>[k,p[k]])),atlas:p.atlas||null,shell:p.shell||null};
  }
  const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
  const blend=(a,b,t)=>a.map((v,i)=>Math.round(v*(1-t)+b[i]*t));
  const digits=['111101101101111','010110010010111','111001111100111','111001011001111','101101111001001','111100111001111','111100111101111','111001010010010','111101111101111','111101111001111'];
  function texture(p){
    if(p.atlas)return Uint8Array.from(atob(p.atlas),c=>c.charCodeAt(0));
    const out=new Uint8Array(size*size*3),base=rgb(p.base),accent=rgb(p.accent);
    function pixel(x,y,color){out.set(color,3*(y*size+x));}
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      let col=[33,36,39];
      if(x<64&&y<64){
        col=blend(base,[254,243,214],.07+.13*(1-y/64));
        const u=x/64,v=y/64;
        if(p.pattern==='Twin stripe'&&(Math.abs(u-.43)<.04||Math.abs(u-.57)<.04)||p.pattern==='Sweep'&&Math.abs(u-.23-.35*v)<.085||p.pattern==='Club band'&&Math.abs(v-.67)<.09)col=accent;
      }else if(y>=64&&y<96){
        const h=(y-64)/32,u=x/128;col=blend(base,[28,30,37],.28*h);
        if((x===41||x===83)&&h>.14&&h<.82)col=blend(col,[21,26,29],.4);
        if(x>74&&x<80&&y===74)col=[47,45,43];
        const v=p.pattern==='Sweep'?.73-.40*u:.68;
        if(p.pattern!=='Solid'&&Math.abs(h-v)<.082)col=accent;
        if(h>.88)col=[45,44,45];
        if(x>=53&&x<=71&&y>=72&&y<=85){col=[243,234,209];const j=Math.floor((x-55)/2),k=Math.floor((y-74)/2),num=String(p.number).padStart(2,'0');
          if(k>=0&&k<5&&j>=0&&j<7&&j!==3&&digits[+num[j<3?0:1]][k*3+j%4]==='1')col=[31,37,38];}
      }else if(x>=64&&y<32){
        col=x<96?blend([21,38,51],[152,189,198],Math.max(0,.78-y/38+.19*Math.sin((x+y)*.19)+(x+y>92&&x+y<96?.14:0))):[29+(x%4),30+(x%4),32+(x%4)];
      }else if(x>=64&&y<48){
        col=x<96?blend([245,240,199],[118,159,172],.3*(x%4)/3+.4*(y%5)/4):blend([242,54,33],[132,28,23],.5*((x%5===0||y%4===0)?1:0));
      }else if(x>=64&&y<64){col=x<96?((y%3===0||x%5===0)?[79,82,78]:[24,28,30]):blend([131,140,140],[215,214,194],.3+.35*Math.cos(x*.3));}
      else if(y>=96&&x<32){
        const dx=(x-15.5)/14,dy=(y-111.5)/14,r=Math.hypot(dx,dy),a=Math.atan2(dy,dx);
        col=r>.78?blend([25,28,30],[59,62,61],.45*Math.abs(Math.sin(r*36))):r>.71?[183,187,180]:r<.18?[226,191,123]:Math.cos(a*9+r*2)>.15?blend([136,147,146],[231,225,197],1-r):[44,52,54];
      }else if(y>=96&&x<64)col=[45+(y%3)*3,46+(y%3)*3,46+(y%3)*3];
      pixel(x,y,col);
    }
    return out;
  }
  function normal(a,b,c){const u=b.map((v,i)=>v-a[i]),v=c.map((x,i)=>x-a[i]);const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];const len=Math.hypot(...n)||1;return n.map(x=>x/len);}
  function mesh(p){
    const L=p.length/2,W=p.width/2,H=p.height,cz=p.cabin,wheelR=100,parts=new Map();
    function part(name,pos=[0,0,0]){const item={name,pos,faces:[]};parts.set(name,item);return item;}
    const body=part('MV_mauto'),nose=part('fauto'),rear=part('rauto'),trim=part('fai');
    function face(obj,points,material,dir,coords){
      const pts=points.map(pt=>pt.map(Math.round)),n=normal(...pts),r=tile[material];
      let uv=(coords||[[0,0],[1,0],[1,1],[0,1]]).slice(0,pts.length).map(([u,v])=>[r[0]+u*(r[2]-r[0]),r[1]+v*(r[3]-r[1])]);
      if(n.reduce((t,v,i)=>t+v*dir[i],0)<0){pts.reverse();uv.reverse();}
      obj.faces.push({pts,uv,material});
    }
    function box(obj,x0,y0,z0,x1,y1,z1,material){
      const a=[x0,y0,z0],b=[x1,y0,z0],c=[x1,y0,z1],d=[x0,y0,z1],e=[x0,y1,z0],f=[x1,y1,z0],g=[x1,y1,z1],h=[x0,y1,z1];
      for(const [q,n] of [[[a,b,f,e],[0,0,-1]],[[c,d,h,g],[0,0,1]],[[b,c,g,f],[1,0,0]],[[d,a,e,h],[-1,0,0]],[[e,f,g,h],[0,1,0]],[[a,b,c,d],[0,-1,0]]])face(obj,q,material,n);
    }
    // Each station defines the rocker, shoulder and bonnet at the same longitudinal position.
    const stations=[[-1,.69,.30],[-.92,.89,.41],[-.69,.99,.52],[-.39,1,.54],[.08,.98,.52],[.45,1,.56],[.72,.99,.54],[.96,.90,.48],[1,.83,.45]];
    const rows=stations.map(([z,w,h])=>({z:z*L,w:w*W,h:Math.max(164,h*H)}));
    const axles=[-.6*L,.62*L];
    const arch=z=>{const dz=Math.min(...axles.map(a=>Math.abs(a-z)));return dz<116?100+Math.sqrt(116**2-dz**2):53;};
    const shellRows=[...new Set([...rows.map(r=>r.z),...axles.flatMap(a=>[-119,-115,-85,-45,0,45,85,115,119].map(d=>a+d))])].sort((a,b)=>a-b).map(z=>{
      const i=rows.findIndex(r=>r.z>=z),b=rows[i],a=rows[Math.max(0,i-1)],t=(z-a.z)/(b.z-a.z||1);
      return {z,w:a.w+(b.w-a.w)*t,h:Math.max(a.h+(b.h-a.h)*t,arch(z)+18)};
    });
    const pt=(row,sign,level)=>[sign*row.w*[.955,1,.89][level],level===0?arch(row.z):level===1?Math.max(arch(row.z)+5,row.h-27):row.h,row.z];
    const topUV=q=>q.map(([x,y,z])=>[(x/W+1)/2,(z/L+1)/2]);
    for(let i=0;i<shellRows.length-1;i++){
      const a=shellRows[i],b=shellRows[i+1],obj=a.z<-.40*L?nose:a.z>.44*L?rear:body;
      const q=[pt(a,-1,2),pt(a,1,2),pt(b,1,2),pt(b,-1,2)];face(obj,q,'paint',[0,1,0],topUV(q));
      for(const s of [-1,1])for(let k=0;k<2;k++){
        const q=[pt(a,s,k),pt(b,s,k),pt(b,s,k+1),pt(a,s,k+1)];
        face(obj,q,'side',[s,k*.3,0],q.map(([x,y,z])=>[(1+(s<0?z:-z)/L)/2,Math.max(0,Math.min(1,(220-y)/185))]));
      }
    }
    for(const [row,sg,obj] of [[rows[0],-1,nose],[rows.at(-1),1,rear]]){
      const q=[pt(row,-1,0),pt(row,1,0),pt(row,1,2),pt(row,-1,2)];face(obj,q,'paint',[0,0,sg]);
      for(const side of [-1,1]){
        const x=side*row.w*.67;box(obj,x-row.w*.19,row.h-48,row.z-3,x+row.w*.19,row.h-15,row.z+3,sg<0?'lamp':'tail');
      }
      box(obj,-row.w*.40,65,row.z-4,row.w*.40,row.h-52,row.z+4,'grille');
      box(trim,-row.w*.97,39,row.z-9,row.w*.97,54,row.z+9,'trim');
    }
    const windshield=-.44*L+cz,roofFront=-.13*L+cz,roofRear=.26*L+cz,back=.58*L+cz;
    function cabinRing(z,width,y){return [[-width,y,z],[width,y,z]];}
    const a=cabinRing(windshield,.84*W,rows[3].h-2),b=cabinRing(roofFront,.66*W,H),c=cabinRing(roofRear,.65*W,H*.995),d=cabinRing(back,.85*W,rows[5].h);
    face(body,[...a,b[1],b[0]],'glass',[0,1,-1]);const roof=[...b,c[1],c[0]];face(body,roof,'paint',[0,1,0],topUV(roof));
    face(body,[...c,d[1],d[0]],'glass',[0,1,1]);
    for(const [j,s] of [[0,-1],[1,1]]){
      const floor=(z)=>[s*W*.862,rows[3].h,z];
      face(body,[a[j],b[j],c[j],d[j]],'glass',[s,.4,0]);
      face(body,[floor(c[j][2]-17),[c[j][0]+s,H,c[j][2]-17],[c[j][0]+s,H,c[j][2]+5],floor(c[j][2]+5)],'trim',[s,0,0]);
      const mx=s*(W+10);
      box(body,Math.min(s*W*.83,mx),rows[3].h+4,windshield+76,Math.max(s*W*.83,mx),rows[3].h+16,windshield+88,'trim');
      box(body,mx-24,rows[3].h+10,windshield+52,mx+24,rows[3].h+32,windshield+108,'paint');
      const pillar=(lo,hi,offset,thickness)=>{const l=lo.map((v,i)=>v+(i===0?s*offset:1)),h=hi.map((v,i)=>v+(i===0?s*offset:1));face(body,[l,h,[h[0],h[1],h[2]+thickness],[l[0],l[1],l[2]+thickness]],'trim',[s,.2,0]);};
      pillar(a[j],b[j],4,11);pillar(d[j],c[j],4,-13);
      face(body,[[s*(W+1),99,.20*L],[s*(W+1),139,.30*L],[s*(W+1),145,.38*L],[s*(W+1),100,.34*L]],'grille',[s,0,0]);
      box(trim,s*W-8,45,-.37*L,s*W+8,62,.40*L,'trim');
    }
    face(trim,[[-W*.81,48,-L*.92],[W*.81,48,-L*.92],[W*.81,48,L*.9],[-W*.81,48,L*.9]],'trim',[0,-1,0]);
    const deckH=rows[6].h;
    for(let i=0;i<5;i++)box(rear,-W*.41,deckH+1,.63*L+i*19,W*.41,deckH+5,.63*L+i*19+7,'grille');
    if(p.wing>0){
      const y=deckH+p.wing;
      for(const s of [-1,1])box(rear,s*W*.53-6,rows[7].h,.865*L,s*W*.53+6,y,.90*L,'trim');
      box(rear,-W*.98,y,.80*L,W*.98,y+12,.995*L,'paint');
      for(const s of [-1,1])box(rear,s*W*.98-3,y-13,.80*L,s*W*.98+3,y+25,.995*L,'trim');
    }
    if(p.shell){
      // Keep all native attachment slots even when the imported shell is a single object.
      for(const o of [body,nose,rear,trim])o.faces=[];
      const sorted=p.shell.slice().sort((a,b)=>a.reduce((v,q)=>v+q[2],0)-b.reduce((v,q)=>v+q[2],0));
      sorted.forEach((f,i)=>{
        const target=[nose,body,trim,rear][Math.floor(i*4/sorted.length)];
        target.faces.push({pts:f.map(q=>[Math.round(q[0]*W),Math.round(42+q[1]*(H-42)),Math.round(q[2]*L)]),uv:f.map(q=>q.slice(3)),material:'paint'});
      });
    }
    // Mount positions are also used by the game's suspension and collision code.
    for(const front of [true,false])for(const left of [true,false]){
      const s=left?1:-1,z=(front?-.60:.62)*L,rad=front?wheelR:wheelR*1.04,x=s*(W-50);
      const tyre=part((front?'f':'r')+(left?'l':'r')+'i',[x,rad,z]),rim=part((front?'f':'b')+(left?'l':'r')+'x',[x,rad,z]);
      function circle(i,outer){const a=i*2*Math.PI/16;return [s*(outer?64:-36),rad*Math.cos(a),rad*Math.sin(a)];}
      for(let i=0;i<16;i++){
        const v=circle(i,true),w=circle(i+1,true);
        face(tyre,[v,w,circle(i+1,false),circle(i,false)],'rubber',[0,v[1]+w[1],v[2]+w[2]]);
        face(rim,[[s*65,0,0],v,w],'wheel',[s,0,0],[[.5,.5],[(v[2]/rad+1)/2,(1-v[1]/rad)/2],[(w[2]/rad+1)/2,(1-w[1]/rad)/2]]);
      }
    }
    return [...parts.values()];
  }
  function parseOBJ(text){
    const vertices=[],uvs=[],faces=[];
    const index=(s,list)=>{const n=Number(s),i=n<0?list.length+n:n-1;if(!Number.isInteger(n)||!list[i])throw Error('OBJ contains a missing vertex or UV.');return list[i];};
    for(const line of text.split(/\r?\n/)){
      const [cmd,...args]=line.split('#')[0].trim().split(/\s+/);
      if(cmd==='v'||cmd==='vt'){
        const n=cmd==='v'?3:2,q=args.slice(0,n).map(Number);
        if(q.length!==n||!q.every(Number.isFinite))throw Error('Invalid OBJ coordinates.');
        (cmd==='v'?vertices:uvs).push(q);
      }else if(cmd==='f'){
        if(args.length!==3&&args.length!==4)throw Error('Triangulate polygons with more than four corners before importing.');
        const corners=args.map(token=>{const [v,t]=token.split('/');return {p:index(v,vertices),uv:t?index(t,uvs):null};});
        faces.push(corners.slice(0,3));if(corners.length===4)faces.push([corners[0],corners[2],corners[3]]);
        if(faces.length>480)throw Error('Use a low-poly body with up to 480 triangles.');
      }
    }
    if(faces.length<4)throw Error('The body needs at least four triangles.');
    const coords=faces.flat().map(c=>c.p),min=[0,1,2].map(k=>Math.min(...coords.map(q=>q[k]))),span=min.map((m,k)=>Math.max(...coords.map(q=>q[k]))-m);
    if(span.some(n=>n<1e-8))throw Error('The body must have width, height and length.');
    return faces.map(f=>f.map(({p,uv})=>{
      const [x,y,z]=p.map((n,k)=>(n-min[k])/span[k]);const bound=v=>Math.min(1,Math.max(0,v));
      return [2*x-1,y,2*z-1,uv?127*bound(uv[0]):2+x*59,uv?127*(1-bound(uv[1])):2+z*59];
    }));
  }
  return {presets,patterns,columns,tile,size,fresh,validate,texture,mesh,normal,parseOBJ};
})();
