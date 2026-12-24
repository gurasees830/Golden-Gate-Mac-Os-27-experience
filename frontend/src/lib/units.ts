/** Everyday unit conversion for Spotlight and Siri ("5 miles in km", "72 f to c"). */
type Unit = { kind: string; k: number; off?: number; label: string };
const U: Record<string, Unit> = {};
const add = (kind: string, k: number, label: string, names: string, off = 0) => names.split(' ').forEach((n) => (U[n.replace(/_/g, ' ')] = { kind, k, off, label }));

add('length', 1, 'm', 'm meter meters metre metres');
add('length', 1000, 'km', 'km kilometer kilometers kilometre kilometres');
add('length', 0.01, 'cm', 'cm centimeter centimeters centimetre centimetres');
add('length', 0.001, 'mm', 'mm millimeter millimeters');
add('length', 1609.344, 'mi', 'mi mile miles');
add('length', 0.9144, 'yd', 'yd yard yards');
add('length', 0.3048, 'ft', 'ft foot feet');
add('length', 0.0254, 'in', 'inch inches');
add('mass', 1, 'kg', 'kg kilo kilos kilogram kilograms');
add('mass', 0.001, 'g', 'g gram grams');
add('mass', 0.45359237, 'lb', 'lb lbs pound pounds');
add('mass', 0.028349523125, 'oz', 'oz ounce ounces');
add('mass', 6.35029318, 'st', 'stone stones');
add('mass', 1000, 't', 'tonne tonnes');
add('volume', 1, 'L', 'l liter liters litre litres');
add('volume', 0.001, 'mL', 'ml milliliter milliliters millilitre millilitres');
add('volume', 3.785411784, 'gal', 'gal gallon gallons');
add('volume', 0.2365882365, 'cups', 'cup cups');
add('volume', 0.01478676478, 'tbsp', 'tbsp tablespoon tablespoons');
add('volume', 0.00492892159, 'tsp', 'tsp teaspoon teaspoons');
add('speed', 1, 'km/h', 'km/h kmh kph');
add('speed', 1.609344, 'mph', 'mph');
add('speed', 3.6, 'm/s', 'm/s');
add('speed', 1.852, 'knots', 'knot knots');
add('data', 1, 'MB', 'mb megabyte megabytes');
add('data', 1000, 'GB', 'gb gigabyte gigabytes');
add('data', 1e6, 'TB', 'tb terabyte terabytes');
add('data', 0.001, 'KB', 'kb kilobyte kilobytes');
add('time', 1, 's', 's sec second seconds');
add('time', 60, 'min', 'min minute minutes');
add('time', 3600, 'h', 'h hr hour hours');
add('time', 86400, 'days', 'day days');
add('time', 604800, 'weeks', 'week weeks');
add('area', 1, 'm²', 'm2 sqm square_meters square_metres');
add('area', 0.09290304, 'ft²', 'ft2 sqft square_feet');
add('area', 4046.8564224, 'acres', 'acre acres');
add('area', 10000, 'ha', 'hectare hectares');
add('temp', 1, '°C', 'c celsius °c');
add('temp', 5 / 9, '°F', 'f fahrenheit °f', -32);
add('temp', 1, 'K', 'k kelvin', -273.15);

export interface Conversion {
  value: number;
  from: string;
  to: string;
  result: number;
}

export function convert(text: string): Conversion | null {
  const m = text.toLowerCase().trim().replace(/^(convert|what(?:'s| is)|how (?:much|many|far) is)\s+/, '').replace(/\?$/, '').match(/^(-?[\d.,]+)\s*([a-z°/²\s]+?)\s+(?:in|to|into|as|=)\s+([a-z°/²\s]+)$/);
  if (!m) return null;
  const v = Number(m[1].replace(/,/g, ''));
  const clean = (s: string) => s.trim().replace(/^degrees?\s+/, '').replace(/\s+/g, ' ');
  const a = U[clean(m[2])];
  const b = U[clean(m[3])];
  if (!a || !b || a.kind !== b.kind || Number.isNaN(v)) return null;
  const base = (v + (a.off ?? 0)) * a.k;
  return { value: v, from: a.label, to: b.label, result: base / b.k - (b.off ?? 0) };
}

export const tidy = (n: number) => (Math.abs(n) >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 1 }) : String(Number(n.toPrecision(5))));
