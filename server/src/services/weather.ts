import type {
  GeocodingResult,
  TempUnit,
  WeatherDailyForecast,
  WeatherHourlyPoint,
  WeatherSnapshot,
} from '@tansu/shared';

interface CacheEntry {
  expiresAt: number;
  data: WeatherSnapshot;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const weatherCache = new Map<string, CacheEntry>();

const WMO_LABELS = new Map<number, string>([
  [0, 'Clear sky'],
  [1, 'Mainly clear'],
  [2, 'Partly cloudy'],
  [3, 'Overcast'],
  [45, 'Fog'],
  [48, 'Rime fog'],
  [51, 'Light drizzle'],
  [53, 'Drizzle'],
  [55, 'Dense drizzle'],
  [56, 'Freezing drizzle'],
  [57, 'Heavy freezing drizzle'],
  [61, 'Light rain'],
  [63, 'Rain'],
  [65, 'Heavy rain'],
  [66, 'Freezing rain'],
  [67, 'Heavy freezing rain'],
  [71, 'Light snow'],
  [73, 'Snow'],
  [75, 'Heavy snow'],
  [77, 'Snow grains'],
  [80, 'Light showers'],
  [81, 'Rain showers'],
  [82, 'Heavy showers'],
  [85, 'Snow showers'],
  [86, 'Heavy snow showers'],
  [95, 'Thunderstorm'],
  [96, 'Thunderstorm with hail'],
  [99, 'Severe thunderstorm'],
]);

function wmoToCondition(code: number): string {
  return WMO_LABELS.get(code) ?? 'Variable';
}

function isRainCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 86) || code >= 95;
}

