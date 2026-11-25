// A depth-buffered, orthographic studio view. The preview samples the same UVs
// and RGB atlas that the exporter quantizes for each native game palette.
const CarRender=(()=>{
  const studio={yaw:-2.33,pitch:.26,zoom:1};
  function prepare(p,selected){
    if(p.stock)return CarOriginal.prepare(p,selected);
    const parts=CarModel.mesh(p),tex=CarModel.texture(p);
    const faces=parts.flatMap(part=>part.faces.map(f=>{
      const pts=f.pts.map(q=>q.map((n,k)=>n+part.pos[k])),n=CarModel.normal(...pts);
      return {...f,pts,n};
    }));
    return {faces,tex,parts:parts.length};
  }
  function draw(canvas,data,cam=studio,options={}){
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    if(!w||!h)return;
    ctx.clearRect(0,0,w,h);
    const cy=Math.cos(cam.yaw),sy=Math.sin(cam.yaw),cp=Math.cos(cam.pitch),sp=Math.sin(cam.pitch);
    const scale=Math.min(w/1970,h/1030)*cam.zoom,ox=w/2,oy=h*.55;
    function project([x,y,z]){
      const flat=x*sy+z*cy;
      return [ox+(x*cy-z*sy)*scale,oy+((flat*sp)-(y-125)*cp)*scale,flat*cp+(y-125)*sp];
    }
    if(options.ground){
      ctx.strokeStyle='#756f651d';ctx.lineWidth=.8;
      for(let i=-3000;i<=3000;i+=180){
        for(const seg of [[[i,0,-3000],[i,0,3000]],[[-3000,0,i],[3000,0,i]]]){
          const [a,b]=seg.map(project);ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
        }
      }
    }
    ctx.save();const ground=project([0,0,0]);ctx.translate(ground[0],ground[1]);ctx.transform(cy,sy*sp,-sy,cy*sp,0,0);
    ctx.scale(470*scale,880*scale);const shadow=ctx.createRadialGradient(0,0,0,0,0,1.18);shadow.addColorStop(0,'#25242180');shadow.addColorStop(.68,'#25242161');shadow.addColorStop(1,'#25242100');ctx.fillStyle=shadow;ctx.fillRect(-1.2,-1.2,2.4,2.4);ctx.restore();
    const projected=data.faces.map(f=>f.pts.map(project));
    const img=ctx.getImageData(0,0,w,h),pix=img.data,depth=new Float32Array(w*h).fill(-Infinity),tex=data.tex;
    function triangle(a,b,c,uv1,uv2,uv3,shade,face){
      const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);if(Math.abs(det)<.01)return;
      const xmin=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),xmax=Math.min(w-1,Math.ceil(Math.max(a[0],b[0],c[0])));
      const ymin=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),ymax=Math.min(h-1,Math.ceil(Math.max(a[1],b[1],c[1])));
      for(let y=ymin;y<=ymax;y++)for(let x=xmin;x<=xmax;x++){
        const s=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/det;
        const t=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/det,u=1-s-t;
        if(s<-.0001||t<-.0001||u<-.0001)continue;
        const z=a[2]*s+b[2]*t+c[2]*u,i=y*w+x;if(z<depth[i])continue;
        const tx=Math.round(s*uv1[0]+t*uv2[0]+u*uv3[0]),ty=Math.round(s*uv1[1]+t*uv2[1]+u*uv3[1]),j=(ty*128+tx)*3;
        if(face.surface&&!face.surface.alpha[j/3])continue;
        depth[i]=z;
        const color=face.surface?(face.slot===data.selected?tex:face.surface.rgb):(face.color||tex),start=face.color&&!face.surface?0:j;
        pix[4*i]=color[start]*shade;pix[4*i+1]=color[start+1]*shade;pix[4*i+2]=color[start+2]*shade;pix[4*i+3]=255;
      }
    }
    data.faces.forEach((f,i)=>{
      const p=projected[i],n=f.n,shade=.75+.30*Math.max(0,n[1])+.17*Math.max(0,-.75*n[0]-.66*n[2]);
      const uv=f.normals?f.normals.map(n=>{
        const facing=(n[0]*sy+n[2]*cy)*cp+n[1]*sp,right=n[0]*cy-n[2]*sy;
        return [63.5*(1-2*facing*right),127*(1-facing*facing)].map(x=>Math.max(0,Math.min(127,x)));
      }):f.uv;
      for(let k=1;k<p.length-1;k++)triangle(p[0],p[k],p[k+1],uv[0],uv[k],uv[k+1],shade,f);
    });
    ctx.putImageData(img,0,0);
    if(options.wire){
      ctx.strokeStyle='#114746b5';ctx.lineWidth=1;
      data.faces.forEach((f,i)=>{if(f.n[0]*sy*cp+f.n[1]*sp+f.n[2]*cy*cp<0)return;
        const p=projected[i];ctx.beginPath();p.forEach(([x,y],j)=>j?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.stroke();});
    }
  }
  return {prepare,draw,studio};
})();
