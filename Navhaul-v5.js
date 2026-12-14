
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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
      return new Response("Navhaul private access", {
        status: 401,
        headers: {
          "WWW-Authenticate": 'Basic realm="Navhaul", charset="UTF-8"',
          "Cache-Control": "no-store"
        }
      });

    if (request.method !== "GET")
      return json({ error: "Method not allowed" }, 405);

    if (url.pathname === "/")
      return new Response(HTML, {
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
      const response = await fetch(api);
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

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Navhaul V5</title>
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
<h1>🚛 NAVHAUL</h1>
<small>Intelligence in Motion · V5 Experimental</small>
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
<label>Gross weight (kg)
<input id="vehicleWeight" type="number" min="0" placeholder="44000">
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

<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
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

function saveProfile(){
 for(const id of fields)
  localStorage.setItem("navhaul_"+id,el(id).value);
 setStatus("Truck profile saved");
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

async function locate(q){
 if(!q.trim()) throw Error("Enter an address or postcode");
 const d=await get("/search?q="+encodeURIComponent(q));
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

 calculating=true;
 el("plan").disabled=true;

 try{
  const params=vehicleParams();
  const a=reroute?gps:
   (el("start").value==="Current GPS location" && gps?
    gps:await locate(el("start").value));

  const b=reroute?destination:await locate(el("dest").value);

  destination=b;
  params.set("a",a.join(","));
  params.set("b",b.join(","));

  setStatus("Calculating TomTom HGV route...");

  const data=await get("/route?"+params.toString());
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

  saveProfile();

 }catch(e){
  setStatus(e.message);
  if(reroute){
   el("next").textContent="Rerouting failed — road ahead unverified";
   speak("Unable to verify new route.");
  }
 }finally{
  calculating=false;
  if(!moving) el("plan").disabled=false;
 }
}

function stopNavigation(){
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
