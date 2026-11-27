# Skycast: Weather Forecast Website

A web app that shows live and upcoming weather for your current location or any city.
Built with plain HTML, CSS and JavaScript. No API key, install or build step.

## Features

- **Automatic location detection** with the browser Geolocation API
- **Manual location search** with suggestions (mouse, touch or keyboard)
- **Current conditions:** temperature, feels like, humidity, wind, pressure, cloud cover, UV index, sunrise and sunset
- **Next 24 hours:** temperature curve and chance of rain
- **7-day forecast:** daily highs, lows and chance of rain
- **°C / °F** switch (wind changes between km/h and mph)
- Remembers your last location and unit choice
- Refreshes every 10 minutes while the page is visible, plus a Refresh button
- Clear messages for blocked location, no search results, offline and API errors
- Responsive layout; the main panel changes colour with the weather and time of day

## Run it

Start a local server in the project folder:

```bash
python -m http.server 8000
```

Then open <http://localhost:8000>. On Windows, use `py -m http.server 8000` if `python` is not found.

Location detection needs `localhost` or `https`, and your permission.
On later visits the app reopens your last location; press **Use my location** to detect it again.

## Publish with GitHub Pages

1. Push this folder to a GitHub repository, with `index.html` at the top level.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute or two the site is live at `https://<username>.github.io/<repository>/`.

## APIs

| Purpose | Service |
| --- | --- |
| Current, hourly and daily weather | [Open-Meteo Forecast API](https://open-meteo.com/en/docs) |
| City search | [Open-Meteo Geocoding API](https://open-meteo.com/en/docs/geocoding-api) |
| Name of the detected location | [BigDataCloud client-side reverse geocoding](https://www.bigdatacloud.com/docs/api/free-reverse-geocode-to-city-api) |

Open-Meteo's free tier is for non-commercial use and requires attribution (shown in the page footer).
BigDataCloud's free endpoint may only be called from the browser with the device's current position,
so the app never sends it searched or saved coordinates.

## Project structure

```
index.html      Page structure
styles.css      Layout, sky colours and responsive rules
js/weather.js   Weather codes, icons, units and date formatting
js/api.js       API requests and timeouts
js/app.js       Search, location detection, state and rendering
```

## Privacy

Your coordinates are sent only to the two services above to fetch the forecast and place name.
The last location and unit choice are stored in your browser.
