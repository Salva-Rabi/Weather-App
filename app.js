/* ════════════════════════════════════════════
   SKYPULSE WEATHER APP — app.js (Fully Functional)
   ════════════════════════════════════════════ */

'use strict';

// ─── CONFIG ────────────────────────────────────────────────────────────────
// Using Open-Meteo (No API key required, publicly safe and fully functional)
const BASE_URL = 'https://api.open-meteo.com/v1/forecast';
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';

// ─── STATE ─────────────────────────────────────────────────────────────────
let currentUnit = 'metric';   // 'metric' (°C) | 'imperial' (°F)
let lastData    = null;        // cached API response for unit toggling
let rainAnimId  = null;        // requestAnimationFrame ID for rain canvas


// ─── DOM REFERENCES ────────────────────────────────────────────────────────
const cityInput   = document.getElementById('city-input');
const searchBtn   = document.getElementById('search-btn');
const geoBtn      = document.getElementById('geo-btn');
const btnMetric   = document.getElementById('btn-metric');
const btnImperial = document.getElementById('btn-imperial');
const cardSlot    = document.getElementById('weather-card');
const rainCanvas  = document.getElementById('rain-canvas');


// ─── INIT ──────────────────────────────────────────────────────────────────
searchBtn.addEventListener('click', searchWeather);
geoBtn.addEventListener('click', getGeoWeather);
btnMetric.addEventListener('click',   () => setUnit('metric'));
btnImperial.addEventListener('click', () => setUnit('imperial'));

cityInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') searchWeather();
});


// ════════════════════════════════════════════
// UNIT TOGGLE
// ════════════════════════════════════════════
function setUnit(unit) {
  currentUnit = unit;
  btnMetric.classList.toggle('active',   unit === 'metric');
  btnImperial.classList.toggle('active', unit === 'imperial');
  if (lastData) renderWeather(lastData);   // re-render with new unit
}


// ════════════════════════════════════════════
// SEARCH
// ════════════════════════════════════════════
function searchWeather() {
  const city = cityInput.value.trim();
  if (!city) {
    shakeInput();
    return;
  }
  fetchWeather(`q=${encodeURIComponent(city)}`);
}


// ════════════════════════════════════════════
// GEOLOCATION
// ════════════════════════════════════════════
function getGeoWeather() {
  if (!navigator.geolocation) {
    showError('Geolocation is not supported by your browser.');
    return;
  }

  showLoader('Getting your location…');

  navigator.geolocation.getCurrentPosition(
    position => {
      const { latitude: lat, longitude: lon } = position.coords;
      fetchWeather(`lat=${lat}&lon=${lon}`);
    },
    () => {
      showError('Location access was denied. Please search by city name instead.');
    },
    { timeout: 10000 }
  );
}


// ════════════════════════════════════════════
// API FETCH & TRANSLATION
// ════════════════════════════════════════════
async function fetchWeather(query) {
  showLoader();

  try {
    let lat, lon, cityName = 'Your Location', countryCode = 'US';

    // Parse the query parameter string
    if (query.startsWith('q=')) {
      const targetCity = decodeURIComponent(query.split('=')[1]);
      const geoRes = await fetch(`${GEO_URL}?name=${encodeURIComponent(targetCity)}&count=1&language=en&format=json`);
      const geoData = await geoRes.json();

      // EXPLICIT INVALID CITY CHECK
      if (!geoData.results || geoData.results.length === 0) {
        showError('Invalid City Name. Please check the spelling and try again.');
        return;
      }

      const match = geoData.results[0];
      lat = match.latitude;
      lon = match.longitude;
      cityName = match.name;
      countryCode = match.country_code || 'US';
    } else {
      const params = new URLSearchParams(query);
      lat = params.get('lat');
      lon = params.get('lon');
    }

    // Call Open-Meteo API
    const weatherParams = new URLSearchParams({
      latitude: lat,
      longitude: lon,
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,pressure_msl,surface_pressure,wind_speed_10m,cloud_cover,visibility',
      daily: 'sunrise,sunset',
      timezone: 'auto',
      wind_speed_unit: currentUnit === 'metric' ? 'ms' : 'mph',
      temperature_unit: currentUnit === 'metric' ? 'celsius' : 'fahrenheit'
    });

    const response = await fetch(`${BASE_URL}?${weatherParams.toString()}`);
    const data = await response.json();

    if (!data.current) {
      showError('Something went wrong matching weather codes. Please try again.');
      return;
    }

    // Translate Open-Meteo weather codes to expected OpenWeatherMap schemas
    const wmMapping = mapWmoToOwm(data.current.weather_code);

    // Reconstruct payload structure to match OpenWeatherMap conventions exactly
    const simulatedOwmData = {
      cod: 200,
      name: cityName,
      timezone: data.utc_offset_seconds || 0,
      main: {
        temp: data.current.temperature_2m,
        feels_like: data.current.apparent_temperature,
        humidity: data.current.relative_humidity_2m,
        pressure: data.current.pressure_msl || data.current.surface_pressure
      },
      wind: {
        speed: data.current.wind_speed_10m
      },
      clouds: {
        all: data.current.cloud_cover
      },
      visibility: data.current.visibility,
      weather: [{
        id: wmMapping.id,
        main: wmMapping.main,
        description: wmMapping.description
      }],
      sys: {
        country: countryCode.toUpperCase(),
        sunrise: Math.floor(new Date(data.daily.sunrise[0]).getTime() / 1000) - (data.utc_offset_seconds || 0),
        sunset: Math.floor(new Date(data.daily.sunset[0]).getTime() / 1000) - (data.utc_offset_seconds || 0)
      }
    };

    lastData = simulatedOwmData;
    renderWeather(simulatedOwmData);

  } catch (err) {
    console.error('Weather fetch error:', err);
    showError('Network error. Check your internet connection and try again.');
  }
}

