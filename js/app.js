/* ==========================================================
   Climate Buddy – app logic
   ========================================================== */

const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const panda = $('panda');
const figure = $('figure');
const mouth = $('mouth');
const headTrack = $('headTrack');
const pupilL = $('pupilL');
const pupilR = $('pupilR');

const REFRESH_MINUTES = 10;

/* ---------- Temperature bands ---------- */
const BANDS = [
  { max: 0,        theme: 'theme-freezing', label: 'Freezing',    mood: 'freezing' },
  { max: 10,       theme: 'theme-verycold', label: 'Very cold',   mood: 'verycold' },
  { max: 17,       theme: 'theme-cool',     label: 'Cool',        mood: 'cool' },
  { max: 24,       theme: 'theme-mild',     label: 'Mild',        mood: 'mild' },
  { max: 29,       theme: 'theme-warm',     label: 'Warm',        mood: 'warm' },
  { max: 34,       theme: 'theme-hot',      label: 'Hot',         mood: 'hot' },
  { max: Infinity, theme: 'theme-heatwave', label: 'Heatwave 🔥', mood: 'heatwave' }
];

/* Short note shown under the temperature, per mood */
const MOOD_NOTES = {
  freezing: 'Bundle up. Your panda is shivering.',
  verycold: 'Cold out there. Grab a warm drink.',
  cool:     'Light jacket weather.',
  mild:     'Pleasant day. Enjoy the fresh air.',
  warm:     'Warm day. Stay in the shade when you can.',
  hot:      'Hot! Drink water every hour.',
  heatwave: 'Heatwave alert. Stay indoors and stay hydrated.'
};

/* ---------- Panda expression and outfit per mood ---------- */
const MOODS = {
  freezing: { mouth: 'M134 170 q4 -4 8 0 t8 0 t8 0 t8 0 t8 0', fill: false, face: 'squint', fig: 'shiver',
              eq: ['beanie', 'scarf', 'jacket', 'snow'] },
  verycold: { mouth: 'M138 172 Q150 164 162 172', fill: false, face: '', fig: '',
              eq: ['beanie', 'scarf', 'jacket', 'cocoa'] },
  cool:     { mouth: 'M140 170 Q150 174 160 170', fill: false, face: '', fig: '',
              eq: ['jacket', 'leaf'] },
  mild:     { mouth: 'M134 166 Q150 182 166 166', fill: false, face: '', fig: 'bounce',
              eq: ['flower'] },
  warm:     { mouth: 'M132 166 Q150 188 168 166', fill: false, face: 'happy', fig: 'bounce', blush: true,
              eq: ['sunhat', 'shades', 'bottle'] },
  hot:      { mouth: 'M136 166 Q150 184 164 166 Z', fill: true, face: 'squint', fig: '', blush: true,
              eq: ['sunhat', 'shades', 'fan', 'towel', 'sweat'] },
  heatwave: { mouth: 'M136 166 Q150 190 164 166 Z', fill: true, face: 'squint', fig: '', blush: true,
              eq: ['sunhat', 'shades', 'fan', 'towel', 'ice', 'sweat'] }
};

/* ---------- State ---------- */
let mode = 'demo';     // 'demo' or 'live'
let demoT = 22;        // slider temperature in demo mode
let wx = null;         // { current: {...}, daily: [yesterday, today, +1 ... +7] }
let liveCoords = null; // { la, lo } once location is known
let refreshTimer = null;
let pose = 'stand';
let curMood = MOODS.mild;

/* ---------- Helpers ---------- */
function bandFor(t) {
  return BANDS.find(b => t <= b.max);
}

function wxInfo(code) {
  if (code === 0) return ['☀️', 'Clear'];
  if (code === 1) return ['🌤️', 'Mostly clear'];
  if (code === 2) return ['⛅', 'Partly cloudy'];
  if (code === 3) return ['☁️', 'Overcast'];
  if (code === 45 || code === 48) return ['🌫️', 'Fog'];
  if (code >= 51 && code <= 57) return ['🌦️', 'Drizzle'];
  if (code >= 61 && code <= 67) return ['🌧️', 'Rain'];
  if (code >= 71 && code <= 77) return ['🌨️', 'Snow'];
  if (code >= 80 && code <= 82) return ['🌦️', 'Rain showers'];
  if (code >= 95) return ['⛈️', 'Thunderstorm'];
  return ['🌡️', '—'];
}

