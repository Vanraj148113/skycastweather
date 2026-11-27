/* Weather codes, icons, unit conversion and date formatting. No network or page access. */
(function (Skycast) {
  'use strict';

  // WMO weather interpretation codes, as returned by Open-Meteo.
  const CODES = {
    0: ['Clear sky', 'clear'],
    1: ['Mainly clear', 'clear'],
    2: ['Partly cloudy', 'partly'],
    3: ['Overcast', 'cloudy'],
    45: ['Fog', 'fog'],
    48: ['Freezing fog', 'fog'],
    51: ['Light drizzle', 'drizzle'],
    53: ['Drizzle', 'drizzle'],
    55: ['Heavy drizzle', 'drizzle'],
    56: ['Light freezing drizzle', 'drizzle'],
    57: ['Freezing drizzle', 'drizzle'],
    61: ['Light rain', 'rain'],
    63: ['Rain', 'rain'],
    65: ['Heavy rain', 'rain'],
    66: ['Light freezing rain', 'rain'],
    67: ['Freezing rain', 'rain'],
    71: ['Light snow', 'snow'],
    73: ['Snow', 'snow'],
    75: ['Heavy snow', 'snow'],
    77: ['Snow grains', 'snow'],
    80: ['Light showers', 'rain'],
    81: ['Showers', 'rain'],
    82: ['Violent showers', 'rain'],
    85: ['Light snow showers', 'snow'],
    86: ['Heavy snow showers', 'snow'],
    95: ['Thunderstorm', 'storm'],
    96: ['Thunderstorm with hail', 'storm'],
    99: ['Thunderstorm with heavy hail', 'storm']
  };

  function describe(code) {
    const [label, kind] = CODES[code] || ['Unknown conditions', 'cloudy'];
    return { label, kind };
  }

  // Which background the "now" panel should use.
  function skyTheme(code, isDay) {
    const { kind } = describe(code);
    if (kind === 'storm') return 'storm';
    if (kind === 'rain' || kind === 'drizzle') return 'rain';
    if (kind === 'snow') return 'snow';
    if (!isDay) return 'night';
    if (kind === 'cloudy' || kind === 'fog') return 'cloudy';
    return 'clear';
  }

  const SUN = '<circle cx="32" cy="32" r="13" fill="#f6b73c"/>' +
    '<path d="M32 6v8M32 50v8M6 32h8M50 32h8M13.6 13.6l5.7 5.7M44.7 44.7l5.7 5.7M13.6 50.4l5.7-5.7M44.7 19.3l5.7-5.7" stroke="#f6b73c" stroke-width="4" stroke-linecap="round"/>';
  const MOON = '<path d="M40 10a23 23 0 1 0 14 36A19 19 0 0 1 40 10z" fill="#f3dc8b"/>';
  const cloud = (dx, dy, fill) =>
    `<path transform="translate(${dx} ${dy})" d="M18 48a11 11 0 0 1-1-22 15 15 0 0 1 29-3 12.5 12.5 0 0 1 1 25z" fill="${fill}" stroke="#7f93ab" stroke-width="2" stroke-linejoin="round"/>`;
  const smallSun = '<circle cx="43" cy="21" r="11" fill="#f6b73c"/>';
  const smallMoon = '<path d="M45 7a14 14 0 1 0 12 20 12 12 0 0 1-12-20z" fill="#f3dc8b"/>';

  function iconShapes(kind, isDay) {
    switch (kind) {
      case 'clear':
        return isDay ? SUN : MOON;
      case 'partly':
        return (isDay ? smallSun : smallMoon) + cloud(-3, 6, '#f1f5f9');
      case 'cloudy':
        return cloud(8, -7, '#b9c6d6') + cloud(-3, 6, '#f1f5f9');
      case 'fog':
        return cloud(0, -9, '#e2e8f0') +
          '<path d="M12 47h40M18 55h30" stroke="#9fb0c4" stroke-width="4" stroke-linecap="round"/>';
      case 'drizzle':
        return cloud(0, -8, '#e2e8f0') +
          '<path d="M22 47v3M32 52v3M42 47v3" stroke="#46a6e8" stroke-width="4" stroke-linecap="round"/>';
      case 'rain':
        return cloud(0, -8, '#cbd5e1') +
          '<path d="M23 46l-4 12M34 46l-4 12M45 46l-4 12" stroke="#46a6e8" stroke-width="4" stroke-linecap="round"/>';
      case 'snow':
        return cloud(0, -8, '#e2e8f0') +
          '<g fill="#8ccdf5"><circle cx="21" cy="48" r="3"/><circle cx="32" cy="56" r="3"/><circle cx="43" cy="48" r="3"/></g>';
      case 'storm':
        return cloud(0, -8, '#aab8ca') +
          '<path d="M34 38l-11 15h8l-3 10 13-16h-8l5-9z" fill="#f6b73c"/>';
      default:
        return cloud(0, 0, '#e2e8f0');
    }
  }

  // Returns SVG markup built only from the constants above, never from API text.
  function icon(code, isDay) {
    const { kind } = describe(code);
    return `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">${iconShapes(kind, isDay)}</svg>`;
  }

  const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
  const MISSING = '–';

  // The API is always queried in metric units; conversion happens here for display.
  const toTemp = (celsius, units) => (units === 'imperial' ? celsius * 9 / 5 + 32 : celsius);

  function temp(celsius, units) {
    return isNumber(celsius) ? `${Math.round(toTemp(celsius, units))}°` : MISSING;
  }

  function wind(kmh, units) {
    if (!isNumber(kmh)) return MISSING;
    return units === 'imperial' ? `${Math.round(kmh * 0.621371)} mph` : `${Math.round(kmh)} km/h`;
  }

  function percent(value) {
    return isNumber(value) ? `${Math.round(value)}%` : MISSING;
  }

  function compass(degrees) {
    if (!isNumber(degrees)) return '';
    const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return points[Math.round(degrees / 45) % 8];
  }

  /*
   * Open-Meteo returns times such as "2026-11-27T19:15" in the searched place's
   * local time. Read them as UTC and format as UTC so the viewer's own time zone
   * never shifts them.
   */
  function asUtc(isoLocal) {
    const [date, time = '00:00'] = isoLocal.split('T');
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    return new Date(Date.UTC(year, month - 1, day, hour, minute));
  }

  const format = (options) => {
    const formatter = new Intl.DateTimeFormat('en-IN', { ...options, timeZone: 'UTC' });
    return (iso) => (iso ? formatter.format(asUtc(iso)) : MISSING);
  };

  Skycast.weather = {
    describe,
    skyTheme,
    icon,
    isNumber,
    toTemp,
    temp,
    wind,
    percent,
    compass,
    hourLabel: format({ hour: 'numeric', hour12: true }),
    clockLabel: format({ hour: 'numeric', minute: '2-digit', hour12: true }),
    weekday: format({ weekday: 'short' }),
    longDate: format({ weekday: 'long', day: 'numeric', month: 'long' })
  };
})(window.Skycast = window.Skycast || {});
