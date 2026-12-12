export default {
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
        return reply({error: "Enter a destination"}, 400);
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
        api.searchParams.set(name, String(n));
      }
      api.searchParams.set("vehicleCommercial", "true");

    } else if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(url.pathname)) {
      const tile = url.pathname.slice(7);
      api = new URL("https://api.tomtom.com/map/1/tile/basic/main/" + tile);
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
<title>HaulMate</title>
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
input,select{background:#fff;color:#172b45}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
label{font-size:13px}
#result{padding:12px;background:#203650;border-radius:10px;margin-top:10px}
.warning{color:#ffdc83;font-size:13px;line-height:1.5}
h3{margin:15px 0 5px}
</style>
</head>
<body>
<header>🚛 HaulMate<br><small>PRIVATE LIVE ROUTE PLANNER</small></header>
<div id="map"></div>
<div class="panel">
<p class="warning">Experimental route planner. Set up while parked. Not verified for road navigation. Always obey road signs and restrictions.</p>
<button id="gps">◎ Use my current location</button>
<input id="start" placeholder="Starting postcode or address">
<input id="dest" placeholder="Destination postcode or address">
<h3>My lorry</h3>
<div class="grid">
<label>Height (metres)<input id="vehicleHeight" type="number" step="0.01" placeholder="Enter height"></label>
<label>Width (metres)<input id="vehicleWidth" type="number" step="0.01" placeholder="Enter width"></label>
<label>Length (metres)<input id="vehicleLength" type="number" step="0.01" placeholder="Enter length"></label>
<label>Weight (kg)<input id="vehicleWeight" type="number" placeholder="Enter weight"></label>
<label>Number of axles<input id="vehicleNumberOfAxles" type="number" placeholder="Enter axles"></label>
</div>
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

let gps = null, marker = null, line = null;
let summary = "";
const fields = ["vehicleHeight","vehicleWidth",
"vehicleLength","vehicleWeight","vehicleNumberOfAxles"];

for(const id of fields){
  el(id).value = localStorage.getItem(id) || "";
}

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
  }, err => {
    el("result").textContent = "GPS unavailable: " + err.message;
  }, {enableHighAccuracy:true,timeout:15000,maximumAge:0});
};

el("start").oninput = () => {gps = null;};

async function locate(q){
  if(!q.trim()) throw Error("Enter an address or postcode");
  const d = await get("/search?q=" + encodeURIComponent(q));
  if(!d.results || !d.results.length)
    throw Error("Address not found");
  const choice = d.results[0];
  const address = choice.address.freeformAddress;
  if(!confirm("Use this location? " + address))
    throw Error("Location cancelled. Refine your search.");
  return [choice.position.lat,choice.position.lon];
}

el("plan").onclick = async () => {
  el("plan").disabled = true;
  summary = "";
  if(line){line.remove();line=null;}
  try {
    const params = new URLSearchParams();
    for(const id of fields){
      const n = Number(el(id).value);
      if(!Number.isFinite(n) || n<=0)
        throw Error("Enter all actual lorry dimensions");
      params.set(id,n);
      localStorage.setItem(id,n);
    }
    el("result").textContent = "Calculating live truck route...";
    const a = gps || await locate(el("start").value);
    const b = await locate(el("dest").value);
    params.set("a",a.join(","));
    params.set("b",b.join(","));
    const d = await get("/route?" + params.toString());
    const r = d.routes && d.routes[0];
    if(!r) throw Error("No truck route found");
    const points = r.legs.flatMap(l =>
      l.points.map(p => [p.latitude,p.longitude]));
    line = L.polyline(points,{color:"#2463eb",weight:6}).addTo(map);
    map.fitBounds(line.getBounds(),{padding:[25,25]});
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
    const speech = new SpeechSynthesisUtterance(summary);
    speech.lang = "en-GB";
    speechSynthesis.speak(speech);
  }
};
</script>
</body>
</html>`;
