/* =====================================================
   EASY EDIT SETTINGS – change the values below
   ===================================================== */
var CONFIG={
  password:"LARPINGISTHEBEST",   /* admin password */
  borderColor:"#ffffff",         /* colour of the drawn "Border line" tool */
  edgeColor:"#ffffff",           /* outline colour of expanded/shrunk territory */
  mapImage:"map.png",            /* base map picture (equirectangular, 2:1) – keep next to this file */
  territoryOpacity:.6,           /* transparency of claimed / expanded territory colour */
  edgeThickness:1.3,             /* territory outline thickness (px) */
  paintOpacity:.6,               /* transparency of the Paint tool */
  defaultPaintColor:"#e5483b",   /* starting colour of the Paint tool */
  defaultBrushSize:16,           /* starting brush size */
  defaultBorderWidth:2,          /* starting border line width */
  zoomMax:40,                    /* maximum zoom */
  explosionSizes:{small:.7,medium:1,large:1.7}, /* explosion scale factors */
  explosionColors:["#e5483b","#ff9a1f","#ffe14a","#ffffff"] /* outer → core */
};
/* ===================================================== */
(function(){
var PW=CONFIG.password,W=1000,H=500;
var $=function(i){return document.getElementById(i)};
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
if(!window.Datamap||!window.d3||!window.topojson){$("stat").textContent="Map data failed to load – refresh the page";return}
var topo=Datamap.prototype.worldTopo;
var feats=topojson.feature(topo,topo.objects.world).features;
var byId={};feats.forEach(function(f,i){f.fid=(f.id&&f.id!=="-99")?f.id:("X"+i+(f.properties.name||""));byId[f.fid]=f});
var proj=d3.geo.equirectangular().scale(W/(2*Math.PI)).translate([W/2,H/2]); /* matches the 2:1 map picture */
var path=d3.geo.path().projection(proj);

function norm(s){
s=s||{};
s.owners=s.owners||{};s.nations=s.nations||{};
["units","paint","borders","mods","blasts","hist"].forEach(function(k){s[k]=s[k]||[]});
return s}
var S=norm();
try{var l=JSON.parse(localStorage.getItem("warroom")||"null");if(l&&l.units)S=norm(l)}catch(e){}

var DRAW=["brush","border","grow","shrink"];
var CROSS=["brush","border","grow","shrink","blast"];
var HINTS={
pan:"Admin: drag units to move them · pick a tool on the left",
annex:"Click a country to take / release it for the active country",
brush:"Drag to paint with the chosen colour",
border:"Drag to draw a white border line – the part over sea disappears",
grow:"Drag to push the active country's border outward (adds land)",
shrink:"Draw a circle around an area – everything inside it becomes uncoloured (removed from the active country)",
blast:"Click to place an explosion (missile strike)",
erase:"Click a paint stroke, border line or explosion to delete it"};
var admin=false,mode="pan",sel=null,T={k:1,x:0,y:0},drag=null,cur=null,ref=null;

var el=$("map"),svg=d3.select(el);
/* defs: land clip (so border lines vanish over sea) + edge filter for territory outline */
var defs=svg.append("defs");
defs.html('<clipPath id="landclip"></clipPath>'+
'<filter id="edge" filterUnits="userSpaceOnUse" x="-500" y="-500" width="2000" height="1500" color-interpolation-filters="sRGB">'+
'<feMorphology id="edgeEr" in="SourceAlpha" operator="erode" radius="'+CONFIG.edgeThickness+'" result="er"/>'+
'<feComposite in="SourceAlpha" in2="er" operator="out" result="ed"/>'+
'<feFlood flood-color="'+CONFIG.edgeColor+'" result="wh"/>'+
'<feComposite in="wh" in2="ed" operator="in" result="ln"/>'+
'<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="ln"/></feMerge></filter>');
d3.select("#landclip").selectAll("path").data(feats).enter().append("path").attr("d",path);

var view=svg.append("g");
/* base map picture */
view.append("image").attr("class","basemap").attr("x",0).attr("y",0).attr("width",W).attr("height",H)
.attr("preserveAspectRatio","none").attr("href",CONFIG.mapImage).attr("xlink:href",CONFIG.mapImage);
var terrG=view.append("g").attr("clip-path","url(#landclip)").attr("pointer-events","none").attr("opacity",1);
var landG=view.append("g");
/* visible country borders (only the lines between countries, so the picture's coastline stays clean) */
var meshG=view.append("g");
meshG.append("path").datum(topojson.mesh(topo,topo.objects.world,function(a,b){return a!==b})).attr("d",path).attr("class","bd");
var borderG=view.append("g").attr("id","bg").attr("clip-path","url(#landclip)");
var paintG=view.append("g").attr("id","pg").attr("opacity",CONFIG.paintOpacity);
var unitG=view.append("g");
var blastG=view.append("g");

function hue(id){var h=0;for(var i=0;i<id.length;i++)h=(h*31+id.charCodeAt(i))%360;return h}
function ncol(id){var n=S.nations[id];return n?n.color:"hsl("+hue(id)+",34%,38%)"}
function nname(id){var n=S.nations[id];if(n)return(n.flag?n.flag+" ":"")+n.name;var f=byId[id];return f?f.properties.name:"Unknown"}
function pstr(pts){return"M"+pts.map(function(q){var p=proj(q);return p[0].toFixed(2)+","+p[1].toFixed(2)}).join("L")+(pts.length==1?"l0,0":"")}

landG.selectAll("path").data(feats).enter().append("path").attr("d",path).attr("class","c").append("title");
function drawLand(){
/* land is see-through (claimed colour is drawn by drawTerr); it only catches clicks and outlines claimed countries */
landG.selectAll("path").attr("fill","rgba(0,0,0,0)").attr("class",function(d){return S.owners[d.fid]?"c occ":"c"});
landG.selectAll("path").select("title").text(function(d){var o=S.owners[d.fid];return d.properties.name+(o?" – held by "+nname(o):"")})}

/* claimed + expanded + shrunk territory, with automatic white outline */
var tq=0,pcache={};
function qTerr(){if(!tq)tq=requestAnimationFrame(function(){tq=0;drawTerr()})}
function fpath(f){return pcache[f.fid]||(pcache[f.fid]=path(f)||"")}
function drawTerr(){
var ids={},order=[],owned={},d="",g="",R='x="-500" y="-500" width="2000" height="1500"';
function reg(n){if(ids["k"+n]===undefined){ids["k"+n]=order.length;order.push(n)}}
Object.keys(S.owners).forEach(function(fid){var n=S.owners[fid];reg(n);(owned[n]=owned[n]||[]).push(fid)});
S.mods.forEach(function(m){if(m.op==="add")reg(m.n)});
order.forEach(function(n,i){
d+='<mask id="tm'+i+'" maskUnits="userSpaceOnUse" '+R+'><rect '+R+' fill="#000"/>';
(owned[n]||[]).forEach(function(fid){if(byId[fid])d+='<path d="'+fpath(byId[fid])+'" fill="#fff"/>'});
S.mods.forEach(function(m){
var col=null,fill="none";
if(m.n===n){if(m.op==="add")col="#fff";else{col="#000";fill="#000"}} /* shrink: the circled area is cleared too */
else if(m.op==="add")col="#000"; /* another country expanding here takes the land */
if(col)d+='<path d="'+pstr(m.pts)+'" stroke="'+col+'" stroke-width="'+m.w+'" fill="'+fill+'" stroke-linecap="round" stroke-linejoin="round"/>'});
d+='</mask>';
g+='<g filter="url(#edge)"><g mask="url(#tm'+i+')"><rect '+R+' fill="'+esc(ncol(n))+'" fill-opacity="'+CONFIG.territoryOpacity+'"/></g></g>'});
terrG.html('<defs>'+d+'</defs>'+g)}

/* white border lines (clipped to land) */
function bpath(b){return pstr(b.pts)}
function drawBorders(){
var s=borderG.selectAll("g.b").data(S.borders);
s.exit().remove();
var e=s.enter().append("g").attr("class","b");
e.append("path").attr("class","h").attr("stroke","rgba(0,0,0,0)").attr("stroke-width",12);
e.append("path").attr("class","bv").attr("stroke",CONFIG.borderColor);
s.select("path.h").attr("d",bpath);
s.select("path.bv").attr("d",bpath).attr("stroke-width",function(b){return b.w})}

function drawPaint(){
var s=paintG.selectAll("path").data(S.paint);s.exit().remove();s.enter().append("path").attr("class","p");
s.attr("d",function(p){return pstr(p.pts)}).attr("stroke",function(p){return p.c||ncol(p.n)}).attr("stroke-width",function(p){return p.w})}

function sym(t){
if(t==="INF")return'<path d="M-13-9L13 9M13-9L-13 9" stroke="#fff" stroke-width="1.3"/>';
if(t==="ARM")return'<ellipse rx="8" ry="4.5" fill="none" stroke="#fff" stroke-width="1.3"/>';
if(t==="ART")return'<circle r="3" fill="#fff"/>';
var g=t==="AIR"?"✈":t==="NAV"?"⚓":"★";
return'<text y="4" text-anchor="middle" font-size="11" fill="#fff">'+g+'</text>'}
function drawUnits(){
var u=unitG.selectAll("g.u").data(S.units,function(d){return d.id});u.exit().remove();u.enter().append("g").attr("class","u");
u.html(function(d){return'<rect x="-13" y="-9" width="26" height="18" fill="'+ncol(d.n)+'" stroke="'+(d.id===sel?"#ffd400":"#fff")+'" stroke-width="'+(d.id===sel?2.5:1.4)+'"/>'+sym(d.t)+'<text y="-12" text-anchor="middle" font-size="8" font-weight="700" fill="#fff" stroke="#000" stroke-width="2" paint-order="stroke">'+esc(d.s||"")+'</text><text class="ul" y="21">'+esc(d.name||"")+'</text>'});
placeUnits()}
function placeUnits(){unitG.selectAll("g.u").attr("transform",function(d){return"translate("+proj([d.x,d.y])+") scale("+1/T.k+")"})}

/* explosion icons (missile strikes) */
function star(R,r,n,rot){var a=[];for(var i=0;i<n*2;i++){var rad=i%2?r:R,ang=Math.PI*i/n+(rot||0);a.push((Math.cos(ang)*rad).toFixed(1)+","+(Math.sin(ang)*rad).toFixed(1))}return a.join(" ")}
var BL='<g class="bx">'+
'<polygon points="'+star(26,13,12,0)+'" fill="'+CONFIG.explosionColors[0]+'" stroke="#5a0d05" stroke-width="1"/>'+
'<polygon points="'+star(19,9,10,.2)+'" fill="'+CONFIG.explosionColors[1]+'"/>'+
'<polygon points="'+star(12,6,8,.4)+'" fill="'+CONFIG.explosionColors[2]+'"/>'+
'<circle r="4.5" fill="'+CONFIG.explosionColors[3]+'"/></g>';
function drawBlasts(){
var b=blastG.selectAll("g.bl").data(S.blasts,function(d){return d.id});
b.exit().remove();b.enter().append("g").attr("class","bl").html(BL);
placeBlasts()}
function placeBlasts(){blastG.selectAll("g.bl").attr("transform",function(d){return"translate("+proj([d.x,d.y])+") scale("+(d.s||1)/T.k+")"})}

function apply(){
view.attr("transform","translate("+T.x+","+T.y+") scale("+T.k+")");
var er=$("edgeEr");if(er)er.setAttribute("radius",(CONFIG.edgeThickness/T.k).toFixed(4));
placeUnits();placeBlasts()}

function legend(){
var h="";Object.keys(S.nations).forEach(function(i){var n=S.nations[i];h+='<span class="chip"><i style="background:'+esc(n.color)+'"></i>'+esc((n.flag?n.flag+" ":"")+n.name)+(admin?'<button data-d="'+i+'" title="Delete country">✕</button>':"")+'</span>'});
$("legend").innerHTML=h}
function fillNat(){
var c=$("nat").value;
var h='<optgroup label="Custom countries">'+Object.keys(S.nations).map(function(i){return'<option value="'+esc(i)+'">'+esc(nname(i))+'</option>'}).join("")+'</optgroup><optgroup label="Real countries">'+feats.slice().sort(function(a,b){return a.properties.name<b.properties.name?-1:1}).map(function(f){return'<option value="'+esc(f.fid)+'">'+esc(f.properties.name)+'</option>'}).join("")+'</optgroup>';
$("nat").innerHTML=h;if(c&&(S.nations[c]||byId[c]))$("nat").value=c}
function showSel(){
var u=S.units.filter(function(x){return x.id===sel})[0];
$("selbox").style.display=(admin&&u)?"block":"none";if(u)$("sn").value=u.name||""}
function render(){drawLand();drawTerr();drawBorders();drawPaint();drawUnits();drawBlasts();legend();fillNat();showSel()}

var st;
function save(){
try{localStorage.setItem("warroom",JSON.stringify(S))}catch(e){}
clearTimeout(st);st=setTimeout(function(){
if(ref)ref.set({json:JSON.stringify(S)}).then(function(){$("stat").textContent=admin?"Admin · saved & live":"Live"}).catch(function(){$("stat").textContent="Not saved – this account cannot edit the shared map"})},500)}

/* pointer handling */
function pt(e){var p=el.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(el.getScreenCTM().inverse())}
function toLL(e){var p=pt(e);return proj.invert([(p.x-T.x)/T.k,(p.y-T.y)/T.k])}
function redrawStroke(){
if(mode==="brush")drawPaint();
else if(mode==="border")drawBorders();
else qTerr()}

el.addEventListener("pointerdown",function(e){
var ue=e.target.closest&&e.target.closest("g.u"),p=pt(e);
if(admin&&ue){var d=d3.select(ue).datum();sel=d.id;drag={t:"unit",d:d,moved:0,sx:e.clientX,sy:e.clientY}}
else if(admin&&DRAW.indexOf(mode)>=0){
var ll=toLL(e),nat=$("nat").value;
if(mode==="brush"){cur={n:nat,c:$("pc").value,w:+$("bsz").value/T.k,pts:[ll]};S.paint.push(cur);S.hist.push("paint")}
else if(mode==="border"){cur={w:+$("lsz").value,pts:[ll]};S.borders.push(cur);S.hist.push("border")}
else{cur={n:nat,op:mode==="grow"?"add":"sub",w:+$("bsz").value/T.k,pts:[ll]};S.mods.push(cur);S.hist.push("mod")}
redrawStroke();drag={t:"brush"}}
else drag={t:"pan",sx:p.x,sy:p.y,ox:T.x,oy:T.y,moved:0,cx:e.clientX,cy:e.clientY,target:e.target,ll:admin?toLL(e):null};
try{el.setPointerCapture(e.pointerId)}catch(x){}});
el.addEventListener("pointermove",function(e){
if(!drag)return;
if(drag.t==="pan"){var p=pt(e);T.x=drag.ox+p.x-drag.sx;T.y=drag.oy+p.y-drag.sy;drag.moved=Math.hypot(e.clientX-drag.cx,e.clientY-drag.cy);apply()}
else if(drag.t==="unit"){drag.moved=Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy);if(drag.moved>3){var ll=toLL(e);drag.d.x=ll[0];drag.d.y=ll[1];placeUnits()}}
else if(drag.t==="brush"){cur.pts.push(toLL(e));redrawStroke()}});
function up(){
if(!drag)return;var d=drag;drag=null;
if(d.t==="unit"){if(d.moved>3)save();drawUnits();showSel()}
else if(d.t==="brush"){save()}
else if(d.moved<4&&admin){
var t=d.target,c=t.classList||[],bl=t.closest?t.closest("g.bl"):null;
if(mode==="annex"&&t.tagName==="path"&&c.contains("c")){var f=d3.select(t).datum(),n=$("nat").value;S.hist.push({k:"annex",f:f.fid,p:S.owners[f.fid]||null});if(n===f.fid)delete S.owners[f.fid];else S.owners[f.fid]=n;drawLand();drawTerr();save()}
else if(mode==="blast"&&d.ll){
S.blasts.push({id:"b"+Date.now().toString(36)+Math.floor(Math.random()*999),x:d.ll[0],y:d.ll[1],s:+$("es").value});
S.hist.push("blast");drawBlasts();save()}
else if(mode==="erase"&&(bl||(t.tagName==="path"&&(c.contains("p")||c.contains("h"))))){
if(bl){var bd=d3.select(bl).datum();S.blasts=S.blasts.filter(function(x){return x.id!==bd.id});drawBlasts()}
else if(c.contains("p")){var pd=d3.select(t).datum(),i=S.paint.indexOf(pd);if(i>=0){S.paint.splice(i,1);drawPaint()}}
else{var bd2=d3.select(t).datum(),j=S.borders.indexOf(bd2);if(j>=0){S.borders.splice(j,1);drawBorders()}}
save()}
else{sel=null;drawUnits();showSel()}}}
el.addEventListener("pointerup",up);el.addEventListener("pointercancel",up);
function zoom(f,p){p=p||{x:W/2,y:H/2};var k=Math.max(1,Math.min(CONFIG.zoomMax,T.k*f)),r=k/T.k;T.x=p.x-(p.x-T.x)*r;T.y=p.y-(p.y-T.y)*r;T.k=k;apply()}
el.addEventListener("wheel",function(e){e.preventDefault();zoom(e.deltaY<0?1.2:1/1.2,pt(e))},{passive:false});
$("zi").onclick=function(){zoom(1.4)};$("zo").onclick=function(){zoom(1/1.4)};$("zr").onclick=function(){T={k:1,x:0,y:0};apply()};

/* admin UI */
function setMode(m){
mode=m;
svg.classed("annex",m==="annex").classed("draw",CROSS.indexOf(m)>=0).classed("erase",m==="erase");
[].forEach.call($("tools").children,function(b){b.classList.toggle("on",b.dataset.m===m)});
if(admin)$("hint").textContent=HINTS[m]}
function setAdmin(a){
admin=a;$("panel").style.display=a?"block":"none";$("login").style.display=a?"none":"";
svg.classed("adm",a);$("stat").textContent=a?"Admin mode":"Viewing";
if(!a){svg.attr("class","");mode="pan";[].forEach.call($("tools").children,function(b){b.classList.toggle("on",b.dataset.m==="pan")})}
$("hint").textContent=a?HINTS[mode]:"Drag to pan · scroll or +/− to zoom";
legend();showSel()}
$("tools").onclick=function(e){var b=e.target.closest("button");if(b&&b.dataset.m)setMode(b.dataset.m)};
function doUndo(){
var arr={paint:S.paint,border:S.borders,mod:S.mods,blast:S.blasts};
while(S.hist.length){var k=S.hist.pop();
if(k&&typeof k==="object"){if(k.k==="annex"){if(k.p)S.owners[k.f]=k.p;else delete S.owners[k.f];break}continue}
if(arr[k]&&arr[k].length){arr[k].pop();break}}
drawLand();drawTerr();drawBorders();drawPaint();drawBlasts();save()}
$("undo").onclick=doUndo;
/* Ctrl+Z / Cmd+Z = undo (admin only; normal text-undo still works inside text boxes) */
document.addEventListener("keydown",function(e){
if(!admin||!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey||(e.key!=="z"&&e.key!=="Z"))return;
var t=e.target,tn=t&&t.tagName,ty=t&&t.type;
if(tn==="TEXTAREA"||(tn==="INPUT"&&(ty==="text"||ty==="password")))return;
e.preventDefault();doUndo()});
$("login").onclick=function(){$("modal").style.display="flex";$("pw").value="";$("err").textContent="";$("pw").focus()};
function tryLogin(){if($("pw").value===PW){$("modal").style.display="none";setAdmin(true)}else $("err").textContent="Wrong password"}
$("go").onclick=tryLogin;$("pw").onkeydown=function(e){if(e.key==="Enter")tryLogin();if(e.key==="Escape")$("modal").style.display="none"};
$("modal").onclick=function(e){if(e.target===$("modal"))$("modal").style.display="none"};
$("logout").onclick=function(){setAdmin(false)};
$("mkn").onclick=function(){
if(!admin)return;
var n=$("nn").value.trim();if(!n)return;
var id="c"+Date.now().toString(36);S.nations[id]={name:n,flag:$("nf").value.trim(),color:$("nc").value};
$("nn").value="";$("nf").value="";fillNat();$("nat").value=id;legend();save()};
$("mku").onclick=function(){
if(!admin)return;
var ll=proj.invert([(W/2-T.x)/T.k,(H/2-T.y)/T.k]);
var u={id:"u"+Date.now().toString(36),n:$("nat").value,t:$("ut").value,s:$("us").value,name:$("un").value.trim()||"Unit",x:ll[0],y:ll[1]};
S.units.push(u);sel=u.id;$("un").value="";drawUnits();showSel();save()};
$("sn").oninput=function(){var u=S.units.filter(function(x){return x.id===sel})[0];if(admin&&u){u.name=$("sn").value;drawUnits();save()}};
$("sset").onclick=function(){var u=S.units.filter(function(x){return x.id===sel})[0];if(admin&&u){u.n=$("nat").value;drawUnits();save()}};
$("sdel").onclick=function(){if(!admin)return;S.units=S.units.filter(function(x){return x.id!==sel});sel=null;drawUnits();showSel();save()};
$("legend").onclick=function(e){var i=admin&&e.target.dataset&&e.target.dataset.d;if(!i)return;
delete S.nations[i];Object.keys(S.owners).forEach(function(k){if(S.owners[k]===i)delete S.owners[k]});
S.paint=S.paint.filter(function(p){return p.n!==i});
S.mods=S.mods.filter(function(m){return m.n!==i});
render();save()};
var rc=0;$("reset").onclick=function(){
if(!rc){rc=1;$("reset").textContent="Click again to confirm";setTimeout(function(){rc=0;$("reset").textContent="Reset everything"},3000);return}
rc=0;$("reset").textContent="Reset everything";S=norm();sel=null;render();save()};
/* apply starting values from CONFIG to the admin tool options */
$("pc").value=CONFIG.defaultPaintColor;$("bsz").value=CONFIG.defaultBrushSize;$("lsz").value=CONFIG.defaultBorderWidth;
$("es").innerHTML=Object.keys(CONFIG.explosionSizes).map(function(k){return'<option value="'+CONFIG.explosionSizes[k]+'"'+(k==="medium"?" selected":"")+'>'+k.charAt(0).toUpperCase()+k.slice(1)+'</option>'}).join("");
render();apply();

/* shared live state */
if(window.claude&&claude.use){claude.use("db").then(function(db){
if(!db)return;ref=db.doc("war/state");
ref.onSnapshot(function(s){
if(!s.exists||s.metadata.hasPendingWrites||drag)return;
try{var j=s.data().json;if(j&&j!==JSON.stringify(S)){S=norm(JSON.parse(j));try{localStorage.setItem("warroom",j)}catch(e){}render()}}catch(e){}
if(!admin)$("stat").textContent="Live"},function(){});
}).catch(function(){})}
})();
