<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HaulM8 V6 • Install</title><style>body{max-width:470px;margin:7vh auto;padding:20px;color:#f6fafc;background:#0a1726;font:17px/1.5 system-ui}strong,small{color:#6de8be}small{letter-spacing:2px}a,button{display:block;box-sizing:border-box;width:100%;font:700 17px system-ui;color:#061e25;text-align:center;background:#6de8be;border:0;border-radius:13px;padding:16px;text-decoration:none;margin:12px 0}a{background:#d0e7ff}textarea{width:100%;font-size:16px;height:100px}p{color:#bdd1df}h1{line-height:1.1}#note{color:#6de8be}</style><small>HAULM8 &nbsp; / &nbsp; V6 PRIVATE TEST</small><h1>One file to update</h1><p>Open this file in Chrome. Copy the code, then open the existing GitHub editor.</p><button onclick="copyAll()">1 · Copy all V6 code</button><div role="status" id="note"></div><a href="https://github.com/HaulMateUK/HaulMate-/edit/V5-navigation/Navhaul-v5.js" target="_blank" rel="noopener">2 · Edit on GitHub</a><p>In the code area, select all the old text and paste once. Keep <strong>Navhaul-v5.js</strong> on <strong>V5-navigation</strong>. Choose <strong>Commit changes</strong> directly to that branch and confirm.</p><p>After deployment, look for HAULM8 V6. If V5 still appears, check the deployment before editing again.</p><a href="https://haulmaterouting.leemortimer89.workers.dev/" target="_blank" rel="noopener">3 · Open HaulM8</a><details id="more"><summary>Manual copy if needed</summary><textarea id="src" readonly spellcheck="false">export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const json = (data, status = 200) =&gt;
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
      if(words.length&gt;150 || !/^[\p{L}\p{M}-]+(?:\.[\p{L}\p{M}-]+){2}$/u.test(words))return json({error:"Check the three words"},400);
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
      if (!q || q.length &gt; 200)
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

      const valid = s =&gt; {
        if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(s))
          return false;
        const [lat, lon] = s.split(",").map(Number);
        return Math.abs(lat) &lt;= 90 &amp;&amp; Math.abs(lon) &lt;= 180;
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
        if(!Number.isInteger(mph)||mph&lt;50||mph&gt;56)return json({error:"Check limiter"},400);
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
        if (!Number.isFinite(n) || n &lt;= 0 || n &gt; max)
          return json({ error: "Check " + name }, 400);
        if(name==="vehicleWeight" &amp;&amp; (n&lt;1000 || !Number.isInteger(n))) return json({error:"Use whole kilograms, e.g. 44000 for 44 tonnes"},400);
        if(name==="vehicleNumberOfAxles" &amp;&amp; !Number.isInteger(n)) return json({error:"Use whole axles"},400);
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
      if([400,403].includes(response.status)&amp;&amp;api.searchParams.has("sectionType")){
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

const V5 = `&lt;!DOCTYPE html&gt;
&lt;html lang="en"&gt;
&lt;head&gt;
&lt;meta charset="UTF-8"&gt;
&lt;meta name="viewport" content="width=device-width,initial-scale=1"&gt;
&lt;title&gt;HaulM8 V5.1&lt;/title&gt;
&lt;link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"&gt;
&lt;style&gt;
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
&lt;/style&gt;
&lt;/head&gt;
&lt;body&gt;
&lt;header&gt;
&lt;h1&gt;🚛 HAULM8&lt;/h1&gt;
&lt;small&gt;Intelligence in Motion · V5.1 Experimental&lt;/small&gt;
&lt;/header&gt;

&lt;div id="driveBanner"&gt;PARKED SETUP ONLY · GPS NOT STARTED&lt;/div&gt;
&lt;div id="map"&gt;&lt;/div&gt;

&lt;div class="panel"&gt;
&lt;div class="card"&gt;
&lt;h3&gt;Navigation&lt;/h3&gt;
&lt;p class="warning"&gt;
EXPERIMENTAL SOFTWARE. Not verified for road navigation.
Use approved HGV navigation and road signs.
Set up while parked. Do not touch the phone while driving.
&lt;/p&gt;
&lt;button id="gps"&gt;📍 Start GPS tracking&lt;/button&gt;
&lt;button id="follow"&gt;🎯 Follow my wagon: ON&lt;/button&gt;
&lt;label&gt;Starting location&lt;/label&gt;
&lt;input id="start" placeholder="Postcode or address"&gt;
&lt;label&gt;Destination&lt;/label&gt;
&lt;input id="dest" placeholder="Postcode or address"&gt;
&lt;button id="plan"&gt;Calculate HGV route&lt;/button&gt;
&lt;div id="status" role="status"&gt;Ready to plan&lt;/div&gt;
&lt;p id="next"&gt;No route active&lt;/p&gt;
&lt;button id="voice"&gt;🔊 Voice directions: ON&lt;/button&gt;
&lt;button id="stop"&gt;Stop navigation&lt;/button&gt;
&lt;/div&gt;

&lt;div class="card"&gt;
&lt;h3&gt;🚛 My Truck&lt;/h3&gt;
&lt;label&gt;Manufacturer&lt;/label&gt;
&lt;select id="make"&gt;
&lt;option&gt;Scania&lt;/option&gt;
&lt;option&gt;Volvo&lt;/option&gt;
&lt;option&gt;DAF&lt;/option&gt;
&lt;option&gt;Iveco&lt;/option&gt;
&lt;option&gt;Mercedes-Benz&lt;/option&gt;
&lt;option&gt;MAN&lt;/option&gt;
&lt;option&gt;Other&lt;/option&gt;
&lt;/select&gt;

&lt;label&gt;Truck colour&lt;/label&gt;
&lt;select id="colour"&gt;
&lt;option value="#2463eb"&gt;Blue&lt;/option&gt;
&lt;option value="#ffffff"&gt;White&lt;/option&gt;
&lt;option value="#ed3434"&gt;Red&lt;/option&gt;
&lt;option value="#111111"&gt;Black&lt;/option&gt;
&lt;option value="#f2cf31"&gt;Yellow&lt;/option&gt;
&lt;option value="#29a55a"&gt;Green&lt;/option&gt;
&lt;option value="#aaaaaa"&gt;Silver&lt;/option&gt;
&lt;option value="#ef8a25"&gt;Orange&lt;/option&gt;
&lt;/select&gt;

&lt;label&gt;Maximum cruising speed&lt;/label&gt;
&lt;select id="limiter"&gt;
&lt;option value="50"&gt;50 mph&lt;/option&gt;
&lt;option value="51"&gt;51 mph&lt;/option&gt;
&lt;option value="52"&gt;52 mph&lt;/option&gt;
&lt;option value="53"&gt;53 mph&lt;/option&gt;
&lt;option value="54"&gt;54 mph&lt;/option&gt;
&lt;option value="55"&gt;55 mph&lt;/option&gt;
&lt;option value="56"&gt;56 mph&lt;/option&gt;
&lt;/select&gt;

&lt;div class="grid"&gt;
&lt;label&gt;Height (m)
&lt;input id="vehicleHeight" type="number" step="0.01" min="0" placeholder="4.5"&gt;
&lt;/label&gt;
&lt;label&gt;Width (m)
&lt;input id="vehicleWidth" type="number" step="0.01" min="0" placeholder="2.55"&gt;
&lt;/label&gt;
&lt;label&gt;Length (m)
&lt;input id="vehicleLength" type="number" step="0.1" min="0" placeholder="16.5"&gt;
&lt;/label&gt;
&lt;label&gt;Gross weight (kg) · 44 t = 44,000 kg
&lt;input id="vehicleWeight" type="number" min="1000" placeholder="44000"&gt;
&lt;/label&gt;
&lt;label&gt;Axles
&lt;input id="vehicleNumberOfAxles" type="number" min="1" placeholder="6"&gt;
&lt;/label&gt;
&lt;/div&gt;
&lt;p&gt;&lt;small&gt;Enter actual vehicle and trailer dimensions. Do not rely on defaults.&lt;/small&gt;&lt;/p&gt;
&lt;button id="save"&gt;Save truck profile&lt;/button&gt;
&lt;/div&gt;

&lt;div class="card"&gt;
&lt;h3&gt;Specialist Loads&lt;/h3&gt;
&lt;div class="row"&gt;
&lt;input id="abnormal" type="checkbox"&gt;
&lt;label for="abnormal"&gt;Abnormal load&lt;/label&gt;
&lt;/div&gt;
&lt;div class="row"&gt;
&lt;input id="adr" type="checkbox"&gt;
&lt;label for="adr"&gt;ADR / Dangerous goods&lt;/label&gt;
&lt;/div&gt;

&lt;div id="specialFields" class="hidden"&gt;
&lt;label&gt;UN number (if applicable)&lt;/label&gt;
&lt;input id="un" placeholder="e.g. UN 1203"&gt;
&lt;label&gt;ADR class&lt;/label&gt;
&lt;select id="adrClass"&gt;
&lt;option value=""&gt;Select class&lt;/option&gt;
&lt;option&gt;1 Explosives&lt;/option&gt;
&lt;option&gt;2 Gases&lt;/option&gt;
&lt;option&gt;3 Flammable liquids&lt;/option&gt;
&lt;option&gt;4 Flammable solids&lt;/option&gt;
&lt;option&gt;5 Oxidising substances&lt;/option&gt;
&lt;option&gt;6 Toxic or infectious substances&lt;/option&gt;
&lt;option&gt;7 Radioactive material&lt;/option&gt;
&lt;option&gt;8 Corrosives&lt;/option&gt;
&lt;option&gt;9 Miscellaneous&lt;/option&gt;
&lt;/select&gt;
&lt;label&gt;Tunnel restriction code&lt;/label&gt;
&lt;input id="tunnel" placeholder="From transport documentation"&gt;
&lt;label&gt;Net explosive mass (kg), if applicable&lt;/label&gt;
&lt;input id="nem" type="number" min="0" step="0.01"&gt;
&lt;p class="warning"&gt;
Specialist routing is NOT implemented.
ADR tunnel restrictions, abnormal-load notifications,
escorts and authorised routes require separate verification.
&lt;/p&gt;
&lt;/div&gt;
&lt;/div&gt;

&lt;div class="card"&gt;
&lt;h3&gt;Safety &amp; Status&lt;/h3&gt;
&lt;p id="gpsStatus"&gt;GPS inactive&lt;/p&gt;
&lt;p id="routeStatus"&gt;No active route&lt;/p&gt;
&lt;p class="warning"&gt;
GPS tracking and movement detection may be inaccurate.
Browser tracking may stop when the phone locks or another app opens.
Off-route detection is not a verified bridge or hazard warning system.
&lt;/p&gt;
&lt;/div&gt;
&lt;/div&gt;

&lt;script integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="anonymous" src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"&gt;&lt;/script&gt;
&lt;script&gt;
const el = id =&gt; document.getElementById(id);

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
 const svg = '&lt;svg xmlns="http://www.w3.org/2000/svg" width="58" height="74" viewBox="0 0 58 74"&gt;' +
 '&lt;path d="M29 2 L46 24 L12 24 Z" fill="#ffffff" stroke="#142337" stroke-width="2"/&gt;' +
 '&lt;rect x="10" y="24" width="38" height="43" rx="8" fill="'+colour+'" stroke="#142337" stroke-width="3"/&gt;' +
 '&lt;rect x="15" y="29" width="28" height="13" rx="3" fill="#9bd7ef"/&gt;' +
 '&lt;rect x="14" y="47" width="30" height="12" rx="2" fill="#263746"/&gt;' +
 '&lt;circle cx="15" cy="64" r="3" fill="#222"/&gt;' +
 '&lt;circle cx="43" cy="64" r="3" fill="#222"/&gt;' +
 '&lt;text x="29" y="56" text-anchor="middle" font-size="7" font-weight="bold" fill="white"&gt;'+
 make.replace(/[^A-Za-z]/g,"").slice(0,7)+'&lt;/text&gt;&lt;/svg&gt;';
 return svg;
}

function truckIcon(heading=0){
 return L.divIcon({
  className:"truckIcon",
  html:'&lt;div style="transform:rotate('+heading+'deg);width:58px;height:74px"&gt;'+truckHtml()+'&lt;/div&gt;',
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
 for(let i=0;i&lt;routePoints.length;i++){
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
 if(speed !== null &amp;&amp; Number.isFinite(speed)){
  if(speed&gt;2.5) lockControls(true);
  else if(speed&lt;0.8) lockControls(false);
 }

 let heading=coords.heading;
 if((heading===null || !Number.isFinite(heading)) &amp;&amp; previous &amp;&amp;
 distance(previous,gps)&gt;8){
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

 if(deviation&gt;threshold &amp;&amp; now-lastReroute&gt;30000 &amp;&amp; !calculating){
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

 for(let i=0;i&lt;instructions.length;i++){
  const ins=instructions[i];
  const d=distance(gps,[ins.point.latitude,ins.point.longitude]);
  if(d&lt;nearestDistance){
   nearestDistance=d;
   nearest=i;
  }
 }

 if(nearest&lt;0) return;

 const ins=instructions[nearest];
 el("next").textContent=ins.message;

 if(nearest!==lastInstruction &amp;&amp; nearestDistance&lt;350){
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
  err=&gt;{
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
  if(!Number.isFinite(n)||n&lt;=0)
   throw Error("Enter all actual truck dimensions");
  if(id==="vehicleWeight" &amp;&amp; (n&lt;1000 || !Number.isInteger(n))) throw Error("Enter whole kilograms. 44 tonnes = 44000 kg.");
  if(id==="vehicleNumberOfAxles" &amp;&amp; !Number.isInteger(n)) throw Error("Enter whole axles");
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

 if(reroute &amp;&amp; (!gps || !destination)) return;

 const previousDestination=destination;
 stopNavigation();
 const token=++generation;
 calculating=true;
 setStatus("Checking truck and locations…");
 el("plan").disabled=true;

 try{
  const params=vehicleParams();
  if(!reroute &amp;&amp; el("start").value==="Current GPS location" &amp;&amp; (!gps || Date.now()-lastPositionTime&gt;20000)) throw Error("Wait for a current GPS fix");
  const a=reroute?gps:
   (el("start").value==="Current GPS location" &amp;&amp; gps?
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

  const points=route.legs.flatMap(leg=&gt;
   leg.points.map(p=&gt;[p.latitude,p.longitude])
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

el("gps").onclick=()=&gt;{
 if(calculating)stopNavigation();
 startGPS();
 el("start").value="Current GPS location";
};

el("plan").onclick=()=&gt;calculate(false);
el("save").onclick=saveProfile;
el("stop").onclick=stopNavigation;

el("follow").onclick=()=&gt;{
 follow=!follow;
 el("follow").textContent=
  "🎯 Follow my wagon: "+(follow?"ON":"OFF");
 if(follow &amp;&amp; gps) map.setView(gps,15);
};

el("voice").onclick=()=&gt;{
 voice=!voice;
 if(!voice &amp;&amp; "speechSynthesis" in window)
  speechSynthesis.cancel();
 el("voice").textContent=
  "🔊 Voice directions: "+(voice?"ON":"OFF");
};

el("make").onchange=()=&gt;{saveProfile();};
el("colour").onchange=()=&gt;{saveProfile();};

for(const id of [...fields,"start","dest","adr","abnormal"]){
 el(id).addEventListener("input",()=&gt;{if(active||calculating)stopNavigation()});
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

document.addEventListener("visibilitychange",()=&gt;{
 if(document.hidden &amp;&amp; active)
  el("gpsStatus").textContent=
   "Background GPS operation is not guaranteed.";
});

setInterval(()=&gt;{
 if(gpsWatch!==null &amp;&amp; Date.now()-lastPositionTime&gt;20000){
  el("gpsStatus").textContent=
   "GPS position stale — navigation unverified";
 }
},5000);

&lt;/script&gt;
&lt;/body&gt;
&lt;/html&gt;`;
const HTML = `&lt;!DOCTYPE html&gt;
&lt;html lang="en"&gt;
&lt;head&gt;
&lt;meta charset="UTF-8"&gt;
&lt;meta name="viewport" content="width=device-width,initial-scale=1"&gt;
&lt;title&gt;HaulM8 V6&lt;/title&gt;
&lt;link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"&gt;
&lt;style&gt;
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
.leaflet-tooltip.limit,.leaflet-tooltip.caution{font:700 11px system-ui;max-width:160px;white-space:normal;border:2px solid white;border-radius:7px;background:#b31527;color:white}.leaflet-tooltip.caution{background:#ffbd43;color:#291701}summary{font-weight:700;cursor:pointer}#areaLabel{font-size:11px;color:#ffcd78}&lt;/style&gt;
&lt;/head&gt;
&lt;body&gt;
&lt;header&gt;&lt;strong&gt;&lt;i&gt;➤&lt;/i&gt; HAULM8&lt;/strong&gt;&lt;small&gt;V6 &amp;nbsp; / &amp;nbsp; PRIVATE TEST&lt;/small&gt;&lt;/header&gt;
&lt;div id="driveBanner"&gt;PARKED SETUP ONLY · GPS NOT STARTED&lt;/div&gt;
&lt;div id="hud"&gt;&lt;small id="progress"&gt;EXPERIMENTAL · USE APPROVED HGV NAV&lt;/small&gt;&lt;div id="turn"&gt;&lt;/div&gt;&lt;div id="lanes"&gt;&lt;/div&gt;&lt;div id="trip"&gt;&lt;/div&gt;&lt;div id="areaLabel"&gt;&lt;/div&gt;&lt;/div&gt;
&lt;div id="map"&gt;&lt;/div&gt;

&lt;button id="exit"&gt;End test&lt;/button&gt;&lt;div class="panel"&gt;&lt;details class="card"&gt;&lt;summary&gt;Side roads &amp;amp; signs&lt;/summary&gt;
&lt;p&gt;Red for mapped prohibitions or limits. Amber for conditions or warnings. This layer does not change routing. Zoom to street level for labels.&lt;/p&gt;
&lt;p id="roadInfo"&gt;&lt;/p&gt;
&lt;button id="loadRoads"&gt;Check this map area&lt;/button&gt;
&lt;small&gt;Requests a small area around the map centre from OpenStreetMap via Overpass. One area at a time. No live bridge alerts.&lt;/small&gt;
&lt;label&gt;Save a sign on this phone&lt;select id="signType"&gt;&lt;option&gt;7.5 t limit&lt;/option&gt;&lt;option&gt;7.5 t except for access&lt;/option&gt;&lt;option&gt;Unsuitable for HGV&lt;/option&gt;&lt;option&gt;Do not follow sat nav&lt;/option&gt;&lt;/select&gt;&lt;/label&gt;
&lt;button id="addSign"&gt;Mark a sign on the map&lt;/button&gt;&lt;button id="undoSign"&gt;Undo last note&lt;/button&gt;&lt;/details&gt;

&lt;div class="card"&gt;
&lt;h3&gt;Plan your run&lt;/h3&gt;&lt;div class="warning"&gt;Experimental. Set up while parked. Check truck dimensions, signs, bridge clearances and access independently. No verified bridge alerts.&lt;/div&gt;
&lt;button id="gps"&gt;📍 Start GPS tracking&lt;/button&gt;
&lt;button id="follow"&gt;🎯 Follow my wagon: ON&lt;/button&gt;
&lt;label&gt;Starting location&lt;/label&gt;
&lt;input id="start" placeholder="Postcode or address"&gt;
&lt;label for="dest"&gt;Delivery gate or destination&lt;/label&gt;
&lt;input id="dest" autocomplete="off" placeholder="///words, postcode or lat, lon"&gt;
&lt;div class="grid"&gt;&lt;button id="pin"&gt;Check pin&lt;/button&gt;&lt;button id="pick"&gt;Pick on map&lt;/button&gt;&lt;/div&gt;
&lt;div id="gateInfo"&gt;Check the HGV entrance with the site. A pin alone cannot confirm access.&lt;/div&gt;
&lt;button id="plan"&gt;Calculate HGV route&lt;/button&gt;
&lt;div id="status" role="status"&gt;Ready to plan&lt;/div&gt;
&lt;p id="next"&gt;No route active&lt;/p&gt;
&lt;button id="replay" disabled&gt;Replay route while parked&lt;/button&gt;&lt;button id="drive" disabled&gt;Full-screen test · GPS required&lt;/button&gt;&lt;button id="voice"&gt;🔊 Voice directions: ON&lt;/button&gt;
&lt;button id="stop"&gt;Stop &amp;amp; clear route&lt;/button&gt;
&lt;/div&gt;

&lt;div class="card"&gt;
&lt;h3&gt;🚛 My Truck&lt;/h3&gt;
&lt;label&gt;Manufacturer&lt;/label&gt;
&lt;select id="make"&gt;
&lt;option&gt;Scania&lt;/option&gt;
&lt;option&gt;Volvo&lt;/option&gt;
&lt;option&gt;DAF&lt;/option&gt;
&lt;option&gt;Iveco&lt;/option&gt;
&lt;option&gt;Mercedes-Benz&lt;/option&gt;
&lt;option&gt;MAN&lt;/option&gt;
&lt;option&gt;Other&lt;/option&gt;
&lt;/select&gt;

&lt;label&gt;Truck colour&lt;/label&gt;
&lt;select id="colour"&gt;
&lt;option value="#2463eb"&gt;Blue&lt;/option&gt;
&lt;option value="#ffffff"&gt;White&lt;/option&gt;
&lt;option value="#ed3434"&gt;Red&lt;/option&gt;
&lt;option value="#111111"&gt;Black&lt;/option&gt;
&lt;option value="#f2cf31"&gt;Yellow&lt;/option&gt;
&lt;option value="#29a55a"&gt;Green&lt;/option&gt;
&lt;option value="#aaaaaa"&gt;Silver&lt;/option&gt;
&lt;option value="#ef8a25"&gt;Orange&lt;/option&gt;
&lt;/select&gt;

&lt;label&gt;Maximum cruising speed&lt;/label&gt;
&lt;select id="limiter"&gt;
&lt;option value="50"&gt;50 mph&lt;/option&gt;
&lt;option value="51"&gt;51 mph&lt;/option&gt;
&lt;option value="52"&gt;52 mph&lt;/option&gt;
&lt;option value="53"&gt;53 mph&lt;/option&gt;
&lt;option value="54"&gt;54 mph&lt;/option&gt;
&lt;option value="55"&gt;55 mph&lt;/option&gt;
&lt;option value="56"&gt;56 mph&lt;/option&gt;
&lt;/select&gt;

&lt;div class="grid"&gt;
&lt;label&gt;Height unit&lt;select id="units"&gt;&lt;option value="m"&gt;Metres&lt;/option&gt;&lt;option value="ft"&gt;Feet &amp;amp; inches&lt;/option&gt;&lt;/select&gt;&lt;/label&gt;
&lt;div id="imperial" hidden&gt;&lt;label&gt;Feet&lt;input type="number" id="feet"&gt;&lt;/label&gt;&lt;label&gt;Inches&lt;input type="number" step="0.1" id="inches"&gt;&lt;/label&gt;&lt;/div&gt;
&lt;label id="metric"&gt;Height (m)
&lt;input id="vehicleHeight" type="number" step="0.01" min="0" placeholder="4.5"&gt;
&lt;/label&gt;
&lt;label&gt;Width (m)
&lt;input id="vehicleWidth" type="number" step="0.01" min="0" placeholder="2.55"&gt;
&lt;/label&gt;
&lt;label&gt;Length (m)
&lt;input id="vehicleLength" type="number" step="0.1" min="0" placeholder="16.5"&gt;
&lt;/label&gt;
&lt;label&gt;Gross weight (tonnes)
&lt;input id="vehicleWeight" type="number" min="1" step=".001" placeholder="44"&gt;
&lt;/label&gt;
&lt;label&gt;Axles
&lt;input id="vehicleNumberOfAxles" type="number" min="1" placeholder="6"&gt;
&lt;/label&gt;
&lt;/div&gt;
&lt;p&gt;&lt;small&gt;Enter actual vehicle and trailer dimensions. Do not rely on defaults.&lt;/small&gt;&lt;/p&gt;
&lt;div id="conversion"&gt;&lt;/div&gt;&lt;button id="save"&gt;Save truck profile&lt;/button&gt;
&lt;/div&gt;

&lt;div class="card"&gt;
&lt;h3&gt;Specialist Loads&lt;/h3&gt;
&lt;div class="row"&gt;
&lt;input id="abnormal" type="checkbox"&gt;
&lt;label for="abnormal"&gt;Abnormal load&lt;/label&gt;
&lt;/div&gt;
&lt;div class="row"&gt;
&lt;input id="adr" type="checkbox"&gt;
&lt;label for="adr"&gt;ADR / Dangerous goods&lt;/label&gt;
&lt;/div&gt;

&lt;div id="specialFields" class="hidden"&gt;
&lt;label&gt;UN number (if applicable)&lt;/label&gt;
&lt;input id="un" placeholder="e.g. UN 1203"&gt;
&lt;label&gt;ADR class&lt;/label&gt;
&lt;select id="adrClass"&gt;
&lt;option value=""&gt;Select class&lt;/option&gt;
&lt;option&gt;1 Explosives&lt;/option&gt;
&lt;option&gt;2 Gases&lt;/option&gt;
&lt;option&gt;3 Flammable liquids&lt;/option&gt;
&lt;option&gt;4 Flammable solids&lt;/option&gt;
&lt;option&gt;5 Oxidising substances&lt;/option&gt;
&lt;option&gt;6 Toxic or infectious substances&lt;/option&gt;
&lt;option&gt;7 Radioactive material&lt;/option&gt;
&lt;option&gt;8 Corrosives&lt;/option&gt;
&lt;option&gt;9 Miscellaneous&lt;/option&gt;
&lt;/select&gt;
&lt;label&gt;Tunnel restriction code&lt;/label&gt;
&lt;input id="tunnel" placeholder="From transport documentation"&gt;
&lt;label&gt;Net explosive mass (kg), if applicable&lt;/label&gt;
&lt;input id="nem" type="number" min="0" step="0.01"&gt;
&lt;p class="warning"&gt;
Specialist routing is NOT implemented.
ADR tunnel restrictions, abnormal-load notifications,
escorts and authorised routes require separate verification.
&lt;/p&gt;
&lt;/div&gt;
&lt;/div&gt;

&lt;div class="card"&gt;
&lt;h3&gt;Safety &amp; Status&lt;/h3&gt;
&lt;p id="gpsStatus"&gt;GPS inactive&lt;/p&gt;
&lt;p id="routeStatus"&gt;No active route&lt;/p&gt;
&lt;p class="warning"&gt;
GPS tracking and movement detection may be inaccurate.
Browser tracking may stop when the phone locks or another app opens.
Off-route detection is not a verified bridge or hazard warning system.
&lt;/p&gt;
&lt;/div&gt;
&lt;/div&gt;

&lt;script integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="anonymous" src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"&gt;&lt;/script&gt;
&lt;script&gt;
const el = id =&gt; document.getElementById(id);

if(!window.L){document.getElementById('status').textContent='Map library unavailable. Check your connection and reload.';document.querySelectorAll('button').forEach(b=&gt;b.disabled=true)}
const map = L.map("map").setView([54.5,-2],6);

L.tileLayer("/tiles/{z}/{x}/{y}.png",{
 attribution:"© TomTom",
 maxZoom:19
}).addTo(map).on("tileerror",()=&gt;{say("progress","Map unavailable · use approved navigation");say("status","Map tiles unavailable · check connection")});

let gps=null,gpsWatch=null,marker=null,routeLine=null,routePoints=[],instructions=[],destination=null,active=false,follow=true,voice=true,moving=false,calculating=false,lastReroute=0,lastPositionTime=0,generation=0;
let gate=null,end=null,picking=false,confirmed='',offsets=[],sections=[],summary,misses=0,progress=0,lastCue='',good=false,watching=false;
const fields=['make','colour','limiter','units','feet','inches','vehicleHeight','vehicleWidth','vehicleLength','tonnes','vehicleNumberOfAxles'];
const input=id=&gt;el(id==='tonnes'?'vehicleWeight':id);
for(const k of fields){
 try{const value=localStorage.getItem('navhaul_'+k);if(value!==null)input(k).value=value}catch{}
}
function saveProfile(report=true){
 try{for(const k of fields)localStorage.setItem('navhaul_'+k,input(k).value);
 if(report)setStatus('Truck saved on this device');}catch{setStatus('Storage disabled. Re-enter truck before each run.')}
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
 const svg = '&lt;svg xmlns="http://www.w3.org/2000/svg" width="58" height="74" viewBox="0 0 58 74"&gt;' +
 '&lt;path d="M29 2 L46 24 L12 24 Z" fill="#ffffff" stroke="#142337" stroke-width="2"/&gt;' +
 '&lt;rect x="10" y="24" width="38" height="43" rx="8" fill="'+colour+'" stroke="#142337" stroke-width="3"/&gt;' +
 '&lt;rect x="15" y="29" width="28" height="13" rx="3" fill="#9bd7ef"/&gt;' +
 '&lt;rect x="14" y="47" width="30" height="12" rx="2" fill="#263746"/&gt;' +
 '&lt;circle cx="15" cy="64" r="3" fill="#222"/&gt;' +
 '&lt;circle cx="43" cy="64" r="3" fill="#222"/&gt;' +
 '&lt;text x="29" y="56" text-anchor="middle" font-size="7" font-weight="bold" fill="white"&gt;'+
 make.replace(/[^A-Za-z]/g,"").slice(0,7)+'&lt;/text&gt;&lt;/svg&gt;';
 return svg;
}

function truckIcon(heading=0){
 return L.divIcon({
  className:"truckIcon",
  html:'&lt;div style="transform:rotate('+heading+'deg);width:58px;height:74px"&gt;'+truckHtml()+'&lt;/div&gt;',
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

const say=(id,t)=&gt;el(id).textContent=t, val=id=&gt;el(id).value.trim();
const full=()=&gt;document.body.classList.contains('full');
let lock,ctrl,blocked=false;
function message(s){say('next',s);say('turn',s);say('lanes','')}
function silence(){window.speechSynthesis?.cancel()}
function fresh(){return good &amp;&amp; Date.now()-lastPositionTime&lt;15000 &amp;&amp; !document.hidden}
function configure(){
 for(const id of [...fields,'start','dest','adr','abnormal','pin','pick','gps','save','follow','voice'])input(id).disabled=moving||calculating;
 el('plan').disabled=moving||calculating;
 el('replay').disabled=moving||!active||calculating;el('drive').disabled=moving||!active||calculating||!fresh();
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
 lock?.release().catch(()=&gt;{});moving=false;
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
 const p=q.split(',').map(Number);if(p[0]&lt;49||p[0]&gt;61.5||p[1]&lt;-9||p[1]&gt;2.5)throw Error('Check UK latitude, longitude');return [p,'Coordinate pin'];
 }
 const w=q.replace(/^https?:\\/\\/(www\\.)?what3words\\.com\\//i,'').replace(/^\\/+/,'').split(/[?#]/)[0];
 if(q.startsWith('/')||q.includes('what3words.com')||(!q.includes(' ')&amp;&amp;w.split('.').length===3)){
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
 map.setView(p,18,{animate:false});el('map').scrollIntoView();say('gateInfo',label+' · '+p.map(n=&gt;n.toFixed(6)).join(', ')+' · Check the goods entrance.');
 setStatus('Review the green pin before planning.');
}
el('pin').onclick=async()=&gt;{
 reset();const token=generation;ctrl=new AbortController();setStatus('Finding pin…');
 try{const [p,label]=await locate(val('dest'),token);if(token===generation&amp;&amp;!moving)showPin(p,label)}
 catch(e){if(token===generation)setStatus(e.message)}
};
el('pick').onclick=()=&gt;{reset();picking=true;el('map').scrollIntoView();say('driveBanner','Tap the goods entrance on the map');setStatus('Zoom in and tap the entrance')};
map.on('click',e=&gt;{if(!picking||moving||full())return;const p=[e.latlng.lat,e.latlng.lng];el('dest').value=p.map(n=&gt;n.toFixed(6)).join(', ');showPin(p,'Map pin')});
function dims(){
 if(el('abnormal').checked||el('adr').checked)throw Error('Specialist loads unsupported');
 let h=+val('vehicleHeight');
 if(val('units')==='ft'){
 const f=+val('feet'),i=+val('inches');
 if(!Number.isInteger(f)||f&lt;1||!val('inches')||i&lt;0||i&gt;=12)throw Error('Check feet and inches (0–11.99)');
 h=(12*f+i)*.0254;
 }
 const up=x=&gt;Math.ceil(x*100-1e-8)/100;
 const a={vehicleHeight:up(h),vehicleWidth:up(+val('vehicleWidth')),vehicleLength:up(+val('vehicleLength')),vehicleWeight:Math.ceil(+val('vehicleWeight')*1000-1e-8),vehicleNumberOfAxles:+val('vehicleNumberOfAxles'),mph:+val('limiter')};
 if(!(a.vehicleWeight&gt;=1000&amp;&amp;a.vehicleWeight&lt;=100000))throw Error('Use tonnes, e.g. 44 for 44,000 kg');
 if(!(h&gt;0&amp;&amp;h&lt;=6&amp;&amp;a.vehicleWidth&gt;0&amp;&amp;a.vehicleWidth&lt;=5&amp;&amp;a.vehicleLength&gt;0&amp;&amp;a.vehicleLength&lt;=40&amp;&amp;Number.isInteger(a.vehicleNumberOfAxles)&amp;&amp;a.vehicleNumberOfAxles&gt;=2&amp;&amp;a.vehicleNumberOfAxles&lt;=20))throw Error('Check height, width, length and axles under My Truck');
 return a;
}
function preview(){
 const ft=val('units')==='ft';el('imperial').hidden=!ft;el('metric').hidden=ft;
 el('specialFields').classList.toggle('hidden',!el('adr').checked&amp;&amp;!el('abnormal').checked);
 try{const a=dims();say('conversion','Routing height '+a.vehicleHeight.toFixed(2)+' m · '+a.vehicleWeight.toLocaleString('en-GB')+' kg')}catch(e){say('conversion',e.message)}
}
async function plan(auto=false){
 if(calculating||(!auto&amp;&amp;moving))return;
 const reuse=destination&amp;&amp;confirmed===val('dest');
 reset(!reuse);const token=generation;ctrl=new AbortController();calculating=true;configure();
 const timer=setTimeout(()=&gt;{if(token===generation)ctrl.abort()},30000);
 try{
 const a=dims();const useGPS=auto||val('start')==='Current GPS location';
 if(useGPS&amp;&amp;!fresh())throw Error('Wait for a fresh GPS fix');
 if(!reuse){
 const [p,label]=await locate(val('dest'),token);if(token!==generation||moving)return;
 showPin(p,label);setStatus('Check the pin, then press Calculate again.');return;
 }
 const from=useGPS?gps:(await locate(val('start'),token))[0];
 if(token!==generation||(!auto&amp;&amp;moving))return;
 if(!auto&amp;&amp;!confirm('Confirm site pin and truck profile\\n'+a.vehicleHeight+' m high · '+a.vehicleWidth+' m wide · '+a.vehicleLength+' m long\\n'+a.vehicleWeight+' kg · '+a.vehicleNumberOfAxles+' axles · '+a.mph+' mph'))throw Error('Check profile before routing');
 setStatus('Planning HGV route…');message(auto?'Off route · recalculating':'Calculating…');
 const data=await get('/route?'+new URLSearchParams({...a,a:from.join(','),b:destination.join(','),special:false}),token);
 if(token!==generation)return;
 const r=data.routes?.[0];if(!r?.legs?.length||!r.summary?.lengthInMeters||!r.summary.travelTimeInSeconds)throw Error('No route returned');
 if(auto&amp;&amp;!fresh())throw Error('GPS lost during reroute');
 routePoints=r.legs.flatMap(l=&gt;l.points.map(p=&gt;[p.latitude,p.longitude]));
 if(routePoints.length&lt;2)throw Error('No road geometry');
 offsets=[0];for(let i=1;i&lt;routePoints.length;i++)offsets.push(offsets[i-1]+distance(routePoints[i-1],routePoints[i]));
 if(!offsets.at(-1))throw Error('Invalid route');
 summary=r.summary;sections=r.sections||[];
 instructions=(r.guidance?.instructions||[]).filter(i=&gt;i.message&amp;&amp;Number.isFinite(i.routeOffsetInMeters)&amp;&amp;i.instructionType!=='LOCATION_DEPARTURE'&amp;&amp;i.maneuver!=='DEPART');
 const finish=routePoints.at(-1),gap=Math.round(distance(destination,finish));
 routeLine=L.polyline(routePoints,{color:'#1465ff',weight:8,opacity:.94}).addTo(map);
 end=L.circleMarker(finish,{radius:6,color:'#122e61',fillColor:'white',fillOpacity:1}).addTo(map).bindTooltip('Road end',{permanent:true,direction:'bottom'});
 if(!auto)map.fitBounds(routeLine.getBounds().extend(destination),{padding:[32,32],animate:false});
 blocked=gap&gt;100||!instructions.length;
 active=!blocked;misses=progress=0;
 const warning='Road end '+gap+' m from pin · verify approach and gate';
 say('gateInfo',warning);say('routeStatus',warning);say('trip',warning);
 setStatus((summary.lengthInMeters/1609.344).toFixed(1)+' miles · '+Math.ceil(summary.travelTimeInSeconds/60)+' min before stops. '+warning);
 message(gap&gt;100?'Check pin · road end over 100 m away':!instructions.length?'Preview only · no directions':auto?'Route updated':'Review route while parked');
 if(auto&amp;&amp;blocked)speak('Guidance paused. Verify route when parked.');
 if(!auto){saveProfile(false);el('map').scrollIntoView()}
 }catch(e){if(token===generation){const s=e.name==='AbortError'?'Request timed out':e.message;setStatus(s);message('Guidance paused · '+s);if(auto)speak('Route unavailable. Guidance paused.')}}
 finally{clearTimeout(timer);if(token===generation){calculating=false;configure()}}
}
function match(p){
 let best={error:Infinity},c=Math.cos(rad(p[0]));
 for(let j=1;j&lt;routePoints.length;j++){
 const a=routePoints[j-1],b=routePoints[j],x=(a[1]-p[1])*c,y=a[0]-p[0],dx=(b[1]-a[1])*c,dy=b[0]-a[0];
 const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy||1)));
 const error=Math.hypot(x+t*dx,y+t*dy)*111195;
 const at=(offsets[j-1]+t*(offsets[j]-offsets[j-1]))*summary.lengthInMeters/offsets.at(-1);
 if(error&lt;best.error&amp;&amp;at&gt;=progress-60&amp;&amp;at&lt;=progress+1200)best={error,at,j:j-1};
 }
 return best;
}
function guide(){
 if((!replay&amp;&amp;!fresh())||!full()||!active||calculating)return;
 const m=match(gps);
 if(m.error&gt;65){
 message('Off route · checking position');say('trip','Guidance paused');silence();
 if(!replay&amp;&amp;++misses&gt;=3&amp;&amp;Date.now()-lastReroute&gt;30000){lastReroute=Date.now();speak('Recalculating');plan(true)}
 return;
 }
 misses=0;progress=Math.max(progress,m.at);
 const remaining=Math.max(0,summary.lengthInMeters-progress);
 const minutes=Math.ceil(summary.travelTimeInSeconds*remaining/summary.lengthInMeters/60);
 say('trip',(remaining/1609.344).toFixed(1)+' mi left · ~'+minutes+' min'+(replay?' · REPLAY':' · GPS ±'+Math.ceil(gpsAccuracy)+' m'));
 if(remaining&lt;20){message('Road route ends · verify gate');active=false;silence();speak('End of road route. Check the entrance.');return}
 const next=instructions.find(i=&gt;i.routeOffsetInMeters&gt;=progress);
 if(!next){message('No further directions · check gate');return}
 const d=next.routeOffsetInMeters-progress;
 const dist=d&gt;1609?(d/1609.344).toFixed(1)+' miles':Math.max(10,Math.round(d*1.09361/10)*10)+' yards';
 message((d&lt;15?'':dist+' · ')+next.message);
 const lanes=sections.find(s=&gt;s.lanes?.length&amp;&amp;s.startPointIndex&lt;=m.j&amp;&amp;s.endPointIndex&gt;m.j)?.lanes;
 if(lanes?.some(l=&gt;l.follow))say('lanes',lanes.map(l=&gt;!l.follow?'–':l.follow.includes('LEFT')?'↖':l.follow.includes('RIGHT')?'↗':l.follow==='STRAIGHT'?'↑':'•').join(' '));
 const stage=d&lt;100?1:d&lt;450?2:0,key=next.routeOffsetInMeters+'-'+stage;
 if(stage&amp;&amp;key!==lastCue){lastCue=key;speak((d&gt;25?'In '+dist+'. ':'')+next.message)}
}
let gpsAccuracy=0;
function pauseGPS(s){if(replay)return;good=false;silence();say('gpsStatus',s);if(full()){message(s);say('trip','Guidance paused')}configure()}
function onPosition(pos){
 const c=pos.coords;
 if(c.speed&gt;1.5)moving=true;else if(c.speed!==null&amp;&amp;c.speed&lt;.5)moving=false;
 if(replay){if(moving)stop();return}if(moving){picking=false;adding=false;}
 if(document.hidden||Date.now()-pos.timestamp&gt;15000||!Number.isFinite(c.accuracy)||c.accuracy&gt;40){pauseGPS('Weak or stale GPS · guidance paused');return}
 good=true;lastPositionTime=pos.timestamp;gpsAccuracy=c.accuracy;gps=[c.latitude,c.longitude];
 say('gpsStatus','GPS ±'+Math.ceil(c.accuracy)+' m');configure();updateMarker(Number.isFinite(c.heading)?c.heading:0);
 if(follow&amp;&amp;(full()||(!active&amp;&amp;!gate&amp;&amp;!picking&amp;&amp;!adding&amp;&amp;!el('loadRoads').closest('details').open)))map.setView(gps,17,{animate:false});
 guide();
}
function startGPS(fill=true){
 if(!navigator.geolocation){setStatus('GPS unavailable');return}
 if(fill){reset(false);el('start').value='Current GPS location'}
 if(gpsWatch!==null)navigator.geolocation.clearWatch(gpsWatch);
 good=false;setStatus('Waiting for GPS…');configure();
 gpsWatch=navigator.geolocation.watchPosition(p=&gt;{onPosition(p);if(good&amp;&amp;!active&amp;&amp;!calculating&amp;&amp;!gate)setStatus(el('gpsStatus').textContent)},()=&gt;{pauseGPS('GPS unavailable');setStatus('Allow location in your browser, then restart GPS')},{enableHighAccuracy:true,maximumAge:0,timeout:12000});
}
async function awake(){try{if(full()&amp;&amp;!document.hidden&amp;&amp;(!lock||lock.released))lock=await navigator.wakeLock.request('screen')}catch{}}
el('drive').onclick=()=&gt;{
 if(!active||moving||!fresh())return;
 if(distance(gps,routePoints[0])&gt;100){setStatus('Start GPS and plan from your current position first');return}
 if(!confirm('Experimental. Set up while parked. Keep your usual sat nav. Never operate while moving. Check site access independently.'))return;
 document.body.classList.add('full');map.invalidateSize();map.setView(gps,17,{animate:false});awake();guide();
};
el('save').onclick=()=&gt;{try{dims();saveProfile()}catch(e){setStatus(e.message)}};
el('gps').onclick=()=&gt;startGPS();el('plan').onclick=()=&gt;plan();el('stop').onclick=el('exit').onclick=stop;
el('voice').onclick=()=&gt;{voice=!voice;silence();say('voice','Voice directions: '+(voice?'ON':'OFF'));if(voice)speak('Haul M eight voice on')};
el('follow').onclick=()=&gt;{follow=!follow;say('follow','Follow my wagon: '+(follow?'ON':'OFF'))};
for(const k of [...fields,'start','dest','adr','abnormal'])input(k).oninput=()=&gt;{reset(k==='dest');preview();setStatus('Check settings and calculate route')};
setInterval(()=&gt;{if(!replay&amp;&amp;good&amp;&amp;!fresh())pauseGPS('GPS stale · guidance paused')},1000);
document.addEventListener('visibilitychange',()=&gt;{if(document.hidden&amp;&amp;replay)stop();else if(document.hidden)pauseGPS('App in background · wait for GPS');else awake()});
preview();configure();
const roads=L.layerGroup().addTo(map),notes=L.layerGroup().addTo(map);
let zone,adding=false,localSigns=[];
try{localSigns=JSON.parse(localStorage.getItem('hm6-signs')||'[]')}catch{}
function classify(t){
 const entries=Object.entries(t);
 const weight=entries.filter(([k,v])=&gt;/^maxweight(rating)?(:hgv)?$/.test(k)&amp;&amp;/^[0-9]+(?:[.][0-9]+)?(?: t)?$/.test(v)).map(([k,v])=&gt;v.replace(/ t$/,'')+' t'+(k.includes('rating')?' plated':''));
 const condition=entries.filter(([k])=&gt;/^(hgv|maxweight|maxweightrating).*:conditional$/.test(k)).map(x=&gt;x[1]).join('; ');
 const labels=[...new Set(weight)];
 const access=[t.hgv,t.access,t.motor_vehicle,t.vehicle].includes('destination')||/^(none|yes)\\s*@\\s*\\(?destination\\)?$/i.test(condition)||/^destination\\s*@/i.test(condition);
 if(t.hgv==='no')labels.push('No HGV');
 if(access)labels.push('Except for access · check sign');
 if([t.hgv,t.access,t.motor_vehicle,t.vehicle].includes('delivery')||/delivery/i.test(condition))labels.push('Delivery condition');
 if(t.hgv==='discouraged')labels.push('Unsuitable for HGV');
 if(/(do not|don.t) (follow|use) (your )?sat[ -]?nav/i.test([t.description,t.traffic_sign,t.note].join(' ')))labels.push('Do not follow sat nav');
 if(condition)labels.push('Conditional · '+condition);
 if(!labels.length&amp;&amp;/622/.test(t.traffic_sign||''))labels.push('Weight sign · check locally');
 if(!labels.length&amp;&amp;entries.some(([k])=&gt;/^maxweight/.test(k)))labels.push('Weight condition · check sign');
 return {text:labels.join(' · '),red:t.hgv==='no'||(weight.length&gt;0&amp;&amp;!access&amp;&amp;!condition&amp;&amp;!labels.includes('Delivery condition'))};
}
function badge(layer,text,red){
 const node=document.createElement('span');node.textContent=text;
 layer.bindTooltip(node,{permanent:map.getZoom()&gt;=16,direction:'auto',className:red?'limit':'caution'});
 layer.on('click',()=&gt;layer.openTooltip());
}
function area(){
 const info=!zone?'Side-road data not loaded':!zone.contains(map.getCenter())?'Outside checked area':zone.status;
 say('roadInfo',info+' · Coverage incomplete. Check signs.');
 say('areaLabel',info+' · Check signs');
 for(const group of [roads,notes])group.eachLayer(l=&gt;{const t=l.getTooltip();if(t){t.options.permanent=map.getZoom()&gt;=16;if(t.options.permanent)l.openTooltip();else l.closeTooltip()}});
}
map.on('moveend',area);
map.attributionControl.addAttribution('&lt;a href="https://www.openstreetmap.org/copyright"&gt;© OpenStreetMap contributors&lt;/a&gt;');
el('loadRoads').onclick=async()=&gt;{
 if(moving||full())return;
 if(map.getZoom()&lt;14){say('roadInfo','Zoom in on the site first.');return}
 const c=map.getCenter();el('loadRoads').disabled=true;roads.clearLayers();zone=null;
 say('roadInfo','Looking up the area…');
 try{
 const res=await fetch('/roads?lat='+c.lat.toFixed(3)+'&amp;lon='+c.lng.toFixed(3),{signal:AbortSignal.timeout(18000)});
 const d=await res.json();if(!res.ok)throw Error();
 const [s,w,n,e]=d.box;zone=L.latLngBounds([s,w],[n,e]);
 for(const item of d.elements){
 const t=item.tags||{},a=classify(t);if(!a.text)continue;
 const color=a.red?'#d82137':'#f38a06';
 let layer;
 if(item.geometry?.length&gt;1)layer=L.polyline(item.geometry.map(p=&gt;[p.lat,p.lon]),{color,weight:6,opacity:.88}).addTo(roads);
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
el('addSign').onclick=()=&gt;{if(moving||full())return;picking=false;adding=true;say('driveBanner','Tap sign location · parked only');el('driveBanner').scrollIntoView()};
map.on('click',e=&gt;{
 if(!adding||moving||full())return;
 adding=false;const text=val('signType');if(!confirm('Save local note here? '+text))return;
 localSigns.push({text,p:[e.latlng.lat,e.latlng.lng],red:text==='7.5 t limit'});
 try{localStorage.setItem('hm6-signs',JSON.stringify(localSigns))}catch{say('roadInfo','Session only')}
 showSigns();configure();
});
el('undoSign').onclick=()=&gt;{if(!moving&amp;&amp;!full()&amp;&amp;localSigns.length&amp;&amp;confirm('Remove your last sign note?')){localSigns.pop();showSigns();try{localStorage.setItem('hm6-signs',JSON.stringify(localSigns))}catch{}}};
showSigns();area();

el('replay').onclick=()=&gt;{
 if(!active||moving||full())return;
 document.body.classList.add('full');map.invalidateSize();
 say('progress','SIMULATION · PARKED REPLAY · UP TO 8×');
 speak('Parked replay. Simulated positions.');
 sim=0;const length=offsets.at(-1);
 replay=setInterval(()=&gt;{
 if(moving||document.hidden){stop();return}
 let j=1;while(j&lt;offsets.length-1&amp;&amp;offsets[j]&lt;sim)j++;
 const frac=(sim-offsets[j-1])/(offsets[j]-offsets[j-1]||1);
 const p=routePoints[j-1].map((x,k)=&gt;x+(routePoints[j][k]-x)*frac);
 const angle=Math.atan2((routePoints[j][1]-routePoints[j-1][1])*Math.cos(rad(p[0])),routePoints[j][0]-routePoints[j-1][0])*180/Math.PI;
 const previous=gps;gps=p;updateMarker(angle);map.setView(p,17,{animate:false});guide();gps=previous;
 if(!active||sim&gt;=length){clearInterval(replay);say('trip','Replay complete · end test to return');return}
 sim=Math.min(length,sim+Math.min(40,length/Math.max(1,summary.travelTimeInSeconds)*2));
 },250);
};
&lt;/script&gt;
&lt;/body&gt;
&lt;/html&gt;`;
// End HaulM8 V6
</textarea></details><p>Parked check • Save My Truck in tonnes, choose a destination, check the pin and calculate. Use Replay before trying GPS. Retain your usual HGV sat nav. No verified bridge alerts. Optional what3words lookup needs the W3W_API_KEY secret.</p><script>
async function copyAll(){
const field=document.getElementById('src'),more=document.getElementById('more'),note=document.getElementById('note');
let ok=false;
try{await navigator.clipboard.writeText(field.value);ok=true}catch{
more.open=true;field.focus();field.select();field.setSelectionRange(0,field.value.length);try{ok=document.execCommand('copy')}catch{}
}
more.open=!ok;note.textContent=ok?'Copied. Now open GitHub.':'Select all in the code box below, then Copy.';
}
</script></html>
