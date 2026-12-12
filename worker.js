/* HaulMate V4 build */ export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const reply = (data, status = 200) =>
      Response.json(data, {
        status,
        headers: {"Cache-Control": "no-store"}
      });

    if (!env.HAULMATE_PASSWORD || !env.TOMTOM_API_KEY)
      return reply({error: "Missing Cloudflare secrets"}, 503);

    let authorised = false;
    try {
      authorised = atob(
        (request.headers.get("Authorization") || "").replace(/^Basic /i, "")
      ) === "driver:" + env.HAULMATE_PASSWORD;
    } catch {}

    if (!authorised)
      return new Response("HaulMate private access", {
        status: 401,
        headers: {
          "WWW-Authenticate": 'Basic realm="HaulMate", charset="UTF-8"',
          "Cache-Control": "no-store"
        }
      });

    if (request.method !== "GET")
      return reply({error: "Method not allowed"}, 405);

    const p = url.searchParams;
    let api;

    if (url.pathname === "/search") {
      const q = (p.get("q") || "").trim();
      if (!q || q.length > 200)
        return reply({error: "Enter an address"}, 400);

      api = new URL("https://api.tomtom.com/search/2/search/" +
        encodeURIComponent(q) + ".json");

      api.searchParams.set("countrySet", "GB");
      api.searchParams.set("limit", "5");

    } else if (url.pathname === "/route") {
      const a = p.get("a") || "";
      const b = p.get("b") || "";

      const valid = s => {
        if (!/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(s)) return false;
        const [lat, lon] = s.split(",").map(Number);
        return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
      };

      if (!valid(a) || !valid(b))
        return reply({error: "Invalid locations"}, 400);

      api = new URL("https://api.tomtom.com/routing/1/calculateRoute/" +
        a + ":" + b + "/json");

      api.searchParams.set("travelMode", "truck");
      api.searchParams.set("traffic", "true");
      api.searchParams.set("routeType", "fastest");
      api.searchParams.set("instructionsType", "text");
      api.searchParams.set("language", "en-GB");
      api.searchParams.set("vehicleCommercial", "true");

      for (const [name, max] of [
        ["vehicleHeight", 6],
        ["vehicleWidth", 5],
        ["vehicleLength", 40],
        ["vehicleWeight", 100000],
        ["vehicleNumberOfAxles", 20]
      ]) {
        const n = Number(p.get(name));

        if (!Number.isFinite(n) || n <= 0 || n > max)
          return reply({error: "Check " + name}, 400);

        if (name === "vehicleNumberOfAxles" && !Number.isInteger(n))
          return reply({error: "Check number of axles"}, 400);

        api.searchParams.set(name, String(n));
      }

    } else if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(url.pathname)) {
      api = new URL("https://api.tomtom.com/map/1/tile/basic/main/" +
        url.pathname.slice(7));

    } else if (url.pathname === "/") {
      return new Response(HTML, {
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer"
        }
      });

    } else {
      return reply({error: "Not found"}, 404);
    }

    api.searchParams.set("key", env.TOMTOM_API_KEY);

    try {
      const r = await fetch(api);

      if (!r.ok)
        return reply({error: "TomTom error " + r.status}, 502);

      return new Response(r.body, {
        headers: {
          "Content-Type": r.headers.get("Content-Type") || "application/json",
          "Cache-Control": "private, no-store"
        }
      });

    } catch {
      return reply({error: "Connection failed"}, 502);
    }
  }
};

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>HaulMate V2</title>

<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">