/**
 * Maps WMO Weather Interpretation Codes (Open-Meteo) to OpenWeatherMap Condition IDs
 */
function mapWmoToOwm(code) {
  if (code === 0) return { id: 800, main: 'Clear', description: 'clear sky' };
  if (code === 1 || code === 2) return { id: 801, main: 'Clouds', description: 'partly cloudy' };
  if (code === 3) return { id: 803, main: 'Clouds', description: 'overcast clouds' };
  if (code >= 45 && code <= 48) return { id: 741, main: 'Fog', description: 'foggy' };
  if (code >= 51 && code <= 55) return { id: 300, main: 'Drizzle', description: 'drizzle' };
  if (code === 56 || code === 57) return { id: 311, main: 'Drizzle', description: 'freezing drizzle' };
  if (code === 61 || code === 63 || code === 65) return { id: 500, main: 'Rain', description: 'rain' };
  if (code === 66 || code === 67) return { id: 511, main: 'Snow', description: 'freezing rain' };
  if (code === 71 || code === 73 || code === 75 || code === 77) return { id: 600, main: 'Snow', description: 'snowfall' };
  if (code >= 80 && code <= 82) return { id: 521, main: 'Rain', description: 'rain showers' };
  if (code === 85 || code === 86) return { id: 621, main: 'Snow', description: 'snow showers' };
  if (code >= 95 && code <= 99) return { id: 200, main: 'Thunderstorm', description: 'thunderstorm' };
  return { id: 800, main: 'Clear', description: 'clear sky' };
}


// ════════════════════════════════════════════
// RENDER WEATHER
// ════════════════════════════════════════════
function renderWeather(data) {
  const unit      = currentUnit === 'metric' ? '°C' : '°F';
  const speedUnit = currentUnit === 'metric' ? 'm/s' : 'mph';

  // Extract values
  const temp        = Math.round(data.main.temp);
  const feelsLike   = Math.round(data.main.feels_like);
  const humidity    = data.main.humidity;
  const windSpeed   = parseFloat(data.wind.speed).toFixed(1);
  const pressure    = data.main.pressure;
  const cloudCover  = data.clouds.all;
  const visibility  = data.visibility
    ? (data.visibility / 1000).toFixed(1) + ' km'
    : 'N/A';

  const conditionMain = data.weather[0].main;
  const conditionDesc = capitalize(data.weather[0].description);
  const conditionId   = data.weather[0].id;

  const { emoji, theme } = getWeatherStyle(conditionMain, conditionId);

  // Time helpers
  const localTime = getLocalTime(data.timezone);
  const sunrise   = formatUnixTime(data.sys.sunrise, data.timezone);
  const sunset    = formatUnixTime(data.sys.sunset,  data.timezone);

  // Country display
  const countryName = getCountryName(data.sys.country);

  // Build HTML
  cardSlot.innerHTML = `
    <div class="card">

      <div class="card-top">
        <div class="location-row">
          <div>
            <div class="location-name">${escapeHTML(data.name)}</div>
            <div class="location-country">${escapeHTML(countryName)} &bull; ${escapeHTML(data.sys.country)}</div>
          </div>
          <div class="local-time">
            <span class="time-val">${localTime}</span>
            Local Time
          </div>
        </div>

        <div class="main-weather">
          <div class="temp-block">
            <div class="temp-val">${temp}<span class="temp-unit">${unit}</span></div>
            <div class="feels-like">Feels like <span>${feelsLike}${unit}</span></div>
          </div>
          <div class="weather-icon-wrap">
            <span class="weather-emoji">${emoji}</span>
            <div class="condition-label">${escapeHTML(conditionDesc)}</div>
          </div>
        </div>
      </div>

      <div class="card-stats">
        <div class="stat">
          <span class="stat-icon">💧</span>
          <span class="stat-val">${humidity}%</span>
          <span class="stat-label">Humidity</span>
        </div>
        <div class="stat">
          <span class="stat-icon">💨</span>
          <span class="stat-val">${windSpeed} <small style="font-size:0.62rem;opacity:0.65">${speedUnit}</small></span>
          <span class="stat-label">Wind</span>
        </div>
        <div class="stat">
          <span class="stat-icon">👁️</span>
          <span class="stat-val">${visibility}</span>
          <span class="stat-label">Visibility</span>
        </div>
      </div>

      <div class="card-extra">
        <div class="extra-chip">
          <span class="ec-icon">🌡️</span>
          <div class="ec-text">
            <span class="ec-val">${pressure} hPa</span>
            <span class="ec-label">Pressure</span>
          </div>
        </div>
        <div class="extra-chip">
          <span class="ec-icon">☁️</span>
          <div class="ec-text">
            <span class="ec-val">${cloudCover}%</span>
            <span class="ec-label">Cloud Cover</span>
          </div>
        </div>
        <div class="extra-chip">
          <span class="ec-icon">🌅</span>
          <div class="ec-text">
            <span class="ec-val">${sunrise}</span>
            <span class="ec-label">Sunrise</span>
          </div>
        </div>
        <div class="extra-chip">
          <span class="ec-icon">🌇</span>
          <div class="ec-text">
            <span class="ec-val">${sunset}</span>
            <span class="ec-label">Sunset</span>
          </div>
        </div>
      </div>

    </div>`;

  // Apply visual theme + background
  applyTheme(theme);
  setBgImage(theme);
  toggleRain(theme === 'rain');
}


