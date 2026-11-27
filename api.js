/* All network requests. None of these services needs an API key. */
(function (Skycast) {
  'use strict';

  const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
  const SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search';
  const REVERSE_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
  const TIMEOUT_MS = 12000;

  async function getJson(baseUrl, params, signal) {
    const url = `${baseUrl}?${new URLSearchParams(params)}`;

    // Abort on timeout, or when the caller cancels because a newer request replaced this one.
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal) {
      if (signal.aborted) cancel();
      signal.addEventListener('abort', cancel, { once: true });
    }
    const timer = setTimeout(cancel, TIMEOUT_MS);

    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        const error = new Error(`Request failed with status ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', cancel);
    }
  }

  async function searchPlaces(query, signal) {
    const data = await getJson(SEARCH_URL, { name: query, count: 6, language: 'en', format: 'json' }, signal);
    // The "results" field is left out entirely when nothing matches.
    return (data.results || []).map((result) => ({
      name: result.name,
      region: [result.admin1, result.country].filter((part) => part && part !== result.name).join(', '),
      latitude: result.latitude,
      longitude: result.longitude
    }));
  }

  /*
   * BigDataCloud's free endpoint is only for the device's own current position,
   * so call this with fresh browser geolocation results and nothing else.
   */
  async function nameForCurrentPosition(latitude, longitude, signal) {
    const data = await getJson(REVERSE_URL, { latitude, longitude, localityLanguage: 'en' }, signal);
    const name = data.city || data.locality || data.principalSubdivision || 'Your location';
    const region = [data.principalSubdivision, data.countryName]
      .filter((part) => part && part !== name)
      .join(', ');
    return { name, region };
  }

  async function fetchForecast(latitude, longitude, signal) {
    const data = await getJson(FORECAST_URL, {
      latitude,
      longitude,
      current: [
        'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'is_day',
        'weather_code', 'cloud_cover', 'pressure_msl', 'wind_speed_10m', 'wind_direction_10m'
      ].join(','),
      hourly: ['temperature_2m', 'precipitation_probability', 'weather_code', 'is_day'].join(','),
      daily: [
        'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'sunrise', 'sunset',
        'uv_index_max', 'precipitation_probability_max'
      ].join(','),
      timezone: 'auto',
      forecast_days: 7
    }, signal);

    if (!data.current || !data.hourly || !data.daily) {
      throw new Error('The weather service sent an incomplete response');
    }
    return data;
  }

  Skycast.api = { searchPlaces, nameForCurrentPosition, fetchForecast };
})(window.Skycast = window.Skycast || {});