function rainVerdict(d) {
  if (d.rain >= 1 || d.prob >= 50) return { text: '🌧️ Rain likely' };
  if (d.prob >= 30) return { text: '🌦️ Light rain possible' };
  return { text: '☀️ No rain expected' };
}

function uvLabel(uv) {
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very high';
  return 'Extreme';
}

function dateStr(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayName(iso, opts) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', opts || { weekday: 'long' });
}

function clock(date) {
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function card(title, value, sub) {
  return `<div class="stat"><div class="k">${title}</div><div class="v">${value}</div><div class="s">${sub}</div></div>`;
}

/* ---------- Data sources ---------- */

// Demo data: simulated around the slider temperature
function makeDemo(t) {
  const daily = [];
  for (let i = -1; i <= 7; i++) {
    const wave = Math.sin((i + 4) * 1.1) * 3;
    const max = i === 0 ? Math.round(t) : Math.round(t + wave + (i < 0 ? -1 : 0) + (Math.random() * 2 - 1));
    const min = Math.round(max - 5 - Math.random() * 5);
    const prob = i === 0 ? 10 : Math.round(Math.random() * 90);
    const rain = prob > 55 ? +(Math.random() * 16).toFixed(1) : 0;
    const code = rain > 8 ? 63 : rain > 0 ? 61 : prob > 35 ? 2 : prob > 20 ? 1 : 0;
    const uv = Math.round(3 + Math.random() * 6);
    daily.push({ date: dateStr(i), max, min, rain, prob, code, uv, sunrise: '06:10', sunset: '17:25' });
  }
  const current = {
    t,
    feels: Math.round(t + 1),
    h: Math.round(50 + Math.random() * 30),
    rain: 0,
    wind: Math.round(6 + Math.random() * 12),
    code: daily[1].code
  };
  return { current, daily };
}

// Live data: Open-Meteo (free, no API key)
async function fetchLive(la, lo) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code,uv_index_max,sunrise,sunset` +
    `&past_days=1&forecast_days=8&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Weather request failed');
  const j = await res.json();
  const c = j.current, d = j.daily;
  return {
    current: {
      t: c.temperature_2m,
      feels: c.apparent_temperature,
      h: c.relative_humidity_2m,
      rain: c.precipitation,
      wind: c.wind_speed_10m,
      code: c.weather_code
    },
    daily: d.time.map((date, i) => ({
      date,
      max: d.temperature_2m_max[i],
      min: d.temperature_2m_min[i],
      rain: d.precipitation_sum[i] ?? 0,
      prob: d.precipitation_probability_max[i] ?? 0,
      code: d.weather_code[i],
      uv: d.uv_index_max[i] ?? 0,
      sunrise: (d.sunrise[i] || '').slice(11, 16),
      sunset: (d.sunset[i] || '').slice(11, 16)
    }))
  };
}