// ════════════════════════════════════════════
// WEATHER → EMOJI + THEME MAP
// ════════════════════════════════════════════
function getWeatherStyle(main, id) {
  if (id >= 200 && id < 300) return { emoji: '⛈️',  theme: 'storm'   };
  if (id >= 300 && id < 400) return { emoji: '🌦️',  theme: 'rain'    };
  if (id >= 500 && id < 600) return { emoji: id === 511 ? '🌨️' : '🌧️', theme: 'rain' };
  if (id >= 600 && id < 700) return { emoji: '❄️',  theme: 'snow'    };
  if (id >= 700 && id < 800) return { emoji: '🌫️',  theme: 'fog'     };
  if (id === 800)             return { emoji: '☀️',  theme: 'sunny'   };
  if (id === 801 || id === 802) return { emoji: '⛅', theme: 'cloudy'  };
  if (id >= 803)              return { emoji: '☁️',  theme: 'cloudy'  };
  return { emoji: '🌤️', theme: 'default' };
}


// ════════════════════════════════════════════
// BACKGROUND IMAGE PER WEATHER CONDITION
// ════════════════════════════════════════════
const BG_IMAGES = {
  sunny:   'https://images.unsplash.com/photo-1601297183305-6df142704ea2?w=1920&q=80',
  rain:    'https://images.unsplash.com/photo-1519692933481-e162a57d6721?w=1920&q=80',
  snow:    'https://images.unsplash.com/photo-1491002052546-bf38f186af56?w=1920&q=80',
  storm:   'https://images.unsplash.com/photo-1605727216801-e27ce1d0cc28?w=1920&q=80',
  fog:     'https://images.unsplash.com/photo-1542856204-00101eb6def4?w=1920&q=80',
  cloudy:  'https://images.unsplash.com/photo-1534088568595-a066f410bcda?w=1920&q=80',
  default: 'https://images.unsplash.com/photo-1504608524841-42584120d693?w=1920&q=80',
};

function setBgImage(theme) {
  const imgUrl = BG_IMAGES[theme] || BG_IMAGES.default;

  let styleTag = document.getElementById('bg-dynamic-style');
  if (!styleTag) {
    styleTag = document.createElement('style');
    styleTag.id = 'bg-dynamic-style';
    document.head.appendChild(styleTag);
  }
  styleTag.textContent = `
    #bg::before {
      background-image: url('${imgUrl}') !important;
      opacity: 0.18 !important;
    }
  `;

  document.getElementById('bg').classList.add('loaded');
}

function applyTheme(theme) {
  document.body.className = document.body.className
    .split(' ')
    .filter(c => !c.startsWith('theme-'))
    .join(' ');

  if (theme && theme !== 'default') {
    document.body.classList.add(`theme-${theme}`);
  }
}


// ════════════════════════════════════════════
// RAIN CANVAS ANIMATION
// ════════════════════════════════════════════
function toggleRain(active) {
  if (active) {
    rainCanvas.classList.add('active');
    if (!rainAnimId) startRain();
  } else {
    rainCanvas.classList.remove('active');
    if (rainAnimId) {
      cancelAnimationFrame(rainAnimId);
      rainAnimId = null;
    }
  }
}

