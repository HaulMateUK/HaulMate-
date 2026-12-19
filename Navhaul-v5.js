export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    env = {
      ...env,
      W3W_API_KEY: env.WHAT3WORDS_API_KEY || env.W3W_API_KEY
    };
    const json = (data, status = 200) =>
      Response.json(data, {
        status,
        headers: { "Cache-Control": "no-store" }
      });

    if (!env.HAULMATE_PASSWORD || !env.TOMTOM_API_KEY)
      return json({ error: "Missing Cloudflare secrets" }, 503);

    let authorised = false;
    try {
      const auth = request.headers.get("Authorization") || "";
      authorised = atob(auth.replace(/^Basic /i, "")) ===
        "driver:" + env.HAULMATE_PASSWORD;
    } catch {}

    if (!authorised)
      return new Response("HaulM8 private access", {
        status: 401,
        headers: {
          "WWW-Authenticate": 'Basic realm="Navhaul", charset="UTF-8"',
          "Cache-Control": "no-store"
        }
      });

    if (request.method !== "GET")
      return json({ error: "Method not allowed" }, 405);

    if (url.pathname === "/" || url.pathname === "/v5")
      return new Response(url.pathname==="/v5"?V5:HTML, {
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy":
            "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'"
        }
      });

    const p = url.searchParams;
    let api;

    if(url.pathname==="/gate"){
      const words=(p.get("words")||"").trim().toLowerCase();
      if(words.length>150 || !/^[\p{L}\p{M}-]+(?:\.[\p{L}\p{M}-]+){2}$/u.test(words))return json({error:"Check the three words"},400);
      if(!env.W3W_API_KEY)return json({error:"what3words lookup needs W3W_API_KEY. Paste latitude, longitude or tap the gate on the map."},503);
      try{
        const result=await fetch("https://api.what3words.com/v3/convert-to-coordinates?words="+encodeURIComponent(words),{headers:{"X-Api-Key":env.W3W_API_KEY},redirect:"error"});
        if(!result.ok)return json({error:result.status===400?"Check the three words":"what3words unavailable. Check API access or use coordinates."},502);
        const d=await result.json(), {lat,lng}=d.coordinates||{};
        if(d.country!=="GB" || d.words?.toLowerCase()!==words || !Number.isFinite(lat)||!Number.isFinite(lng))return json({error:"Check the address. GB locations only."},422);
        return json({words,lat,lng,near:d.nearestPlace||""});
      }catch{return json({error:"what3words unavailable. Use coordinates."},502)}
    }
    if (url.pathname === "/search") {
      const q = (p.get("q") || "").trim();
      if (!q || q.length > 200)
        return json({ error: "Enter a destination" }, 400);

      api = new URL(
        "https://api.tomtom.com/search/2/search/" +
        encodeURIComponent(q) + ".json"
      );
      api.searchParams.set("countrySet", "GB");
      api.searchParams.set("limit", "5");

    } else if (url.pathname === "/route") {
      const a = p.get("a") || "";
      const b = p.get("b") || "";

      const valid = s => {
        if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(s))
          return false;
        const [lat, lon] = s.split(",").map(Number);
        return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
      };

      if (!valid(a) || !valid(b))
        return json({ error: "Invalid locations" }, 400);

      if (p.get("special") === "true")
        return json({
          error: "Specialist ADR/abnormal-load routing is not verified. Use an authorised route."
        }, 422);

      api = new URL(
        "https://api.tomtom.com/routing/1/calculateRoute/" +
        a + ":" + b + "/json"
      );

      const options = {
        travelMode: "truck",
        traffic: "true",
        routeType: "fastest",
        instructionsType: "text",
        language: "en-GB",
        vehicleCommercial: "true"
      };

      if(p.has("mph")){
        const mph=Number(p.get("mph"));
        if(!Number.isInteger(mph)||mph<50||mph>56)return json({error:"Check limiter"},400);
        options.vehicleMaxSpeed=String(Math.floor(mph*1.609344));
        options.sectionType="lanes";
      }
      for (const [k, v] of Object.entries(options))
        api.searchParams.set(k, v);

      for (const [name, max] of [
        ["vehicleHeight", 6],
        ["vehicleWidth", 5],
        ["vehicleLength", 40],
        ["vehicleWeight", 100000],
        ["vehicleNumberOfAxles", 20]
      ]) {
        const n = Number(p.get(name));
        if (!Number.isFinite(n) || n <= 0 || n > max)
          return json({ error: "Check " + name }, 400);
        if(name==="vehicleWeight" && (n<1000 || !Number.isInteger(n))) return json({error:"Use whole kilograms, e.g. 44000 for 44 tonnes"},400);
        if(name==="vehicleNumberOfAxles" && !Number.isInteger(n)) return json({error:"Use whole axles"},400);
        api.searchParams.set(name, String(n));
      }

    } else if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(url.pathname)) {
      api = new URL(
        "https://api.tomtom.com/map/1/tile/basic/main/" +
        url.pathname.slice(7)
      );
    } else {
      return json({ error: "Not found" }, 404);
    }

    api.searchParams.set("key", env.TOMTOM_API_KEY);

    try {
      let response = await fetch(api);
      if([400,403].includes(response.status)&&api.searchParams.has("sectionType")){
        api.searchParams.delete("sectionType");
        response=await fetch(api);
      }
      if (!response.ok)
        return json({ error: "TomTom error " + response.status }, 502);

      return new Response(response.body, {
        status: response.status,
        headers: {
          "Content-Type": response.headers.get("Content-Type") ||
            "application/json",
          "Cache-Control": "private, no-store"
        }
      });
    } catch {
      return json({ error: "TomTom connection failed" }, 502);
    }
  }
};

