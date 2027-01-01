// sw277: Vercel serverless proxy for the full Singapore bus
// stops dataset. Primary source: busrouter.sg stops.min.json
// (returned verbatim - the same {code:[lng,lat,name,road]}
// shape the client already parses). Fallback: LTA DataMall
// BusStops (mytransport.sg) with LTA_API_KEY, transformed
// into the identical shape. The dataset changes rarely, so
// responses are cached publicly for a day.
// GET /api/bus-stops
const BUSROUTER_STOPS_URL =
  'https://data.busrouter.sg/v1/stops.min.json';
const DATAMALL_BUS_STOPS_URL =
  'https://datamall2.mytransport.sg/ltaodataservice/BusStops';

async function fetchBusrouterDataset() {
  const upstream = await fetch(BUSROUTER_STOPS_URL, {
    headers: { accept: 'application/json' },
  });
  if (!upstream.ok) {
    throw new Error(`busrouter HTTP ${upstream.status}`);
  }
  const data = await upstream.json();
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('busrouter dataset shape unexpected');
  }
  return data;
}

async function fetchDatamallDataset(apiKey) {
  const stops = {};
  // DataMall BusStops pages at 500 records via $skip; the full
  // Singapore set is ~5.5k stops. The hard cap guards runaways.
  for (let skip = 0; skip < 20000; skip += 500) {
    const upstream = await fetch(`${DATAMALL_BUS_STOPS_URL}?$skip=${skip}`, {
      headers: { AccountKey: apiKey, accept: 'application/json' },
    });
    if (!upstream.ok) {
      throw new Error(`LTA DataMall HTTP ${upstream.status}`);
    }
    const data = await upstream.json();
    const entries = Array.isArray(data?.value) ? data.value : [];
    if (!entries.length) break;
    for (const entry of entries) {
      const code = String(entry?.BusStopCode || '').trim();
      if (!code) continue;
      stops[code] = [
        Number(entry.Longitude),
        Number(entry.Latitude),
        String(entry.Description || code),
        String(entry.RoadName || ''),
      ];
    }
    if (entries.length < 500) break;
  }
  if (!Object.keys(stops).length) {
    throw new Error('LTA DataMall returned no stops');
  }
  return stops;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=86400');
  let busrouterError = null;
  try {
    const data = await fetchBusrouterDataset();
    res.status(200).json(data);
    return;
  } catch (e) {
    busrouterError = e;
  }
  const apiKey = process.env.LTA_API_KEY;
  if (!apiKey) {
    res.status(502).json({
      error:
        `Bus stops dataset unavailable (busrouter: ${busrouterError?.message || 'fetch failed'}; ` +
        'LTA_API_KEY not configured for DataMall fallback)',
    });
    return;
  }
  try {
    const data = await fetchDatamallDataset(apiKey);
    res.status(200).json(data);
  } catch (e) {
    res.status(502).json({
      error:
        `Bus stops dataset unavailable (busrouter: ${busrouterError?.message || 'fetch failed'}; ` +
        `LTA DataMall: ${e?.message || 'fetch failed'})`,
    });
  }
};