function startRain() {
  const ctx = rainCanvas.getContext('2d');

  function resize() {
    rainCanvas.width  = window.innerWidth;
    rainCanvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', resize);

  const drops = Array.from({ length: 130 }, () => createDrop());

  function createDrop() {
    return {
      x:       Math.random() * window.innerWidth,
      y:       Math.random() * window.innerHeight,
      len:     10 + Math.random() * 22,
      speed:   7  + Math.random() * 13,
      opacity: 0.15 + Math.random() * 0.4,
    };
  }

  function drawFrame() {
    ctx.clearRect(0, 0, rainCanvas.width, rainCanvas.height);

    drops.forEach(drop => {
      ctx.beginPath();
      ctx.moveTo(drop.x, drop.y);
      ctx.lineTo(drop.x - 1, drop.y + drop.len);
      ctx.strokeStyle = `rgba(174, 214, 241, ${drop.opacity})`;
      ctx.lineWidth = 1;
      ctx.stroke();

      drop.y += drop.speed;
      if (drop.y > rainCanvas.height) {
        drop.y = -drop.len;
        drop.x = Math.random() * rainCanvas.width;
      }
    });

    rainAnimId = requestAnimationFrame(drawFrame);
  }

  drawFrame();
}


// ════════════════════════════════════════════
// UI STATE HELPERS
// ════════════════════════════════════════════
function showLoader(message = 'Fetching weather data…') {
  cardSlot.innerHTML = `
    <div class="card">
      <div class="spinner-wrap">
        <div class="spinner"></div>
        <span class="spinner-text">${message}</span>
      </div>
    </div>`;
}

function showError(message) {
  cardSlot.innerHTML = `
    <div class="card">
      <div class="state error">
        <span class="state-icon">⚠️</span>
        <h3>Couldn't Load Weather</h3>
        <p>${message}</p>
      </div>
    </div>`;

  toggleRain(false);
  applyTheme('default');
}

function shakeInput() {
  const box = document.querySelector('.search-box');
  box.classList.remove('shake');
  void box.offsetWidth;
  box.classList.add('shake');
  box.addEventListener('animationend', () => box.classList.remove('shake'), { once: true });
}


// ════════════════════════════════════════════
// UTILITY FUNCTIONS
// ════════════════════════════════════════════
function formatUnixTime(unix, tzOffset) {
  const date = new Date((unix + tzOffset) * 1000);
  const match = date.toUTCString().match(/(\d{2}:\d{2})/);
  return match ? match[0] : '--:--';
}

function getLocalTime(tzOffset) {
  const utcNow = Math.floor(Date.now() / 1000);
  const local  = new Date((utcNow + tzOffset) * 1000);
  const match  = local.toUTCString().match(/(\d{2}:\d{2})/);
  return match ? match[0] : '--:--';
}

function capitalize(str) {
  return str.replace(/\b\w/g, c => c.toUpperCase());
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const COUNTRY_NAMES = {
  AF:'Afghanistan', AL:'Albania', DZ:'Algeria', AR:'Argentina', AU:'Australia',
  AT:'Austria', AZ:'Azerbaijan', BD:'Bangladesh', BE:'Belgium', BR:'Brazil',
  CA:'Canada', CL:'Chile', CN:'China', CO:'Colombia', HR:'Croatia',
  CZ:'Czech Republic', DK:'Denmark', EG:'Egypt', FI:'Finland', FR:'France',
  DE:'Germany', GH:'Ghana', GR:'Greece', HU:'Hungary', IN:'India',
  ID:'Indonesia', IR:'Iran', IQ:'Iraq', IE:'Ireland', IL:'Israel',
  IT:'Italy', JP:'Japan', JO:'Jordan', KZ:'Kazakhstan', KE:'Kenya',
  KR:'South Korea', KW:'Kuwait', LB:'Lebanon', LY:'Libya', MY:'Malaysia',
  MX:'Mexico', MA:'Morocco', NL:'Netherlands', NZ:'New Zealand', NG:'Nigeria',
  NO:'Norway', PK:'Pakistan', PE:'Peru', PH:'Philippines', PL:'Poland',
  PT:'Portugal', QA:'Qatar', RO:'Romania', RU:'Russia', SA:'Saudi Arabia',
  SG:'Singapore', ZA:'South Africa', ES:'Spain', SE:'Sweden', CH:'Switzerland',
  TW:'Taiwan', TH:'Thailand', TN:'Tunisia', TR:'Turkey', UA:'Ukraine',
  AE:'United Arab Emirates', GB:'United Kingdom', US:'United States',
  UZ:'Uzbekistan', VN:'Vietnam', YE:'Yemen', ZW:'Zimbabwe',
};

function getCountryName(code) {
  return COUNTRY_NAMES[code] || code;
}