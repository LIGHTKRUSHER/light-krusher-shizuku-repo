/*!
 * LIGHT Aim Assist / Target Lock - modul aim assist untuk game buatan sendiri
 * Mode: '2d' (top-down / shooter 2D) dan 'fps' (kamera yaw/pitch)
 * Tanpa dependensi. Bisa <script> biasa (window.LIGHT.AimAssist) atau require().
 * Hanya untuk game milikmu sendiri (kode game yang kamu tulis/integrasikan langsung).
 */
(function(root,factory){
 var api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.LIGHT=root.LIGHT||{};root.LIGHT.AimAssist=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){'use strict';
function clamp(v,a,b){return v<a?a:(v>b?b:v);}
function normAng(a){a=(a+Math.PI)%(Math.PI*2);if(a<0)a+=Math.PI*2;return a-Math.PI;}
function dist2(a,b){var dx=a.x-b.x,dy=a.y-b.y;return Math.sqrt(dx*dx+dy*dy);}
function dist3(a,b){var dx=a.x-b.x,dy=a.y-b.y,dz=(a.z||0)-(b.z||0);return Math.sqrt(dx*dx+dy*dy+dz*dz);}

/*
 * create(opts)
 *  mode        : '2d' | 'fps'                     (default '2d')
 *  enabled     : boolean                          (default true)
 *  maxRange    : jangkauan auto-lock              (2d: unit dunia, fps: meter)
 *  loseRange   : jarak lepas lock (default maxRange*1.18)
 *  fov         : setengah sudut pandang (derajat) dari arah bidik; 0 = bebas (default 0 di 2d, 28 di fps)
 *  sticky      : bonus skor untuk target yang sedang dikunci (2d: unit jarak, fps: derajat efektif 12)
 *  lowHpWeight : bobot prioritas HP rendah (finisher)
 *  recheckT    : interval evaluasi ulang target (detik, default 0.18)
 *  maxSpeed    : batas kecepatan target untuk perhitungan lead (unit/dtk, default 620)
 *  assistStrength : kekuatan tarikan kamera FPS (0..1, default 0.35)
 *  maxTurnRate : batas putaran kamera FPS saat tertarik (derajat/dtk, 0 = tanpa batas, default 540)
 *  angles      : opsional, function(cam, target) -> {yaw, pitch} untuk konvensi sudut kustom (FPS)
 *  onLockChange: function(target|null, prevTarget|null)
 */
function create(opts){
 opts=opts||{};
 var cfg={
  mode:opts.mode||'2d',
  enabled:opts.enabled!==false,
  maxRange:opts.maxRange!=null?opts.maxRange:800,
  loseRange:opts.loseRange!=null?opts.loseRange:(opts.maxRange!=null?opts.maxRange*1.18:950),
  fov:opts.fov!=null?opts.fov:(opts.mode==='fps'?28:0),
  sticky:opts.sticky!=null?opts.sticky:190,
  lowHpWeight:opts.lowHpWeight!=null?opts.lowHpWeight:170,
  recheckT:opts.recheckT!=null?opts.recheckT:0.18,
  maxSpeed:opts.maxSpeed!=null?opts.maxSpeed:620,
  assistStrength:opts.assistStrength!=null?opts.assistStrength:0.35,
  maxTurnRate:opts.maxTurnRate!=null?opts.maxTurnRate:540,
  angles:opts.angles||null,
  onLockChange:opts.onLockChange||null
 };
 var targets=[],lockId=null,track={},lockT=0,clock=0;
 function valid(t){return t&&t.alive!==false&&t.isEnemy!==false;}
 function find(id){
  for(var i=0;i<targets.length;i++)if(targets[i].id===id)return targets[i];
  return null;
 }
 function current(){
  if(lockId==null)return null;
  var t=find(lockId);
  return (t&&valid(t))?t:null;
 }
 function setLock(t){
  var prev=current();
  var nid=t?t.id:null;
  if(nid===lockId)return;
  lockId=nid;
  if(cfg.onLockChange)cfg.onLockChange(t||null,prev);
 }
 function missOf(t){return (t.hp!=null&&t.maxHp)?1-clamp(t.hp/Math.max(1,t.maxHp),0,1):0;}
 function trackVel(dt){
  var nt={};
  for(var i=0;i<targets.length;i++){
   var t=targets[i];if(!valid(t))continue;
   var x=t.x,y=t.y,z=t.z||0,old=track[t.id];
   if(!old){nt[t.id]={x:x,y:y,z:z,vx:0,vy:0,vz:0};continue;}
   var dx=x-old.x,dy=y-old.y,dz=z-old.z,step=Math.sqrt(dx*dx+dy*dy+dz*dz);
   var nvx=old.vx,nvy=old.vy,nvz=old.vz;
   // lompatan besar (teleport/respawn) jangan dianggap kecepatan
   if(dt>0&&step<cfg.maxSpeed*dt*3+30){
    var ivx=dx/dt,ivy=dy/dt,ivz=dz/dt,sp=Math.sqrt(ivx*ivx+ivy*ivy+ivz*ivz);
    if(sp>cfg.maxSpeed){var r=cfg.maxSpeed/sp;ivx*=r;ivy*=r;ivz*=r;}
    var k=Math.min(1,dt*14);
    nvx+=(ivx-nvx)*k;nvy+=(ivy-nvy)*k;nvz+=(ivz-nvz)*k;
   }
   nt[t.id]={x:x,y:y,z:z,vx:nvx,vy:nvy,vz:nvz};
  }
  track=nt;
 }
 /* ---- FPS: sudut ke target (default: yaw 0 = +Z, yaw positif ke +X, pitch positif ke atas) ---- */
 function toAngles(cam,t,leadOpts){
  var cx=cam.x||0,cy=cam.y||0,cz=cam.z||0;
  var tx=t.x,ty=t.y,tz=t.z||0;
  var tr=track[t.id];
  if(leadOpts&&leadOpts.lead!==false&&tr){
   var sp=leadOpts.projectileSpeed||0,dl=leadOpts.delay||0,tt=dl;
   if(sp>0){
    var d0=Math.sqrt((tx-cx)*(tx-cx)+(ty-cy)*(ty-cy)+(tz-cz)*(tz-cz));
    tt=d0/sp;
    for(var i=0;i<3;i++){
     var dxp=tx+tr.vx*tt-cx,dyp=ty+tr.vy*tt-cy,dzp=tz+tr.vz*tt-cz;
     tt=Math.sqrt(dxp*dxp+dyp*dyp+dzp*dzp)/sp;
    }
   }
   if(tt>0){tx+=tr.vx*tt;ty+=tr.vy*tt;tz+=tr.vz*tt;}
  }
  if(cfg.angles){
   var a=cfg.angles(cam,{id:t.id,x:tx,y:ty,z:tz,src:t});
   return {yaw:a.yaw,pitch:a.pitch,x:tx,y:ty,z:tz};
  }
  var dx=tx-cx,dy=ty-cy,dz=tz-cz,horiz=Math.sqrt(dx*dx+dz*dz);
  return {yaw:Math.atan2(dx,dz),pitch:Math.atan2(dy,horiz),x:tx,y:ty,z:tz,
   dist:Math.sqrt(dx*dx+dy*dy+dz*dz)};
 }
 function angErr(cam,t){
  var a=toAngles(cam,t,null);
  var p0=cam.pitch||0,y0=cam.yaw||0;
  var dot=Math.cos(p0)*Math.cos(a.pitch)*Math.cos(a.yaw-y0)+Math.sin(p0)*Math.sin(a.pitch);
  return Math.acos(clamp(dot,-1,1));
 }
 function pick2D(viewer){
  var best=null,bs=1e18,fovR=cfg.fov>0?cfg.fov*Math.PI/180:0;
  for(var i=0;i<targets.length;i++){
   var t=targets[i];if(!valid(t))continue;
   var d=dist2(viewer,t);if(d>cfg.maxRange)continue;
   if(fovR&&viewer.facing!=null){
    var ang=Math.abs(normAng(Math.atan2(t.y-viewer.y,t.x-viewer.x)-(viewer.facing||0)));
    if(ang>fovR)continue;
   }
   var sc=d-missOf(t)*cfg.lowHpWeight-(t.id===lockId?cfg.sticky:0);
   if(sc<bs){bs=sc;best=t;}
  }
  return best;
 }
 function pickFps(cam){
  var best=null,bs=1e18,fovR=cfg.fov>0?cfg.fov*Math.PI/180:Math.PI;
  for(var i=0;i<targets.length;i++){
   var t=targets[i];if(!valid(t))continue;
   var d=dist3(cam,t);if(d>cfg.maxRange||d<0.01)continue;
   var err=angErr(cam,t);if(err>fovR)continue;
   var sc=err*180/Math.PI+d*0.05-missOf(t)*2-(t.id===lockId?12:0);
   if(sc<bs){bs=sc;best=t;}
  }
  return best;
 }
 /* update(dt, viewer): viewer = {x,y,facing?} untuk 2d, atau kamera {x,y,z,yaw,pitch} untuk fps */
 function update(dt, viewer){
  dt=dt>0?Math.min(dt,0.1):0;
  clock+=dt;
  trackVel(dt);
  if(!cfg.enabled){if(lockId!=null)setLock(null);return null;}
  var cur=current();
  if(lockId!=null&&!cur)lockT=0; // target mati/hilang → langsung cari pengganti
  if(cur&&viewer){
   var d=cfg.mode==='fps'?dist3(viewer,cur):dist2(viewer,cur);
   if(d>cfg.loseRange){cur=null;lockT=0;}
   else if(cfg.mode==='fps'&&cfg.fov>0&&angErr(viewer,cur)>cfg.fov*1.9*Math.PI/180){cur=null;lockT=0;}
  }
  lockT-=dt;
  if(lockT<=0){
   lockT=cfg.recheckT;
   var best=viewer?(cfg.mode==='fps'?pickFps(viewer):pick2D(viewer)):null;
   if(best)setLock(best);
   else if(!cur)setLock(null);
  }
  return current();
 }
 /* ---- 2D helpers ---- */
 function leadPoint2D(from,t,o){
  o=o||{};
  var tr=track[t.id],vx=tr?tr.vx:0,vy=tr?tr.vy:0,tx=t.x,ty=t.y;
  if(o.lead!==false){
   var sp=o.projectileSpeed||0,dl=o.delay||0;
   if(sp>0){
    var tt=dist2(from,t)/sp;
    for(var i=0;i<3;i++){tx=t.x+vx*tt;ty=t.y+vy*tt;tt=dist2(from,{x:tx,y:ty})/sp;}
   } else if(dl>0){tx+=vx*dl;ty+=vy*dl;}
  }
  if(o.bounds){
   var b=o.bounds;
   tx=clamp(tx,b.minX!=null?b.minX:(b.x||0),b.maxX!=null?b.maxX:(b.w!=null?b.w:tx));
   ty=clamp(ty,b.minY!=null?b.minY:(b.y||0),b.maxY!=null?b.maxY:(b.h!=null?b.h:ty));
  }
  return {x:tx,y:ty};
 }
 /* posisi bidik ideal (dengan lead) ke target lock / target terbaik dalam jangkauan */
 function aimPoint(o){
  o=o||{};
  var from=o.from||o.player;if(!from)return null;
  var t=current();
  if(t&&o.maxRange!=null&&dist2(from,t)>o.maxRange)t=null;
  if(!t){
   var best=null,bd=1e18,maxR=o.maxRange!=null?o.maxRange:cfg.maxRange;
   for(var i=0;i<targets.length;i++){
    var c=targets[i];if(!valid(c))continue;
    var d=dist2(from,c);if(d<=maxR&&d<bd){bd=d;best=c;}
   }
   t=best;
  }
  return t?leadPoint2D(from,t,o):null;
 }
 /* sudut bidik (radian) untuk game top-down 2D; null kalau tak ada target */
 function aimAngle(from,o){
  o=o||{};o.from=from;
  var p=aimPoint(o);
  return p?Math.atan2(p.y-from.y,p.x-from.x):null;
 }
 /* ---- FPS helpers ---- */
 function getFpsAim(cam,leadOpts){
  var t=current();if(!t)return null;
  var a=toAngles(cam,t,leadOpts);
  return {target:t,yaw:a.yaw,pitch:a.pitch,x:a.x,y:a.y,z:a.z,dist:dist3(cam,t)};
 }
 /* tarik kamera FPS ke target lock secara halus (aim assist magnet) */
 function applyFpsAssist(cam,dt,o){
  o=o||{};
  if(!cfg.enabled)return null;
  var t=current();if(!t)return null;
  var a=toAngles(cam,t,o),maxRad=Math.PI/2;
  var dyaw=normAng(a.yaw-(cam.yaw||0)),dpitch=clamp(a.pitch-(cam.pitch||0),-maxRad,maxRad);
  var mag=Math.sqrt(dyaw*dyaw+dpitch*dpitch);
  if(o.snap){cam.yaw=(cam.yaw||0)+dyaw;cam.pitch=clamp((cam.pitch||0)+dpitch,-maxRad,maxRad);
   return {target:t,yaw:cam.yaw,pitch:cam.pitch,onTarget:true,error:0};}
  dt=dt>0?dt:1/60;
  var k=1-Math.exp(-cfg.assistStrength*20*dt);
  var kk=o.strength!=null?1-Math.exp(-o.strength*20*dt):k;
  var my=dyaw*kk,mp=dpitch*kk;
  if(cfg.maxTurnRate>0){
   var maxStep=cfg.maxTurnRate*Math.PI/180*dt,stepLen=Math.sqrt(my*my+mp*mp);
   if(stepLen>maxStep){my=my/stepLen*maxStep;mp=mp/stepLen*maxStep;}
  }
  cam.yaw=(cam.yaw||0)+my;cam.pitch=clamp((cam.pitch||0)+mp,-maxRad,maxRad);
  return {target:t,yaw:cam.yaw,pitch:cam.pitch,onTarget:mag<2*Math.PI/180,error:mag};
 }
 /* ---- umum ---- */
 function cycle(viewer){
  if(!cfg.enabled)return null;
  var list=[];
  for(var i=0;i<targets.length;i++){
   var t=targets[i];if(!valid(t))continue;
   var key;
   if(cfg.mode==='fps'){
    if(!viewer)continue;
    var d3=dist3(viewer,t);if(d3>cfg.loseRange)continue;
    key=angErr(viewer,t);
   } else {
    var d2=viewer?dist2(viewer,t):dist2({x:0,y:0},t);
    if(viewer&&d2>cfg.loseRange)continue;
    key=d2;
   }
   list.push({t:t,key:key});
  }
  if(!list.length)return null;
  list.sort(function(a,b){return a.key-b.key;});
  var idx=-1;
  for(var j=0;j<list.length;j++)if(list[j].t.id===lockId){idx=j;break;}
  var next=list[(idx+1)%list.length].t;
  setLock(next);lockT=cfg.recheckT;
  return next;
 }
 function setEnabled(on){
  cfg.enabled=!!on;
  lockT=0; // langsung evaluasi target di update berikutnya
  if(!cfg.enabled)setLock(null);
  return cfg.enabled;
 }
 function toggle(){return setEnabled(!cfg.enabled);}
 function setOptions(patch){for(var k in patch)if(k in cfg)cfg[k]=patch[k];}
 /* gambar reticle lock di canvas 2D; toScreen(x,y,target) -> {x,y} layar */
 function drawReticle(ctx,toScreen,o){
  o=o||{};
  var t=current();if(!t||!ctx||!toScreen)return;
  var s=toScreen(t.x,t.y,t);if(!s)return;
  if(o.visible&&!o.visible(s,t))return;
  var z=o.scale||1,r=((o.size||30)+2.5*Math.sin(clock*6))*z,rot=o.rotate===false?0:clock*0.9;
  var cy=s.y-(o.lift!=null?o.lift:52*z),col=o.color||'#ffe066';
  ctx.save();ctx.translate(s.x,cy);
  ctx.strokeStyle=col;ctx.lineWidth=Math.max(1.6,2.6*z);ctx.lineCap='round';ctx.globalAlpha=0.95;
  for(var k=0;k<4;k++){
   var a=rot+k*Math.PI/2;
   ctx.beginPath();ctx.arc(0,0,r,a,a+0.62);ctx.stroke();
  }
  ctx.globalAlpha=0.32;ctx.beginPath();ctx.arc(0,0,r*1.42,0,Math.PI*2);ctx.stroke();
  ctx.globalAlpha=0.95;ctx.fillStyle=col;
  ctx.beginPath();ctx.moveTo(0,-r-8*z);ctx.lineTo(-5.5*z,-r-16*z);ctx.lineTo(5.5*z,-r-16*z);ctx.closePath();ctx.fill();
  if(o.label!==false){
   var name=t.name||o.fallbackLabel||'TARGET';
   ctx.font='800 '+Math.round(10.5*z)+'px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.lineWidth=3*z;ctx.strokeStyle='rgba(0,0,0,0.8)';
   ctx.strokeText(name,0,-r-27*z);
   ctx.fillStyle=col;ctx.fillText(name,0,-r-27*z);
  }
  ctx.restore();
 }
 /* hotkey opsional: toggle & cycle. target = window/document/element dengan addEventListener */
 function attachKeys(targetEl,o){
  o=o||{};
  var doc=targetEl||(root.document);
  if(!doc||!doc.addEventListener)return function(){};
  var tk=(o.toggle||'t').toLowerCase(),ck=(o.cycle||'tab').toLowerCase();
  function onKey(e){
   if(e.repeat)return;
   var k=String(e.key||'').toLowerCase();
   if(k===tk){toggle();if(o.onToggle)o.onToggle(cfg.enabled);if(e.preventDefault)e.preventDefault();}
   else if(k===ck){cycle(o.viewer?o.viewer():null);if(o.onCycle)o.onCycle(current());if(e.preventDefault)e.preventDefault();}
  }
  doc.addEventListener('keydown',onKey);
  return function(){doc.removeEventListener('keydown',onKey);};
 }
 return {
  config:cfg,
  setTargets:function(arr){targets=arr||[];},
  update:update,current:current,cycle:cycle,
  setEnabled:setEnabled,toggle:toggle,isEnabled:function(){return cfg.enabled;},
  setOptions:setOptions,clear:function(){lockT=0;setLock(null);},
  aimPoint:aimPoint,aimAngle:aimAngle,leadPoint:leadPoint2D,
  getFpsAim:getFpsAim,applyFpsAssist:applyFpsAssist,
  drawReticle:drawReticle,attachKeys:attachKeys,
  velocityOf:function(t){var tr=t&&track[t.id];return tr?{x:tr.vx,y:tr.vy,z:tr.vz}:{x:0,y:0,z:0};}
 };
}
return {create:create,version:'1.0.0'};
});