const V5 = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>HaulM8 V5.1</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
*{box-sizing:border-box}
body{margin:0;background:#101c2e;color:white;font-family:Arial,sans-serif}
header{background:#172b45;padding:15px;text-align:center}
h1{margin:0;color:#62e2aa;font-size:29px}
small{color:#b7d5ff}
#map{height:47vh;background:#233b52}
.panel{padding:15px;max-width:650px;margin:auto}
.card{background:#203650;border-radius:13px;padding:15px;margin:12px 0}
input,select,button{width:100%;padding:12px;margin:5px 0 10px;border-radius:9px;font-size:16px}
input,select{background:white;color:#142337;border:1px solid #8498ae}
button{border:0;background:#2463eb;color:white;font-weight:bold;min-height:48px}
button:disabled{background:#526477;color:#d4dce5}
label{display:block;font-size:14px;margin-top:7px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.warning{color:#ffda85;line-height:1.5}
#status{font-size:16px;line-height:1.5}
#next{font-size:20px;font-weight:bold;color:#62e2aa}
.truckIcon{background:transparent;border:0}
.truckSymbol{font-size:31px;filter:drop-shadow(0 2px 3px #111)}
#driveBanner{background:#334d68;padding:12px;text-align:center;font-weight:bold}
#driveBanner.moving{background:#9b451a}
.hidden{display:none}
.row{display:flex;align-items:center;gap:10px}
.row input[type=checkbox]{width:auto;transform:scale(1.3)}
h3{margin:8px 0 12px}
</style>
</head>
<body>
<header>
<h1>🚛 HAULM8</h1>
<small>Intelligence in Motion · V5.1 Experimental</small>
</header>

<div id="driveBanner">PARKED SETUP ONLY · GPS NOT STARTED</div>
<div id="map"></div>

<div class="panel">
<div class="card">
<h3>Navigation</h3>
<p class="warning">
EXPERIMENTAL SOFTWARE. Not verified for road navigation.
Use approved HGV navigation and road signs.
Set up while parked. Do not touch the phone while driving.
</p>
<button id="gps">📍 Start GPS tracking</button>
<button id="follow">🎯 Follow my wagon: ON</button>
<label>Starting location</label>
<input id="start" placeholder="Postcode or address">
<label>Destination</label>
<input id="dest" placeholder="Postcode or address">
<button id="plan">Calculate HGV route</button>
<div id="status" role="status">Ready to plan</div>
<p id="next">No route active</p>
<button id="voice">🔊 Voice directions: ON</button>
<button id="stop">Stop navigation</button>
</div>

<div class="card">
<h3>🚛 My Truck</h3>
<label>Manufacturer</label>
<select id="make">
<option>Scania</option>
<option>Volvo</option>
<option>DAF</option>
<option>Iveco</option>
<option>Mercedes-Benz</option>
<option>MAN</option>
<option>Other</option>
</select>

<label>Truck colour</label>
<select id="colour">
<option value="#2463eb">Blue</option>
<option value="#ffffff">White</option>
<option value="#ed3434">Red</option>
<option value="#111111">Black</option>
<option value="#f2cf31">Yellow</option>
<option value="#29a55a">Green</option>
<option value="#aaaaaa">Silver</option>
<option value="#ef8a25">Orange</option>
</select>

<label>Maximum cruising speed</label>
<select id="limiter">
<option value="50">50 mph</option>
<option value="51">51 mph</option>
<option value="52">52 mph</option>
<option value="53">53 mph</option>
<option value="54">54 mph</option>
<option value="55">55 mph</option>
<option value="56">56 mph</option>
</select>

<div class="grid">
<label>Height (m)
<input id="vehicleHeight" type="number" step="0.01" min="0" placeholder="4.5">
</label>
<label>Width (m)
<input id="vehicleWidth" type="number" step="0.01" min="0" placeholder="2.55">
</label>
<label>Length (m)
<input id="vehicleLength" type="number" step="0.1" min="0" placeholder="16.5">
</label>
<label>Gross weight (kg) · 44 t = 44,000 kg
<input id="vehicleWeight" type="number" min="1000" placeholder="44000">
</label>
<label>Axles
<input id="vehicleNumberOfAxles" type="number" min="1" placeholder="6">
</label>
</div>
<p><small>Enter actual vehicle and trailer dimensions. Do not rely on defaults.</small></p>
<button id="save">Save truck profile</button>
</div>

<div class="card">
<h3>Specialist Loads</h3>
<div class="row">
<input id="abnormal" type="checkbox">
<label for="abnormal">Abnormal load</label>
</div>
<div class="row">
<input id="adr" type="checkbox">
<label for="adr">ADR / Dangerous goods</label>
</div>

<div id="specialFields" class="hidden">
<label>UN number (if applicable)</label>
<input id="un" placeholder="e.g. UN 1203">
<label>ADR class</label>
<select id="adrClass">
<option value="">Select class</option>
<option>1 Explosives</option>
<option>2 Gases</option>
<option>3 Flammable liquids</option>
<option>4 Flammable solids</option>
<option>5 Oxidising substances</option>
<option>6 Toxic or infectious substances</option>
<option>7 Radioactive material</option>
<option>8 Corrosives</option>
<option>9 Miscellaneous</option>
</select>
<label>Tunnel restriction code</label>
<input id="tunnel" placeholder="From transport documentation">
<label>Net explosive mass (kg), if applicable</label>
<input id="nem" type="number" min="0" step="0.01">
<p class="warning">
Specialist routing is NOT implemented.
ADR tunnel restrictions, abnormal-load notifications,
escorts and authorised routes require separate verification.
</p>
</div>
</div>

<div class="card">
<h3>Safety & Status</h3>
<p id="gpsStatus">GPS inactive</p>
<p id="routeStatus">No active route</p>
<p class="warning">
GPS tracking and movement detection may be inaccurate.
Browser tracking may stop when the phone locks or another app opens.
Off-route detection is not a verified bridge or hazard warning system.
</p>
</div>
</div>

<script integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="anonymous" src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
const el = id => document.getElementById(id);

const map = L.map("map").setView([54.5,-2],6);

L.tileLayer("/tiles/{z}/{x}/{y}.png",{
 attribution:"© TomTom",
 maxZoom:19
}).addTo(map);

let gps = null;
let gpsWatch = null;
let marker = null;
let routeLine = null;
let routePoints = [];
let instructions = [];
let destination = null;
let active = false;
let follow = true;
let voice = true;
let moving = false;
let calculating = false;
let generation = 0;
let lastReroute = 0;
let lastInstruction = -1;
let lastPositionTime = 0;

const fields = [
 "make","colour","limiter",
 "vehicleHeight","vehicleWidth",
 "vehicleLength","vehicleWeight",
 "vehicleNumberOfAxles"
];

for(const id of fields){
 const saved = localStorage.getItem("navhaul_"+id);
 if(saved !== null) el(id).value = saved;
}

function saveProfile(report=true){
 for(const id of fields)
  localStorage.setItem("navhaul_"+id,el(id).value);
 if(report)setStatus("Truck profile saved");
 updateMarker();
}

function setStatus(message){
 el("status").textContent = message;
}

function speak(message){
 if(!voice || !("speechSynthesis" in window)) return;
 speechSynthesis.cancel();
 const utterance = new SpeechSynthesisUtterance(message);
 utterance.lang = "en-GB";
 utterance.rate = 0.95;
 speechSynthesis.speak(utterance);
}

function truckHtml(){
 const colour = el("colour").value;
 const make = el("make").value;
 const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="58" height="74" viewBox="0 0 58 74">' +
 '<path d="M29 2 L46 24 L12 24 Z" fill="#ffffff" stroke="#142337" stroke-width="2"/>' +
 '<rect x="10" y="24" width="38" height="43" rx="8" fill="'+colour+'" stroke="#142337" stroke-width="3"/>' +
 '<rect x="15" y="29" width="28" height="13" rx="3" fill="#9bd7ef"/>' +
 '<rect x="14" y="47" width="30" height="12" rx="2" fill="#263746"/>' +
 '<circle cx="15" cy="64" r="3" fill="#222"/>' +
 '<circle cx="43" cy="64" r="3" fill="#222"/>' +
 '<text x="29" y="56" text-anchor="middle" font-size="7" font-weight="bold" fill="white">'+
 make.replace(/[^A-Za-z]/g,"").slice(0,7)+'</text></svg>';
 return svg;
}

function truckIcon(heading=0){
 return L.divIcon({
  className:"truckIcon",
  html:'<div style="transform:rotate('+heading+'deg);width:58px;height:74px">'+truckHtml()+'</div>',
  iconSize:[58,74],
  iconAnchor:[29,37]
 });
}

function updateMarker(heading=0){
 if(!gps) return;
 if(!marker)
  marker=L.marker(gps,{icon:truckIcon(heading)}).addTo(map);
 else {
  marker.setLatLng(gps);
  marker.setIcon(truckIcon(heading));
 }
}

function rad(n){return n*Math.PI/180;}

function distance(a,b){
 const R=6371000;
 const dLat=rad(b[0]-a[0]);
 const dLon=rad(b[1]-a[1]);
 const x=Math.sin(dLat/2)**2+
 Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*
 Math.sin(dLon/2)**2;
 return 2*R*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}

function distanceToRoute(pos){
 let closest=Infinity;
 for(let i=0;i<routePoints.length;i++){
  closest=Math.min(closest,distance(pos,routePoints[i]));
 }
 return closest;
}

function lockControls(isMoving){
 moving=isMoving;
 const locked=[
  "start","dest","plan","save",
  "make","colour","limiter",
  "vehicleHeight","vehicleWidth",
  "vehicleLength","vehicleWeight",
  "vehicleNumberOfAxles",
  "abnormal","adr","un","adrClass","tunnel","nem"
 ];
 for(const id of locked) el(id).disabled=isMoving;
 el("driveBanner").textContent=isMoving?
  "VEHICLE MOVING · SETUP CONTROLS LOCKED":
  "PARKED SETUP · CHECK SURROUNDINGS";
 el("driveBanner").className=isMoving?"moving":"";
}

function onPosition(pos){
 const now=Date.now();
 const coords=pos.coords;
 const previous=gps;
 gps=[coords.latitude,coords.longitude];
 lastPositionTime=now;

 const speed=coords.speed;
 if(speed !== null && Number.isFinite(speed)){
  if(speed>2.5) lockControls(true);
  else if(speed<0.8) lockControls(false);
 }

 let heading=coords.heading;
 if((heading===null || !Number.isFinite(heading)) && previous &&
 distance(previous,gps)>8){
  const a=rad(previous[0]);
  const b=rad(gps[0]);
  const d=rad(gps[1]-previous[1]);
  heading=(Math.atan2(Math.sin(d)*Math.cos(b),
   Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d))*180/Math.PI+360)%360;
 }

 updateMarker(Number.isFinite(heading)?heading:0);

 if(follow) map.setView(gps,Math.max(map.getZoom(),15));

 el("gpsStatus").textContent=
  "GPS active · Accuracy approximately "+
  Math.round(coords.accuracy)+" metres";

 if(!active || !routePoints.length) return;

 const deviation=distanceToRoute(gps);
 const threshold=Math.max(100,coords.accuracy*2);

 if(deviation>threshold && now-lastReroute>30000 && !calculating){
  lastReroute=now;
  setStatus("Off route — recalculating truck route");
  speak("Off route. Recalculating.");
  calculate(true);
  return;
 }

 updateInstructions();
}

function updateInstructions(){
 if(!gps || !instructions.length) return;
 let nearest=-1;
 let nearestDistance=Infinity;

 for(let i=0;i<instructions.length;i++){
  const ins=instructions[i];
  const d=distance(gps,[ins.point.latitude,ins.point.longitude]);
  if(d<nearestDistance){
   nearestDistance=d;
   nearest=i;
  }
 }

 if(nearest<0) return;

 const ins=instructions[nearest];
 el("next").textContent=ins.message;

 if(nearest!==lastInstruction && nearestDistance<350){
  lastInstruction=nearest;
  speak(ins.message);
 }
}

function startGPS(){
 if(!navigator.geolocation){
  setStatus("GPS unavailable on this device");
  return;
 }

 if(gpsWatch!==null) navigator.geolocation.clearWatch(gpsWatch);

 setStatus("Starting GPS tracking...");
 gpsWatch=navigator.geolocation.watchPosition(
  onPosition,
  err=>{
   el("gpsStatus").textContent="GPS error: "+err.message;
   setStatus("GPS unavailable. Navigation position unverified.");
  },
  {enableHighAccuracy:true,maximumAge:1000,timeout:15000}
 );
}

async function get(path){
 const r=await fetch(path);
 const contentType=r.headers.get("Content-Type")||"";
 if(!contentType.includes("json"))
  throw Error("Unexpected server response");
 const d=await r.json();
 if(!r.ok) throw Error(d.error||"Request failed");
 return d;
}

async function locate(q,token){
 if(!q.trim()) throw Error("Enter an address or postcode");
 const d=await get("/search?q="+encodeURIComponent(q));
 if(token!==generation) throw Error("Stopped");
 if(!d.results?.length) throw Error("Location not found");
 const place=d.results[0];
 if(!confirm("Use "+place.address.freeformAddress+"?"))
  throw Error("Location not confirmed");
 return [place.position.lat,place.position.lon];
}

function specialMode(){
 return el("abnormal").checked || el("adr").checked;
}

function vehicleParams(){
 const params=new URLSearchParams();

 for(const id of [
  "vehicleHeight","vehicleWidth","vehicleLength",
  "vehicleWeight","vehicleNumberOfAxles"
 ]){
  const n=Number(el(id).value);
  if(!Number.isFinite(n)||n<=0)
   throw Error("Enter all actual truck dimensions");
  if(id==="vehicleWeight" && (n<1000 || !Number.isInteger(n))) throw Error("Enter whole kilograms. 44 tonnes = 44000 kg.");
  if(id==="vehicleNumberOfAxles" && !Number.isInteger(n)) throw Error("Enter whole axles");
  params.set(id,String(n));
 }

 params.set("special",String(specialMode()));
 return params;
}

async function calculate(reroute=false){
 if(calculating) return;

 if(specialMode()){
  setStatus("ADR / abnormal-load routing is not verified. Use an authorised specialist route.");
  speak("Specialist routing unavailable.");
  return;
 }

 if(reroute && (!gps || !destination)) return;

 const previousDestination=destination;
 stopNavigation();
 const token=++generation;
 calculating=true;
 setStatus("Checking truck and locations…");
 el("plan").disabled=true;

 try{
  const params=vehicleParams();
  if(!reroute && el("start").value==="Current GPS location" && (!gps || Date.now()-lastPositionTime>20000)) throw Error("Wait for a current GPS fix");
  const a=reroute?gps:
   (el("start").value==="Current GPS location" && gps?
    gps:await locate(el("start").value,token));

  const b=reroute?previousDestination:await locate(el("dest").value,token);
  if(token!==generation)return;

  destination=b;
  params.set("a",a.join(","));
  params.set("b",b.join(","));

  setStatus("Calculating TomTom HGV route...");

  const data=await get("/route?"+params.toString());
  if(token!==generation)return;
  const route=data.routes?.[0];

  if(!route) throw Error("No HGV route found");

  const points=route.legs.flatMap(leg=>
   leg.points.map(p=>[p.latitude,p.longitude])
  );

  if(!points.length) throw Error("Route geometry unavailable");

  routePoints=points;
  instructions=route.guidance?.instructions||[];

  if(routeLine) map.removeLayer(routeLine);

  routeLine=L.polyline(points,{
   color:"#2463eb",weight:7,opacity:0.95
  }).addTo(map);

  if(!follow || !gps)
   map.fitBounds(routeLine.getBounds(),{padding:[30,30]});

  const miles=route.summary.lengthInMeters/1609.344;
  const mins=Math.round(route.summary.travelTimeInSeconds/60);

  const limiter=Number(el("limiter").value);
  const minimumMinutes=miles/limiter*60;
  const estimated=Math.max(mins,Math.ceil(minimumMinutes));

  const hours=Math.floor(estimated/60);
  const minutes=estimated%60;

  active=true;
  lastInstruction=-1;

  el("routeStatus").textContent=
   "Route active · "+miles.toFixed(1)+" miles";

  setStatus(
   "Route calculated. Approximate ETA: "+
   hours+"h "+minutes+"m. "+
   "Limiter-adjusted estimate is experimental. "+
   "Check all road restrictions."
  );

  el("next").textContent="Route ready";
  speak("Truck route calculated. Navigation ready.");

  saveProfile(false);

 }catch(e){
  if(token!==generation)return;
  setStatus(e.message);
  if(reroute){
   el("next").textContent="Rerouting failed — road ahead unverified";
   speak("Unable to verify new route.");
  }
 }finally{
  if(token!==generation)return;
  calculating=false;
  if(!moving) el("plan").disabled=false;
 }
}

function stopNavigation(){
 generation++;
 calculating=false;
 el("plan").disabled=moving;
 setStatus("Navigation stopped");
 active=false;
 destination=null;
 routePoints=[];
 instructions=[];
 lastInstruction=-1;
 if(routeLine){
  map.removeLayer(routeLine);
  routeLine=null;
 }
 el("next").textContent="Navigation stopped";
 el("routeStatus").textContent="No active route";
 if("speechSynthesis" in window) speechSynthesis.cancel();
}

el("gps").onclick=()=>{
 if(calculating)stopNavigation();
 startGPS();
 el("start").value="Current GPS location";
};

el("plan").onclick=()=>calculate(false);
el("save").onclick=saveProfile;
el("stop").onclick=stopNavigation;

el("follow").onclick=()=>{
 follow=!follow;
 el("follow").textContent=
  "🎯 Follow my wagon: "+(follow?"ON":"OFF");
 if(follow && gps) map.setView(gps,15);
};

el("voice").onclick=()=>{
 voice=!voice;
 if(!voice && "speechSynthesis" in window)
  speechSynthesis.cancel();
 el("voice").textContent=
  "🔊 Voice directions: "+(voice?"ON":"OFF");
};

el("make").onchange=()=>{saveProfile();};
el("colour").onchange=()=>{saveProfile();};

for(const id of [...fields,"start","dest","adr","abnormal"]){
 el(id).addEventListener("input",()=>{if(active||calculating)stopNavigation()});
}
function updateSpecial(){
 el("specialFields").classList.toggle(
  "hidden",!specialMode()
 );
 if(specialMode())
  setStatus("Specialist-load routing disabled pending verification.");
}

el("adr").onchange=updateSpecial;
el("abnormal").onchange=updateSpecial;

document.addEventListener("visibilitychange",()=>{
 if(document.hidden && active)
  el("gpsStatus").textContent=
   "Background GPS operation is not guaranteed.";
});

setInterval(()=>{
 if(gpsWatch!==null && Date.now()-lastPositionTime>20000){
  el("gpsStatus").textContent=
   "GPS position stale — navigation unverified";
 }
},5000);

</script>
</body>
</html>`;
const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>HaulM8 V6.2</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
*{box-sizing:border-box}
body{margin:0;background:#101c2e;color:white;font-family:Arial,sans-serif}
header{background:#172b45;padding:15px;text-align:center}
h1{margin:0;color:#62e2aa;font-size:29px}
small{color:#b7d5ff}
#map{height:47vh;background:#233b52}
.panel{padding:15px;max-width:650px;margin:auto}
.card{background:#203650;border-radius:13px;padding:15px;margin:12px 0}
input,select,button{width:100%;padding:12px;margin:5px 0 10px;border-radius:9px;font-size:16px}
input,select{background:white;color:#142337;border:1px solid #8498ae}
button{border:0;background:#2463eb;color:white;font-weight:bold;min-height:48px}
button:disabled{background:#526477;color:#d4dce5}
label{display:block;font-size:14px;margin-top:7px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.warning{color:#ffda85;line-height:1.5}
#status{font-size:16px;line-height:1.5}
#next{font-size:20px;font-weight:bold;color:#62e2aa}
.truckIcon{background:transparent;border:0}
.truckSymbol{font-size:31px;filter:drop-shadow(0 2px 3px #111)}
#driveBanner{background:#334d68;padding:12px;text-align:center;font-weight:bold}
#driveBanner.moving{background:#9b451a}
.hidden{display:none}
.row{display:flex;align-items:center;gap:10px}
.row input[type=checkbox]{width:auto;transform:scale(1.3)}
h3{margin:8px 0 12px}
:root{color-scheme:dark}body{background:#0a1520;font-family:system-ui,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;letter-spacing:1px;background:#0a1520}
header strong{font-size:20px;font-style:italic}header i{color:#60efbe;display:inline-block;transform:rotate(-45deg)}
header small,#driveBanner,#progress{font-size:11px;font-weight:700;letter-spacing:1px}
#driveBanner{padding:8px;background:#173245;color:#92ebce}
#map{height:34dvh} .panel{padding:0 12px 30px}.card{background:#142738;padding:17px;border:1px solid #284053}
input,select{background:#0b1926;color:white;border-color:#466175}
#gateInfo,#conversion,.warning{font-size:14px;line-height:1.5;margin:8px 0 13px}
button{background:#234462}#plan,#drive,#save{background:#60efbe;color:#07261d}
button:disabled{opacity:.45}#stop,#exit{background:#913936}#gateInfo,#conversion{color:#92ebce}
#hud,#exit,.full .panel,.full header,.full #driveBanner,.full .leaflet-control-zoom{display:none}
.full #map{height:100dvh}.full #hud,.full #exit{display:block;position:fixed;z-index:1100;box-shadow:0 5px 30px #00142655}
.full #hud{pointer-events:none;top:10px;left:10px;right:10px;padding:14px;background:#0a192bf5;border-radius:14px;border-left:5px solid #60efbe}
#turn{font-size:clamp(19px,4vw,28px);line-height:1.24;font-weight:750;margin:6px 0}#lanes{font-size:24px;letter-spacing:4px;color:#60efbe}#trip{color:#c1d9f0;font-size:14px}
#exit{bottom:18px;right:12px;width:auto;padding:12px 20px}
.leaflet-tooltip{font-weight:bold;color:#0a192b}
@media(min-width:850px){body:not(.full) #map{position:fixed;left:420px;top:0;right:0;bottom:0;height:100dvh}body:not(.full) :is(header,.panel,#driveBanner){width:420px;margin:0}}
.leaflet-tooltip.limit,.leaflet-tooltip.caution{font:700 11px system-ui;max-width:160px;white-space:normal;border:2px solid white;border-radius:7px;background:#b31527;color:white}.leaflet-tooltip.caution{background:#ffbd43;color:#291701}summary{font-weight:700;cursor:pointer}#areaLabel{font-size:11px;color:#ffcd78}#truckHeight [hidden]{display:none!important}
#truckHeight{margin:12px 0}
#truckHeight small{display:block;margin:4px 0 8px}
#truckHeight .grid{grid-template-columns:repeat(2,minmax(0,1fr))}
#truckCard [hidden]{display:none!important}
#truckBar{display:flex;align-items:center;gap:10px;justify-content:space-between}
#truckBar button{width:auto;margin:0}
#truckSummary{font-size:17px;font-weight:700}
#truckNote{color:#ffcd78}#truckNote.ok{color:#60efbe}
#routeBar{margin:10px 12px;padding:12px;background:#142738;border-radius:12px}
#routeBar[hidden],.full #routeBar{display:none}
#startHint{color:#ffda92;font-size:14px;margin:5px 0}
#drive{margin-bottom:0;font-size:20px}
@media(min-width:850px){#routeBar{width:390px}}
body.full{overflow:hidden}
body.full #map{position:fixed;inset:0;width:100%;height:100vh;height:100dvh}
body.full #hud{top:max(8px,env(safe-area-inset-top));padding:10px}
body.full #exit{bottom:max(10px,env(safe-area-inset-bottom));margin:0}
@media(orientation:landscape) and (max-height:540px){body.full #hud{right:auto;width:40%;font-size:14px}}
</style>
</head>
<body>
<header><strong><i>➤</i> HAULM8</strong><small>V6.2 &nbsp; / &nbsp; PRIVATE TEST</small></header>
<div id="driveBanner">PARKED SETUP ONLY · GPS NOT STARTED</div>
<div id="hud"><small id="progress">EXPERIMENTAL · USE APPROVED HGV NAV</small><div id="turn"></div><div id="lanes"></div><div id="trip"></div><div id="areaLabel"></div></div>
<div id="map"></div>
<section id="routeBar" hidden>
<strong id="overview"></strong>
<div id="startHint"></div>
<button id="drive" disabled>Start</button>
</section>

<button id="exit">End test</button><div class="panel"><details class="card"><summary>Side roads &amp; signs</summary>
<p>Red for mapped prohibitions or limits. Amber for conditions or warnings. This layer does not change routing. Zoom to street level for labels.</p>
<p id="roadInfo"></p>
<button id="loadRoads">Check this map area</button>
<small>Requests a small area around the map centre from OpenStreetMap via Overpass. One area at a time. No live bridge alerts.</small>
<label>Save a sign on this phone<select id="signType"><option>7.5 t limit</option><option>7.5 t except for access</option><option>Unsuitable for HGV</option><option>Do not follow sat nav</option></select></label>
<button id="addSign">Mark a sign on the map</button><button id="undoSign">Undo last note</button></details>

<div class="card">
<h3>Plan your run</h3><div class="warning">Experimental. Set up while parked. Check truck dimensions, signs, bridge clearances and access independently. No verified bridge alerts.</div>
<button id="gps">📍 Start GPS tracking</button>

<label>Starting location</label>
<input id="start" placeholder="Postcode or address">
<label for="dest">Delivery gate or destination</label>
<input id="dest" autocomplete="off" placeholder="///words, postcode or lat, lon">
<div class="grid"><button id="pin">Check pin</button><button id="pick">Pick on map</button></div>
<div id="gateInfo">Check the HGV entrance with the site. A pin alone cannot confirm access.</div>
<button id="plan">Calculate HGV route</button>
<div id="status" role="status">Ready to plan</div>
<p id="next">No route active</p>
<button id="replay" disabled>Replay route while parked</button><button id="voice">🔊 Voice directions: ON</button>
<button id="stop">Stop &amp; clear route</button>
</div>

<div class="card" id="truckCard">
<div id="truckBar" hidden><div><strong>My Truck</strong><div id="truckSummary"></div></div><button id="editTruck" aria-controls="truckForm">Edit</button></div>
<div id="truckForm"><h3>🚛 My Truck</h3>
<label>Manufacturer</label>
<select id="make">
<option>Scania</option>
<option>Volvo</option>
<option>DAF</option>
<option>Iveco</option>
<option>Mercedes-Benz</option>
<option>MAN</option>
<option>Other</option>
</select>

<label>Truck colour</label>
<select id="colour">
<option value="#2463eb">Blue</option>
<option value="#ffffff">White</option>
<option value="#ed3434">Red</option>
<option value="#111111">Black</option>
<option value="#f2cf31">Yellow</option>
<option value="#29a55a">Green</option>
<option value="#aaaaaa">Silver</option>
<option value="#ef8a25">Orange</option>
</select>

<label>Maximum cruising speed</label>
<select id="limiter">
<option value="50">50 mph</option>
<option value="51">51 mph</option>
<option value="52">52 mph</option>
<option value="53">53 mph</option>
<option value="54">54 mph</option>
<option value="55">55 mph</option>
<option value="56">56 mph</option>
</select>

<section id="truckHeight">
<label for="units">Vehicle height</label>
<small>Highest point including trailer and load, if fitted.</small>
<select id="units" aria-label="Vehicle height format"><option value="ft">Feet &amp; inches</option><option value="m">Metres</option></select>
<div id="imperial" class="grid"><label>Feet<input type="number" min="1" step="1" inputmode="numeric" id="feet"></label><label>Inches<input type="number" min="0" max="11.99" step="0.01" inputmode="decimal" id="inches"></label></div>
<label id="metric" hidden>Metres<input id="vehicleHeight" type="number" step="0.01" min="0" inputmode="decimal" placeholder="4.5"></label>
</section>
<div class="grid">
<label>Width (m)
<input id="vehicleWidth" type="number" step="0.01" min="0" placeholder="2.55">
</label>
<label>Length (m)
<input id="vehicleLength" type="number" step="0.1" min="0" placeholder="16.5">
</label>
<label>Gross weight (tonnes)
<input id="vehicleWeight" type="number" min="1" step=".001" placeholder="44">
</label>
<label>Axles
<input id="vehicleNumberOfAxles" type="number" min="1" placeholder="6">
</label>
</div>
<p><small>Enter actual vehicle and trailer dimensions. Do not rely on defaults.</small></p>
<div id="conversion"></div><button id="save">Save truck profile</button></div>
<div id="truckNote" role="status" aria-live="polite"></div>
</div>

<div class="card">
<h3>Specialist Loads</h3>
<div class="row">
<input id="abnormal" type="checkbox">
<label for="abnormal">Abnormal load</label>
</div>
<div class="row">
<input id="adr" type="checkbox">
<label for="adr">ADR / Dangerous goods</label>
</div>

<div id="specialFields" class="hidden">
<label>UN number (if applicable)</label>
<input id="un" placeholder="e.g. UN 1203">
<label>ADR class</label>
<select id="adrClass">
<option value="">Select class</option>
<option>1 Explosives</option>
<option>2 Gases</option>
<option>3 Flammable liquids</option>
<option>4 Flammable solids</option>
<option>5 Oxidising substances</option>
<option>6 Toxic or infectious substances</option>
<option>7 Radioactive material</option>
<option>8 Corrosives</option>
<option>9 Miscellaneous</option>
</select>
<label>Tunnel restriction code</label>
<input id="tunnel" placeholder="From transport documentation">
<label>Net explosive mass (kg), if applicable</label>
<input id="nem" type="number" min="0" step="0.01">
<p class="warning">
Specialist routing is NOT implemented.
ADR tunnel restrictions, abnormal-load notifications,
escorts and authorised routes require separate verification.
</p>
</div>
</div>

<div class="card">
<h3>Safety & Status</h3>
<p id="gpsStatus">GPS inactive</p>
<p id="routeStatus">No active route</p>
<p class="warning">
GPS tracking and movement detection may be inaccurate.
Browser tracking may stop when the phone locks or another app opens.
Off-route detection is not a verified bridge or hazard warning system.
</p>
</div>
</div>

<script integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="anonymous" src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
const el = id => document.getElementById(id);

if(!window.L){document.getElementById('status').textContent='Map library unavailable. Check your connection and reload.';document.querySelectorAll('button').forEach(b=>b.disabled=true)}
const map = L.map("map").setView([54.5,-2],6);

L.tileLayer("/tiles/{z}/{x}/{y}.png",{
 attribution:"© TomTom",
 maxZoom:19
}).addTo(map).on("tileerror",()=>{say("progress","Map unavailable · use approved navigation");say("status","Map tiles unavailable · check connection")});

let gps=null,gpsWatch=null,marker=null,routeLine=null,routePoints=[],instructions=[],destination=null,active=false,voice=true,moving=false,calculating=false,lastReroute=0,lastPositionTime=0,generation=0;
let gate=null,end=null,picking=false,confirmed='',offsets=[],sections=[],summary,misses=0,progress=0,lastCue='',good=false,watching=false;
const fields=['make','colour','limiter','units','feet','inches','vehicleHeight','vehicleWidth','vehicleLength','tonnes','vehicleNumberOfAxles'];
const input=id=>el(id==='tonnes'?'vehicleWeight':id);
const profileKey='haulm8_truck_62';
let restored=false;
try{
 const profile=JSON.parse(localStorage.getItem(profileKey));
 restored=!!profile && fields.every(k=>typeof profile[k]==='string');
 for(const k of fields){
  const value=restored?profile[k]:localStorage.getItem('navhaul_'+k);
  if(value!==null)input(k).value=value;
 }
}catch{}
function truckNote(text,ok=false){
 el('truckNote').classList.toggle('ok',ok);say('truckNote',text);
}
function truckView(compact,scroll=false){
 el('truckForm').hidden=compact;el('truckBar').hidden=!compact;
 if(compact){
  const height=val('units')==='ft'?val('feet')+' ft '+val('inches')+' in':val('vehicleHeight')+' m';
  say('truckSummary',height+' · '+val('vehicleWeight')+' t');
 }
 if(scroll)el('truckCard').scrollIntoView({block:'nearest'});
}
function saveProfile(report=true){
 try{
  dims();
  const data=JSON.stringify(Object.fromEntries(fields.map(k=>[k,input(k).value])));
  localStorage.setItem(profileKey,data);
  if(localStorage.getItem(profileKey)!==data)throw Error();
 }catch{
  truckView(false);truckNote('Unable to save on this device. Check browser storage and try again.');return;
 }
 truckNote('✓ Truck profile saved',true);truckView(true,report);
 updateMarker();
}
let replay=null,sim=0;
function setStatus(message){
 el("status").textContent = message;
}

function speak(message){
 if(!voice || !("speechSynthesis" in window)) return;
 speechSynthesis.cancel();
 const utterance = new SpeechSynthesisUtterance(message);
 utterance.lang = "en-GB";
 utterance.rate = 0.95;
 speechSynthesis.speak(utterance);
}

function truckHtml(){
 const colour = el("colour").value;
 const make = el("make").value;
 const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="58" height="74" viewBox="0 0 58 74">' +
 '<path d="M29 2 L46 24 L12 24 Z" fill="#ffffff" stroke="#142337" stroke-width="2"/>' +
 '<rect x="10" y="24" width="38" height="43" rx="8" fill="'+colour+'" stroke="#142337" stroke-width="3"/>' +
 '<rect x="15" y="29" width="28" height="13" rx="3" fill="#9bd7ef"/>' +
 '<rect x="14" y="47" width="30" height="12" rx="2" fill="#263746"/>' +
 '<circle cx="15" cy="64" r="3" fill="#222"/>' +
 '<circle cx="43" cy="64" r="3" fill="#222"/>' +
 '<text x="29" y="56" text-anchor="middle" font-size="7" font-weight="bold" fill="white">'+
 make.replace(/[^A-Za-z]/g,"").slice(0,7)+'</text></svg>';
 return svg;
}

function truckIcon(heading=0){
 return L.divIcon({
  className:"truckIcon",
  html:'<div style="transform:rotate('+heading+'deg);width:58px;height:74px">'+truckHtml()+'</div>',
  iconSize:[58,74],
  iconAnchor:[29,37]
 });
}

function updateMarker(heading=0){
 if(!gps) return;
 if(!marker)
  marker=L.marker(gps,{icon:truckIcon(heading)}).addTo(map);
 else {
  marker.setLatLng(gps);
  marker.setIcon(truckIcon(heading));
 }
}

function rad(n){return n*Math.PI/180;}

function distance(a,b){
 const R=6371000;
 const dLat=rad(b[0]-a[0]);
 const dLon=rad(b[1]-a[1]);
 const x=Math.sin(dLat/2)**2+
 Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*
 Math.sin(dLon/2)**2;
 return 2*R*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}

const say=(id,t)=>el(id).textContent=t, val=id=>el(id).value.trim();
const full=()=>document.body.classList.contains('full');
let lock,ctrl,blocked=false;
function message(s){say('next',s);say('turn',s);say('lanes','')}
function silence(){window.speechSynthesis?.cancel()}
function fresh(){return good && Date.now()-lastPositionTime<15000 && !document.hidden}
function configure(){
 for(const id of [...fields,'start','dest','adr','abnormal','pin','pick','gps','save','editTruck','voice'])input(id).disabled=moving||calculating;
 el('plan').disabled=moving||calculating;
 el('replay').disabled=moving||!active||calculating;el('routeBar').hidden=!active;
 const far=active&&fresh()&&distance(gps,routePoints[0])>100;
 el('drive').disabled=moving||!active||calculating||!fresh()||far;
 if(active)say('startHint',moving?'Setup locked while moving':calculating?'Calculating…':!fresh()?'Start GPS tracking and wait for a fresh position':far?'Replan from your current GPS location':'Private test · Check the route and entrance before starting');
 say('driveBanner',moving?'Moving · setup locked':'Private test · set up while parked');
}
function reset(clear=true){
 adding=false;generation++;ctrl?.abort();silence();calculating=active=false;misses=progress=0;lastCue='';blocked=false;
 if(routeLine)map.removeLayer(routeLine);routeLine=null;
 if(end)map.removeLayer(end);end=null;
 if(clear){if(gate)map.removeLayer(gate);gate=null;destination=null;confirmed='';picking=false;say('gateInfo','Check the entrance with the site.')}
 say('trip','');say('routeStatus','No active route');message('No route active');configure();
}
function stop(){
 clearInterval(replay);replay=null;say('progress','EXPERIMENTAL · USE APPROVED HGV NAV');
 reset();document.body.classList.remove('full');map.invalidateSize();
 if(gpsWatch!==null)navigator.geolocation.clearWatch(gpsWatch);
 gpsWatch=null;good=false;gps=null;if(marker)map.removeLayer(marker);marker=null;
 if(val('start')==='Current GPS location')el('start').value='';
 lock?.release().catch(()=>{});moving=false;
 say('gpsStatus','Tracking stopped');setStatus('Navigation stopped');configure();
}
async function get(url,token){
 const d=await fetch(url,{signal:ctrl.signal,cache:'no-store'});
 if(token!==generation)throw Error('Cancelled');
 if(d.status===401)throw Error('Sign in again when parked');
 const j=await d.json();if(!d.ok)throw Error(j.error||'Connection failed');return j;
}
async function locate(q,token){
 if(!q)throw Error('Enter a location');
 if(/^[-+]?\\d+(?:\\.\\d+)?\\s*,\\s*[-+]?\\d+(?:\\.\\d+)?$/.test(q)){
 const p=q.split(',').map(Number);if(p[0]<49||p[0]>61.5||p[1]<-9||p[1]>2.5)throw Error('Check UK latitude, longitude');return [p,'Coordinate pin'];
 }
 const w=q.replace(/^https?:\\/\\/(www\\.)?what3words\\.com\\//i,'').replace(/^\\/+/,'').split(/[?#]/)[0];
 if(q.startsWith('/')||q.includes('what3words.com')||(!q.includes(' ')&&w.split('.').length===3)){
 const d=await get('/gate?words='+encodeURIComponent(w),token);return [[d.lat,d.lng],'///'+d.words+' · '+d.near];
 }
 const d=await get('/search?q='+encodeURIComponent(q),token);
 for(const a of d.results||[]){
 if(moving||token!==generation)break;
 if(confirm('Use '+a.address.freeformAddress+'? Cancel for next result.'))return [[a.position.lat,a.position.lon],a.address.freeformAddress];
 }
 throw Error('No address confirmed');
}
function showPin(p,label){
 destination=p;confirmed=val('dest');picking=false;
 gate=L.circleMarker(p,{radius:9,color:'#103e32',fillColor:'#48ffc2',fillOpacity:1}).addTo(map).bindTooltip('Site pin',{permanent:true,direction:'top'});
 map.setView(p,18,{animate:false});el('map').scrollIntoView();say('gateInfo',label+' · '+p.map(n=>n.toFixed(6)).join(', ')+' · Check the goods entrance.');
 setStatus('Review the green pin before planning.');
}
el('pin').onclick=async()=>{
 reset();const token=generation;ctrl=new AbortController();setStatus('Finding pin…');
 try{const [p,label]=await locate(val('dest'),token);if(token===generation&&!moving)showPin(p,label)}
 catch(e){if(token===generation)setStatus(e.message)}
};
el('pick').onclick=()=>{reset();picking=true;el('map').scrollIntoView();say('driveBanner','Tap the goods entrance on the map');setStatus('Zoom in and tap the entrance')};
map.on('click',e=>{if(!picking||moving||full())return;const p=[e.latlng.lat,e.latlng.lng];el('dest').value=p.map(n=>n.toFixed(6)).join(', ');showPin(p,'Map pin')});
function dims(){
 if(el('abnormal').checked||el('adr').checked)throw Error('Specialist loads unsupported');
 let h=+val('vehicleHeight');
 if(val('units')==='ft'){
 const f=+val('feet'),i=+val('inches');
 if(!Number.isInteger(f)||f<1||!val('inches')||i<0||i>=12)throw Error('Check feet and inches (0–11.99)');
 h=(12*f+i)*.0254;
 }
 const up=x=>Math.ceil(x*100-1e-8)/100;
 const a={vehicleHeight:up(h),vehicleWidth:up(+val('vehicleWidth')),vehicleLength:up(+val('vehicleLength')),vehicleWeight:Math.ceil(+val('vehicleWeight')*1000-1e-8),vehicleNumberOfAxles:+val('vehicleNumberOfAxles'),mph:+val('limiter')};
 if(!(a.vehicleWeight>=1000&&a.vehicleWeight<=100000))throw Error('Use tonnes, e.g. 44 for 44,000 kg');
 if(!(h>0&&h<=6&&a.vehicleWidth>0&&a.vehicleWidth<=5&&a.vehicleLength>0&&a.vehicleLength<=40&&Number.isInteger(a.vehicleNumberOfAxles)&&a.vehicleNumberOfAxles>=2&&a.vehicleNumberOfAxles<=20))throw Error('Check height, width, length and axles under My Truck');
 return a;
}
function syncHeight(){
 const ft=val('units')==='ft';
 el('imperial').hidden=!ft;
 el('metric').hidden=ft;
 for(const id of ft?['vehicleHeight']:['feet','inches'])el(id).value='';
}
syncHeight();
function preview(){
 syncHeight();
 el('specialFields').classList.toggle('hidden',!el('adr').checked&&!el('abnormal').checked);
 try{const a=dims();say('conversion','Routing height '+a.vehicleHeight.toFixed(2)+' m · '+a.vehicleWeight.toLocaleString('en-GB')+' kg')}catch(e){say('conversion',e.message)}
}
async function plan(auto=false){
 if(calculating||(!auto&&moving))return;
 const reuse=destination&&confirmed===val('dest');
 reset(!reuse);const token=generation;ctrl=new AbortController();calculating=true;configure();
 const timer=setTimeout(()=>{if(token===generation)ctrl.abort()},30000);
 try{
 const a=dims();const useGPS=auto||val('start')==='Current GPS location';
 if(useGPS&&!fresh())throw Error('Wait for a fresh GPS fix');
 if(!reuse){
 const [p,label]=await locate(val('dest'),token);if(token!==generation||moving)return;
 showPin(p,label);setStatus('Check the pin, then press Calculate again.');return;
 }
 const from=useGPS?gps:(await locate(val('start'),token))[0];
 if(token!==generation||(!auto&&moving))return;
 if(!auto&&!confirm('Confirm site pin and truck profile\\n'+a.vehicleHeight+' m high · '+a.vehicleWidth+' m wide · '+a.vehicleLength+' m long\\n'+a.vehicleWeight+' kg · '+a.vehicleNumberOfAxles+' axles · '+a.mph+' mph'))throw Error('Check profile before routing');
 setStatus('Planning HGV route…');message(auto?'Off route · recalculating':'Calculating…');
 const data=await get('/route?'+new URLSearchParams({...a,a:from.join(','),b:destination.join(','),special:false}),token);
 if(token!==generation)return;
 const r=data.routes?.[0];if(!r?.legs?.length||!r.summary?.lengthInMeters||!r.summary.travelTimeInSeconds)throw Error('No route returned');
 if(auto&&!fresh())throw Error('GPS lost during reroute');
 routePoints=r.legs.flatMap(l=>l.points.map(p=>[p.latitude,p.longitude]));
 if(routePoints.length<2)throw Error('No road geometry');
 offsets=[0];for(let i=1;i<routePoints.length;i++)offsets.push(offsets[i-1]+distance(routePoints[i-1],routePoints[i]));
 if(!offsets.at(-1))throw Error('Invalid route');
 summary=r.summary;sections=r.sections||[];
 instructions=(r.guidance?.instructions||[]).filter(i=>i.message&&Number.isFinite(i.routeOffsetInMeters)&&i.instructionType!=='LOCATION_DEPARTURE'&&i.maneuver!=='DEPART');
 const finish=routePoints.at(-1),gap=Math.round(distance(destination,finish));
 routeLine=L.polyline(routePoints,{color:'#1465ff',weight:8,opacity:.94}).addTo(map);
 end=L.circleMarker(finish,{radius:6,color:'#122e61',fillColor:'white',fillOpacity:1}).addTo(map).bindTooltip('Road end',{permanent:true,direction:'bottom'});
 if(!auto)map.fitBounds(routeLine.getBounds().extend(destination),{padding:[32,32],animate:false});
 blocked=gap>100||!instructions.length;
 active=!blocked;misses=progress=0;
 const warning='Road end '+gap+' m from pin · verify approach and gate';
 say('overview',(summary.lengthInMeters/1609.344).toFixed(1)+' mi · '+Math.ceil(summary.travelTimeInSeconds/60)+' min before stops · '+(val('units')==='ft'?val('feet')+' ft '+val('inches')+' in':val('vehicleHeight')+' m')+' · '+val('vehicleWeight')+' t');
 say('gateInfo',warning);say('routeStatus',warning);say('trip',warning);
 setStatus((summary.lengthInMeters/1609.344).toFixed(1)+' miles · '+Math.ceil(summary.travelTimeInSeconds/60)+' min before stops. '+warning);
 message(gap>100?'Check pin · road end over 100 m away':!instructions.length?'Preview only · no directions':auto?'Route updated':'Review route while parked');
 if(auto&&blocked)speak('Guidance paused. Verify route when parked.');
 if(!auto){saveProfile(false);(active&&window.innerWidth>=850?el('routeBar'):el('map')).scrollIntoView()}
 }catch(e){if(token===generation){const s=e.name==='AbortError'?'Request timed out':e.message;setStatus(s);message('Guidance paused · '+s);if(auto)speak('Route unavailable. Guidance paused.')}}
 finally{clearTimeout(timer);if(token===generation){calculating=false;configure()}}
}
function match(p){
 let best={error:Infinity},c=Math.cos(rad(p[0]));
 for(let j=1;j<routePoints.length;j++){
 const a=routePoints[j-1],b=routePoints[j],x=(a[1]-p[1])*c,y=a[0]-p[0],dx=(b[1]-a[1])*c,dy=b[0]-a[0];
 const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy||1)));
 const error=Math.hypot(x+t*dx,y+t*dy)*111195;
 const at=(offsets[j-1]+t*(offsets[j]-offsets[j-1]))*summary.lengthInMeters/offsets.at(-1);
 if(error<best.error&&at>=progress-60&&at<=progress+1200)best={error,at,j:j-1};
 }
 return best;
}
function guide(){
 if((!replay&&!fresh())||!full()||!active||calculating)return;
 const m=match(gps);
 if(m.error>65){
 message('Off route · checking position');say('trip','Guidance paused');silence();
 if(!replay&&++misses>=3&&Date.now()-lastReroute>30000){lastReroute=Date.now();speak('Recalculating');plan(true)}
 return;
 }
 misses=0;progress=Math.max(progress,m.at);
 const remaining=Math.max(0,summary.lengthInMeters-progress);
 const minutes=Math.ceil(summary.travelTimeInSeconds*remaining/summary.lengthInMeters/60);
 say('trip',(remaining/1609.344).toFixed(1)+' mi left · ~'+minutes+' min'+(replay?' · REPLAY':' · GPS ±'+Math.ceil(gpsAccuracy)+' m'));
 if(remaining<20){message('Road route ends · verify gate');active=false;silence();speak('End of road route. Check the entrance.');return}
 const next=instructions.find(i=>i.routeOffsetInMeters>=progress);
 if(!next){message('No further directions · check gate');return}
 const d=next.routeOffsetInMeters-progress;
 const dist=d>1609?(d/1609.344).toFixed(1)+' miles':Math.max(10,Math.round(d*1.09361/10)*10)+' yards';
 message((d<15?'':dist+' · ')+next.message);
 const lanes=sections.find(s=>s.lanes?.length&&s.startPointIndex<=m.j&&s.endPointIndex>m.j)?.lanes;
 if(lanes?.some(l=>l.follow))say('lanes',lanes.map(l=>!l.follow?'–':l.follow.includes('LEFT')?'↖':l.follow.includes('RIGHT')?'↗':l.follow==='STRAIGHT'?'↑':'•').join(' '));
 const stage=d<100?1:d<450?2:0,key=next.routeOffsetInMeters+'-'+stage;
 if(stage&&key!==lastCue){lastCue=key;speak((d>25?'In '+dist+'. ':'')+next.message)}
}
let gpsAccuracy=0;
function pauseGPS(s){if(replay)return;good=false;silence();say('gpsStatus',s);if(full()){message(s);say('trip','Guidance paused')}configure()}
function onPosition(pos){
 const c=pos.coords;
 if(c.speed>1.5)moving=true;else if(c.speed!==null&&c.speed<.5)moving=false;
 if(replay){if(moving)stop();return}if(moving){picking=false;adding=false;}
 if(document.hidden||Date.now()-pos.timestamp>15000||!Number.isFinite(c.accuracy)||c.accuracy>40){pauseGPS('Weak or stale GPS · guidance paused');return}
 good=true;lastPositionTime=pos.timestamp;gpsAccuracy=c.accuracy;gps=[c.latitude,c.longitude];
 say('gpsStatus','GPS ±'+Math.ceil(c.accuracy)+' m');configure();updateMarker(Number.isFinite(c.heading)?c.heading:0);
 if(full()||(!active&&!gate&&!picking&&!adding&&!el('loadRoads').closest('details').open))map.setView(gps,17,{animate:false});
 guide();
}
function startGPS(fill=true){
 if(!navigator.geolocation){setStatus('GPS unavailable');return}
 if(fill){reset(false);el('start').value='Current GPS location'}
 if(gpsWatch!==null)navigator.geolocation.clearWatch(gpsWatch);
 good=false;setStatus('Waiting for GPS…');configure();
 gpsWatch=navigator.geolocation.watchPosition(p=>{onPosition(p);if(good&&!active&&!calculating&&!gate)setStatus(el('gpsStatus').textContent)},()=>{pauseGPS('GPS unavailable');setStatus('Allow location in your browser, then restart GPS')},{enableHighAccuracy:true,maximumAge:0,timeout:12000});
}
async function awake(){try{if(full()&&!document.hidden&&(!lock||lock.released))lock=await navigator.wakeLock.request('screen')}catch{}}
el('drive').onclick=()=>{
 if(!active||moving||calculating||!fresh())return;
 if(distance(gps,routePoints[0])>100){setStatus('Start GPS and plan from your current position first');return}
 if(!confirm('Experimental. Set up while parked. Keep your usual sat nav. Never operate while moving. Check site access independently.'))return;
 document.body.classList.add('full');map.invalidateSize();requestAnimationFrame(()=>map.invalidateSize({pan:false}));map.setView(gps,17,{animate:false});awake();guide();
};
el('save').onclick=()=>{
 if(moving||calculating)return;
 try{dims()}catch(e){truckNote(e.message);return}
 saveProfile();
};
el('editTruck').onclick=()=>{
 if(moving||calculating)return;
 truckView(false);truckNote('');el('truckCard').scrollIntoView({block:'start'});
};
el('truckForm').addEventListener('input',()=>truckNote('Unsaved changes'));
el('gps').onclick=()=>startGPS();el('plan').onclick=()=>plan();el('stop').onclick=el('exit').onclick=stop;
el('voice').onclick=()=>{voice=!voice;silence();say('voice','Voice directions: '+(voice?'ON':'OFF'));if(voice)speak('Haul M eight voice on')};
for(const k of [...fields,'start','dest','adr','abnormal'])input(k).oninput=()=>{reset(k==='dest');preview();setStatus('Check settings and calculate route')};
setInterval(()=>{if(!replay&&good&&!fresh())pauseGPS('GPS stale · guidance paused')},1000);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&replay)stop();else if(document.hidden)pauseGPS('App in background · wait for GPS');else awake()});
preview();configure();
if(restored){try{dims();truckView(true);truckNote('Saved on this device',true)}catch{truckNote('Check your truck details')}}
const roads=L.layerGroup().addTo(map),notes=L.layerGroup().addTo(map);
let zone,adding=false,localSigns=[];
try{localSigns=JSON.parse(localStorage.getItem('hm6-signs')||'[]')}catch{}
function classify(t){
 const entries=Object.entries(t);
 const weight=entries.filter(([k,v])=>/^maxweight(rating)?(:hgv)?$/.test(k)&&/^[0-9]+(?:[.][0-9]+)?(?: t)?$/.test(v)).map(([k,v])=>v.replace(/ t$/,'')+' t'+(k.includes('rating')?' plated':''));
 const condition=entries.filter(([k])=>/^(hgv|maxweight|maxweightrating).*:conditional$/.test(k)).map(x=>x[1]).join('; ');
 const labels=[...new Set(weight)];
 const access=[t.hgv,t.access,t.motor_vehicle,t.vehicle].includes('destination')||/^(none|yes)\\s*@\\s*\\(?destination\\)?$/i.test(condition)||/^destination\\s*@/i.test(condition);
 if(t.hgv==='no')labels.push('No HGV');
 if(access)labels.push('Except for access · check sign');
 if([t.hgv,t.access,t.motor_vehicle,t.vehicle].includes('delivery')||/delivery/i.test(condition))labels.push('Delivery condition');
 if(t.hgv==='discouraged')labels.push('Unsuitable for HGV');
 if(/(do not|don.t) (follow|use) (your )?sat[ -]?nav/i.test([t.description,t.traffic_sign,t.note].join(' ')))labels.push('Do not follow sat nav');
 if(condition)labels.push('Conditional · '+condition);
 if(!labels.length&&/622/.test(t.traffic_sign||''))labels.push('Weight sign · check locally');
 if(!labels.length&&entries.some(([k])=>/^maxweight/.test(k)))labels.push('Weight condition · check sign');
 return {text:labels.join(' · '),red:t.hgv==='no'||(weight.length>0&&!access&&!condition&&!labels.includes('Delivery condition'))};
}
function badge(layer,text,red){
 const node=document.createElement('span');node.textContent=text;
 layer.bindTooltip(node,{permanent:map.getZoom()>=16,direction:'auto',className:red?'limit':'caution'});
 layer.on('click',()=>layer.openTooltip());
}
function area(){
 const info=!zone?'Side-road data not loaded':!zone.contains(map.getCenter())?'Outside checked area':zone.status;
 say('roadInfo',info+' · Coverage incomplete. Check signs.');
 say('areaLabel',info+' · Check signs');
 for(const group of [roads,notes])group.eachLayer(l=>{const t=l.getTooltip();if(t){t.options.permanent=map.getZoom()>=16;if(t.options.permanent)l.openTooltip();else l.closeTooltip()}});
}
map.on('moveend',area);
map.attributionControl.addAttribution('<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>');
el('loadRoads').onclick=async()=>{
 if(moving||full())return;
 if(map.getZoom()<14){say('roadInfo','Zoom in on the site first.');return}
 const c=map.getCenter();el('loadRoads').disabled=true;roads.clearLayers();zone=null;
 say('roadInfo','Looking up the area…');
 try{
 const res=await fetch('/roads?lat='+c.lat.toFixed(3)+'&lon='+c.lng.toFixed(3),{signal:AbortSignal.timeout(18000)});
 const d=await res.json();if(!res.ok)throw Error();
 const [s,w,n,e]=d.box;zone=L.latLngBounds([s,w],[n,e]);
 for(const item of d.elements){
 const t=item.tags||{},a=classify(t);if(!a.text)continue;
 const color=a.red?'#d82137':'#f38a06';
 let layer;
 if(item.geometry?.length>1)layer=L.polyline(item.geometry.map(p=>[p.lat,p.lon]),{color,weight:6,opacity:.88}).addTo(roads);
 else if(Number.isFinite(item.lat))layer=L.circleMarker([item.lat,item.lon],{color,radius:6}).addTo(roads);
 if(layer)badge(layer,(t.name?t.name+' · ':'')+a.text,a.red);
 }
 zone.status=d.partial?'Partial results':roads.getLayers().length+' mapped features nearby';
 routeLine?.bringToFront();area();
 }catch{roads.clearLayers();zone=null;area();say('roadInfo','Data unavailable. Check signs. No clearance inferred.')}
 finally{el('loadRoads').disabled=false}
};
function showSigns(){
 notes.clearLayers();
 for(const sign of localSigns){
 const dot=L.circleMarker(sign.p,{radius:7,fillOpacity:1,color:sign.red?'#dd243b':'#f38a06'}).addTo(notes);
 badge(dot,'My note · '+sign.text,sign.red);
 }
}
el('addSign').onclick=()=>{if(moving||full())return;picking=false;adding=true;say('driveBanner','Tap sign location · parked only');el('driveBanner').scrollIntoView()};
map.on('click',e=>{
 if(!adding||moving||full())return;
 adding=false;const text=val('signType');if(!confirm('Save local note here? '+text))return;
 localSigns.push({text,p:[e.latlng.lat,e.latlng.lng],red:text==='7.5 t limit'});
 try{localStorage.setItem('hm6-signs',JSON.stringify(localSigns))}catch{say('roadInfo','Session only')}
 showSigns();configure();
});
el('undoSign').onclick=()=>{if(!moving&&!full()&&localSigns.length&&confirm('Remove your last sign note?')){localSigns.pop();showSigns();try{localStorage.setItem('hm6-signs',JSON.stringify(localSigns))}catch{}}};
showSigns();area();

el('replay').onclick=()=>{
 if(!active||moving||full())return;
 document.body.classList.add('full');map.invalidateSize();requestAnimationFrame(()=>map.invalidateSize({pan:false}));
 say('progress','SIMULATION · PARKED REPLAY · UP TO 8×');
 speak('Parked replay. Simulated positions.');
 sim=0;const length=offsets.at(-1);
 replay=setInterval(()=>{
 if(moving||document.hidden){stop();return}
 let j=1;while(j<offsets.length-1&&offsets[j]<sim)j++;
 const frac=(sim-offsets[j-1])/(offsets[j]-offsets[j-1]||1);
 const p=routePoints[j-1].map((x,k)=>x+(routePoints[j][k]-x)*frac);
 const angle=Math.atan2((routePoints[j][1]-routePoints[j-1][1])*Math.cos(rad(p[0])),routePoints[j][0]-routePoints[j-1][0])*180/Math.PI;
 const previous=gps;gps=p;updateMarker(angle);map.setView(p,17,{animate:false});guide();gps=previous;
 if(!active||sim>=length){clearInterval(replay);say('trip','Replay complete · end test to return');return}
 sim=Math.min(length,sim+Math.min(40,length/Math.max(1,summary.travelTimeInSeconds)*2));
 },250);
};
</script>
</body>
</html>`;
// End HaulM8 V6.2