<style>
*{box-sizing:border-box}
body{margin:0;background:#101c2e;color:white;font-family:Arial,sans-serif}
header{padding:16px;background:#172b45;font-size:25px;font-weight:bold}
small{font-size:12px;color:#b7d5ff}
#map{height:43vh;background:#ddd}
.panel{padding:16px}
input,select,button{font-size:16px;padding:13px;border-radius:9px;border:1px solid #52657c;width:100%;margin:5px 0}
button{background:#2463eb;color:white;font-weight:bold;border:0;min-height:48px}
button:disabled{opacity:.5}
input,select{background:white;color:#172b45}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
label{font-size:14px}
#result{padding:14px;background:#203650;border-radius:10px;margin-top:10px}
.warning{color:#ffdc83;font-size:13px;line-height:1.5}
h3{margin:15px 0 5px}
</style>
</head>

<body>

<header>
🚛 HaulMate V2<br>
<small>PRIVATE LIVE HGV ROUTE PLANNER</small>
</header>

<div id="map"></div>

<div class="panel">

<p class="warning">
Experimental route planner. Set up while parked.
Not verified for road navigation.
Always obey road signs and restrictions.
</p>

<button id="gps">◎ Use my current location</button>

<input id="start" placeholder="Starting postcode or address">
<input id="dest" placeholder="Destination postcode or address">

<h3>My lorry</h3>

<label>Height measurement
<select id="heightUnit">
<option value="m">Metres</option>
<option value="ft">Feet and inches</option>
</select>
</label>

<div id="metricHeight">
<label>Height (metres)
<input id="vehicleHeight" type="number" step="0.01" placeholder="e.g. 4.5">
</label>
</div>

<div id="imperialHeight" hidden>
<div class="grid">
<label>Feet
<input id="feet" type="number" step="1" placeholder="e.g. 14">
</label>
<label>Inches
<input id="inches" type="number" step="0.1" placeholder="e.g. 9">
</label>
</div>
</div>

<div class="grid">

<label>Width (metres)
<input id="vehicleWidth" type="number" step="0.01" placeholder="e.g. 2.55">
</label>

<label>Length (metres)
<input id="vehicleLength" type="number" step="0.01" placeholder="e.g. 16.5">
</label>

<label>Weight (tonnes)
<input id="vehicleWeight" type="number" step="0.01" placeholder="e.g. 44">
</label>

<label>Number of axles
<input id="vehicleNumberOfAxles" type="number" step="1" placeholder="e.g. 6">
</label>

</div>

<p class="warning">Enter your actual vehicle dimensions and weight, including trailer and load.</p>

<button id="plan">Calculate HGV route</button>

<div id="result" role="status">Ready to plan</div>

<button id="speak">🔊 Read route summary</button>

</div>

<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>

<script>

const el = id => document.getElementById(id);

const map = L.map("map").setView([54.5,-2],6);

L.tileLayer("/tiles/{z}/{x}/{y}.png",{
  attribution:"© TomTom",
  maxZoom:19
}).addTo(map);

let gps = null;
let marker = null;
let line = null;
let summary = "";

const fields = [
  "vehicleHeight",
  "vehicleWidth",
  "vehicleLength",
  "vehicleWeight",
  "vehicleNumberOfAxles"
];

for(const id of fields){
  el(id).value = localStorage.getItem("v2_"+id) || "";
}

el("heightUnit").onchange = () => {
  const imperial = el("heightUnit").value === "ft";
  el("metricHeight").hidden = imperial;
  el("imperialHeight").hidden = !imperial;
};

async function get(path){
  const r = await fetch(path);
  const d = await r.json();
  if(!r.ok) throw Error(d.error || "Request failed");
  return d;
}

el("gps").onclick = () => {
  el("result").textContent = "Finding GPS location...";

  navigator.geolocation.getCurrentPosition(pos => {
    gps = [pos.coords.latitude,pos.coords.longitude];

    el("start").value = "Current GPS location";

    if(marker) marker.remove();

    marker = L.marker(gps).addTo(map);

    map.setView(gps,15);

    el("result").textContent = "GPS location found";

  },err => {
    el("result").textContent = "GPS unavailable: " + err.message;
  },{
    enableHighAccuracy:true,
    timeout:15000,
    maximumAge:0
  });
};

el("start").oninput = () => {gps = null;};

async function locate(q){
  if(!q.trim()) throw Error("Enter an address or postcode");

  const d = await get("/search?q=" + encodeURIComponent(q));

  if(!d.results || !d.results.length)
    throw Error("Address not found");

  const choice = d.results[0];

  if(!confirm("Use this location? " + choice.address.freeformAddress))
    throw Error("Location cancelled. Refine your search.");

  return [choice.position.lat,choice.position.lon];
}

el("plan").onclick = async () => {

  el("plan").disabled = true;
  summary = "";

  if(line){
    line.remove();
    line = null;
  }

  try {

    if(el("heightUnit").value === "ft"){

      const feet = Number(el("feet").value);
      const inches = Number(el("inches").value);

      if(!Number.isInteger(feet) || feet <= 0 ||
        !Number.isFinite(inches) || inches < 0 || inches >= 12)
        throw Error("Enter valid feet and inches");

      el("vehicleHeight").value =
        (Math.ceil((feet*0.3048 + inches*0.0254)*100)/100).toFixed(2);
    }

    const params = new URLSearchParams();

    const limits = {
      vehicleHeight:6,
      vehicleWidth:5,
      vehicleLength:40,
      vehicleWeight:100,
      vehicleNumberOfAxles:20
    };

    const names = {
      vehicleHeight:"height in metres",
      vehicleWidth:"width in metres",
      vehicleLength:"length in metres",
      vehicleWeight:"weight in tonnes",
      vehicleNumberOfAxles:"number of axles"
    };

    for(const id of fields){

      const n = Number(el(id).value);

      if(!Number.isFinite(n) || n <= 0 || n > limits[id])
        throw Error("Check " + names[id]);

      if(id === "vehicleNumberOfAxles" && !Number.isInteger(n))
        throw Error("Enter a whole number of axles");

      params.set(id,id === "vehicleWeight" ? Math.ceil(n*1000) : n);

      localStorage.setItem("v2_"+id,n);
    }

    el("result").textContent = "Calculating live HGV route...";

    const a = gps || await locate(el("start").value);
    const b = await locate(el("dest").value);

    params.set("a",a.join(","));
    params.set("b",b.join(","));

    const d = await get("/route?" + params.toString());

    const r = d.routes && d.routes[0];

    if(!r) throw Error("No truck route found");

    const points = r.legs.flatMap(l =>
      l.points.map(p => [p.latitude,p.longitude]));

    line = L.polyline(points,{
      color:"#2463eb",
      weight:6
    }).addTo(map);

    map.fitBounds(line.getBounds(),{
      padding:[25,25]
    });

    const miles = (r.summary.lengthInMeters/1609.344).toFixed(1);
    const mins = Math.round(r.summary.travelTimeInSeconds/60);

    summary = miles + " miles. Estimated journey time " +
      Math.floor(mins/60) + " hours and " + mins%60 + " minutes.";

    el("result").textContent = summary +
      " Check all restrictions before travel.";

  } catch(e){

    el("result").textContent = e.message;

  } finally {

    el("plan").disabled = false;
  }
};

el("speak").onclick = () => {

  if(!summary) return;

  if("speechSynthesis" in window){

    speechSynthesis.cancel();

    const speech = new SpeechSynthesisUtterance(summary);

    speech.lang = "en-GB";

    speechSynthesis.speak(speech);
  }
};
document.querySelector("header").firstChild.textContent = "🚛 HaulMate V3";

let activeRoute = null;
let activeParams = null;
let tracking = null;
let lastSpoken = "";
let rerouting = false;
let offRoute = 0;
let lastReroute = 0;

const originalGet = get;

get = async function(path){
  const data = await originalGet(path);
  if(path.startsWith("/route?")){
    activeRoute = data.routes?.[0] || null;
    activeParams = new URLSearchParams(path.split("?")[1]);
  }
  return data;
};

const navButton = document.createElement("button");
navButton.textContent = "Start navigation test";
el("speak").after(navButton);

const navInfo = document.createElement("div");
navInfo.style.cssText = "padding:16px;font-size:22px;background:#203650;border-radius:10px";
navInfo.hidden = true;
navButton.after(navInfo);

function speakNav(message){
  if("speechSynthesis" in window){
    speechSynthesis.cancel();
    const voice = new SpeechSynthesisUtterance(message);
    voice.lang = "en-GB";
    speechSynthesis.speak(voice);
  }
}

el("plan").addEventListener("click",()=>{
  stopNav();
  activeRoute = null;
  activeParams = null;
});

function stopNav(){
  if(tracking !== null){
    navigator.geolocation.clearWatch(tracking);
  }
  tracking = null;
  navButton.textContent = "Start navigation test";
  navInfo.hidden = true;
  if("speechSynthesis" in window){
    speechSynthesis.cancel();
  }
}

navButton.onclick = ()=>{
  if(tracking !== null){
    stopNav();
    return;
  }

  if(!activeRoute || !summary){
    alert("Calculate your HGV route first");
    return;
  }

  if(!confirm("Experimental navigation. Test while parked or as a passenger only.")) return;

  navInfo.hidden = false;
  navInfo.textContent = "Waiting for GPS";
  navButton.textContent = "Stop navigation";
  lastSpoken = "";
  offRoute = 0;

  speakNav("HaulMate navigation test started");

  tracking = navigator.geolocation.watchPosition(async pos => {
    if(tracking === null) return;

    if(pos.coords.accuracy > 35){
      navInfo.textContent = "Poor GPS signal. Guidance paused.";
      return;
    }

    const current = L.latLng(
      pos.coords.latitude,
      pos.coords.longitude
    );

    if(marker) marker.remove();
    marker = L.marker(current).addTo(map);
    map.setView(current,16);

    const points = activeRoute.legs.flatMap(
      l => l.points.map(p =>
        L.latLng(p.latitude,p.longitude))
    );

    let nearest = Infinity;
    let progress = 0;
    let total = 0;

    for(let i=1;i<points.length;i++){
      const a = points[i-1];
      const b = points[i];
      const scale = Math.cos(current.lat*Math.PI/180);
      const x = (a.lng-current.lng)*scale;
      const y = a.lat-current.lat;
      const dx = (b.lng-a.lng)*scale;
      const dy = b.lat-a.lat;
      const t = Math.max(0,Math.min(1,
        -(x*dx+y*dy)/(dx*dx+dy*dy||1)
      ));

      const projected = L.latLng(
        a.lat+t*(b.lat-a.lat),
        a.lng+t*(b.lng-a.lng)
      );

      const distance = current.distanceTo(projected);
      const segment = a.distanceTo(b);

      if(distance < nearest){
        nearest = distance;
        progress = total+t*segment;
      }

      total += segment;
    }

    if(nearest > 65){
      offRoute++;
      navInfo.textContent = "Off route. Guidance paused.";

      if(offRoute >= 3 && !rerouting &&
         Date.now()-lastReroute > 20000){

        rerouting = true;
        lastReroute = Date.now();
        speakNav("Recalculating HGV route");

        const session = tracking;

        try{
          const params = new URLSearchParams(activeParams);
          params.set("a",current.lat+","+current.lng);

          const data = await originalGet(
            "/route?"+params.toString()
          );

          if(tracking !== session) return;

          if(!data.routes?.[0]){
            throw Error("No route");
          }

          activeRoute = data.routes[0];
          activeParams = params;

          if(line) line.remove();

          line = L.polyline(
            activeRoute.legs.flatMap(l =>
              l.points.map(p =>
                [p.latitude,p.longitude])
            ),
            {color:"#2463eb",weight:7}
          ).addTo(map);

          offRoute = 0;
          lastSpoken = "";
          navInfo.textContent = "New route calculated";

        }catch(e){
          navInfo.textContent =
            "Rerouting failed. Stop safely and check route.";
        }finally{
          rerouting = false;
        }
      }
      return;
    }

    offRoute = 0;

    const remaining = Math.max(0,total-progress);
    const miles = (remaining/1609.344).toFixed(1);

    const minutes = Math.ceil(
      activeRoute.summary.travelTimeInSeconds *
      remaining / Math.max(total,1) / 60
    );

    const eta = new Date(
      Date.now()+minutes*60000
    ).toLocaleTimeString("en-GB",{
      hour:"2-digit",minute:"2-digit"
    });

    const instructions =
      activeRoute.guidance?.instructions || [];

    const next = instructions.find(
      i => i.routeOffsetInMeters >= progress
    );

    let message = "No upcoming instruction available";

    if(next && next.message){
      const distance = Math.max(
        0,next.routeOffsetInMeters-progress
      );

      const yards = Math.round(distance/0.9144);

      message = yards+" yards: "+next.message;

      const key = next.routeOffsetInMeters+
        ":"+(distance<70?"near":"ahead");

      if(distance<400 && key!==lastSpoken){
        lastSpoken = key;
        speakNav(message);
      }
    }

    navInfo.textContent = message+
      " | "+miles+" miles remaining"+
      " | Approx ETA "+eta;

  },()=>{
    navInfo.textContent = "GPS unavailable. Guidance paused.";
  },{
    enableHighAccuracy:true,
    maximumAge:0,
    timeout:15000
  });
};
</script>
</body>
</html>`;
