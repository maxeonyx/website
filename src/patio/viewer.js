// Live 3D model. opts: {xray, measure}. Needs #view with a <canvas>, and buttons carrying data-stair / data-rail / data-top / data-cam / data-tog
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
export async function start(opts={}){
  const box=document.getElementById('view'),cv=box.querySelector('canvas'),msg=box.querySelector('.msg');
  const st=Object.assign({stair:'B',corner:'c',lamp:0,rail:'bars',top:'pavers',now:false,xray:false,furn:true,measure:false,drain:false},opts.state||{});
  let r;try{r=new THREE.WebGLRenderer({canvas:cv,antialias:true})}catch(e){msg.textContent='This browser could not start 3D. The pictures above show the same design.';return}
  r.setPixelRatio(Math.min(devicePixelRatio,2));r.shadowMap.enabled=true;r.shadowMap.type=THREE.PCFSoftShadowMap;r.toneMapping=THREE.NeutralToneMapping;r.toneMappingExposure=.82;
  const sc=new THREE.Scene();sc.background=new THREE.Color('#cfe0ec');sc.fog=new THREE.Fog('#cfe0ec',45,115);
  const pm=new THREE.PMREMGenerator(r);sc.environment=pm.fromScene(new RoomEnvironment(),.04).texture;sc.environmentIntensity=.38;
  const sun=new THREE.DirectionalLight('#fff1dc',2.5);sun.position.set(-5,14,13);sun.target.position.set(3.5,-.5,2);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-13,right:15,top:11,bottom:-11,near:1,far:40});sun.shadow.bias=-.0004;sun.shadow.normalBias=.03;sc.add(sun,sun.target,new THREE.HemisphereLight('#dbeaf5','#6d7450',.7));
  const cam=new THREE.PerspectiveCamera(42,1,.05,250),oc=new OrbitControls(cam,cv);oc.enableDamping=true;oc.maxPolarAngle=1.62;oc.minDistance=1;oc.maxDistance=32;
  // scene axes: x right along the house, y up, z out to the lawn
  const V=(x,y,z)=>new THREE.Vector3(x,y,z),cams={lawn:[V(1.5,1.3,13),V(3.6,.4,0)],stairs:[V(-6,1.8,8),V(-1,-.7,1.6)],patio:[V(10.2,1.45,.9),V(1,-.1,2.9)],drain:[V(4.6,1.5,3.6),V(2.2,-.15,.1)],top:[V(3.5,16,5.5),V(3.5,0,1.5)],right:[V(15.3,1.2,6.7),V(11.9,-.5,2.9)],bedroom:[V(7.6,1.5,-1.35),V(8.2,.2,4)],spa:[V(9.2,1.8,3.4),V(16,-.4,-.6)]};
  let go=null;const fit=()=>{const a=box.clientWidth/box.clientHeight;cam.aspect=a;cam.fov=a<1?62:42;cam.updateProjectionMatrix();r.setSize(box.clientWidth,box.clientHeight,false);dirty=3};
  let dirty=3;const cut=n=>{const c=cams[n];oc.target.copy(c[1]);cam.position.copy(c[0]);if(cam.aspect<1&&n!=='patio')cam.position.sub(c[1]).multiplyScalar(n==='stairs'||n==='right'?1:1.25).add(c[1]);oc.update();dirty=3};
  const [groups,buf]=await Promise.all([fetch('groups.json').then(x=>x.json()),(async()=>{const x=await fetch(opts.model||'model.json');if(!x.ok)throw Error(x.status);const rd=x.body.getReader(),p=[];let n=0;for(;;){const{done,value}=await rd.read();if(done)break;p.push(value);n+=value.length;msg.textContent='Loading the 3D model: '+(n/1048576).toFixed(1)+' of about '+(opts.mb||11)+' MB'}if(opts.model)return new Blob(p).arrayBuffer();const s=atob(JSON.parse(await new Blob(p).text()).glb),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u.buffer})()]).catch(e=>{msg.textContent='The 3D model did not load. Reload the page to try again.';throw e});
  const g=await new GLTFLoader().parseAsync(buf,'');sc.add(g.scene);
  const by={};for(const[k,ns]of Object.entries(groups))by[k]=ns.map(n=>g.scene.getObjectByName(n)).filter(Boolean);
  g.scene.traverse(o=>{if(o.isMesh){o.castShadow=o.receiveShadow=true;const m=o.material;if(m.map){m.map.anisotropy=8}if(m.transparent){o.castShadow=false;m.depthWrite=false}m.side=THREE.DoubleSide;m.normalMap=null;if(!m.userData.k){m.userData.k=1;const k={grass:1.35,paver:1.05,conc:1.1,oldconc:1.1,block:.72,stone:1.1,deck:1.15,soil:1.1,board:.9,plaster:.9,alu:.95}[m.name];if(k)m.color.multiplyScalar(k)}if(m.name==='board')m.color.set('#d9d4c4');if(m.name==='glass'){m.roughness=.08;m.metalness=.6;m.color.set('#27323a')}}});
  const ghost=new Map();
  function apply(){
    const LS='AC'.includes(st.stair)?st.stair:'KB',wv=[`L_${st.corner}_${LS}`,`R_${st.corner}${st.lamp}`];const on={house:1,site:1,new:!st.now,surf_pavers:!st.now&&st.top==='pavers',surf_concrete:!st.now&&st.top==='concrete',existing:st.now||st.xray,furn:!st.now&&st.furn&&!st.xray};
    on.bal_bars=on.balret_bars=!st.now;on.lamps=st.now||st.lamp;for(const k in by)if(/^[LR]_/.test(k)){const[a,b]=k.split('__');on[k]=!st.now&&wv.includes(a)&&(!b||b===st.top)}on.context=on.palm=on.surround=1;on.drain=!st.now&&st.drain;
    for(const s of'ABCK'){on['stairs_'+s]=!st.now&&st.stair===s;on[`stairs_${s}_bars`]=!st.now&&st.stair===s}
    for(const k in by)for(const o of by[k]){o.visible=!!on[k];
      const see=st.xray&&/^(new|surf_|stairs_|L_|R_)/.test(k);
      if(see&&!ghost.has(o)){const c=o.material.clone();c.transparent=true;c.opacity=.28;c.depthWrite=false;ghost.set(o,[o.material,c])}
      if(ghost.has(o))o.material=ghost.get(o)[see?1:0];if(!o.material.transparent)o.castShadow=!see}
    for(const b of document.querySelectorAll('[data-stair],[data-rail],[data-top]'))for(const k of['stair','rail','top'])if(b.dataset[k])b.setAttribute('aria-pressed',b.dataset[k]===st[k]);
    for(const b of document.querySelectorAll('[data-tog]'))b.setAttribute('aria-pressed',!!st[b.dataset.tog]);dirty=3}
  const pts=[],mk=new THREE.Group();sc.add(mk);const out=document.getElementById('measure');
  const clear=()=>{pts.length=0;mk.clear();dirty=3};
  document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
    for(const k of['stair','rail','top'])if(d[k]){st[k]=d[k];if(st.now)st.now=false;apply()}
    if(d.tog){st[d.tog]=!st[d.tog];if(d.tog==='drain'&&st.drain){st.now=false;cut('drain')}if(d.tog==='now'&&st.now)st.xray=false;if(d.tog==='xray'&&st.xray)st.now=false;if(d.tog==='measure'){clear();out.textContent=st.measure?'Tap a first point on the model.':''}apply()}
    if(d.cam)cut(d.cam)});
  let dn=null;cv.addEventListener('pointerdown',e=>dn=[e.clientX,e.clientY]);
  cv.addEventListener('pointerup',e=>{if(!st.measure||!dn||Math.hypot(e.clientX-dn[0],e.clientY-dn[1])>6)return;
    const b=cv.getBoundingClientRect(),rc=new THREE.Raycaster();rc.setFromCamera(new THREE.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),cam);
    const h=rc.intersectObjects(g.scene.children,true).find(h=>{let o=h.object;while(o){if(!o.visible)return false;o=o.parent}return true});if(!h)return;if(pts.length===2)clear();
    pts.push(h.point.clone());const s=new THREE.Mesh(new THREE.SphereGeometry(.035,16,12),new THREE.MeshBasicMaterial({color:'#e0263c',depthTest:false}));s.renderOrder=9;s.position.copy(h.point);mk.add(s);
    if(pts.length===2){const[a,c]=pts,l=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:'#e0263c',depthTest:false}));l.renderOrder=9;mk.add(l);const f=v=>Math.round(v*100)*10,d=a.distanceTo(c);out.textContent=`${f(d).toLocaleString()} mm direct. ${f(Math.hypot(a.x-c.x,a.z-c.z)).toLocaleString()} mm across, ${f(Math.abs(a.y-c.y)).toLocaleString()} mm up or down.`}else out.textContent='Now tap the second point.';dirty=3});
  const ro=new ResizeObserver(fit);ro.observe(box);fit();cut(opts.cam||'lawn');apply();msg.remove();
  oc.addEventListener('change',()=>dirty=2);
  (function loop(){requestAnimationFrame(loop);oc.update();if(dirty>0){r.render(sc,cam);dirty--}})();
  return window.__v={cam,oc,st,apply,cut,clear,render:()=>r.render(sc,cam)};
}
