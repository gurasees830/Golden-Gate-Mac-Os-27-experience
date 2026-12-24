import { isOffline } from './network';
import { useSettings } from '../stores/settings';

/** Live weather and places from Open-Meteo, shared by Siri, the widgets and Live Activities. */
export interface Place {
  name: string;
  country: string;
  lat: number;
  lon: number;
}
export interface Forecast {
  place: Place;
  zone: string;
  temp: number;
  feels: number;
  code: number;
  isDay: boolean;
  wind: number;
  humidity: number;
  days: { date: string; code: number; max: number; min: number; rain: number }[];
  hours: { time: string; temp: number; code: number }[];
}

export const WX_LABEL: Record<number, string> = {
  0: 'Clear', 1: 'Mostly Clear', 2: 'Partly Cloudy', 3: 'Cloudy', 45: 'Foggy', 48: 'Freezing Fog', 51: 'Light Drizzle', 53: 'Drizzle', 55: 'Heavy Drizzle', 56: 'Freezing Drizzle', 57: 'Freezing Drizzle', 61: 'Light Rain', 63: 'Rain', 65: 'Heavy Rain', 66: 'Freezing Rain', 67: 'Freezing Rain', 71: 'Light Snow', 73: 'Snow', 75: 'Heavy Snow', 77: 'Snow Grains', 80: 'Showers', 81: 'Showers', 82: 'Heavy Showers', 85: 'Snow Showers', 86: 'Snow Showers', 95: 'Thunderstorms', 96: 'Thunderstorms', 99: 'Thunderstorms',
};
export function wxEmoji(code: number, day = true): string {
  if (code === 0 || code === 1) return day ? '☀️' : '🌙';
  if (code === 2) return day ? '⛅' : '☁️';
  if (code === 3) return '☁️';
  if (code < 50) return '🌫️';
  if (code < 58) return '🌦️';
  if (code < 70 || (code >= 80 && code < 85)) return '🌧️';
  if (code < 80 || code < 90) return '❄️';
  return '⛈️';
}

type CityRow = [name: string, country: string, lat: number, lon: number, population: number];
let cities: Promise<CityRow[]> | null = null;
export const cityList = (): Promise<CityRow[]> => (cities ??= fetch('./data/cities.json').then((r) => r.json() as Promise<CityRow[]>).catch(() => []));

const ALIAS: Record<string, string> = { bombay: 'mumbai', nyc: 'new york city', 'new york': 'new york city', sf: 'san francisco', la: 'los angeles', bangalore: 'bengaluru', calcutta: 'kolkata', madras: 'chennai', delhi: 'delhi', 'new delhi': 'delhi' };

/** The biggest city whose name matches. */
export async function findCity(name: string): Promise<Place | null> {
  const q0 = name.toLowerCase().replace(/[^\p{L}\s'-]/gu, '').trim();
  const q = ALIAS[q0] ?? q0;
  if (!q) return null;
  const list = await cityList();
  const hit = list.find((c) => c[0].toLowerCase() === q) ?? list.find((c) => c[0].toLowerCase() === q0) ?? list.find((c) => c[0].toLowerCase().startsWith(q) && q.length > 3);
  return hit ? { name: hit[0], country: hit[1], lat: hit[2], lon: hit[3] } : null;
}

/** A sensible default place without asking for the location: the city in the computer's time zone. */
export async function homeCity(): Promise<Place> {
  const chosen = useSettings.getState().region.homeCity;
  if (chosen) return chosen;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  // India has a single time zone, named after Kolkata
  const guess = /Calcutta|Kolkata/.test(zone) ? 'Mumbai' : zone.split('/').pop()!.replace(/_/g, ' ');
  return (await findCity(guess)) ?? { name: 'Mumbai', country: 'IN', lat: 19.0728, lon: 72.8826 };
}

const cache = new Map<string, { at: number; f: Forecast }>();

export async function getForecast(place: Place): Promise<Forecast | null> {
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 600000) return hit.f;
  if (isOffline()) return hit?.f ?? null;
  try {
    const r = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`,
      { signal: AbortSignal.timeout(7000) },
    );
    if (!r.ok) return hit?.f ?? null;
    const j = await r.json();
    const f: Forecast = {
      place,
      zone: j.timezone,
      temp: j.current.temperature_2m,
      feels: j.current.apparent_temperature,
      code: j.current.weather_code,
      isDay: !!j.current.is_day,
      wind: j.current.wind_speed_10m,
      humidity: j.current.relative_humidity_2m,
      days: j.daily.time.map((d: string, i: number) => ({ date: d, code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i], rain: j.daily.precipitation_probability_max[i] ?? 0 })),
      hours: j.hourly.time.map((t: string, i: number) => ({ time: t, temp: j.hourly.temperature_2m[i], code: j.hourly.weather_code[i] })).filter((h: { time: string }) => h.time >= j.current.time.slice(0, 13)).slice(0, 12),
    };
    cache.set(key, { at: Date.now(), f });
    return f;
  } catch {
    return hit?.f ?? null;
  }
}

export const showTemp = (c: number, unit: 'C' | 'F') => `${Math.round(unit === 'F' ? c * 1.8 + 32 : c)}°`;

const ZONE_ALIAS: Record<string, string> = {
  mumbai: 'Asia/Kolkata', bombay: 'Asia/Kolkata', delhi: 'Asia/Kolkata', 'new delhi': 'Asia/Kolkata', bangalore: 'Asia/Kolkata', bengaluru: 'Asia/Kolkata', chennai: 'Asia/Kolkata', kolkata: 'Asia/Kolkata', india: 'Asia/Kolkata', 'san francisco': 'America/Los_Angeles', california: 'America/Los_Angeles', seattle: 'America/Los_Angeles', cupertino: 'America/Los_Angeles', la: 'America/Los_Angeles', nyc: 'America/New_York', 'new york city': 'America/New_York', boston: 'America/New_York', washington: 'America/New_York', miami: 'America/New_York', beijing: 'Asia/Shanghai', china: 'Asia/Shanghai', japan: 'Asia/Tokyo', osaka: 'Asia/Tokyo', uk: 'Europe/London', england: 'Europe/London', germany: 'Europe/Berlin', munich: 'Europe/Berlin', france: 'Europe/Paris', spain: 'Europe/Madrid', barcelona: 'Europe/Madrid', italy: 'Europe/Rome', milan: 'Europe/Rome', uae: 'Asia/Dubai', 'abu dhabi': 'Asia/Dubai', korea: 'Asia/Seoul', houston: 'America/Chicago', dallas: 'America/Chicago', texas: 'America/Chicago',
};

/** IANA time zone for a place name, or null. */
export async function zoneFor(name: string): Promise<{ zone: string; name: string } | null> {
  const q = name.toLowerCase().replace(/[^\p{L}\s]/gu, '').trim();
  const nice = q.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
  if (ZONE_ALIAS[q]) return { zone: ZONE_ALIAS[q], name: nice };
  const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  const hit = all.find((z) => z.split('/').pop()!.replace(/_/g, ' ').toLowerCase() === q);
  if (hit) return { zone: hit, name: nice };
  const city = await findCity(q);
  const f = city && (await getForecast(city));
  return f ? { zone: f.zone, name: city!.name } : null;
}
