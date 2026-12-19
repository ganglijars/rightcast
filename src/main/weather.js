// Weather from Open-Meteo (free, no account). Only the city the user picked is sent.

const FRESH = 15 * 60e3, RETRY = 60e3;

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Weather service answered ${r.status}`);
  return r.json();
}

export const cityKey = (c) => `${c.lat},${c.lon}`;

export async function searchCity(q) {
  const { results = [] } = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q)}`);
  return results.map((r) => ({
    name: r.name,
    region: [r.admin1, r.country].filter((v) => v && v !== r.name).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

async function forecast(c) {
  const j = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}`
    + '&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,relative_humidity_2m'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=6');
  return {
    temp: j.current.temperature_2m,
    feels: j.current.apparent_temperature,
    code: j.current.weather_code,
    day: j.current.is_day === 1,
    wind: j.current.wind_speed_10m,
    humidity: j.current.relative_humidity_2m,
    days: j.daily.time.map((date, i) => ({
      date, code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i],
    })),
  };
}

/** A source that keeps a forecast for every city in use. */
export function weatherSource(getCities) {
  const cache = new Map(); // key -> {at, value, error}
  return {
    every: 30000,
    async read() {
      const cities = getCities();
      await Promise.all(cities.map(async (c) => {
        const key = cityKey(c), hit = cache.get(key);
        if (hit && Date.now() - hit.at < (hit.error ? RETRY : FRESH)) return;
        try {
          cache.set(key, { at: Date.now(), value: await forecast(c), error: false });
        } catch (e) {
          // Show the last forecast for a few hours rather than nothing.
          const old = hit?.value && Date.now() - (hit.good ?? hit.at) < 6 * 3600e3 ? hit.value : null;
          cache.set(key, { at: Date.now(), good: hit?.good ?? hit?.at, value: old, error: true });
          console.error('Weather:', e.message);
        }
      }));
      return Object.fromEntries(cities.map((c) => {
        const { value, error } = cache.get(cityKey(c));
        return [cityKey(c), { ...value, ok: Boolean(value), error }];
      }));
    },
  };
}
