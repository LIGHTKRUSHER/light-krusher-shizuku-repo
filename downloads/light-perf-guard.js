/*!
 * LIGHT Perf Guard - anti lag / anti patah-patah untuk game HTML5 canvas
 * Isi: loop dengan cap FPS + sub-step, adaptive resolution, throttle HUD, cache DOM.
 * Tanpa dependensi. Bisa <script> biasa (window.LIGHT.PerfGuard) atau require().
 */
(function(root,factory){
 var api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 root.LIGHT=root.LIGHT||{};root.LIGHT.PerfGuard=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){'use strict';
function nowMs(){return (root.performance&&root.performance.now)?root.performance.now():Date.now();}
function clamp(v,a,b){return v<a?a:(v>b?b:v);}

/*
 * createLoop(opts) -> {start, stop, pause, resume, setPaused, isPaused, isRunning, tick, fps()}
 *  update(dt)        : simulasi; dipanggil beberapa sub-step kalau frame berat
 *  render(dt)        : gambar 1x per frame
 *  onFrame(elapsed, dt) : callback tiap frame (buat quality.frame)
 *  targetFps         : default 60 (layar 120Hz otomatis hemat ~60fps)
 *  maxDelta          : batas dt sebelum dianggap lag parah (default 0.2 dtk)
 *  maxSubStep        : ukuran sub-step maksimum (default 0.026 dtk)
 *  maxSubSteps       : jumlah sub-step maksimum per frame (default 4)
 *  pauseWhenHidden   : auto pause saat tab/app disembunyikan (default true)
 */
function createLoop(o){
 o=o||{};
 var targetFps=o.targetFps!=null?o.targetFps:60;
 var maxDelta=o.maxDelta!=null?o.maxDelta:0.2;
 var maxSubStep=o.maxSubStep!=null?o.maxSubStep:0.026;
 var maxSubSteps=o.maxSubSteps||4;
 var minInterval=targetFps>0?1/targetFps:0;
 var frameMin=minInterval>0?minInterval*0.63:0;
 var raf=o.requestAnimationFrame||(root.requestAnimationFrame?function(fn){return root.requestAnimationFrame(fn);}:function(fn){return setTimeout(function(){fn(nowMs());},16);});
 var caf=o.cancelAnimationFrame||(root.cancelAnimationFrame?function(id){root.cancelAnimationFrame(id);}:function(id){clearTimeout(id);});
 var running=false,paused=false,last=0,rafId=null,frames=0,fpsAcc=0,fpsN=0,fpsNow=0;
 function tick(ts){
  if(!running)return;
  rafId=raf(tick);
  if(!(ts>0)){last=nowMs();return;}
  if(!last){last=ts;return;}
  if(paused){last=ts;return;}
  var elapsed=(ts-last)/1000;
  if(elapsed<frameMin)return; // layar 90/120/144Hz: lewati frame ekstra tanpa merusak dt
  last=ts;
  var dt=elapsed;
  if(!(dt>0)||dt>maxDelta)dt=1/Math.max(1,targetFps||60);
  var steps=dt>maxSubStep?Math.min(maxSubSteps,Math.ceil(dt/maxSubStep)):1;
  var sdt=dt/steps;
  if(o.update)for(var i=0;i<steps;i++)o.update(sdt);
  if(o.render)o.render(dt);
  frames++;fpsAcc+=elapsed;fpsN++;
  if(fpsAcc>=0.5){fpsNow=fpsN/fpsAcc;fpsAcc=0;fpsN=0;}
  if(o.onFrame)o.onFrame(elapsed,dt);
 }
 function onVis(){
  if(o.pauseWhenHidden===false||!root.document)return;
  if(root.document.hidden){paused=true;last=0;}
  else if(running){paused=false;last=0;}
 }
 function start(){
  if(running)return;
  running=true;paused=false;last=0;
  if(o.pauseWhenHidden!==false&&root.document&&root.document.addEventListener)root.document.addEventListener('visibilitychange',onVis);
  rafId=raf(tick);
 }
 function stop(){
  running=false;if(rafId!=null)caf(rafId);rafId=null;
  if(root.document&&root.document.removeEventListener)root.document.removeEventListener('visibilitychange',onVis);
 }
 return {
  start:start,stop:stop,tick:tick,
  pause:function(){paused=true;},
  resume:function(){paused=false;last=0;},
  setPaused:function(p){paused=!!p;if(!paused)last=0;},
  isPaused:function(){return paused;},isRunning:function(){return running;},
  fps:function(){return fpsNow;},frameCount:function(){return frames;}
 };
}

/*
 * createQuality(opts) -> {frame(elapsed), apply(w,h), setIndex, getIndex, getScale, getFps}
 *  canvas       : elemen canvas yang mau diatur resolusinya
 *  maxDpr       : batas devicePixelRatio (default 2)
 *  steps        : daftar skala resolusi (default [1, 0.85, 0.72, 0.6, 0.5])
 *  downFps/upFps: ambang fps turun/naik kualitas (default 40 / 57)
 *  sampleFrames : jumlah frame per sampel (default 45)
 *  onChange(scale, index) : panggil apply() di sini kalau perlu
 *  apply(w,h)   : resize canvas internal ke ukuran CSS * dpr * skala; return {w,h,dpr,scale}
 */
function createQuality(o){
 o=o||{};
 var steps=o.steps&&o.steps.length?o.steps:[1,0.85,0.72,0.6,0.5];
 var maxDpr=o.maxDpr!=null?o.maxDpr:2;
 var downFps=o.downFps||40,upFps=o.upFps||57;
 var sampleFrames=o.sampleFrames||45;
 var coolMs=o.cooldownMs!=null?o.cooldownMs:2000,upCoolMs=o.upCooldownMs!=null?o.upCoolMs:3000;
 var idx=0,sum=0,n=0,cool=0,down=0,up=0,fps=60;
 function setIndex(i){
  i=clamp(i,0,steps.length-1);
  if(i===idx)return;
  idx=i;
  if(o.onChange)o.onChange(steps[idx],idx);
 }
 function frame(elapsed){
  if(!(elapsed>0)||elapsed>0.25)return;
  sum+=elapsed;n++;
  if(n<sampleFrames)return;
  var avg=sum/n;sum=0;n=0;fps=1/avg;
  var t=nowMs();
  if(t<cool)return;
  if(fps<downFps&&idx<steps.length-1){
   down++;up=0;
   if(down>=2){down=0;setIndex(idx+1);cool=t+coolMs;}
  } else if(fps>upFps&&idx>0){
   up++;down=0;
   if(up>=4){up=0;setIndex(idx-1);cool=t+upCoolMs;}
  } else {down=0;up=0;}
 }
 function apply(w,h){
  var cv=o.canvas;
  var cssW=w||o.width||(cv&&cv.clientWidth)||o.fallbackWidth||960;
  var cssH=h||o.height||(cv&&cv.clientHeight)||o.fallbackHeight||540;
  var baseDpr=Math.min(o.devicePixelRatio||root.devicePixelRatio||1,maxDpr);
  var dpr=Math.max(0.5,baseDpr*steps[idx]);
  if(cv){cv.width=Math.max(1,Math.floor(cssW*dpr));cv.height=Math.max(1,Math.floor(cssH*dpr));}
  return {w:Math.max(1,Math.floor(cssW*dpr)),h:Math.max(1,Math.floor(cssH*dpr)),dpr:dpr,scale:steps[idx],cssW:cssW,cssH:cssH};
 }
 return {frame:frame,apply:apply,setIndex:setIndex,getIndex:function(){return idx;},
  getScale:function(){return steps[idx];},getFps:function(){return fps;},steps:steps.slice()};
}

/* throttle berbasis timestamp: tiap panggilan run(nowMs, fn) hanya jalan kalau interval lewat */
function createThrottle(intervalMs){
 var interval=intervalMs,last=-1e9;
 return {
  run:function(nowMs,fn){
   if(nowMs-last>=interval||nowMs<last){last=nowMs;fn();return true;}
   return false;
  },
  reset:function(){last=-1e9;},
  setInterval:function(ms){interval=ms;}
 };
}
/* helper DOM diff: tulis textContent / style hanya kalau nilainya berubah (hemat layout/reflow) */
function setText(el,v){
 if(el&&el._lt!==v){el._lt=v;el.textContent=v;}
}
function setStyle(el,prop,v){
 if(!el)return;
 var k='_ls_'+prop;
 if(el[k]!==v){el[k]=v;el.style[prop]=v;}
}
function setWidth(el,prop,v){setStyle(el,prop,v);}
function capDpr(raw,max){return Math.min(raw||1,max||2);}
return {createLoop:createLoop,createQuality:createQuality,createThrottle:createThrottle,
 setText:setText,setStyle:setStyle,setWidth:setWidth,capDpr:capDpr,version:'1.0.0'};
});