// Place name from coordinates (BigDataCloud, free, no API key)
async function getPlaceName(la, lo) {
  try {
    const res = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${la}&longitude=${lo}&localityLanguage=en`);
    if (!res.ok) return null;
    const j = await res.json();
    const parts = [j.locality || j.city, j.principalSubdivision, j.countryName].filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  } catch (err) {
    return null;
  }
}

/* ---------- Mode switch (DEMO / LIVE) ---------- */
function setMode(m) {
  mode = m;
  $('modeLabel').textContent = m === 'demo' ? 'DEMO' : 'LIVE';
  $('modeSwitch').checked = m === 'demo';
  $('demoSlider').style.display = m === 'demo' ? 'block' : 'none';

  if (m === 'demo') {
    stopAutoRefresh();
    wx = makeDemo(demoT);
    $('loc').textContent = 'Demo mode: simulated data';
    render();
  } else {
    requestLive();
  }
}

function requestLive() {
  if (!navigator.geolocation) {
    $('loc').textContent = 'Location is not supported in this browser. Showing demo data.';
    setMode('demo');
    return;
  }
  $('loc').textContent = 'Finding your location…';
  navigator.geolocation.getCurrentPosition(pos => {
    liveCoords = {
      la: pos.coords.latitude.toFixed(3),
      lo: pos.coords.longitude.toFixed(3)
    };
    loadLive(true);
    startAutoRefresh();
  }, () => {
    $('loc').textContent = 'Location permission was not given. Showing demo data.';
    setMode('demo');
  }, { timeout: 10000 });
}

// Loads weather and place name. "initial" = first load, so a failure falls back to demo.
async function loadLive(initial) {
  if (!liveCoords) return;
  const { la, lo } = liveCoords;
  try {
    const [data, place] = await Promise.all([fetchLive(la, lo), getPlaceName(la, lo)]);
    wx = data;
    const name = place || `Lat ${la}, Lon ${lo}`;
    $('loc').textContent = `📍 ${name} · Updated ${clock(new Date())} · auto-refresh every ${REFRESH_MINUTES} min`;
    render();
  } catch (err) {
    if (initial) {
      $('loc').textContent = 'Could not load live data. Showing demo data.';
      setMode('demo');
    } else {
      $('loc').textContent += ' · Refresh failed, will try again';
    }
  }
}

function startAutoRefresh() {
  stopAutoRefresh();
  refreshTimer = setInterval(() => {
    if (mode === 'live') loadLive(false);
  }, REFRESH_MINUTES * 60 * 1000);
}

function stopAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
}

$('modeSwitch').addEventListener('change', e => setMode(e.target.checked ? 'demo' : 'live'));
$('locBtn').addEventListener('click', () => {
  if (mode !== 'live') setMode('live');
  else loadLive(false);
});

/* ---------- Rendering ---------- */
function applyFigure() {
  figure.setAttribute('class', [pose, curMood.fig].filter(Boolean).join(' '));
}

function applyMood(t, meta) {
  const band = bandFor(t);
  curMood = MOODS[band.mood];

  document.body.className = band.theme;
  $('temp').textContent = `${t}°C`;
  $('label').textContent = band.label;
  if (meta !== undefined) $('meta').textContent = meta;

  mouth.setAttribute('d', curMood.mouth);
  mouth.style.fill = curMood.fill ? '#4a1414' : 'none';
  panda.setAttribute('class', [curMood.face, curMood.blush ? 'blush' : ''].filter(Boolean).join(' '));

  const wanted = new Set(curMood.eq);
  document.querySelectorAll('#panda .eq').forEach(el => {
    el.style.opacity = wanted.has(el.dataset.eq) ? 1 : 0;
  });

  applyFigure();
}

function render() {
  if (!wx) return;
  const c = wx.current;
  const today = wx.daily[1];
  const yest = wx.daily[0];
  const info = wxInfo(c.code);
  const band = bandFor(Math.round(c.t));

  applyMood(Math.round(c.t), MOOD_NOTES[band.mood]);

  $('todayStats').innerHTML = [
    card('Right now', `${info[0]} ${info[1]}`, `Temperature ${Math.round(c.t)}°C`),
    card('Feels like', `${Math.round(c.feels)}°C`, 'Includes humidity and wind'),
    card('Humidity', `${c.h}%`, 'Relative humidity'),
    card('Wind', `${Math.round(c.wind)} km/h`, 'Wind speed'),
    card('UV index', `${Math.round(today.uv)}`, `${uvLabel(today.uv)} today`),
    card('Rain chance today', `${today.prob}%`, rainVerdict(today).text),
    card('Sunrise / Sunset', `${today.sunrise} / ${today.sunset}`, 'Local time'),
    card('Today', `${Math.round(today.max)}° / ${Math.round(today.min)}°`, `High / Low · Rain ${today.rain} mm`),
    card('Yesterday', `${Math.round(yest.max)}° / ${Math.round(yest.min)}°`, `Rain ${yest.rain} mm · ${rainVerdict(yest).text}`)
  ].join('');

  $('week').innerHTML = wx.daily.slice(2).map(d => {
    const i = wxInfo(d.code);
    const v = rainVerdict(d);
    return `<div class="dayCard">
      <div class="dn">${dayName(d.date)}</div>
      <div class="ic">${i[0]}</div>
      <div class="hi">${Math.round(d.max)}°</div>
      <div class="lo">${Math.round(d.min)}°</div>
      <div class="vd">${v.text}</div>
      <div class="mm">${d.rain} mm · ${d.prob}%</div>
    </div>`;
  }).join('');

  $('rainBars').innerHTML = wx.daily.slice(0, 9).map((d, i) => {
    const label = i === 0 ? 'Yesterday' : i === 1 ? 'Today' : dayName(d.date, { weekday: 'short' });
    const prob = i === 0 ? 0 : d.prob;
    const value = i === 0 ? `Rained ${d.rain} mm` : `${prob}%`;
    return `<div class="barRow">
      <span class="lbl">${label}</span>
      <div class="barTrack"><div class="barFill" style="width:${prob}%"></div></div>
      <span>${value}</span>
    </div>`;
  }).join('');
}

/* ---------- Demo slider ---------- */
$('slider').addEventListener('input', e => {
  demoT = Number(e.target.value);
  $('sliderVal').textContent = demoT;
  if (mode === 'demo') {
    wx = makeDemo(demoT);
    render();
  }
});

/* ---------- Panda pose ---------- */
function setPose(p) {
  pose = p;
  $('poseSit').classList.toggle('active', p === 'sit');
  $('poseStand').classList.toggle('active', p === 'stand');
  applyFigure();
}
$('poseSit').addEventListener('click', () => setPose('sit'));
$('poseStand').addEventListener('click', () => setPose('stand'));

/* ---------- Drag to move the panda ---------- */
let dragging = false;
let offX = 0, offY = 0;
let startX = 0, startY = 0, lastX = 0;
const stage = $('stage');

panda.addEventListener('pointerdown', e => {
  dragging = true;
  startX = e.clientX - offX;
  startY = e.clientY - offY;
  lastX = e.clientX;
  panda.setPointerCapture(e.pointerId);
  stage.classList.add('grabbing');
  e.preventDefault();
});

panda.addEventListener('pointermove', e => {
  if (!dragging) return;
  offX = clamp(e.clientX - startX, -140, 140);
  offY = clamp(e.clientY - startY, -40, 60);
  const lean = clamp((e.clientX - lastX) * 1.2, -14, 14);
  lastX = e.clientX;
  panda.style.transform = `translate(${offX}px, ${offY}px) rotate(${lean}deg)`;
});

function endDrag() {
  if (!dragging) return;
  dragging = false;
  panda.style.transform = `translate(${offX}px, ${offY}px) rotate(0deg)`;
  stage.classList.remove('grabbing');
}
panda.addEventListener('pointerup', endDrag);
panda.addEventListener('pointercancel', endDrag);

$('resetPos').addEventListener('click', () => {
  offX = 0;
  offY = 0;
  panda.style.transform = 'translate(0px, 0px)';
});

/* ---------- Head and eyes follow the pointer ---------- */
window.addEventListener('pointermove', e => {
  if (dragging) return;
  const r = panda.getBoundingClientRect();
  const nx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
  const ny = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
  headTrack.style.transform = `rotate(${nx * 6}deg) translate(${nx * 3}px, ${ny * 2}px)`;
  const p = `translate(${nx * 4}px, ${ny * 2.5}px)`;
  pupilL.style.transform = p;
  pupilR.style.transform = p;
});

/* ---------- Tabs ---------- */
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'tab-' + btn.dataset.tab));
  });
});

/* ---------- Updates (loaded from data/updates.json) ---------- */
async function loadUpdates() {
  const box = $('updates');
  try {
    const res = await fetch('data/updates.json');
    if (!res.ok) throw new Error('Could not load updates');
    const list = await res.json();
    box.innerHTML = list.map(u => `
      <div class="update">
        <div class="meta">${u.date}<span class="tag">${u.tag}</span></div>
        <h3>${u.title}</h3>
        <p>${u.body}</p>
      </div>`).join('');
  } catch (err) {
    box.innerHTML = '<p class="muted">No updates to show right now.</p>';
  }
}

/* ---------- CSV analyzer ---------- */
const HEATWAVE_T = 35;
const HEATWAVE_DAYS = 3;

const esc = s => String(s).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

function analyze(rows) {
  if (!rows.length) {
    $('monthly').innerHTML = '<p class="muted">No valid rows found in the file.</p>';
    $('extremes').innerHTML = '';
    $('heat').innerHTML = '';
    return;
  }

  // Monthly averages
  const months = {};
  rows.forEach(r => {
    const k = r.date.slice(0, 7);
    const m = months[k] ||= { t: 0, r: 0, h: 0, n: 0 };
    m.t += r.temp;
    m.r += r.rain;
    m.h += r.humidity;
    m.n++;
  });
  let table = '<table><tr><th>Month</th><th>Avg temp</th><th>Avg rain (mm)</th><th>Avg humidity</th></tr>';
  Object.keys(months).sort().forEach(k => {
    const m = months[k];
    table += `<tr><td>${esc(k)}</td><td>${(m.t / m.n).toFixed(1)}°C</td><td>${(m.r / m.n).toFixed(1)}</td><td>${(m.h / m.n).toFixed(0)}%</td></tr>`;
  });
  $('monthly').innerHTML = table + '</table>';

  // Hottest and coldest days
  const sorted = [...rows].sort((a, b) => a.temp - b.temp);
  const coldest = sorted[0];
  const hottest = sorted[sorted.length - 1];
  $('extremes').innerHTML =
    `<span class="pill">🔥 Hottest: ${esc(hottest.date)} (${hottest.temp}°C)</span>` +
    `<span class="pill">🧊 Coldest: ${esc(coldest.date)} (${coldest.temp}°C)</span>`;

  // Heatwave detection
  const waves = [];
  let run = [];
  rows.forEach(r => {
    if (r.temp >= HEATWAVE_T) {
      run.push(r);
    } else {
      if (run.length >= HEATWAVE_DAYS) waves.push(run);
      run = [];
    }
  });
  if (run.length >= HEATWAVE_DAYS) waves.push(run);

  $('heat').innerHTML = waves.length
    ? waves.map(w => {
        const peak = Math.max(...w.map(d => d.temp));
        return `<div class="alert">⚠️ Heatwave: ${esc(w[0].date)} → ${esc(w[w.length - 1].date)} (${w.length} days, peak ${peak}°C)</div>`;
      }).join('')
    : `<p class="muted">No heatwave found.</p>`;
}

function parseCSV(text) {
  return text
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      const [date, temp, rain, humidity] = l.split(',').map(s => s.trim());
      return {
        date,
        temp: parseFloat(temp),
        rain: parseFloat(rain) || 0,
        humidity: parseFloat(humidity) || 0
      };
    })
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !isNaN(r.temp));
}

$('file').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  analyze(parseCSV(await f.text()));
});

$('sample').addEventListener('click', () => {
  const rows = [];
  const start = new Date(2026, 2, 1);
  for (let i = 0; i < 120; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const temp = +(22 + i * 0.12 + 4 * Math.sin(i / 3) + (Math.random() * 3 - 1.5) + (i > 60 && i < 68 ? 10 : 0)).toFixed(1);
    const rain = +(Math.random() < 0.3 ? Math.random() * 25 : 0).toFixed(1);
    const humidity = Math.round(50 + Math.random() * 35 + (rain > 0 ? 10 : 0));
    rows.push({ date, temp, rain, humidity });
  }
  analyze(rows);
});

/* ---------- Start ---------- */
setMode('demo');
loadUpdates();
