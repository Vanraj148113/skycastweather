/* Page behaviour: search, location detection, loading and rendering. */
(function (Skycast) {
  'use strict';

  const { api, weather } = Skycast;
  const REFRESH_MS = 10 * 60 * 1000;
  const SEARCH_DELAY_MS = 300;
  const HOUR_WIDTH = 64; // keep in sync with --hour-width in styles.css
  const CURVE_HEIGHT = 96; // keep in sync with --curve-height in styles.css
  const STORAGE = { place: 'skycast.place', units: 'skycast.units' };

  const $ = (id) => document.getElementById(id);
  const ui = {
    form: $('search-form'),
    input: $('search-input'),
    suggestions: $('suggestions'),
    locate: $('locate-btn'),
    unitButtons: document.querySelectorAll('[data-units]'),
    status: $('status'),
    statusText: $('status-text'),
    retry: $('retry-btn'),
    forecast: $('forecast'),
    now: $('now'),
    refresh: $('refresh-btn')
  };

  const state = {
    units: load(STORAGE.units) === 'imperial' ? 'imperial' : 'metric',
    place: null,      // the place currently on screen
    data: null,       // its forecast
    fetchedAt: 0,
    request: 0,       // increases with every new user intent; older results are ignored
    controller: null,
    retry: null
  };

  /* ---------- Storage (can be unavailable in private windows) ---------- */

  function load(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, value); } catch { /* the app works without it */ }
  }

  function savedPlace() {
    try {
      const place = JSON.parse(load(STORAGE.place));
      return place && weather.isNumber(place.latitude) && weather.isNumber(place.longitude) ? place : null;
    } catch {
      return null;
    }
  }

  /* ---------- Status messages ---------- */

  function showStatus(message, { isError = false, retry = null } = {}) {
    ui.status.hidden = false;
    ui.status.classList.toggle('is-error', isError);
    ui.statusText.textContent = message;
    ui.retry.hidden = !retry;
    state.retry = retry;
  }

  function hideStatus() {
    ui.status.hidden = true;
    state.retry = null;
  }

  function networkMessage(error) {
    if (navigator.onLine === false) return 'You are offline. Check your connection and try again.';
    if (error.status === 429) return 'The weather service is receiving too many requests. Wait a minute, then try again.';
    return 'The weather service could not be reached. Check your connection and try again.';
  }

  /* ---------- Loading ---------- */

  // Call at the start of every user action so that slower, older work cannot overwrite it.
  function newIntent() {
    if (state.controller) state.controller.abort();
    state.controller = new AbortController();
    state.request += 1;
    setBusy(false);
    return { id: state.request, signal: state.controller.signal };
  }

  const isStale = (intent) => intent.id !== state.request;

  function setBusy(busy) {
    ui.forecast.setAttribute('aria-busy', String(busy));
    ui.refresh.disabled = busy;
    ui.refresh.textContent = busy ? 'Loading…' : 'Refresh';
  }

  async function showPlace(place, intent = newIntent(), { quiet = false } = {}) {
    setBusy(true);
    if (!quiet) showStatus(`Loading the forecast for ${place.name}…`);

    try {
      const data = await api.fetchForecast(place.latitude, place.longitude, intent.signal);
      if (isStale(intent)) return;
      state.place = place;
      state.data = data;
      state.fetchedAt = Date.now();
      save(STORAGE.place, JSON.stringify(place));
      render();
      hideStatus();
    } catch (error) {
      if (isStale(intent)) return;
      console.error(error);
      const kept = state.data ? ` Still showing ${state.place.name}.` : '';
      showStatus(networkMessage(error) + kept, {
        isError: true,
        retry: () => showPlace(place)
      });
    } finally {
      if (!isStale(intent)) setBusy(false);
    }
  }

  /* ---------- Automatic location detection ---------- */

  function currentPosition() {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 5 * 60 * 1000
      });
    });
  }

  function locationMessage(error) {
    switch (error.code) {
      case 1: return 'Location access is blocked. Allow it in your browser settings, or search for a city above.';
      case 2: return 'Your device could not work out its location. Search for a city above, or try again.';
      case 3: return 'Finding your location took too long. Try again, or search for a city above.';
      default: return 'Your location is unavailable. Search for a city above.';
    }
  }

  async function detectLocation() {
    const intent = newIntent();
    closeSuggestions();

    if (!('geolocation' in navigator) || !window.isSecureContext) {
      showStatus('Automatic location needs a modern browser and an https or localhost address. Search for a city above.', { isError: true });
      return;
    }

    showStatus('Finding your location… Allow access if your browser asks.');

    let position;
    try {
      position = await currentPosition();
    } catch (error) {
      if (!isStale(intent)) showStatus(locationMessage(error), { isError: true, retry: detectLocation });
      return;
    }
    if (isStale(intent)) return;

    const { latitude, longitude } = position.coords;
    let label = { name: 'Your location', region: `${latitude.toFixed(2)}, ${longitude.toFixed(2)}` };
    try {
      label = await api.nameForCurrentPosition(latitude, longitude, intent.signal);
    } catch (error) {
      // A missing place name should not stop the forecast.
      console.warn('Could not name this location', error);
    }
    if (isStale(intent)) return;

    ui.input.value = '';
    await showPlace({ ...label, latitude, longitude }, intent);
  }

  /* ---------- Manual search with suggestions ---------- */

  const search = { timer: 0, controller: null, results: [], active: -1 };

  function cancelSearch() {
    clearTimeout(search.timer);
    if (search.controller) search.controller.abort();
    search.controller = null;
  }

  function closeSuggestions() {
    cancelSearch();
    search.results = [];
    search.active = -1;
    ui.suggestions.hidden = true;
    ui.suggestions.replaceChildren();
    ui.input.setAttribute('aria-expanded', 'false');
    ui.input.removeAttribute('aria-activedescendant');
  }

  function openSuggestions(items) {
    ui.suggestions.replaceChildren(...items);
    ui.suggestions.hidden = false;
    ui.input.setAttribute('aria-expanded', 'true');
  }

  function suggestionNote(text) {
    const item = element('li', 'suggestion-note', text);
    item.setAttribute('role', 'presentation');
    return item;
  }

  function renderSuggestions() {
    openSuggestions(search.results.map((place, index) => {
      const item = element('li', 'suggestion');
      item.id = `suggestion-${index}`;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', 'false');
      item.append(element('strong', '', place.name), element('span', '', place.region));
      // pointerdown would blur the input first, so prevent that and select on click.
      item.addEventListener('pointerdown', (event) => event.preventDefault());
      item.addEventListener('click', () => choose(place));
      return item;
    }));
  }

  function setActive(index) {
    const items = ui.suggestions.querySelectorAll('[role="option"]');
    if (!items.length) return;
    search.active = (index + items.length) % items.length;
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === search.active)));
    ui.input.setAttribute('aria-activedescendant', items[search.active].id);
    items[search.active].scrollIntoView({ block: 'nearest' });
  }

  function choose(place) {
    closeSuggestions();
    ui.input.value = place.name;
    ui.input.blur();
    showPlace(place);
  }

  async function runSearch(query, { pickFirst = false } = {}) {
    cancelSearch();
    const controller = new AbortController();
    search.controller = controller;
    search.results = [];
    search.active = -1;
    openSuggestions([suggestionNote('Searching…')]);

    try {
      const results = await api.searchPlaces(query, controller.signal);
      if (controller !== search.controller) return;
      if (!results.length) {
        openSuggestions([suggestionNote(`No place found for “${query}”. Check the spelling or try a nearby city.`)]);
        return;
      }
      if (pickFirst) {
        choose(results[0]);
        return;
      }
      search.results = results;
      renderSuggestions();
    } catch (error) {
      if (controller !== search.controller) return;
      console.error(error);
      openSuggestions([suggestionNote('Search failed. Check your connection and press Search again.')]);
    }
  }

  ui.input.addEventListener('input', () => {
    const query = ui.input.value.trim();
    if (query.length < 2) {
      closeSuggestions();
      return;
    }
    cancelSearch();
    // Old results no longer match the text, so Enter must not pick one of them.
    search.results = [];
    search.active = -1;
    ui.input.removeAttribute('aria-activedescendant');
    search.timer = setTimeout(() => runSearch(query), SEARCH_DELAY_MS);
  });

  ui.input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!search.results.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(search.active === -1 && step === -1 ? search.results.length - 1 : search.active + step);
    } else if (event.key === 'Escape') {
      closeSuggestions();
    }
  });

  ui.form.addEventListener('submit', (event) => {
    event.preventDefault();
    const query = ui.input.value.trim();
    if (query.length < 2) {
      openSuggestions([suggestionNote('Type at least two letters of a city name.')]);
      ui.input.focus();
      return;
    }
    const picked = search.results[search.active] || search.results[0];
    if (picked) choose(picked);
    else runSearch(query, { pickFirst: true });
  });

  document.addEventListener('pointerdown', (event) => {
    if (!ui.form.contains(event.target)) closeSuggestions();
  });

  ui.form.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !ui.form.contains(event.relatedTarget)) closeSuggestions();
  });

  /* ---------- Rendering ---------- */

  // textContent keeps text from the APIs from ever being treated as HTML.
  function element(tag, className = '', text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  // A value with a label that only screen readers hear.
  function labelled(className, label, value) {
    const node = element('span', className);
    node.append(element('span', 'visually-hidden', `${label} `), value);
    return node;
  }

  function iconNode(code, isDay, label) {
    const node = element('span', 'icon');
    node.innerHTML = weather.icon(code, isDay);
    if (label) {
      node.setAttribute('role', 'img');
      node.setAttribute('aria-label', label);
      node.title = label;
    }
    return node;
  }

  function render() {
    ui.forecast.hidden = false;
    renderNow();
    renderHourly();
    renderDaily();
  }

  function renderNow() {
    const { current, daily } = state.data;
    const { units, place } = state;
    const isDay = current.is_day === 1;

    ui.now.dataset.sky = weather.skyTheme(current.weather_code, isDay);
    $('place-name').textContent = place.name;
    $('place-region').textContent = place.region;
    $('now-icon').innerHTML = weather.icon(current.weather_code, isDay);
    $('now-temp').textContent = weather.temp(current.temperature_2m, units) + (units === 'imperial' ? 'F' : 'C');
    $('now-condition').textContent = weather.describe(current.weather_code).label;
    $('now-feels').textContent =
      `Feels like ${weather.temp(current.apparent_temperature, units)}. ` +
      `High ${weather.temp(daily.temperature_2m_max[0], units)}, low ${weather.temp(daily.temperature_2m_min[0], units)}.`;

    const uv = daily.uv_index_max[0];
    const details = [
      ['Humidity', weather.percent(current.relative_humidity_2m)],
      ['Wind', `${weather.wind(current.wind_speed_10m, units)} ${weather.compass(current.wind_direction_10m)}`.trim()],
      ['Chance of rain today', weather.percent(daily.precipitation_probability_max[0])],
      ['Cloud cover', weather.percent(current.cloud_cover)],
      ['Pressure', weather.isNumber(current.pressure_msl) ? `${Math.round(current.pressure_msl)} hPa` : '–'],
      ['Highest UV index today', weather.isNumber(uv) ? String(Math.round(uv)) : '–'],
      ['Sunrise', weather.clockLabel(daily.sunrise[0])],
      ['Sunset', weather.clockLabel(daily.sunset[0])]
    ];
    $('details').replaceChildren(...details.map(([term, value]) => {
      const group = element('div');
      group.append(element('dt', '', term), element('dd', '', value));
      return group;
    }));

    $('updated').textContent =
      `${weather.longDate(current.time)}. Conditions as of ${weather.clockLabel(current.time)} local time.`;
  }

  function renderHourly() {
    const { hourly, current } = state.data;
    // Start with the hour that is in progress at the searched place.
    const currentHour = current.time.slice(0, 13);
    const start = Math.max(0, hourly.time.findIndex((time) => time.slice(0, 13) >= currentHour));
    const hours = hourly.time.slice(start, start + 24).map((time, offset) => {
      const i = start + offset;
      // The "Now" column uses the live reading so that it matches the main panel.
      const source = offset === 0 ? current : null;
      return {
        time,
        temp: source ? source.temperature_2m : hourly.temperature_2m[i],
        rain: hourly.precipitation_probability[i],
        code: source ? source.weather_code : hourly.weather_code[i],
        isDay: (source ? source.is_day : hourly.is_day[i]) === 1
      };
    });

    const temps = hours.map((hour) => hour.temp).filter(weather.isNumber);
    const min = Math.min(...temps);
    const span = Math.max(...temps) - min || 1;
    // Vertical position of each point, leaving room above for its label.
    const yFor = (value) => CURVE_HEIGHT - 12 - ((value - min) / span) * (CURVE_HEIGHT - 44);

    $('hourly').replaceChildren(...hours.map((hour, index) => {
      const item = element('li', 'hour');
      const plot = element('div', 'hour-plot');
      const value = element('span', 'hour-temp', weather.temp(hour.temp, state.units));
      if (weather.isNumber(hour.temp)) value.style.top = `${yFor(hour.temp) - 28}px`;
      plot.append(value);

      const rain = element('div', 'hour-rain');
      const bar = element('span', 'rain-bar');
      const fill = element('span');
      fill.style.height = `${weather.isNumber(hour.rain) ? hour.rain : 0}%`;
      bar.append(fill);
      rain.append(bar, labelled('', 'Chance of rain', weather.percent(hour.rain)));
      rain.title = 'Chance of rain';

      item.append(
        element('span', 'hour-time', index === 0 ? 'Now' : weather.hourLabel(hour.time)),
        iconNode(hour.code, hour.isDay, weather.describe(hour.code).label),
        plot,
        rain
      );
      return item;
    }));

    const points = hours
      .map((hour, i) => (weather.isNumber(hour.temp) ? [i * HOUR_WIDTH + HOUR_WIDTH / 2, yFor(hour.temp)] : null))
      .filter(Boolean);
    const curve = $('hourly-curve');
    curve.setAttribute('width', hours.length * HOUR_WIDTH);
    curve.setAttribute('height', CURVE_HEIGHT);
    curve.innerHTML =
      `<polyline points="${points.map((p) => p.join(',')).join(' ')}"/>` +
      points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5"/>`).join('');
  }

  function renderDaily() {
    const { daily, current } = state.data;
    const lows = daily.temperature_2m_min.filter(weather.isNumber);
    const highs = daily.temperature_2m_max.filter(weather.isNumber);
    const weekMin = Math.min(...lows);
    const weekSpan = Math.max(...highs) - weekMin || 1;
    const position = (value) => Math.min(100, Math.max(0, ((value - weekMin) / weekSpan) * 100));

    $('daily').replaceChildren(...daily.time.map((date, i) => {
      const low = daily.temperature_2m_min[i];
      const high = daily.temperature_2m_max[i];
      const code = daily.weather_code[i];
      const item = element('li', 'day');

      const range = element('span', 'range');
      range.setAttribute('aria-hidden', 'true');
      if (weather.isNumber(low) && weather.isNumber(high)) {
        // Clipping a full-width gradient keeps one colour scale across the whole week.
        const fill = element('span', 'range-fill');
        fill.style.clipPath = `inset(0 ${100 - position(high)}% 0 ${position(low)}% round 4px)`;
        range.append(fill);
      }
      if (i === 0 && weather.isNumber(current.temperature_2m)) {
        const marker = element('span', 'range-now');
        marker.style.left = `${position(current.temperature_2m)}%`;
        range.append(marker);
      }

      const name = element('span', 'day-name', i === 0 ? 'Today' : weather.weekday(date));
      name.title = weather.longDate(date);

      const rain = labelled('day-rain', 'Chance of rain', weather.percent(daily.precipitation_probability_max[i]));
      rain.title = 'Chance of rain';

      item.append(
        name,
        iconNode(code, true, weather.describe(code).label),
        rain,
        labelled('day-low', 'Low', weather.temp(low, state.units)),
        range,
        labelled('day-high', 'High', weather.temp(high, state.units))
      );
      return item;
    }));
  }

  /* ---------- Controls ---------- */

  function setUnits(units) {
    state.units = units;
    save(STORAGE.units, units);
    ui.unitButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.units === units));
    });
    if (state.data) render();
  }

  // Keep the forecast current while the page is open.
  function refreshIfOld() {
    const isOld = Date.now() - state.fetchedAt >= REFRESH_MS;
    const isIdle = ui.forecast.getAttribute('aria-busy') !== 'true' && ui.status.hidden;
    const hadError = ui.status.classList.contains('is-error');
    if (state.place && isOld && (isIdle || hadError) && !document.hidden) {
      showPlace(state.place, newIntent(), { quiet: true });
    }
  }

  ui.locate.addEventListener('click', detectLocation);
  ui.refresh.addEventListener('click', () => state.place && showPlace(state.place));
  ui.retry.addEventListener('click', () => state.retry && state.retry());
  ui.unitButtons.forEach((button) => {
    button.addEventListener('click', () => setUnits(button.dataset.units));
  });
  document.addEventListener('visibilitychange', refreshIfOld);
  window.addEventListener('online', refreshIfOld);
  setInterval(refreshIfOld, 60 * 1000);

  /* ---------- Start ---------- */

  setUnits(state.units);
  const remembered = savedPlace();
  if (remembered) showPlace(remembered);
  else detectLocation();
})(window.Skycast);
