'use strict';
/**
 * DFY weather brief for 大肥鱼 (main-process helper).
 *
 * Sources (no API key):
 *   - uapis.cn extended weather: current conditions + official weather alerts
 *   - Open-Meteo geocoding + forecast: 24h hourly rain/snow/gust/temp and
 *     today/tomorrow/day-after daily high & low
 *
 * The renderer decides when to speak; this module only returns facts and
 * threshold-derived risk hints (it never fills a bubble or writes files).
 */
const UAPI_URL = 'https://uapis.cn/api/v1/misc/weather?extended=true';
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

function num(value, fallback = null) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}
function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}
async function getJson(url, timeoutMs = 15000) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'dsh-pet-dfy-weather/1.0', accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  return res.json();
}
function cityAliases(city) {
  const raw = text(city);
  const bare = raw.replace(/[市县区旗]$/u, '');
  const out = [];
  for (const name of [bare, raw, bare + '市', raw + '市']) {
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}
async function geocode(city) {
  for (const name of cityAliases(city)) {
    const url = GEO_URL + '?count=1&language=zh&format=json&name=' + encodeURIComponent(name);
    try {
      const body = await getJson(url);
      const first = Array.isArray(body && body.results) ? body.results[0] : null;
      const latitude = num(first && first.latitude, null);
      const longitude = num(first && first.longitude, null);
      if (latitude !== null && longitude !== null) {
        return { name: text(first.name) || name, admin: text(first.admin1), latitude, longitude };
      }
    } catch {
      /* try next alias */
    }
  }
  return null;
}
function localDateString(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}
function round1(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return null;
  return Math.round(Number(n) * 10) / 10;
}
function dayLabel(offset) {
  return offset === 1 ? '明天' : offset === 2 ? '后天' : '未来';
}

/**
 * Fetch the live brief. Resolves to a serializable plain object; on any
 * upstream failure returns {ok:false, error} rather than throwing into IPC.
 */
async function fetchWeatherBrief() {
  let uapi;
  try {
    uapi = await getJson(UAPI_URL, 15000);
    if (!uapi || typeof uapi !== 'object' || text(uapi.city) === '') {
      return { ok: false, error: '天气接口没有返回城市' };
    }
  } catch (error) {
    return { ok: false, error: '天气接口不可用：' + (error && error.message ? error.message : String(error)) };
  }
  const city = text(uapi.city);
  const current = {
    summary: text(uapi.weather) || '未知',
    temperatureC: num(uapi.temperature),
    apparentC: num(uapi.feels_like, num(uapi.temperature)),
    humidityPercent: num(uapi.humidity),
    windPower: text(uapi.wind_power),
    windDirection: text(uapi.wind_direction),
    visibilityKm: num(uapi.visibility),
    aqi: num(uapi.aqi),
    aqiCategory: text(uapi.aqi_category),
    precipitationMm: num(uapi.precipitation, 0),
  };
  const alerts = (Array.isArray(uapi.alerts) ? uapi.alerts : [])
    .filter((a) => a && typeof a === 'object')
    .map((a) => ({
      title: text(a.title) || text(a.type) || '气象预警',
      type: text(a.type),
      level: text(a.level),
      text: text(a.text),
      guidance: text(a.guidance),
      publisher: text(a.publisher),
      publishTime: text(a.publish_time),
    }));
  let place = await geocode(city);
  if (!place) {
    return {
      ok: true, fetchedAt: Date.now(), source: 'uapi',
      location: { city, district: text(uapi.district), province: text(uapi.province) },
      current, alerts,
      forecast: null,
      risks: [],
      notes: ['forecast-unavailable: 城市坐标查不到，只有当前天气和官方预警'],
    };
  }
  let fc;
  try {
    const params = new URLSearchParams({
      latitude: String(place.latitude), longitude: String(place.longitude), timezone: 'auto',
      past_days: '1', forecast_days: '3',
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m',
      hourly: 'temperature_2m,apparent_temperature,precipitation,rain,snowfall,weather_code,wind_gusts_10m',
      daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,weather_code',
    });
    fc = await getJson(FORECAST_URL + '?' + params.toString(), 18000);
  } catch (error) {
    return {
      ok: true, fetchedAt: Date.now(), source: 'uapi',
      location: { city, district: text(uapi.district), province: text(uapi.province), place: place.name },
      current, alerts,
      forecast: null,
      risks: [],
      notes: ['forecast-unavailable: ' + (error && error.message ? error.message : String(error))],
    };
  }
  const hourly = fc && fc.hourly ? fc.hourly : {};
  const daily = fc && fc.daily ? fc.daily : {};
  const times = Array.isArray(hourly.time) ? hourly.time : [];
  const now = new Date();
  const start = new Date(now.getTime());
  start.setMinutes(0, 0, 0);
  const end = start.getTime() + 24 * 60 * 60 * 1000;
  let maxPrecip = 0, rainTotal = 0, maxGust = 0, snowTotal = 0;
  let minTemp = null, maxTemp = null, hasThunder = false, iceRisk = false;
  const iceHours = [];
  for (let i = 0; i < times.length; i += 1) {
    const t = new Date(times[i]).getTime();
    if (!Number.isFinite(t) || t < start.getTime() || t >= end) continue;
    const temp = num(hourly.temperature_2m && hourly.temperature_2m[i]);
    const precip = num(hourly.precipitation && hourly.precipitation[i], 0) || 0;
    const snow = num(hourly.snowfall && hourly.snowfall[i], 0) || 0;
    const gust = num(hourly.wind_gusts_10m && hourly.wind_gusts_10m[i], 0) || 0;
    const code = num(hourly.weather_code && hourly.weather_code[i], 0) || 0;
    if (precip > maxPrecip) maxPrecip = precip;
    rainTotal += precip;
    if (gust > maxGust) maxGust = gust;
    snowTotal += snow;
    if (temp !== null && (minTemp === null || temp < minTemp)) minTemp = temp;
    if (temp !== null && (maxTemp === null || temp > maxTemp)) maxTemp = temp;
    if (code >= 95) hasThunder = true;
    if (temp !== null && temp <= 0.5 && (precip >= 0.1 || snow >= 0.1)) {
      iceRisk = true;
      if (iceHours.length < 3) iceHours.push(times[i]);
    }
  }
  let todayHigh = null, todayLow = null, tomorrowHigh = null, tomorrowLow = null, dayAfterHigh = null, dayAfterLow = null;
  let temperatureTrend = null;
  const dtimes = Array.isArray(daily.time) ? daily.time : [];
  const todayKey = localDateString(now);
  let ti = dtimes.indexOf(todayKey);
  if (ti < 0) ti = 1;
  const dval = (name, i) => num(daily[name] && daily[name][i]);
  todayHigh = dval('temperature_2m_max', ti);
  todayLow = dval('temperature_2m_min', ti);
  tomorrowHigh = dval('temperature_2m_max', ti + 1);
  tomorrowLow = dval('temperature_2m_min', ti + 1);
  dayAfterHigh = dval('temperature_2m_max', ti + 2);
  dayAfterLow = dval('temperature_2m_min', ti + 2);
  if (todayHigh !== null && todayLow !== null) {
    let best = null;
    for (const offset of [1, 2]) {
      const hi = offset === 1 ? tomorrowHigh : dayAfterHigh;
      const lo = offset === 1 ? tomorrowLow : dayAfterLow;
      if (hi !== null) {
        const d = hi - todayHigh;
        if (best === null || Math.abs(d) > Math.abs(best.delta)) best = { delta: d, offset, which: 'high', from: todayHigh, to: hi };
      }
      if (lo !== null) {
        const d = lo - todayLow;
        if (best === null || Math.abs(d) > Math.abs(best.delta)) best = { delta: d, offset, which: 'low', from: todayLow, to: lo };
      }
    }
    if (best && Math.abs(best.delta) >= 5) temperatureTrend = best;
  }
  const risks = [];
  const addRisk = (code, level, title, detail) => risks.push({ code, level, title, detail });
  const coveredByOfficial = (re) => alerts.some((a) => re.test(a.title + ' ' + a.type));
  if ((rainTotal >= 50 || maxPrecip >= 20) && !coveredByOfficial(/暴雨|大暴雨|特大暴雨/)) {
    const level = rainTotal >= 100 || maxPrecip >= 35 ? 2 : 1;
    addRisk('heavy-rain', level, '暴雨风险', `未来24小时累计降雨约 ${round1(rainTotal)} 毫米，最大小时雨量约 ${round1(maxPrecip)} 毫米，注意积水与出行安全。`);
  }
  if (hasThunder && !coveredByOfficial(/雷电|雷雨|雷暴/)) {
    addRisk('thunder', 1, '雷雨提醒', '未来24小时有雷雨天气，尽量减少户外停留。');
  }
  if (maxGust >= 60 && !coveredByOfficial(/大风/)) {
    addRisk('gale', maxGust >= 90 ? 2 : 1, '大风提醒', `未来24小时阵风可达约 ${Math.round(maxGust)} 公里/小时，注意防风、远离高空坠物。`);
  }
  if (iceRisk && !coveredByOfficial(/结冰|道路结冰/)) {
    addRisk('ice', 1, '道路结冰风险', `未来24小时最低 ${round1(minTemp)}℃，有低温降水/降雪，路面可能结冰，出门慢行防滑。`);
  }
  if (maxTemp !== null && maxTemp >= 35 && !coveredByOfficial(/高温|高温橙色|高温红色/)) {
    addRisk('heat', maxTemp >= 37 ? 2 : 1, '高温提醒', `未来24小时最高约 ${round1(maxTemp)}℃，注意防暑降温。`);
  }
  if (minTemp !== null && minTemp <= -20 && !coveredByOfficial(/寒潮|严寒|低温/)) {
    addRisk('severe-cold', 1, '严寒提醒', `未来24小时最低约 ${round1(minTemp)}℃，注意防寒保暖。`);
  }
  if (temperatureTrend) {
    const delta = temperatureTrend.delta;
    const field = temperatureTrend.which === 'high' ? '最高气温' : '最低气温';
    const dir = delta < 0 ? '降低' : '升高';
    const code = delta < 0 ? 'temperature-drop' : 'temperature-rise';
    const title = delta < 0 ? '降温提醒' : '升温提醒';
    addRisk(
      code, Math.abs(delta) >= 8 ? 2 : 1, title,
      `${dayLabel(temperatureTrend.offset)}${field}将从今天约 ${round1(temperatureTrend.from)}℃ ${dir}到 ${round1(temperatureTrend.to)}℃（变化约 ${round1(Math.abs(delta))}℃），注意及时调整衣物。`,
    );
  }
  return {
    ok: true,
    fetchedAt: Date.now(),
    source: 'uapi+open-meteo',
    location: {
      city,
      district: text(uapi.district),
      province: text(uapi.province),
      place: place.name,
      admin: place.admin,
    },
    current,
    alerts,
    forecast: {
      todayHigh, todayLow, tomorrowHigh, tomorrowLow, dayAfterHigh, dayAfterLow,
      maxHourlyPrecip24h: round1(maxPrecip),
      rainTotal24h: round1(rainTotal),
      maxGust24h: round1(maxGust),
      snowTotal24h: round1(snowTotal),
      minTemp24h: round1(minTemp),
      maxTemp24h: round1(maxTemp),
      hasThunder,
      iceRisk,
      iceHours,
    },
    risks,
  };
}

module.exports = { fetchWeatherBrief };

// Manual probe: node weather-brief.js  (prints only a compact, non-address summary)
if (require.main === module) {
  fetchWeatherBrief().then((b) => {
    if (!b.ok) { console.error(b.error); process.exitCode = 1; return; }
    console.log(JSON.stringify({
      ok: b.ok, city: b.location.city, current: b.current,
      alerts: b.alerts.map((a) => a.title),
      forecast: b.forecast,
      risks: b.risks.map((r) => ({ code: r.code, level: r.level, title: r.title, detail: r.detail })),
      notes: b.notes,
    }, null, 2));
  }).catch((e) => { console.error(e); process.exitCode = 1; });
}
