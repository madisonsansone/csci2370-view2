(function(){
  'use strict';
  var stage=document.getElementById('stage');
  var H=40;               // world height of ratio = 1
  var cur={fire:'dixie',pal:'heat',enc:'wire',w:.75,year:2022,sev:{1:true,2:true,3:true},nf:true,below:false};

  //choose fire
  var FIRES={
    dixie: {name:'Dixie Fire',          file:'../data/cells_dixie.json',  ignition:'July 14, 2021'},
    north: {name:'North Complex Fire',  file:'../data/cells_north.json',  ignition:'August 17, 2020'},
    august:{name:'August Complex Fire', file:'../data/cells_august.json', ignition:'August 17, 2020'},
    creek: {name:'Creek Fire',          file:'../data/cells_creek.json',  ignition:'September 5, 2020'},
    caldor:{name:'Caldor Fire',         file:'../data/cells_caldor.json', ignition:'August 15, 2021'},
    castle:{name:'Castle Fire',         file:'../data/cells_castle.json', ignition:'August 19, 2020'}
  };
  var cache={};

  var QS=new URLSearchParams(location.search);
  var STUDY=QS.has('study');                                   // ?study
  if(QS.get('fire')&&FIRES[QS.get('fire')])cur.fire=QS.get('fire');   // ?fire=north
  if(STUDY)document.body.classList.add('study');
  if(STUDY)document.documentElement.setAttribute('data-theme','light');   // study mode: always light, same colours for every participant
  var STUDY_CELLS={                                           // [ix,iy] of the cells marked A, B and C in 2025
    dixie:{2025:{A:[60,54],B:[126,11],C:[5,48]}},
    north:{2025:{A:[35,22],B:[16,34],C:[56,32]}}
  };
  var markers=[];

  // severity encoding: mesh + wireframe (the only one kept)
  var ENC={
    1:{op:1,wire:false,n:1},                                             // high: solid
    2:{op:1,wire:true,n:1,clean:true,rings:8,cols:2,top:3,fill:.65},                    // moderate: wireframe
    3:{op:1,wire:true,n:1,clean:true,rings:0,fill:.4}                // low: faint wireframe
  };
  var LEG=['High (solid mesh)','Moderate (wireframe)','Low (faint wireframe)'];

  var D=null,Y=null,scene,camera,renderer,controls,meshes=[],cellsByMesh=[],extras=[],gridGroup,nfLine,raycaster=new THREE.Raycaster(),mouse=new THREE.Vector2();

  //two color options to play around with
  var PALETTES={
    green:  [[0,'#DBE9B4'],[.35,'#8FC16A'],[.65,'#3F9A45'],[1,'#0B5A32']],
    heat: [[0,'#D9480F'],[.33,'#F5D431'],[.66,'#8FD16A'],[1,'#0B5A32']]   // orange, yellow, light green, dark green
  };
  Object.keys(PALETTES).forEach(function(k){
    PALETTES[k]=PALETTES[k].map(function(s){return [s[0],new THREE.Color(s[1])]});
  });
  var STOPS_CSS={
    green:'#DBE9B4,#8FC16A 35%,#3F9A45 65%,#0B5A32',
    heat: '#D9480F,#F5D431 33%,#8FD16A 66%,#0B5A32'
  };
  function ramp(t){
    var R=PALETTES[cur.pal];
    t=Math.max(0,Math.min(1,t));
    for(var i=1;i<R.length;i++){
      if(t<=R[i][0]){var a=R[i-1],b=R[i],u=(t-a[0])/(b[0]-a[0]);return a[1].clone().lerp(b[1],u);}
    }
    return R[R.length-1][1].clone();
  }

  // bar height = structural loss = 1 - structural ratio (a fully recovered cell, or one that gained structure, is a thin flat tile)
  function hOf(c){return Math.max(1,Math.min(1,Math.max(0,1-c.sr))*H)}   // minimum 1 unit: a cell with no loss is a thin flat tile, so it never looks like missing data
  function thrLoss(){return 1-D.meta.noise_floor_plane_z}      // loss at the threshold (0.38 for Dixie)
  function T(){
    var v=D?thrLoss().toFixed(2):'';
    return {
      key:'could-be-noise zone (loss below '+v+')',
      stat:'rise above the noise zone (loss above '+v+')',
      share:'Share of cells above the noise zone',
      line:'Noise zone: loss below <b>'+v+'</b>'
    };
  }
  function applyText(){var e=$('nf-t');if(e)e.textContent=T().key}

  function edgeLines(cs,m,rp,op,rings,cols,top){
    var E=[[0,0,0,1,0,0],[1,0,0,1,0,1],[1,0,1,0,0,1],[0,0,1,0,0,0],
           [0,1,0,1,1,0],[1,1,0,1,1,1],[1,1,1,0,1,1],[0,1,1,0,1,0],
           [0,0,0,0,1,0],[1,0,0,1,1,0],[1,0,1,1,1,1],[0,0,1,0,1,1]];
    for(var j=1;j<=rings;j++){var f=j/(rings+1);
      E.push([0,f,0,1,f,0],[1,f,0,1,f,1],[1,f,1,0,f,1],[0,f,1,0,f,0]);}
    for(var j=1;j<=(cols||0);j++){var f=j/(cols+1);
      E.push([f,0,0,f,1,0],[f,0,1,f,1,1],[0,0,f,0,1,f],[1,0,f,1,1,f]);}
    for(var j=1;j<=(top||0);j++){var f=j/(top+1);    // stripes across the top face
      E.push([0,1,f,1,1,f]);}
    var pos=[],col=[];
    cs.forEach(function(c){
      var hh=hOf(c),x0=c.ix+.5-cur.w/2,z0=(m.grid.ny-1-c.iy)+.5-cur.w/2;
      var k=ramp((c.nr-rp[0])/(rp[1]-rp[0]));
      E.forEach(function(e){for(var i=0;i<2;i++){
        pos.push(x0+e[i*3]*cur.w,e[i*3+1]*hh,z0+e[i*3+2]*cur.w);col.push(k.r,k.g,k.b);}});
    });
    var g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    var L=new THREE.LineSegments(g,new THREE.LineBasicMaterial({vertexColors:true,transparent:op<1,opacity:op}));
    L.renderOrder=1;return L;
  }

  function $(id){return document.getElementById(id)}
  function dark(){var r=document.documentElement.getAttribute('data-theme');return r?r==='dark':window.matchMedia('(prefers-color-scheme:dark)').matches}


  //load the actual data
  function loadData(key){
    if(cache[key])return Promise.resolve(cache[key]);
    return fetch(FIRES[key].file).then(function(r){return r.json()}).then(function(d){if(STUDY)d.meta.slider=d.meta.slider.filter(function(y){return y.year===2022||y.year===2025});   // study: only 2022 and 2025, like the 2D baseline
      cache[key]=d;return d});
  }
  loadData(cur.fire).then(function(d){D=d;init();}).catch(function(e){
    stage.insertAdjacentHTML('beforeend','<div id="nodata" style="display:flex">Could not load the data file ('+e.message+'). Serve this folder over http, not file://.</div>')});

  //add ignition date
  function setIgnition(){$('ign').innerHTML='<b>Ignition:</b> '+FIRES[cur.fire].ignition}

  // top-down view of the whole grid (north is up)
  function setView(){
    var g=D.meta.grid,cx=g.nx/2,cz=g.ny/2;
    camera.position.set(cx,200,cz+.5);      // tiny z offset keeps OrbitControls stable looking straight down
    camera.zoom=1.1;camera.updateProjectionMatrix();
    controls.target.set(cx,0,cz);controls.update();
  }

  function init(){
    var m=D.meta,g=m.grid;
    scene=new THREE.Scene();
    var w=stage.clientWidth,h=stage.clientHeight;
    var span=Math.max(g.nx,g.ny);
    camera=new THREE.OrthographicCamera(-w/h*span*.6,w/h*span*.6,span*.6,-span*.6,-1000,1000);
    renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
    renderer.setSize(w,h);stage.appendChild(renderer.domElement);
    controls=new THREE.OrbitControls(camera,renderer.domElement);
    controls.enableDamping=true;controls.dampingFactor=.08;controls.screenSpacePanning=true;
    controls.minZoom=.5;controls.maxZoom=14;controls.maxPolarAngle=Math.PI/2.02;
    setView();
    // lighting: lower ambient + lights from opposite sides + a light that rides with the camera, so faces stay distinct from every angle
    scene.add(new THREE.AmbientLight(0xffffff,.5));
    var dl=new THREE.DirectionalLight(0xffffff,.55);dl.position.set(-40,100,60);scene.add(dl);
    var dl2=new THREE.DirectionalLight(0xffffff,.45);dl2.position.set(60,70,-80);scene.add(dl2);
    var head=new THREE.DirectionalLight(0xffffff,.35);head.position.set(.6,.4,1);camera.add(head);scene.add(camera);
    buildBase();buildLines();buildSlider();buildPanel();
    var box='position:absolute;z-index:3;pointer-events:none;font-size:12px;line-height:1.35;padding:5px 8px;border-radius:6px;background:rgba(128,128,128,.14);';
    stage.insertAdjacentHTML('beforeend',
      '<div id="key" style="'+box+'right:8px;bottom:8px">'+
        '<div id="nf-l"><span style="display:inline-block;width:11px;height:11px;margin-right:6px;vertical-align:-1px;background:rgba(224,49,49,.35);border:1px solid #E03131"></span><span id="nf-t">retention threshold (R = '+(1-m.rh95_floor).toFixed(2)+')</span></div>'+
        '<div id="flat-l"><span style="display:inline-block;width:11px;height:3px;margin-right:6px;vertical-align:3px;background:#8FD16A;border:1px solid #0B5A32"></span>flat tile = no structural loss</div>'+
      '</div>'+
      '<div id="tip"></div><div id="nodata"></div>');
    applyText();
    if(STUDY){                                  // study mode: nothing the 2D baseline cannot show
      var hide=function(id){var e=$(id);if(e)e.style.display='none'};
      var st=$('stats');if(st){var sc=st.closest('section');(sc||st).style.display='none'}   // the stats would answer the questions
      hide('rt-desc');hide('key-msg');hide('yrNote');                                         // explanations are given in the survey, to both views alike
      var fs=$('fire');if(fs){fs.disabled=true;fs.style.appearance='none';fs.style.border='0';fs.style.background='none';fs.style.color='inherit';fs.style.font='inherit'}
    }
    setIgnition();
    setYear(cur.year);
    window.addEventListener('resize',onResize);
    stage.addEventListener('pointermove',onMove);stage.addEventListener('pointerleave',function(){$('tip').style.display='none'});
    $('reset').addEventListener('click',setView);
    var mq=window.matchMedia('(prefers-color-scheme:dark)');if(mq.addEventListener)mq.addEventListener('change',recolorScene);
    recolorScene();animate();
  }
  function recolorScene(){var d=dark();if(typeof styleMarks==='function')styleMarks();if(gridGroup){gridGroup.children.forEach(function(o){o.material.color.set(d?0x4a5560:0x9aa3ae)})}}
  function buildBase(){
    if(gridGroup)scene.remove(gridGroup);
    var g=D.meta.grid;gridGroup=new THREE.Group();
    var pts=[],step=10;
    for(var x=0;x<=g.nx;x+=step){pts.push(x,0,0,x,0,g.ny)}
    for(var z=0;z<=g.ny;z+=step){pts.push(0,0,z,g.nx,0,z)}
    var geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));
    gridGroup.add(new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color:0x9aa3ae,transparent:true,opacity:.6})));
    scene.add(gridGroup);
    buildAxis();
  }
  function rect(y,mat){var g=D.meta.grid,p=[0,y,0,g.nx,y,0,g.nx,y,g.ny,0,y,g.ny,0,y,0];var geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));var l=new THREE.Line(geo,mat);l.computeLineDistances();return l}
  function buildLines(){
    if(nfLine){scene.remove(nfLine);nfLine.children.forEach(function(o){o.geometry.dispose();o.material.dispose()});nfLine.geometry.dispose();nfLine.material.dispose()}
    var m=D.meta,g=m.grid;
    // noise zone: a 20% opaque red slab at the base, from the ground up to the loss threshold
    var top=thrLoss()*H;
    nfLine=new THREE.Mesh(
      new THREE.BoxGeometry(g.nx,top,g.ny),
      new THREE.MeshBasicMaterial({color:0xE8222A,transparent:true,opacity:.2,depthWrite:false})
    );
    // faint outline along the edges of the zone, so the threshold height is easy to see
    nfLine.add(new THREE.LineSegments(new THREE.EdgesGeometry(nfLine.geometry),new THREE.LineBasicMaterial({color:0xE8222A,transparent:true,opacity:.4})));
    // lid: a brighter sheet at the threshold height, with a faint grid, so the ceiling of the zone is easy to see
    var lid=new THREE.Mesh(new THREE.PlaneGeometry(g.nx,g.ny),new THREE.MeshBasicMaterial({color:0xE8222A,transparent:true,opacity:.2,side:THREE.DoubleSide,depthWrite:false}));
    lid.rotation.x=-Math.PI/2;lid.position.y=top/2;
    nfLine.add(lid);
    var gp=[],gs=10,gy=top/2;
    for(var x=0;x<=g.nx;x+=gs){gp.push(x-g.nx/2,gy,-g.ny/2,x-g.nx/2,gy,g.ny/2)}
    for(var z=0;z<=g.ny;z+=gs){gp.push(-g.nx/2,gy,z-g.ny/2,g.nx/2,gy,z-g.ny/2)}
    var ggeo=new THREE.BufferGeometry();ggeo.setAttribute('position',new THREE.Float32BufferAttribute(gp,3));
    nfLine.add(new THREE.LineSegments(ggeo,new THREE.LineBasicMaterial({color:0xE8222A,transparent:true,opacity:.35})));
    nfLine.position.set(g.nx/2,top/2,g.ny/2);
    nfLine.renderOrder=3;
    scene.add(nfLine);
  }
  function applyNf(){
    nfLine.visible=cur.nf;
    extras.forEach(function(o){if(o.userData.ring)o.visible=cur.nf});
    $('nf-l').style.display=cur.nf?'block':'none';
  }
  function buildSlider(){
    var s=D.meta.slider,el=$('yr'),tk=$('ticks');
    el.min=0;el.max=s.length-1;el.step=1;el.value=0;
    tk.innerHTML=s.map(function(x){return '<span>'+x.year+'</span>'}).join('');
    el.oninput=function(){setYear(s[+el.value].year)};
  }

  function buildPanel(){
    $('fire').value=cur.fire;
    $('fire').addEventListener('change',function(e){switchFire(e.target.value)});
    $('ramp').style.background='linear-gradient(90deg,'+STOPS_CSS[cur.pal]+')';

    // severity checkboxes
    [1,2,3].forEach(function(t){
      $('sev'+t).addEventListener('change',function(e){cur.sev[t]=e.target.checked;rebuild()});
      if($('sevtxt'+t))$('sevtxt'+t).textContent=LEG[t-1];
    });
    // hide the encoding choices if they are still in index.html (mesh + wireframe is now the fixed encoding)
    ['enc-alpha','enc-wire','enc-density'].forEach(function(id){
      var el=$(id);if(el){var l=el.closest('label')||el;l.style.display='none'}
    });

    // reference toggles
    $('tgNf').addEventListener('change',function(e){cur.nf=e.target.checked;applyNf()});

    // new toggles (added here so index.html needs no edit)
    if(!$('tgBelow')){
      var sevHost=$('sev3').closest('label')||$('sev3').parentNode;   // directly under the Low severity checkbox
      var lb=document.createElement('label');lb.className=sevHost.className;
      lb.innerHTML='<input type="checkbox" id="tgBelow"> <span id="below-t">Only cells above the noise zone</span>';
      sevHost.parentNode.insertBefore(lb,sevHost.nextSibling);
    }
    $('tgBelow').addEventListener('change',function(e){cur.below=e.target.checked;rebuild();buildMarkers()});

    // legend numbers under the color ramp
    var m=D.meta;
    $('rampMin').textContent=m.ndvi_ramp[0].toFixed(1);
    $('rampMax').textContent=m.ndvi_ramp[1].toFixed(1);
    $('rampMid').textContent=((m.ndvi_ramp[0]+m.ndvi_ramp[1])/2).toFixed(1);
  }

  var axis=[];
  function buildAxis(){//builds the axes and adds the lat and long labels
    axis.forEach(function(a){a.el.remove()});axis=[];
    var g=D.meta.grid,NLON=4,NLAT=4;   // how many labels on each axis
    function add(txt,v,cls){var el=document.createElement('div');el.className='lbl ax '+cls;el.textContent=txt;stage.appendChild(el);axis.push({el:el,v:v});return el}
    // axis titles, attached to the plot next to the coordinate labels
    // placed in world units just outside the tick labels, so they move, rotate and zoom with the plot (text stays horizontal like the other labels)
    add('Longitude (°W)',new THREE.Vector3(g.nx/2,0,g.ny+g.ny*.14),'ax-x').style.fontWeight='700';
    add('Latitude (°N)',new THREE.Vector3(g.nx+g.nx*.17,0,g.ny/2),'ax-z').style.fontWeight='700';
    for(var i=0;i<NLON;i++){
      var x=(.06+.88*i/(NLON-1))*g.nx,L=g.lon0+(x-.5)/120;
      add(Math.abs(L).toFixed(2)+'°W',new THREE.Vector3(x,0,g.ny),'ax-x');
    }
    for(var j=0;j<NLAT;j++){
      var z=(.06+.88*j/(NLAT-1))*g.ny,A=g.lat0+(g.ny-z-.5)/120;
      add(A.toFixed(2)+'°N',new THREE.Vector3(g.nx,0,z),'ax-z');
    }
  }

  var markGroup=null,markMats=[];
  function markInk(){return dark()?0xffffff:0x111111}
  function buildMarkers(){
    markers.forEach(function(o){o.el.remove()});markers=[];
    if(markGroup){scene.remove(markGroup);markGroup.traverse(function(o){if(o.geometry)o.geometry.dispose()});markGroup=null}markMats=[];
    if(!STUDY)return;
    var set=(STUDY_CELLS[cur.fire]||{})[cur.year];if(!set)return;
    markGroup=new THREE.Group();
    Object.keys(set).forEach(function(k){
      var ix=set[k][0],iy=set[k][1];
      var c=D.cells.filter(function(c){return c.year===cur.year&&c.ix===ix&&c.iy===iy})[0];
      if(!c)return;
      var hh=hOf(c),x=ix+.5,z=(D.meta.grid.ny-1-iy)+.5,r=1.1,top=hh+0.3;       // x,z = cell centre; top = just above that column
      function sq(y){return [x-r,y,z-r, x+r,y,z-r, x+r,y,z-r, x+r,y,z+r, x+r,y,z+r, x-r,y,z+r, x-r,y,z+r, x-r,y,z-r]}
      var pts=sq(.15).concat(sq(top)).concat([x,.15,z, x,top+7,z]);                // outline at the base, outline on the column top, and a pole joining them
      var g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));
      var m=new THREE.LineBasicMaterial({color:markInk(),depthTest:false,transparent:true});markMats.push(m);
      var ln=new THREE.LineSegments(g,m);ln.renderOrder=20;markGroup.add(ln);
      var el=document.createElement('div');el.className='lbl mk';el.textContent=k;stage.appendChild(el);
      markers.push({el:el,v:new THREE.Vector3(x,top+9,z)});
    });
    scene.add(markGroup);styleMarks();
  }
  function styleMarks(){                                       // letter in a solid badge so it reads on any colour, theme-aware
    var d=dark();markMats.forEach(function(m){m.color.set(markInk())});
    markers.forEach(function(o){var s=o.el.style;s.background=d?'#fff':'#111';s.color=d?'#111':'#fff';s.border='2px solid '+(d?'#111':'#fff');s.borderRadius='50%';s.width='22px';s.height='22px';s.lineHeight='18px';s.textAlign='center';s.fontWeight='700';s.fontSize='13px';s.padding='0';s.transform='translate(-50%,-100%)';s.zIndex='5';s.pointerEvents='none'});
  }

  function setYear(y){
    cur.year=y;var s=D.meta.slider.filter(function(x){return x.year===y})[0];
    $('yrLabel').textContent=y+' · '+s.years_since_fire+' yr after fire';
    $('yr').value=D.meta.slider.indexOf(s);
    $('yrNote').textContent=(s.has_data&&s.note)?s.note:'';
    var nd=$('nodata');
    if(!s.has_data){nd.style.display='flex';nd.textContent=y+': '+(s.note||'no data')+'. '+FIRES[cur.fire].name+' has no usable summer GEDI data this year, so no columns are drawn.'}else nd.style.display='none';
    rebuild();stats();buildMarkers();
  }

  //change the fire using the toggle
  function switchFire(key){
    loadData(key).then(function(d){
      D=d;cur.fire=key;
      buildBase();buildLines();buildSlider();
      applyText();applyNf();recolorScene();
      onResize();
      setView();
      setIgnition();
      setYear(D.meta.slider.filter(function(s){return s.has_data})[0].year);
    });
  }

  function rebuild(){
    meshes.forEach(function(m){scene.remove(m);m.geometry.dispose();m.material.dispose()});meshes=[];cellsByMesh=[];
    extras.forEach(function(o){scene.remove(o);o.geometry.dispose();o.material.dispose()});extras=[];
    var m=D.meta,rp=m.ndvi_ramp,thrY=thrLoss()*H,rings=[];
    [1,2,3].forEach(function(t){
      if(!cur.sev[t])return;
      var cs=D.cells.filter(function(c){
        return c.year===cur.year&&c.tier===t&&(!cur.below||c.struct_beyond);
      });
      if(!cs.length)return;
      var st=ENC[t],clean=!!st.clean;
      var geo=new THREE.BoxGeometry(1,1,1);geo.translate(0,.5,0);
      var mat=clean
        ? new THREE.MeshBasicMaterial({colorWrite:!!st.fill,transparent:!!st.fill,opacity:st.fill||1,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})
        : new THREE.MeshLambertMaterial();
      var im=new THREE.InstancedMesh(geo,mat,cs.length),dm=new THREE.Object3D();
      cs.forEach(function(c,i){
        var hh=hOf(c);
        dm.position.set(c.ix+.5,0,(m.grid.ny-1-c.iy)+.5);dm.scale.set(cur.w,hh,cur.w);dm.updateMatrix();im.setMatrixAt(i,dm.matrix);
        im.setColorAt(i,ramp((c.nr-rp[0])/(rp[1]-rp[0])));
      });
      im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;
      im.renderOrder=st.wire?1:0;
      scene.add(im);meshes.push(im);cellsByMesh.push(cs);
      cs.forEach(function(c){if(hOf(c)>thrY)rings.push([c.ix+.5,(m.grid.ny-1-c.iy)+.5])});
      if(clean){var L=edgeLines(cs,m,rp,st.op,st.rings||0,st.cols||0,st.top||0);scene.add(L);extras.push(L);}
    });
    // a thin red ring around every column at exactly the threshold height (only columns that rise above the zone get one)
    if(rings.length){
      var rp2=[],hw=cur.w*1.03/2;
      rings.forEach(function(r){var x0=r[0]-hw,x1=r[0]+hw,z0=r[1]-hw,z1=r[1]+hw,y=thrY;
        rp2.push(x0,y,z0,x1,y,z0, x1,y,z0,x1,y,z1, x1,y,z1,x0,y,z1, x0,y,z1,x0,y,z0)});
      var rg=new THREE.BufferGeometry();rg.setAttribute('position',new THREE.Float32BufferAttribute(rp2,3));
      var rl=new THREE.LineSegments(rg,new THREE.LineBasicMaterial({color:0xE8222A}));
      rl.userData.ring=true;rl.renderOrder=5;scene.add(rl);extras.push(rl);
    }
    if(nfLine)applyNf();
  }

  function stats(){
    var s=D.meta.summary&&D.meta.summary[cur.year];var el=$('stats');
    if(!s){el.innerHTML='<span class="stat">No usable data this year.</span>';return}

    var cs=D.cells.filter(function(c){return c.year===cur.year});
    var nb=cs.filter(function(c){return c.struct_beyond}).length;
    var pct=cs.length?Math.round(100*nb/cs.length):0;

    function share(t){
      var a=cs.filter(function(c){return c.tier===t});
      var b=a.filter(function(c){return c.struct_beyond}).length;
      return a.length?Math.round(100*b/a.length)+'%':'–';
    }

    el.innerHTML='<div class="stat"><b>'+s.burned_cells+'</b> burned cells · <b>'+s.reference_cells+'</b> reference cells</div>'+
    '<div class="stat">Median structural ratio (burned): <b>'+(+s.median_sr||0).toFixed(2)+'</b></div>'+
    '<div class="stat">Median greenness ratio (burned): <b>'+(+s.median_nr||0).toFixed(2)+'</b></div>'+
    '<div class="stat">'+T().line+'</div>'+
    '<div class="stat"><b>'+pct+'%</b> of burned cells ('+nb+' of '+cs.length+') '+T().stat+'.</div>'+
    '<div class="stat">'+T().share+': high severity <b>'+share(1)+'</b> · moderate <b>'+share(2)+'</b> · low <b>'+share(3)+'</b></div>';
  }

  function cellKm(lat){var h=111.2/120,w=h*Math.cos(lat*Math.PI/180);return [w,h,w*h]} //this is an approximation

  function onMove(e){
    if(!meshes.length)return;
    var r=renderer.domElement.getBoundingClientRect();
    mouse.x=((e.clientX-r.left)/r.width)*2-1;mouse.y=-((e.clientY-r.top)/r.height)*2+1;
    raycaster.setFromCamera(mouse,camera);
    var hit=raycaster.intersectObjects(meshes,false)[0],tip=$('tip');
    if(!hit||hit.instanceId==null){tip.style.display='none';return}
    var c=cellsByMesh[meshes.indexOf(hit.object)][hit.instanceId],k=cellKm(c.lat);
    var floorTxt=STUDY?'':(c.struct_beyond?' · above the noise zone':' · inside the noise zone');   // hidden in study mode
    tip.innerHTML='<b>'+(c.sev==='very low'?'low':c.sev)+' severity</b><br>Structural loss (GEDI): '+Math.max(0,1-c.sr).toFixed(2)+' (ratio '+c.sr.toFixed(2)+')'+floorTxt+'<br>Greenness ratio (NDVI): '+c.nr.toFixed(2)
      +'<br> Cell Center: '+Math.abs(c.lat).toFixed(3)+'°N, '+Math.abs(c.lon).toFixed(3)+'°W'
      +'<br>Cell spans '+k[0].toFixed(2)+' × '+k[1].toFixed(2)+' km ('+k[2].toFixed(2)+' km²)';
    tip.style.display='block';var sr=stage.getBoundingClientRect();
    tip.style.left=Math.min(e.clientX-sr.left+14,sr.width-240)+'px';tip.style.top=Math.max(4,e.clientY-sr.top+14)+'px';
  }
  function proj(v){var p=v.clone().project(camera);var w=stage.clientWidth,h=stage.clientHeight;return [(p.x*.5+.5)*w,(-p.y*.5+.5)*h]}
  function placeLabels(){
    markers.forEach(function(a){var p=proj(a.v);a.el.style.left=p[0]+'px';a.el.style.top=p[1]+'px'});
    axis.forEach(function(a){var p=proj(a.v);a.el.style.left=p[0]+'px';a.el.style.top=p[1]+'px'});
  }
  function onResize(){
    var w=stage.clientWidth,h=stage.clientHeight,span=Math.max(D.meta.grid.nx,D.meta.grid.ny);
    camera.left=-w/h*span*.6;camera.right=w/h*span*.6;camera.top=span*.6;camera.bottom=-span*.6;camera.updateProjectionMatrix();renderer.setSize(w,h);
  }
  function animate(){requestAnimationFrame(animate);controls.update();renderer.render(scene,camera);placeLabels()}
})();
