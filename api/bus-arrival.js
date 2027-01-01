// sw256: Vercel serverless proxy for live LTA DataMall v3 bus
// arrivals. GET /api/bus-arrival?code=<5-digit BusStopCode>
// Requires LTA_API_KEY in the server environment (Vercel Project
// Settings > Environment Variables). Without a key it returns
// 501 so the client automatically falls back to the BusRouter
// ArriveLa2 proxy. Response shape mirrors the proxy the client
// already consumes: { services: [{ no, operator, next, next2, next3 }] }
const DATAMALL_URL =
  'https://datamall2.mytransport.sg/ltaodataservice/v3/BusArrival';

function numberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

function normalizeBus(bus) {
  if (!bus || typeof bus !== 'object') return null;
  const time = bus.EstimatedArrival || '';
  const arrivalMs = time ? Date.parse(time) : NaN;
  const monitored = Number(bus.Monitored);
  return {
    time,
    duration_ms: Number.isFinite(arrivalMs) ? arrivalMs - Date.now() : null,
    lat: numberOrNull(bus.Latitude),
    lng: numberOrNull(bus.Longitude),
    load: bus.Load || '',
    // sw258: preserve the exact LTA Type ('SD'/'DD'/'BD'); null
    // when empty/unassigned - never coerce '' into a deck guess.
    type: bus.Type ? String(bus.Type) : null,
    monitored: Number.isFinite(monitored) ? monitored : 0,
    feature: bus.Feature || '',
    visit_number: Number(bus.VisitNumber) || 1,
    origin_code: bus.OriginCode || '',
    destination_code: bus.DestinationCode || '',
  };
}

module.exports = async (req, res) => {
  // sw259: the CDN must never cache arrival responses.
  res.setHeader(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, max-age=0',
  );
  const code = String(req.query?.code || '').trim();
  if (!/^\d{5}$/.test(code)) {
    res.status(400).json({ error: 'A 5-digit bus stop code is required' });
    return;
  }
  const apiKey = process.env.LTA_API_KEY;
  if (!apiKey) {
    res
      .status(501)
      .json({ error: 'LTA_API_KEY is not configured on the server' });
    return;
  }
  try {
    const upstream = await fetch(
      `${DATAMALL_URL}?BusStopCode=${encodeURIComponent(code)}`,
      {
        headers: {
          AccountKey: apiKey,
          accept: 'application/json',
        },
      },
    );
    if (!upstream.ok) {
      // sw263: include upstream status + a response snippet so
      // DataMall failures (404 no-key, 401 bad key, Akamai 403...)
      // are diagnosable straight from the 502 body.
      const snippet = await upstream
        .text()
        .then((t) => String(t || '').trim().slice(0, 200))
        .catch(() => '');
      res.status(502).json({
        error:
          `LTA DataMall error (${upstream.status})` +
          (snippet ? `: ${snippet}` : ''),
      });
      return;
    }
    const data = await upstream.json();
    const services = (Array.isArray(data?.Services) ? data.Services : []).map(
      (service) => ({
        no: String(service.ServiceNo || ''),
        operator: String(service.Operator || ''),
        next: normalizeBus(service.NextBus),
        next2: normalizeBus(service.NextBus2),
        next3: normalizeBus(service.NextBus3),
      }),
    );
    res.status(200).json({ services });
  } catch (e) {
    res
      .status(502)
      .json({ error: e?.message || 'Failed to fetch bus arrivals' });
  }
};
