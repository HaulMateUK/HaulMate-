export default {
  async fetch(request, env) {
    if (!env.TOMTOM_API_KEY) {
      return new Response("TomTom API key missing", {
        status: 500
      });
    }

    const url = new URL(
      "https://api.tomtom.com/routing/1/calculateRoute/54.66,-1.67:54.56,-1.31/json"
    );

    url.searchParams.set("key", env.TOMTOM_API_KEY);
    url.searchParams.set("travelMode", "truck");
    url.searchParams.set("traffic", "true");
    url.searchParams.set("vehicleHeight", "4.5");
    url.searchParams.set("vehicleWeight", "44000");

    try {
      const response = await fetch(url);
      return Response.json({
        app: "HaulMate",
        connected: response.ok,
        status: response.status
      });
    } catch {
      return new Response("Connection failed", {
        status: 502
      });
    }
  }
};