export async function searchLocations(
  query: string
): Promise<GeocodingResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', q);
  url.searchParams.set('count', '6');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Open-Meteo geocoding error (${res.status})`);
  }

  const json = (await res.json()) as {
    results?: Array<{
      id: number;
      name: string;
      country?: string;
      admin1?: string;
      latitude: number;
      longitude: number;
    }>;
  };

  return (json.results ?? []).map((item) => {
    const parts = [item.name, item.admin1, item.country].filter(Boolean);
    return {
      id: item.id,
      name: item.name,
      country: item.country,
      admin1: item.admin1,
      latitude: item.latitude,
      longitude: item.longitude,
      label: parts.join(', '),
    };
  });
}

export async function getWeather(params: {
  locationName: string;
  latitude: number;
  longitude: number;
  unit: TempUnit;
  forecastDays?: number;
}): Promise<WeatherSnapshot> {
  const days = Math.min(Math.max(params.forecastDays ?? 7, 1), 14);
  const cacheKey = `${params.latitude.toFixed(2)}:${params.longitude.toFixed(2)}:${params.unit}:${days}`;
  const cached = weatherCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      location_name: params.locationName,
    };
  }

  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(params.latitude));
  url.searchParams.set('longitude', String(params.longitude));
  url.searchParams.set(
    'current',
    'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m'
  );
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum'
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,precipitation_probability,precipitation,weather_code'
  );
  url.searchParams.set('forecast_days', String(days));
  url.searchParams.set('timezone', 'auto');
  if (params.unit === 'F') {
    url.searchParams.set('temperature_unit', 'fahrenheit');
    url.searchParams.set('wind_speed_unit', 'mph');
  } else {
    url.searchParams.set('temperature_unit', 'celsius');
    url.searchParams.set('wind_speed_unit', 'kmh');
  }

  try {
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`Open-Meteo forecast error (${res.status})`);
    }
    const data = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        precipitation?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
        precipitation_sum?: number[];
      };
      hourly?: {
        time?: string[];
        temperature_2m?: number[];
        precipitation_probability?: number[];
        precipitation?: number[];
        weather_code?: number[];
      };
    };

    const current = data.current ?? {};
    const dailyRaw = data.daily ?? {};
    const times = dailyRaw.time ?? [];

    const daily: WeatherDailyForecast[] = times.map((date, idx) => {
      const code = Number(dailyRaw.weather_code?.[idx] ?? 0);
      const prob = Number(dailyRaw.precipitation_probability_max?.[idx] ?? 0);
      const sumMm = Math.max(
        0,
        Math.round(Number(dailyRaw.precipitation_sum?.[idx] ?? 0) * 10) / 10
      );
      return {
        date,
        temp_max: Math.round(Number(dailyRaw.temperature_2m_max?.[idx] ?? 20)),
        temp_min: Math.round(Number(dailyRaw.temperature_2m_min?.[idx] ?? 12)),
        precipitation_prob: prob,
        precipitation_sum_mm: sumMm,
        weather_code: code,
        condition: wmoToCondition(code),
        is_rainy: isRainCode(code) || prob >= 45 || sumMm >= 0.5,
      };
    });

    const todayDate = daily[0]?.date ?? data.hourly?.time?.[0]?.slice(0, 10);
    const hourlyRaw = data.hourly ?? {};
    const hourlyTimes = hourlyRaw.time ?? [];
    const hourly: WeatherHourlyPoint[] = [];

    for (let i = 0; i < hourlyTimes.length; i += 1) {
      const t = hourlyTimes[i];
      if (!t) continue;
      if (todayDate && !t.startsWith(todayDate)) {
        if (hourly.length > 0) break;
        continue;
      }
      const hourMatch = /T(\d{2}):/.exec(t);
      const hour = hourMatch ? Number(hourMatch[1]) : hourly.length;
      if (hour < 0 || hour > 23) continue;
      hourly.push({
        time: t,
        hour,
        temperature: Math.round(Number(hourlyRaw.temperature_2m?.[i] ?? 18) * 10) / 10,
        precipitation_mm: Math.max(
          0,
          Math.round(Number(hourlyRaw.precipitation?.[i] ?? 0) * 10) / 10
        ),
        precipitation_prob: Math.min(
          100,
          Math.max(0, Math.round(Number(hourlyRaw.precipitation_probability?.[i] ?? 0)))
        ),
        weather_code: Math.round(Number(hourlyRaw.weather_code?.[i] ?? 0)),
      });
    }

    const temp = Math.round(Number(current.temperature_2m ?? daily[0]?.temp_max ?? 18));
    const apparent = Math.round(Number(current.apparent_temperature ?? temp));
    const code = Number(current.weather_code ?? daily[0]?.weather_code ?? 0);
    const precipMm = Number(current.precipitation ?? 0);
    const precipSumMm =
      daily[0]?.precipitation_sum_mm ??
      Math.round(hourly.reduce((acc, h) => acc + h.precipitation_mm, 0) * 10) / 10;
    const precipProb = daily[0]?.precipitation_prob ?? (precipMm > 0 ? 80 : 0);
    const windSpeed = Math.round(Number(current.wind_speed_10m ?? 8));
    const tempMin = daily[0]?.temp_min ?? temp - 4;
    const tempMax = daily[0]?.temp_max ?? temp + 3;

    const coldThreshold = params.unit === 'F' ? 54 : 12;
    const hotThreshold = params.unit === 'F' ? 79 : 26;
    const windThreshold = params.unit === 'F' ? 16 : 25;

    const snapshot: WeatherSnapshot = {
      location_name: params.locationName,
      latitude: params.latitude,
      longitude: params.longitude,
      unit: params.unit,
      temperature: temp,
      apparent_temperature: apparent,
      temp_min: tempMin,
      temp_max: tempMax,
      precipitation_mm: precipMm,
      precipitation_prob: precipProb,
      precipitation_sum_mm: precipSumMm,
      wind_speed: windSpeed,
      weather_code: code,
      condition: wmoToCondition(code),
      is_rainy:
        isRainCode(code) || precipMm > 0.2 || precipSumMm >= 0.5 || precipProb >= 45,
      is_cold: temp <= coldThreshold || tempMin <= coldThreshold - 3,
      is_hot: temp >= hotThreshold,
      is_windy: windSpeed >= windThreshold,
      fetched_at: new Date().toISOString(),
      daily,
      hourly,
    };

    weatherCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      data: snapshot,
    });

    return snapshot;
  } catch (err) {
    if (cached) {
      return cached.data;
    }
    const fallbackTemp = params.unit === 'F' ? 64 : 18;
    return {
      location_name: params.locationName,
      latitude: params.latitude,
      longitude: params.longitude,
      unit: params.unit,
      temperature: fallbackTemp,
      apparent_temperature: fallbackTemp,
      temp_min: fallbackTemp - 4,
      temp_max: fallbackTemp + 3,
      precipitation_mm: 0,
      precipitation_prob: 10,
      precipitation_sum_mm: 0,
      wind_speed: 8,
      weather_code: 2,
      condition: 'Mild (offline estimate)',
      is_rainy: false,
      is_cold: false,
      is_hot: false,
      is_windy: false,
      fetched_at: new Date().toISOString(),
      daily: [],
      hourly: [],
    };
  }
}
