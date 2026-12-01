import { loadAll, loadAwsFlowEvidence, store, rowsOf, statusOf, ensureTable } from './data.js';
import { esc, nf, lineChart, barChart, heatmap, scatterChart } from './charts.js';
import { isoHouse } from './iso.js';

/* ---------- vistas ---------- */
const ico = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const VIEWS = [
  { id: 'resumen', label: 'Resumen', short: 'Resumen', icon: ico('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'), q: 'Cuánta electricidad se vende a los hogares y de dónde salen los datos.' },
  { id: 'patrones', label: 'Patrones de consumo', short: 'Patrones', icon: ico('<path d="M3 17l5-6 4 3 5-8 4 5"/><path d="M3 21h18"/>'), q: 'Explora el consumo por hora, día, mes y temporada.' },
  { id: 'clima', label: 'Clima', short: 'Clima', icon: ico('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>'), q: 'Compara el clima mensual con las ventas residenciales de electricidad.' },
  { id: 'anomalias', label: 'Meses atípicos', short: 'Atípicos', icon: ico('<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'), q: 'Meses con cambios fuera de lo habitual, para revisar.' },
  { id: 'estimaciones', label: 'Estimaciones', short: 'Estimar', icon: ico('<path d="M3 20V8M9 20V4M15 20v-9M21 20V12"/>'), q: 'Comparación del cálculo con ventas reales de meses anteriores.' },
  { id: 'calidad', label: 'Calidad de datos', short: 'Calidad', icon: ico('<path d="M9 12l2 2 4-4"/><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>'), q: 'De dónde vienen los datos, qué periodo cubren y cómo se revisaron.' },
];
const state = {
  view: 'resumen',
  st: 'CO',
  from: null,
  to: null,
  type: 'ALL',
  source: 'ALL',
  gran: 'monthly',
  prelim: true,
  profile: null,
  day: 'weekday',
  tz: null,
  demoYear: 2025,
  demoSortCol: 'residential_kwh_per_capita',
  demoSortAsc: false,
  demoIncludeDc: false,
};
const $ = (s) => document.querySelector(s);
let pendingDropdownFocus = null;
const SRC = {
  eia: { cls: 'eia', name: 'EIA-861M', kind: 'ventas oficiales agregadas' },
  res: { cls: 'res', name: 'ResStock 2018', kind: 'viviendas simuladas' },
  clim: { cls: 'clim', name: 'Open-Meteo', kind: 'temperatura estimada' },
  demo: { cls: 'demo', name: 'Census PEP + EIA', kind: 'oficial anual' },
};

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'Distrito de Columbia',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawái', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Luisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Misisipi', MO: 'Misuri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'Nuevo Hampshire', NJ: 'Nueva Jersey', NM: 'Nuevo México', NY: 'Nueva York',
  NC: 'Carolina del Norte', ND: 'Dakota del Norte', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregón', PA: 'Pensilvania', RI: 'Rhode Island', SC: 'Carolina del Sur',
  SD: 'Dakota del Sur', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'Virginia Occidental', WI: 'Wisconsin',
  WY: 'Wyoming',
};
const jurisdictionName = (c) => STATE_NAMES[c] || c;
const HOUSING_TYPE_LABELS = {
  'Mobile Home': 'Casa móvil',
  'Single-Family Detached': 'Casa unifamiliar aislada',
  'Single-Family Attached': 'Casa unifamiliar adosada',
  'Multi-Family with 2 - 4 Units': 'Vivienda multifamiliar (2 a 4 unidades)',
  'Multi-Family with 5+ Units': 'Vivienda multifamiliar (5 o más unidades)',
};
const housingTypeName = (t) => HOUSING_TYPE_LABELS[t] || t;
const timezoneName = (z) => ({
  'America/Denver': 'Hora de la montaña', 'America/Chicago': 'Hora central',
  'America/New_York': 'Hora del este', 'America/Los_Angeles': 'Hora del Pacífico',
  'America/Phoenix': 'Hora de Arizona',
}[z] || 'Hora local');
const climatePlaceName = (id) => ({ denver: 'Denver', denver_co: 'Denver', grand_junction: 'Grand Junction', grand_junction_co: 'Grand Junction' }[String(id).toLowerCase()] || 'Ubicación de Colorado');
const chip = (src, parts) => { const s = SRC[src]; return `<span class="chip ${s.cls}"><i></i><b>${esc(s.name)}</b> · ${esc(s.kind)}${parts.map((p) => ` · ${esc(p)}`).join('')}</span>`; };
const preChip = (t) => `<span class="chip pre"><b>Preliminar</b> · ${esc(t)}</span>`;
const stateName = (s) => (s === 'ALL' ? 'Todo EE. UU.' : jurisdictionName(s));
const cmp = (v) => (Math.abs(v) >= 1e6 ? `${nf(v / 1e6, v % 1e6 ? 1 : 0)} M` : Math.abs(v) >= 1e4 ? `${nf(v / 1e3)} mil` : nf(v));
const SQMI_TO_KM2 = 2.589988110336;
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const monthLabel = (period) => `${MES[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`;
const dateLabel = (value) => new Date(`${value.slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateTimeLabel = (value) => new Date(value).toLocaleString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const inRange = (p) => p >= state.from && p <= state.to; // p = 'YYYY-MM'

/* ---------- datos derivados ---------- */
let eiaIdx = null; // Map state -> Map period -> {mwh, status}
function buildEia() {
  const rows = rowsOf('gold_eia_monthly');
  if (!rows) return (eiaIdx = null);
  eiaIdx = new Map();
  const all = new Map();
  for (const r of rows) {
    if (!eiaIdx.has(r.state_code)) eiaIdx.set(r.state_code, new Map());
    eiaIdx.get(r.state_code).set(r.period, { mwh: +r.sales_mwh, status: r.data_status });
    const a = all.get(r.period) || { mwh: 0, status: 'Final', n: 0 };
    a.mwh += +r.sales_mwh; a.n++;
    if (r.data_status !== 'Final') a.status = 'Preliminary';
    all.set(r.period, a);
  }
  eiaIdx.set('ALL', all);
}
const eiaStates = () => (eiaIdx ? [...eiaIdx.keys()].filter((k) => k !== 'ALL').sort() : []);
/** Serie EIA del estado seleccionado, respetando periodo y el conmutador de preliminares. */
function eiaSeries() {
  const m = eiaIdx?.get(state.st);
  if (!m) return [];
  return [...m.entries()].filter(([p, v]) => inRange(p) && (state.prelim || v.status === 'Final'))
    .map(([period, v]) => ({ period, ...v })).sort((a, b) => (a.period < b.period ? -1 : 1));
}
const resSummary = () => rowsOf('gold_resstock_profile_summary');
const resStates = () => [...new Set((resSummary() || []).map((r) => r.state_code))].sort();
const resTypes = () => [...new Set((resSummary() || []).filter((r) => state.st === 'ALL' || r.state_code === state.st).map((r) => r.housing_type))].sort();
const profiles = () => (resSummary() || []).filter((r) => (state.st === 'ALL' || r.state_code === state.st) && (state.type === 'ALL' || r.housing_type === state.type))
  .sort((a, b) => (a.state_code + a.housing_type < b.state_code + b.housing_type ? -1 : 1));
function currentProfile() {
  const ps = profiles();
  if (state.profile && state.profile !== 'ALL') {
    return ps.find((p) => String(p.bldg_id) === String(state.profile)) || ps[0] || null;
  }
  return ps[0] || null;
}
const climRows = () => (rowsOf('gold_climate') || []).filter((r) => (state.st === 'ALL' || r.state_code === state.st) && r.timestamp_utc.slice(0, 10) >= state.startDate && r.timestamp_utc.slice(0, 10) <= state.endDate);
const demoRows = () => rowsOf('gold_demography_state_year') || [];
const demoByYear = (y) => {
  const yNum = Number(y);
  return demoRows().filter((r) => Number(r.year) === yNum);
};
const periodBounds = () => {
  const ps = eiaIdx ? [...eiaIdx.get('ALL').keys()].sort() : [];
  return ps.length ? [ps[0], ps[ps.length - 1]] : ['2018-01', '2026-08'];
};

/* ---------- componentes ---------- */
const charts = [];
let uid = 0;
function slot(fn, aria) {
  const id = `ch${uid++}`;
  charts.push({ id, fn });
  return `<div class="chart-slot" id="${id}"><div class="skel" role="status" aria-label="Cargando gráfica"></div></div>`;
}
function dataTable(head, rows, max = 80, openLabel = '') {
  const body = rows.slice(0, max).map((r) => `<tr>${r.map((c, i) => `<td${typeof c === 'number' ? ' class="n"' : ''}>${typeof c === 'number' ? nf(c, 2) : esc(c)}</td>`).join('')}</tr>`).join('');
  return `<details class="data"${openLabel ? ' open' : ''}><summary>${esc(openLabel || 'Ver tabla de datos')}${rows.length > max ? ` (primeros ${max})` : ''}</summary><div class="tbl-wrap"><table class="t"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></details>`;
}
const card = ({ id, q, accent = 'none', body, chips = '', limit = '', more = '', cls = '' }) => `<section class="card accent-${accent} ${cls}" ${id ? `aria-labelledby="h-${id}"` : ''}><header class="card-h"><h2 id="h-${id}">${esc(q)}</h2></header><div class="card-b">${body}</div>${limit ? `<p class="limit"><span class="limit-i" aria-hidden="true">i</span><span>${limit}</span></p>` : ''}${more ? `<details class="more"><summary>Más detalle</summary><p>${more}</p></details>` : ''}${chips ? `<div class="chips" aria-label="Fuente y unidades">${chips}</div>` : ''}</section>`;
const empty = (title, text, extra = '', err = false) => `<div class="empty ${err ? 'err' : ''}" role="status"><strong>${esc(title)}</strong>${text}${extra}</div>`;
const DATA_LABELS = {
  gold_resstock_state_annual: 'Consumo anual modelado por estado',
  gold_eia_monthly: 'Ventas mensuales de electricidad', gold_resstock_monthly: 'Consumo mensual de viviendas simuladas',
  gold_resstock_pattern: 'Horarios de viviendas simuladas', gold_resstock_pattern_aggregate: 'Resumen de horarios simulados',
  gold_resstock_profile_summary: 'Resumen de viviendas simuladas', gold_climate: 'Temperaturas consultadas',
  gold_demography_state_year: 'Población y ventas por habitante', gold_anomaly_candidates: 'Cambios que conviene revisar',
  gold_anomaly_synthetic_eval: 'Prueba del detector', gold_forecast_metrics: 'Evaluación de estimaciones',
  gold_forecast_series: 'Ventas observadas y estimadas',
  gold_ml_state_forecast: 'Estimaciones del modelo ML por estado', gold_ml_state_metrics: 'Errores del modelo ML por estado', gold_ml_co_projection_2027: 'Proyección 2027 de Colorado',
  gold_resstock_anomaly_metrics: 'Prueba del detector en viviendas simuladas', gold_resstock_anomaly_cases: 'Casos del detector en viviendas simuladas',
};
const pendingTables = (names) => `<ul class="friendly-list">${names.map((n) => `<li>${esc(DATA_LABELS[n] || 'Información de esta sección')}: ${statusLabel(n)}</li>`).join('')}</ul>`;
function statusLabel(n) {
  const s = store.tables[n];
  if (!s) return store.entries?.[n] ? 'disponible para consultar' : 'aún no disponible';
  if (s.status === 'lazy') return 'disponible al abrir esta sección';
  if (s.status === 'loading') return 'cargando';
  return { ok: 'disponible', pending: 'aún no disponible', error: 'no pudo verificarse y se omitió para evitar mostrar cifras incorrectas' }[s.status] || 'en revisión';
}
/** Estado vacío/err de una o varias tablas requeridas. Devuelve null si todo está disponible. */
function needTables(names, what) {
  const bad = names.filter((n) => statusOf(n) !== 'ok');
  if (!bad.length) return null;
  const loading = bad.some((n) => statusOf(n) === 'loading');
  if (loading) return empty('Cargando información…', `Estamos preparando los datos de ${what}.`);
  const err = bad.some((n) => statusOf(n) === 'error');
  return empty(err ? 'Información no disponible por ahora' : 'Esta información aún no está disponible',
    err ? 'No mostramos cifras porque no se pudieron verificar.' : 'Esta sección aparecerá cuando sus datos estén disponibles.', pendingTables(bad), err);
}
const noResState = () => empty(`No hay viviendas simuladas para ${state.st === 'ALL' ? 'este filtro' : jurisdictionName(state.st)}${state.type !== 'ALL' ? ` · ${housingTypeName(state.type)}` : ''}`,
  `Disponibles en ${resStates().map(jurisdictionName).join(' y ') || 'ningún estado'}${state.type !== 'ALL' ? '. Prueba con “Todos” en tipo de vivienda.' : '.'}`);

/* ---------- Selector visual de tipo de vivienda ---------- */
/* ---------- Resumen ---------- */
function stateAnnualCard() {
  const title = 'Consumo residencial modelado por estado';
  const opts = { id: 'res-annual', q: title, accent: 'res' };
  const unavailable = needTables(['gold_resstock_state_annual'], title);
  if (unavailable) return card({ ...opts, body: unavailable });
  if (state.from > '2018-12' || state.to < '2018-01')
    return card({ ...opts, body: empty('2018 queda fuera del periodo elegido', 'Incluye 2018 para consultar el resumen anual.') });
  const rows = rowsOf('gold_resstock_state_annual');
  const row = rows.find(r => r.state_code === state.st);
  const body = row
    ? `<strong>${esc(jurisdictionName(row.state_code))} · ${nf(row.total_mwh)} MWh</strong>
       <p>${nf(row.mean_kwh)} kWh por vivienda al año · ${nf(row.models)} modelos.</p>
       <p>${row.housing_types.map(t => esc(housingTypeName(t))).join(' · ')}</p>`
    : dataTable(['Estado o distrito', 'Total modelado (MWh)', 'Media por vivienda (kWh)'],
        rows.map(r => [jurisdictionName(r.state_code), r.total_mwh, r.mean_kwh]));
  return card({ ...opts, body, limit: 'ResStock · año completo 2018 · todos los tipos de vivienda. Estimación ponderada del parque residencial.' });
}
function viewResumen() {
  const showAll = state.source === 'ALL';
  const out = [];
  // Hero isométrico
  const p = currentProfile();
  const ht = p?.housing_type;
  const heroMeta = p
    ? `<p class="eyebrow">Vivienda simulada · ResStock</p><h2 class="hero-t">${esc(housingTypeName(p.housing_type))} · ${esc(jurisdictionName(p.state_code))}</h2>
       <p class="sub">Vivienda <strong>modelada</strong> (${esc(p.source_year)}), no una casa real medida.</p>
       <dl class="kv"><div><dt>Al año</dt><dd>${nf(p.annual_kwh)} <small>kWh</small></dd></div><div><dt>Por hora, en promedio</dt><dd>${nf(p.mean_hour_kwh, 2)} <small>kWh</small></dd></div><div><dt>Pico en una hora</dt><dd>${nf(p.peak_hour_kwh, 2)} <small>kWh</small></dd></div></dl>
       <div class="chips">${chip('res', ['kWh', `${p.source_year}`, '1 vivienda simulada'])}</div>`
    : `<p class="eyebrow">Ilustración de referencia</p><h2 class="hero-t">Sin perfil individual del piloto para este filtro</h2>
       <p class="sub">${statusOf('gold_resstock_profile_summary') === 'ok' ? `Los perfiles individuales cubren ${esc(resStates().map(jurisdictionName).join(' y '))}. ` : 'La tabla de viviendas simuladas aún no está disponible. '}La ilustración no muestra cifras.</p>`;
  out.push(`<section class="card hero" aria-label="Tipo de vivienda"><div class="iso-wrap">${isoHouse(ht)}<p class="iso-cap">Ilustración de referencia.</p></div><div class="meta">${heroMeta}</div></section>`);

  const cards = [];
  if (showAll || state.source === 'eia') {
    const s = eiaSeries();
    const e = needTables(['gold_eia_monthly'], 'ventas EIA');
    if (e) cards.push(card({ id: 'R1a', q: 'Electricidad vendida a hogares', accent: 'eia', body: e }));
    else if (!s.length) cards.push(card({ id: 'R1a', q: 'Electricidad vendida a hogares', accent: 'eia', body: empty('Sin datos EIA para el filtro', `No hay meses de ${esc(stateName(state.st))} entre ${state.from} y ${state.to}${state.prelim ? '' : ' con preliminares ocultos'}.`) }));
    else {
      const byYear = new Map();
      for (const r of s) { const y = r.period.slice(0, 4); (byYear.get(y) || byYear.set(y, []).get(y)).push(r); }
      const years = [...byYear.keys()].sort();
      const full = years.filter((y) => byYear.get(y).length === 12);
      const y = full.length ? full[full.length - 1] : years[years.length - 1];
      const rows = byYear.get(y), tot = rows.reduce((a, r) => a + r.mwh, 0), pre = rows.filter((r) => r.status !== 'Final').length;
      cards.push(card({
        id: 'R1a', q: `Electricidad vendida a hogares en ${y}`, accent: 'eia',
        body: `<div class="big">${nf(tot)}<span class="unit" title="1 MWh = 1,000 kWh">MWh</span></div><p class="sub stat">${esc(stateName(state.st))} · ${rows.length === 12 ? 'año completo' : `<strong>parcial: ${rows.length} de 12 meses</strong>`}${pre ? ` · ${pre} meses preliminares` : ''}</p>`,
        chips: `<span class="chip eia"><i></i><b>Fuente: EIA-861M</b> · ${monthLabel(rows[0].period)} a ${monthLabel(rows[rows.length - 1].period)}</span>` + (pre ? preChip('puede cambiar') : ''),
        limit: 'Ventas reportadas por compañías eléctricas; no son consumo por hogar.',
      }));
      const fin = s.filter((r) => r.status === 'Final').length, prel = s.length - fin;
      cards.push(card({
        id: 'R1b', q: 'Meses publicados por EIA', accent: 'eia',
        body: `<div class="big">${nf(fin)}<span class="unit">confirmados</span></div><p class="sub">${nf(prel)} provisionales${state.prelim ? '' : ' ocultos'}; pueden cambiar en próximas publicaciones.</p>`,
        chips: `<span class="chip eia"><i></i><b>EIA-861M</b> · ${monthLabel(state.from)} a ${monthLabel(state.to)}</span>`, more: 'El detalle de meses por estado y año está en la vista Calidad.',
      }));
    }
  }
  if (showAll || state.source === 'res') {
    if (store.manifest?.tables?.gold_resstock_state_annual) cards.push(stateAnnualCard());
    const e = needTables(['gold_resstock_profile_summary'], 'perfiles ResStock');
    if (e) cards.push(card({ id: 'R1c', q: 'Perfiles individuales del piloto', accent: 'res', body: e }));
    else {
      const total = rowsOf('gold_resstock_profile_summary').length, ps = profiles();
      cards.push(card({
        id: 'R1c', q: 'Perfiles individuales del piloto', accent: 'res',
        body: `<div class="big">${nf(ps.length)}<span class="unit">de ${nf(total)} viviendas</span></div><p class="sub">${esc(state.st === 'ALL' ? 'Estados incluidos' : jurisdictionName(state.st))}${state.type === 'ALL' ? '' : ` · ${esc(housingTypeName(state.type))}`}</p>`,
        chips: `<span class="chip res"><i></i><b>ResStock · 2018</b> · ${esc(resStates().map(jurisdictionName).join(' y '))}</span>`, limit: 'Muestra simulada; no representa al estado ni al país.',
      }));
    }
  }
  if (showAll || state.source === 'clim') {
    const e = needTables(['gold_climate'], 'clima');
    if (e) cards.push(card({ id: 'R1d', q: 'Datos de clima disponibles', accent: 'clim', body: e }));
    else {
      const all = rowsOf('gold_climate'), pts = new Set(all.map((r) => r.point_id)), ts = all.map((r) => r.timestamp_utc).sort();
      cards.push(card({
        id: 'R1d', q: 'Datos de clima disponibles', accent: 'clim',
      body: `<div class="big">${pts.size}<span class="unit">ubicaciones</span></div><p class="sub">Colorado · ${nf(all.length)} temperaturas por hora</p>`,
        chips: `<span class="chip clim"><i></i><b>Open-Meteo</b> · ${dateLabel(ts[0])} a ${dateLabel(ts.at(-1))}</span>`, limit: 'Temperatura estimada; se presenta por separado de la electricidad.',
      }));
    }
  }
  if (showAll) {
    const fc = store.manifest?.analytics?.forecast;
    cards.push(card({
      id: 'R1e', q: 'Qué tan cerca estuvieron las estimaciones', accent: 'none',
      body: fc ? `<div class="big">${nf(fc.median_model_smape_pct, 2)}<span class="unit">%</span></div><p class="sub">Diferencia típica frente a las ventas reales; menor es mejor.</p>` : empty('Pendiente', 'La evaluación de estimaciones aún no está disponible.'),
      chips: fc ? `<span class="chip eia"><i></i><b>EIA-861M</b> · evaluación ${esc(fc.holdout[0])}–${esc(fc.holdout[1])}</span>` : '',
      limit: 'Compara meses ya ocurridos; no es un pronóstico futuro.',
    }));
  }
  if (showAll || state.source === 'demo') {
    const demErr = needTables(['gold_demography_state_year'], 'demografía');
    if (demErr) {
      cards.push(card({ id: 'R1f', q: 'Población y ventas por habitante', accent: 'demo', body: demErr }));
    } else {
      const d25 = demoByYear(2025);
      const isAll = state.st === 'ALL';
      const stRow = d25.find((r) => r.state_code === state.st);
      if (isAll) {
        const totPop = d25.reduce((a, r) => a + Number(r.population_estimate), 0);
        const totMwh = d25.reduce((a, r) => a + Number(r.residential_sales_mwh), 0);
        const avgKwh = totPop > 0 ? (totMwh * 1000) / totPop : 0;
        cards.push(card({
          id: 'R1f', q: 'Electricidad por habitante, 2025', accent: 'demo',
          body: `<div class="big">${nf(avgKwh, 1)}<span class="unit">kWh por persona</span></div><p class="sub">50 estados + DC · ${nf(totPop)} residentes (2025)</p>`,
          chips: '<span class="chip demo"><i></i><b>Census PEP V2025 + EIA-861M</b> · 2025</span>',
          limit: 'Ventas a hogares ÷ población; no es la factura de un hogar.',
        }));
      } else if (stRow) {
        cards.push(card({
          id: 'R1f', q: `Electricidad por habitante, 2025 · ${jurisdictionName(stRow.state_code)}`, accent: 'demo',
          body: `<div class="big">${nf(stRow.residential_kwh_per_capita, 1)}<span class="unit">kWh por persona</span></div><p class="sub">${jurisdictionName(stRow.state_code)} · ${nf(stRow.population_estimate)} residentes · ${nf(stRow.population_density_per_sq_mi / SQMI_TO_KM2, 1)} personas/km²</p>`,
          chips: `<span class="chip demo"><i></i><b>Census PEP + EIA-861M</b> · 2025 · ${nf(stRow.residential_sales_mwh)} MWh</span>`,
          limit: 'Ventas a hogares ÷ población; descriptivo, no explica causas.',
        }));
      }
    }
  }
  out.push(`<div class="grid g4">${cards.join('')}</div>`);

  // Comparación de alcance: dos conjuntos distintos, sin presentarlos como una misma población.
  if (showAll || state.source === 'eia' || state.source === 'res') {
    const co = eiaIdx?.get('CO');
    const tot = co ? [...co.entries()].filter(([p]) => p.startsWith('2018')) : [];
    out.push(card({
      id: 'R2', q: '¿Se pueden comparar las simulaciones con las ventas reales?', accent: 'none',
      body: `${empty('Miden cosas distintas', 'EIA reúne las ventas de todo el estado. ResStock simula viviendas de ejemplo; sus resultados no representan las ventas estatales.')}
      <div class="tbl-wrap" style="max-height:none"><table class="t wrap"><caption class="sr">Qué representa cada fuente en Colorado durante 2018</caption><thead><tr><th scope="col">Fuente</th><th scope="col">Qué representa</th><th scope="col">Periodo</th><th scope="col">Para qué sirve</th></tr></thead><tbody>
      <tr><td>EIA-861M</td><td>Ventas eléctricas residenciales de Colorado</td><td>Ene–dic 2018</td><td>Observar el total estatal</td></tr>
      <tr><td>ResStock</td><td>${(() => { const n = (resSummary() || []).filter((r) => r.state_code === 'CO').length; return n ? `${n} viviendas simuladas de Colorado` : 'Viviendas simuladas de Colorado'; })()}</td><td>2018</td><td>Explorar perfiles de consumo</td></tr></tbody></table></div>`,
      more: 'Se usa Colorado 2018 como ejemplo porque ahí coinciden ambas fuentes. La cifra preliminar 87.16 % no se reprodujo y no mide precisión.',
    }));
  }

  // R3: cómo leer las fuentes y unidades (definiciones; las cifras por estado están en Patrones)
  out.push(card({
    id: 'R3', q: '¿Cómo leer estas cifras?', accent: 'none',
    body: `<div class="dim-grid">
      <div class="dim-card"><span class="dot eia"></span><b>Ventas de electricidad (MWh)</b><div class="sub">Total mensual que las compañías reportan para los hogares de un estado. 1 MWh = 1,000 kWh.</div></div>
      <div class="dim-card"><span class="dot res"></span><b>Consumo de viviendas simuladas (kWh)</b><div class="sub">Perfiles de viviendas modeladas en 2018 para explorar cuándo y cuánto consumen.</div></div>
      <div class="dim-card"><span class="dot demo"></span><b>Electricidad por habitante</b><div class="sub">Ventas residenciales divididas entre la población. Ayuda a comparar estados de distinto tamaño.</div></div>
      <div class="dim-card"><span class="dot clim"></span><b>Temperatura (°C)</b><div class="sub">Clima horario consultado en dos ubicaciones; se presenta separado del consumo.</div></div>
    </div>`,
    limit: 'Las fuentes no se suman entre sí y ninguna comparación implica causa.',
    more: 'Periodos disponibles: ventas EIA de 2018 a 2026; viviendas simuladas de 2018; temperaturas del 1 al 7 de enero de 2018. Washington D. C. es un distrito federal.',
  }));
  return out.join('');
}

/* ---------- Patrones ---------- */
const YCOL = ['#c9dcf7', '#a8c5f0', '#86addf', '#6595d3', '#437dc4', '#2b67b5', '#1e55a0', '#16427e', '#0c2d5a'];
const TYPE_COL = { 'Single-Family Detached': '#0f8a6d', 'Single-Family Attached': '#6d4fd1', 'Mobile Home': '#d98a1f', 'Multi-Family with 2 - 4 Units': '#2b8fc4', 'Multi-Family with 5+ Units': '#6b7280' };
const typeCol = (t) => TYPE_COL[t] || '#6b7280';

function patternCalendar() {
  const table = 'gold_resstock_daily';
  const opts = { id: 'patrones-calendario', q: 'Consumo diario de viviendas simuladas', accent: 'res' };
  const unavailable = needTables([table], 'patrones diarios de ResStock');
  if (unavailable) return card({ ...opts, body: unavailable });
  const rows = rowsOf(table).filter(r =>
    (state.st === 'ALL' || r.state_code === state.st) &&
    (state.type === 'ALL' || r.housing_type === state.type) &&
    r.date >= state.startDate && r.date <= state.endDate);
  if (!rows.length) return card({ ...opts, body: empty('Sin días para este filtro',
    'El piloto cubre Colorado y Nueva York en 2018. Elige un tipo de vivienda incluido en la muestra.') });

  const group = (key) => {
    const result = new Map();
    for (const row of rows) {
      const value = result.get(row[key]) || { records: 0, sum: 0 };
      value.records++;
      value.sum += row.kwh;
      result.set(row[key], value);
    }
    return result;
  };
  const mean = ({ sum, records }) => sum / records;
  const summary = (key, labels) => {
    const values = group(key);
    return Object.entries(labels).filter(([id]) => values.has(id)).map(([id, label]) => {
      const value = values.get(id);
      return [label, nf(mean(value), 2), value.records];
    });
  };
  const base = Date.parse(rows[0].date);
  const days = [...group('date')].map(([date, value]) => ({
    x: (Date.parse(date) - base) / 86400000, y: mean(value),
    tip: `${dateLabel(date)} · ${nf(mean(value), 2)} kWh · ${value.records} viviendas`,
  }));
  const dailyPlot = slot(width => {
    const step = Math.ceil(days.length / (width < 500 ? 4 : 7));
    const xTicks = days.filter((_, i) => i % step === 0).map(({ x }) => ({
      x, label: new Date(base + x * 86400000).toISOString().slice(5, 10),
    }));
    return lineChart({ width, height: 235, xTicks, aria: 'Consumo eléctrico medio por día en kWh',
      series: [{ name: 'Consumo medio por vivienda (kWh)', color: '#0f8a6d', points: days,
        markers: days.length < 15 }] });
  });
  const cols = ['Grupo', 'Promedio (kWh/vivienda/día)', 'Días de vivienda'];
  return card({ ...opts, body:
    `<p class="sub">${esc(stateName(state.st))} · ${days.length} días · ${new Set(rows.map(r => r.bldg_id)).size} perfiles del piloto</p>` +
    dailyPlot +
    '<h3>Por temporada</h3>' + dataTable(cols, summary('season', {
      winter: 'Invierno (dic–feb)', spring: 'Primavera (mar–may)', summer: 'Verano (jun–ago)', autumn: 'Otoño (sep–nov)',
    }), 4, 'Comparación por temporada') +
    '<h3>Por tipo de día</h3>' + dataTable(cols, summary('day_type', {
      weekday: 'Lunes a viernes', weekend: 'Fin de semana', holiday: 'Festivo federal observado',
    }), 3, 'Comparación por tipo de día'),
    limit: 'ResStock 2018 · días completos en hora local. Cada día de cada vivienda cuenta como una observación.',
    more: 'Los festivos se clasifican según el calendario federal de la OPM. Los resultados describen la muestra del piloto.',
  });
}

function viewPatrones() {
  const out = [];
  const isIndividual = Boolean(state.profile && state.profile !== 'ALL');
  const p = currentProfile();
  const heroHt = isIndividual ? p?.housing_type : (state.type !== 'ALL' ? state.type : p?.housing_type);
  const heroTitle = isIndividual
    ? `${esc(housingTypeName(p?.housing_type || ''))} · ${esc(jurisdictionName(p?.state_code || ''))}`
    : (state.type !== 'ALL' ? `${esc(housingTypeName(state.type))} · ${esc(state.st === 'ALL' ? 'Muestra general' : jurisdictionName(state.st))}` : `Todos los tipos de vivienda · ${esc(state.st === 'ALL' ? 'Todos los estados' : jurisdictionName(state.st))}`);
  const heroSub = isIndividual
    ? 'Vista individual de una vivienda simulada.'
    : `Promedio de las viviendas simuladas del filtro.`;
  const heroChip = isIndividual
    ? (p ? chip('res', ['kWh', 'vivienda simulada']) : '')
    : chip('res', ['kWh', 'promedio de la muestra']);
  const hero = `<section class="card hero" aria-label="Tipo de vivienda"><div class="iso-wrap">${isoHouse(heroHt)}<p class="iso-cap">Ilustración de referencia.</p></div><div class="meta"><p class="eyebrow">${isIndividual ? 'Una vivienda simulada' : 'Viviendas simuladas · promedio'}</p><h2 class="hero-t">${heroTitle}</h2><p class="sub">${heroSub}</p><div class="chips">${heroChip}</div></div></section>`;
  out.push(hero);
  if (state.gran === 'monthly') {
    out.push('<div class="grid g2">' + patternP1() + patternP1b() + '</div>' + patternP3() + patternP4());
    const scale = store.manifest?.scale10k;
    if (scale?.estado === 'verificado' && scale.perfiles === 10000) {
      const unavailable = needTables(['gold_resstock_scale10k_monthly'], 'muestra de 10,000 perfiles');
      const rows = (rowsOf('gold_resstock_scale10k_monthly') || [])
        .filter(r => (state.st === 'ALL' || r.state_code === state.st) && inRange(r.period));
      const byMonth = new Map();
      for (const row of rows) {
        const month = byMonth.get(row.period) || { profiles: 0, kwh: 0 };
        month.profiles += row.profiles;
        month.kwh += row.mean_kwh * row.profiles;
        byMonth.set(row.period, month);
      }
      out.push(card({
        id: 'scale10k-monthly', q: 'Consumo mensual · muestra de 10,000 perfiles', accent: 'res',
        body: unavailable || (rows.length
          ? dataTable(['Mes', 'Perfiles', 'Promedio por vivienda (kWh)'],
              [...byMonth].sort(([a], [b]) => a.localeCompare(b))
                .map(([period, month]) => [monthLabel(period), month.profiles, nf(month.kwh / month.profiles, 2)]))
          : empty('Sin datos para este periodo', 'Elige un mes de 2018.')),
        limit: 'ResStock 2018 · promedio de viviendas simuladas de todos los tipos.',
      }));
    }
  } else out.push(state.gran === 'daily' ? patternCalendar() : patternP2());
  return out.join('');
}

function patternP1() {
  const e = needTables(['gold_eia_monthly'], 'ventas EIA');
  const base = { id: 'P1', q: '¿En qué meses se vende más electricidad a los hogares?', accent: 'eia' };
  if (e) return card({ ...base, body: e });
  const s = eiaSeries();
  if (!s.length) return card({ ...base, body: empty('Sin datos EIA para el filtro', `No hay meses de ${esc(stateName(state.st))} entre ${state.from} y ${state.to}.`) });
  const by = new Map();
  for (const r of s) (by.get(r.period.slice(0, 4)) || by.set(r.period.slice(0, 4), []).get(r.period.slice(0, 4))).push(r);
  const years = [...by.keys()].sort();
  const series = years.map((y, i) => {
    const rows = by.get(y), pre = rows.some((r) => r.status !== 'Final');
    return { name: `${y}${pre ? ' (preliminar)' : ''}`, color: YCOL[Math.min(YCOL.length - 1, Math.round((i / Math.max(1, years.length - 1)) * (YCOL.length - 1)))], dash: pre ? '6 4' : '',
      points: rows.map((r) => ({ x: +r.period.slice(5), y: r.mwh, tip: `${r.period} · ${nf(r.mwh)} MWh · ${r.status === 'Final' ? 'Final' : 'Preliminar, puede cambiar'}` })) };
  });
  const peak = s.reduce((a, r) => (r.mwh > a.mwh ? r : a));
  const aria = `Ventas mensuales de electricidad para ${stateName(state.st)}; el máximo observado es ${nf(peak.mwh)} MWh en ${monthLabel(peak.period)}.`;
  const pre = s.some((r) => r.status !== 'Final');
  return card({
    ...base,
    body: slot((w) => lineChart({ width: w, series, xTicks: MES.map((m, i) => ({ x: i + 1, label: m })), xDomain: [1, 12], yLabel: 'Ventas (MWh)', aria, yFmt: cmp })) + dataTable(['Mes', 'Estado', 'Ventas residenciales (MWh)', 'Publicación'], s.map((r) => [monthLabel(r.period), state.st === 'ALL' ? 'EE. UU.' : jurisdictionName(state.st), r.mwh, r.status === 'Final' ? 'Definitivo' : 'Preliminar']), 80),
    chips: chip('eia', ['MWh', `${monthLabel(s[0].period)} a ${monthLabel(s[s.length - 1].period)}`, state.st === 'ALL' ? '51 estados y DC' : jurisdictionName(state.st)]) + (pre ? preChip('línea punteada') : ''),
    limit: 'Una línea por año; punteada = con meses preliminares. Ventas totales, no consumo por hogar.',
    more: esc(aria),
  });
}

function patternP1b() {
  const base = { id: 'P1b', q: '¿Cómo cambia mes a mes cada vivienda simulada?', accent: 'res' };
  const e = needTables(['gold_resstock_monthly', 'gold_resstock_profile_summary'], 'perfiles ResStock');
  if (e) return card({ ...base, body: e });
  const ps = profiles();
  if (!ps.length) return card({ ...base, body: noResState() });
  const ids = new Set(ps.map((x) => String(x.bldg_id)));
  const rows = rowsOf('gold_resstock_monthly').filter((r) => ids.has(String(r.bldg_id)) && inRange(r.source_period));
  if (!rows.length) return card({ ...base, body: empty('Sin datos ResStock en el periodo', `El piloto cubre 2018; el rango ${state.from}…${state.to} no lo intersecta.`) });
  const series = ps.map((x) => ({ name: `${housingTypeName(x.housing_type)} (${jurisdictionName(x.state_code)})`, color: typeCol(x.housing_type), markers: true,
    points: rows.filter((r) => String(r.bldg_id) === String(x.bldg_id)).map((r) => ({ x: +r.source_period.slice(5), y: +r.kwh_month, tip: `${housingTypeName(x.housing_type)} · ${r.source_period} · ${nf(r.kwh_month)} kWh` })) })).filter((s) => s.points.length);
  const aria = `Consumo mensual modelado en kWh de ${series.length} viviendas simuladas de ${state.st === 'ALL' ? 'los estados incluidos' : jurisdictionName(state.st)}, según el calendario estándar del este de Estados Unidos.`;
  return card({
    ...base,
    body: slot((w) => lineChart({ width: w, series, xTicks: MES.map((m, i) => ({ x: i + 1, label: m })), xDomain: [1, 12], yLabel: 'Consumo (kWh/mes)', aria, yFmt: cmp })) + dataTable(['Vivienda simulada', 'Mes', 'Consumo (kWh)'], rows.map((r) => { const x = ps.find((profile) => String(profile.bldg_id) === String(r.bldg_id)); return [`${housingTypeName(x?.housing_type || r.housing_type)} · ${jurisdictionName(x?.state_code || r.state_code)}`, monthLabel(r.source_period), +r.kwh_month]; })),
    chips: chip('res', ['kWh', 'mensual', `${ps.length} viviendas simuladas`, 'hora estándar del este']),
    limit: 'Una vivienda simulada por tipo y estado: explorar, no generalizar.',
    more: esc(aria),
  });
}

function patternP3() {
  const base = { id: 'P3', q: '¿Qué tipo de vivienda simulada usa más electricidad al año?', accent: 'res' };
  const e = needTables(['gold_resstock_profile_summary'], 'perfiles ResStock');
  if (e) return card({ ...base, body: e });
  const ps = profiles();
  if (!ps.length) return card({ ...base, body: noResState() });
  if (state.to < '2018-01' || state.from > '2018-12') return card({ ...base, body: empty('Sin datos ResStock en el periodo', `El resumen anual corresponde a 2018; el rango ${state.from}…${state.to} no lo incluye.`) });
  const sts = [...new Set(ps.map((x) => x.state_code))].sort();
  const groups = sts.map((s) => ({ label: jurisdictionName(s), bars: ps.filter((x) => x.state_code === s).map((x) => ({ name: housingTypeName(x.housing_type), color: typeCol(x.housing_type), value: +x.annual_kwh, tip: `${jurisdictionName(s)} · ${housingTypeName(x.housing_type)} · ${nf(x.annual_kwh)} kWh` })) }));
  const aria = `Barras de consumo anual modelado en kWh por tipo de vivienda en ${sts.join(' y ')}.`;
  return card({
    ...base,
    body: slot((w) => barChart({ width: w, groups, yLabel: 'kWh al año', aria, yFmt: cmp })) + dataTable(['Estado', 'Tipo de vivienda', 'Consumo anual (kWh)'], ps.map((x) => [jurisdictionName(x.state_code), housingTypeName(x.housing_type), +x.annual_kwh])),
    chips: chip('res', ['kWh', 'año 2018', `${ps.length} viviendas simuladas`]),
    limit: 'Un ejemplo por tipo y estado, no una comparación estadística.',
    more: esc(aria),
  });
}

function patternP4() {
  const base = { id: 'P4', q: '¿Los estados más densos usan más o menos electricidad por persona?', accent: 'demo' };
  const e = needTables(['gold_demography_state_year'], 'demografía y ventas estatales');
  if (e) return card({ ...base, body: e });

  const activeYear = Number(state.demoYear || 2025);
  const allYearRows = demoByYear(activeYear);
  if (!allYearRows.length) {
    return card({ ...base, body: empty('Sin datos demográficos para el año', `No se encontraron registros para el año ${activeYear}.`) });
  }

  // Líderes del año
  const popLeader = [...allYearRows].sort((a, b) => b.population_estimate - a.population_estimate)[0];
  const salesLeader = [...allYearRows].sort((a, b) => b.residential_sales_mwh - a.residential_sales_mwh)[0];
  const kwhLeader = [...allYearRows].sort((a, b) => b.residential_kwh_per_capita - a.residential_kwh_per_capita)[0];
  const stateDensities = allYearRows.filter((r) => r.state_code !== 'DC');
  const densLeader = [...stateDensities].sort((a, b) => b.population_density_per_sq_mi - a.population_density_per_sq_mi)[0];
  const dcRow = allYearRows.find((r) => r.state_code === 'DC');

  // Selector de año 2020-2025
  const years = [2020, 2021, 2022, 2023, 2024, 2025];
  const yearTabs = `<div class="year-tabs" role="group" aria-label="Año de análisis demográfico">${years.map((y) => `<button type="button" class="year-tab ${y === activeYear ? 'active' : ''}" data-demo-year="${y}" aria-pressed="${y === activeYear}">${y}</button>`).join('')}</div>`;

  // Resumen de las 4 dimensiones y líderes
  const summaryStrip = `
  <div class="dim-grid">
    <div class="dim-card">
      <span class="eyebrow">Población</span>
      <b>Mayor población</b>
      <div style="font-size:18px;font-weight:700;color:var(--demo);margin:4px 0">${esc(jurisdictionName(popLeader.state_code))}</div>
      <div>${nf(popLeader.population_estimate)} residentes al 1 de julio</div>
    </div>
    <div class="dim-card">
      <span class="eyebrow">Densidad</span>
      <b>Estado con mayor densidad</b>
      <div style="font-size:18px;font-weight:700;color:var(--demo);margin:4px 0">${esc(jurisdictionName(densLeader.state_code))}</div>
      <div>${nf(densLeader.population_density_per_sq_mi / SQMI_TO_KM2, 1)} hab./km² <span class="badge-dc" title="Washington D. C. es un distrito federal, no un estado">D.C.: ${nf((dcRow?.population_density_per_sq_mi || 0) / SQMI_TO_KM2, 1)} hab./km²</span></div>
    </div>
    <div class="dim-card">
      <span class="eyebrow">Ventas totales</span>
      <b>Mayores ventas totales</b>
      <div style="font-size:18px;font-weight:700;color:var(--demo);margin:4px 0">${esc(jurisdictionName(salesLeader.state_code))}</div>
      <div>${nf(salesLeader.residential_sales_mwh)} MWh/año</div>
    </div>
    <div class="dim-card">
      <span class="eyebrow">Por habitante</span>
      <b>Mayores ventas por habitante</b>
      <div style="font-size:18px;font-weight:700;color:var(--demo);margin:4px 0">${esc(jurisdictionName(kwhLeader.state_code))}</div>
      <div>${nf(kwhLeader.residential_kwh_per_capita, 1)} kWh por persona al año</div>
    </div>
  </div>`;

  // Gráfica de dispersión
  const includeDc = Boolean(state.demoIncludeDc);
  const chartRows = includeDc ? allYearRows : allYearRows.filter((r) => r.state_code !== 'DC');
  const minPop = Math.min(...chartRows.map((r) => Number(r.population_estimate)));
  const maxPop = Math.max(...chartRows.map((r) => Number(r.population_estimate)));
  const sqrtMin = Math.sqrt(minPop || 1);
  const sqrtMax = Math.sqrt(maxPop || 1);

  const points = chartRows.map((r) => {
    const pop = Number(r.population_estimate);
    // Escala cuadrática acotada perceptible entre 4px y 14px
    const popRadius = 4 + ((Math.sqrt(pop) - sqrtMin) / (sqrtMax - sqrtMin || 1)) * 10;
    return {
      x: Number(r.population_density_per_sq_mi) / SQMI_TO_KM2,
      y: Number(r.residential_kwh_per_capita),
      r: Number(popRadius.toFixed(1)),
      state_code: r.state_code,
      label: r.state_code,
      isDc: r.state_code === 'DC',
      isSelected: r.state_code === state.st,
      showLabel: ['CA', 'TX', 'FL', 'NY', 'NJ', 'LA', 'DC', 'HI', 'WY', 'AK'].includes(r.state_code) || r.state_code === state.st,
      tip: `${jurisdictionName(r.state_code)} · Año ${r.year}
· Población residente: ${nf(r.population_estimate)} hab. (radio proporcional)
· Ventas por persona: ${nf(r.residential_kwh_per_capita, 2)} kWh por persona al año
· Densidad estimada: ${nf(r.population_density_per_sq_mi / SQMI_TO_KM2, 2)} hab./km²
· Ventas residenciales: ${nf(r.residential_sales_mwh, 2)} MWh
· Superficie terrestre: ${nf(r.land_area_sq_mi_2020 * SQMI_TO_KM2, 2)} km²`,
    };
  });

  const chartCtl = `
  <div class="ctl" style="justify-content:space-between;margin-top:14px">
    <label class="tog"><input type="checkbox" id="chk-demo-dc" ${includeDc ? 'checked' : ''}> Mostrar Washington D. C. en la gráfica</label>
    <span class="sub" style="font-size:12px;color:var(--ink-2);margin:0">${includeDc ? 'Es un distrito federal y su densidad es mucho mayor.' : 'El distrito permanece visible en la tabla.'}</span>
  </div>`;

  const ariaChart = `Gráfica de ventas por habitante frente a densidad poblacional para el año ${activeYear}. El tamaño de los círculos representa la población.`;
  const chartHtml = slot((w) => scatterChart({
    width: w,
    height: 350,
    points,
    xLabel: 'Densidad poblacional (habitantes/km²)',
    yLabel: 'Electricidad vendida por habitante (kWh/año)',
    aria: ariaChart,
    xFmt: (v) => nf(v),
    yFmt: (v) => nf(v),
  })) + `<p class="sub how"><strong>Cómo leerla:</strong> más a la derecha significa más habitantes por km²; más arriba, más ventas por persona. El tamaño del círculo representa la población. Las etiquetas son abreviaturas; la tabla muestra los nombres completos.</p>`;

  // Tabla interactiva ordenable
  const sortCol = state.demoSortCol || 'residential_kwh_per_capita';
  const sortAsc = Boolean(state.demoSortAsc);

  const sortedRows = [...allYearRows].sort((a, b) => {
    let va = a[sortCol];
    let vb = b[sortCol];
    if (typeof va === 'string') {
      return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    va = Number(va);
    vb = Number(vb);
    return sortAsc ? va - vb : vb - va;
  });

  const cols = [
    { key: 'state_code', label: 'Estado o distrito', numeric: false },
    { key: 'population_estimate', label: 'Población', numeric: true },
    { key: 'population_density_per_sq_mi', label: 'Personas por km²', numeric: true },
    { key: 'residential_sales_mwh', label: 'Ventas residenciales (MWh/año)', numeric: true },
    { key: 'residential_kwh_per_capita', label: 'Ventas por persona (kWh/año)', numeric: true },
    { key: 'land_area_sq_mi_2020', label: 'Superficie (km²)', numeric: true },
  ];

  const thHtml = cols.map((c) => {
    const isSorted = sortCol === c.key;
    const ariaSort = isSorted ? (sortAsc ? 'ascending' : 'descending') : 'none';
    const sortIcon = isSorted ? (sortAsc ? '▲' : '▼') : '↕';
    return `<th scope="col" aria-sort="${ariaSort}" class="${c.numeric ? 'n' : ''}">
      <button type="button" class="btn-sort" data-demo-sort="${c.key}">
        <span>${c.label}</span>
        <span class="sort-icon" aria-hidden="true">${sortIcon}</span>
      </button>
    </th>`;
  }).join('');

  const tableHeader = `
  <thead>
    <tr>
      <th scope="col" style="width:40px" aria-label="Lugar en la lista">#</th>
      ${thHtml}
    </tr>
  </thead>`;

  const tableBody = sortedRows.map((r, i) => {
    const isSel = r.state_code === state.st;
    const isDc = r.state_code === 'DC';
    const name = jurisdictionName(r.state_code);
    return `<tr class="${isSel ? 'sel' : ''}">
      <td class="sub">${i + 1}</td>
      <th scope="row"><strong>${esc(name)}</strong>${isDc ? '<span class="badge-dc" title="Washington D. C. es un distrito federal, no un estado">Distrito federal</span>' : ''}</th>
      <td class="n">${nf(r.population_estimate)}</td>
      <td class="n">${nf(r.population_density_per_sq_mi / SQMI_TO_KM2, 2)}</td>
      <td class="n">${nf(r.residential_sales_mwh, 2)}</td>
      <td class="n"><strong>${nf(r.residential_kwh_per_capita, 2)}</strong></td>
      <td class="n">${nf(r.land_area_sq_mi_2020 * SQMI_TO_KM2, 2)}</td>
    </tr>`;
  }).join('');

  const tableHtml = `
  <div style="margin-top:16px">
    <div style="display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;align-items:center;margin-bottom:6px">
      <h3 class="h3">50 estados + DC · ${activeYear}</h3>
      <span class="sub" style="font-size:12px;margin:0">Selecciona una columna para ordenar</span>
    </div>
    <div class="tbl-wrap" style="max-height:360px">
      <table class="t">
        <caption class="sr">Clasificación demográfica y eléctrica por estado, año ${activeYear}</caption>
        ${tableHeader}
        <tbody>${tableBody}</tbody>
      </table>
    </div>
  </div>`;

  const limitText = `<strong>Descriptivo, no causal.</strong> El consumo también depende del clima, la calefacción a gas, las tarifas y el tipo de hogar. Cifras oficiales agregadas (EIA-861M + Census PEP Vintage 2025), aparte de ResStock.`;

  return card({
    ...base,
    body: yearTabs + summaryStrip + chartCtl + chartHtml + tableHtml,
    chips: chip('demo', [`Año ${activeYear}`, '50 estados + DC', 'ventas por persona · habitantes por km²']),
    limit: '<strong>Descriptivo, no causal.</strong>',
    more: limitText.replace('<strong>Descriptivo, no causal.</strong> ', ''),
  });
}

function patternP2() {
  const isIndividual = Boolean(state.profile && state.profile !== 'ALL');
  const ps = profiles();
  if (!ps.length) return card({ id: 'P2', q: 'Patrones horarios ResStock', accent: 'res', body: noResState() });

  const p = isIndividual ? (ps.find((x) => String(x.bldg_id) === String(state.profile)) || ps[0]) : null;
  const base = {
    id: 'P2',
    q: isIndividual
      ? '¿A qué hora del día usa más electricidad esta vivienda simulada?'
      : '¿A qué hora del día se usa más electricidad en las viviendas simuladas?',
    accent: 'res',
  };

  const tableNeeded = isIndividual ? 'gold_resstock_pattern' : 'gold_resstock_pattern_aggregate';
  if (['lazy', 'pending'].includes(statusOf(tableNeeded))) {
    ensureTable(tableNeeded).then(() => render());
  }

  const e = needTables([tableNeeded, 'gold_resstock_profile_summary'], isIndividual ? 'patrones horarios individuales' : 'patrones horarios agregados');
  if (e) return card({ ...base, body: e });

  const selProfile = `<div class="ctl"><label>Vivienda <select id="sel-profile">
    <option value="ALL" ${!isIndividual ? 'selected' : ''}>Promedio de la muestra</option>
    <optgroup label="Una vivienda simulada">
      ${ps.map((x, i) => `<option value="${x.bldg_id}" ${(isIndividual && String(x.bldg_id) === String(p?.bldg_id)) ? 'selected' : ''}>Muestra ${i + 1} · ${esc(housingTypeName(x.housing_type))} · ${esc(jurisdictionName(x.state_code))}</option>`).join('')}
    </optgroup>
  </select></label>
    <div class="seg" role="group" aria-label="Tipo de día"><button type="button" data-day="weekday" aria-pressed="${state.day === 'weekday'}">Día laboral</button><button type="button" data-day="weekend" aria-pressed="${state.day === 'weekend'}">Fin de semana</button></div></div>`;

  let rows;
  if (isIndividual) {
    rows = (rowsOf('gold_resstock_pattern') || []).filter((r) => String(r.bldg_id) === String(p.bldg_id) && r.day_type === state.day && inRange(r.period_local));
  } else {
    rows = (rowsOf('gold_resstock_pattern_aggregate') || []).filter((r) => (state.st === 'ALL' || r.state_code === state.st) && (state.type === 'ALL' || r.housing_type === state.type) && r.day_type === state.day && inRange(r.period_local));
  }

  if (!rows.length) return card({ ...base, body: selProfile + empty('Sin patrones para el filtro', `No hay filas de ${state.day === 'weekday' ? 'día laboral' : 'fin de semana'} para este filtro entre ${state.from} y ${state.to}.`) });

  const allTzs = [...new Set(rows.map((r) => r.time_zone))];
  const activeTz = state.tz && allTzs.includes(state.tz) ? state.tz : allTzs[0];
  const tzRows = isIndividual ? rows : rows.filter((r) => r.time_zone === activeTz);

  const tzSwitcher = (!isIndividual && allTzs.length > 1)
    ? `<div class="ctl" style="margin-top:6px"><label>Hora local de la zona <select id="sel-tz">${allTzs.map((z) => `<option value="${esc(z)}" ${z === activeTz ? 'selected' : ''}>${esc(timezoneName(z))}</option>`).join('')}</select></label><span class="sub" style="font-size:12px;margin:0">Se muestran por separado para comparar horas equivalentes.</span></div>`
    : '';

  const sel = selProfile + tzSwitcher;
  const tz = activeTz;
  const cells = new Map(), acc = new Map(), periods = [...new Set(tzRows.map((r) => r.period_local))].sort();
  for (const r of tzRows) {
    const k = `${r.period_local}|${r.hour_local}`, a = acc.get(k) || { s: 0, n: 0, part: false };
    a.s += +r.median_kwh; a.n++; a.part ||= !!r.is_partial_period; acc.set(k, a);
    if (r.is_partial_period) cells.set(`${r.period_local}|partial`, true);
  }
  for (const [k, a] of acc) cells.set(k, { v: a.s / a.n, partial: a.part });
  const nPart = periods.filter((x) => cells.get(`${x}|partial`)).length;
  const hourAvg = Array.from({ length: 24 }, (_, h) => { const v = periods.map((x) => cells.get(`${x}|${h}`)?.v).filter((v) => v != null); return v.length ? v.reduce((a, b) => a + b) / v.length : -1; });
  const pk = hourAvg.indexOf(Math.max(...hourAvg));

  const aria = isIndividual
    ? `Mapa de calor del consumo típico por hora en ${timezoneName(tz)}, ${periods.length} meses; la hora con mayor consumo es ${String(pk).padStart(2, '0')}:00.`
    : `Mapa de calor del consumo típico por hora en ${timezoneName(tz)}, ${periods.length} meses; la hora con mayor consumo es ${String(pk).padStart(2, '0')}:00.`;

  const tableHead = isIndividual
    ? ['Mes', 'Tipo de día', 'Hora local', 'Consumo típico (kWh)']
    : ['Mes', 'Tipo de día', 'Hora local', 'Estado', 'Tipo de vivienda', 'Consumo típico (kWh)', 'Viviendas simuladas'];

  const tableRows = isIndividual
    ? tzRows.map((r) => [monthLabel(r.period_local), state.day === 'weekday' ? 'Laboral' : 'Fin de semana', `${String(r.hour_local).padStart(2, '0')}:00`, +r.median_kwh])
    : tzRows.map((r) => [monthLabel(r.period_local), state.day === 'weekday' ? 'Laboral' : 'Fin de semana', `${String(r.hour_local).padStart(2, '0')}:00`, jurisdictionName(r.state_code), housingTypeName(r.housing_type), +r.median_kwh, r.n_profiles]);

  const chips = isIndividual
    ? chip('res', ['consumo por hora', timezoneName(tz), 'vivienda simulada'])
    : chip('res', ['consumo por hora', timezoneName(tz), 'muestra simulada']);

  const limit = isIndividual
    ? 'Una sola vivienda simulada.'
    : '<strong>Muestra simulada: no representa a la población ni a las ventas totales.</strong>';
  const howHm = 'Cada fila representa un mes y cada columna una hora del día. Un color más intenso indica mayor consumo típico. Los valores resumen viviendas simuladas; no son lecturas de hogares reales.';

  return card({
    ...base,
    body: sel + slot((w) => heatmap({ width: w, rows: periods, cells, unit: 'kWh por hora', aria })) + `<p class="sub"><strong>${esc(timezoneName(tz))}</strong>${nPart ? ` · ${nPart} mes(es) con cobertura parcial se distinguen con borde punteado.` : ''}</p>` + dataTable(tableHead, tableRows),
    chips,
    limit,
    more: `${howHm} ${esc(aria)}`,
  });
}

/* ---------- Clima ---------- */
function climateCoverageByState() {
  const coverage = new Map();
  for (const { state_code, period } of rowsOf('gold_climate_noaa_monthly') || []) {
    const range = coverage.get(state_code) || { first: period, last: period, months: 0 };
    if (period < range.first) range.first = period;
    if (period > range.last) range.last = period;
    range.months++;
    coverage.set(state_code, range);
  }
  return coverage;
}

const climateRangeLabel = ({ first, last }) => `${monthLabel(first)} a ${monthLabel(last)}`;

function stateClimateCard() {
  const opts = { id: 'clima-estatal', q: 'Clima y ventas de electricidad por mes', accent: 'clim' };
  const unavailable = needTables(['gold_climate_noaa_monthly', 'gold_eia_monthly'], 'clima y ventas estatales');
  if (unavailable) return card({ ...opts, body: unavailable });
  if (state.st === 'ALL') return card({ ...opts, body: empty('Elige un estado', 'Selecciona un estado en Filtros para comparar sus meses.') });
  if (state.st === 'DC') return card({ ...opts, body: empty('Sin cobertura climática para DC', 'Esta serie de NOAA cubre los 50 estados.') });
  const rows = rowsOf('gold_climate_noaa_monthly').filter(r => r.state_code === state.st && inRange(r.period));
  const coverage = climateCoverageByState().get(state.st);
  if (!rows.length) return card({ ...opts, body: empty('Sin datos para este periodo', coverage
    ? `Cobertura NOAA para ${esc(jurisdictionName(state.st))}: ${climateRangeLabel(coverage)}.`
    : 'Esta serie no contiene registros para el estado seleccionado.') });
  const monthlyChart = (label, color, value) => `<section><h3 class="climate-chart-title">${esc(label)}</h3>` + slot(width => {
    const points = rows.map((r, x) => ({ x, y: value(r), tip: monthLabel(r.period) }))
      .filter(p => Number.isFinite(p.y))
      .map(p => ({ ...p, tip: `${p.tip} · ${nf(p.y, 1)}` }));
    const step = Math.ceil(rows.length / (width < 500 ? 4 : 8));
    const xTicks = rows.flatMap((r, x) => x % step === 0 ? [{ x, label: monthLabel(r.period) }] : []);
    return lineChart({ width, height: 230, series: [{ name: label, color, points }], xTicks,
      xDomain: [0, Math.max(1, rows.length - 1)], aria: `${label} por mes`,
      padding: { l: 88, r: 38, t: 16, b: 34 } });
  }) + '</section>';
  const plots = '<div class="grid g2">' +
    monthlyChart('Temperatura media (°C)', '#b45f06', r => r.temperature_mean_c) +
    monthlyChart('Ventas residenciales (MWh)', '#2453c7', r => eiaIdx?.get(r.state_code)?.get(r.period)?.mwh) +
    '</div>';
  const displayStatus = {
    complete_historical: 'Histórico',
    complete_revisable: 'Sujeto a revisión',
    partial_historical: 'Histórico · sin grados-día',
    partial_revisable: 'Sujeto a revisión · sin grados-día',
  };
  return card({ ...opts,
    body: `<p class="sub">${esc(jurisdictionName(state.st))} · ${rows.length} meses disponibles · ${monthLabel(rows[0].period)} a ${monthLabel(rows.at(-1).period)}</p>` + plots +
      dataTable(['Mes', 'Temperatura (°C)', 'Lluvia (mm)', 'Grados-día de calefacción', 'Grados-día de refrigeración', 'Cobertura NOAA', 'Ventas EIA (MWh)'],
        rows.map(r => {
          const sale = eiaIdx?.get(r.state_code)?.get(r.period);
          return [monthLabel(r.period), nf(r.temperature_mean_c, 1), nf(r.precipitation_mm, 1),
            nf(r.hdd), nf(r.cdd), displayStatus[r.climate_data_status] || 'Consultar cobertura',
            sale ? nf(sale.mwh, 2) + (sale.status === 'Final' ? '' : ' · provisional') : '—'];
        }), rows.length, 'Datos mensuales'),
    limit: 'Fuentes NOAA/NCEI y EIA. La comparación mensual aporta contexto climático.',
    more: 'Los grados-día describen cuánto frío o calor acumuló el mes. El guion indica un dato no disponible.',
  });
}

function viewClima() {
  const e = needTables(['gold_climate'], 'clima');
  const out = [];
  if (store.manifest?.tables?.gold_climate_noaa_monthly) out.push(stateClimateCard());
  if (out.length && state.st !== 'CO' && state.st !== 'ALL') return out.join('');
  if (e) out.push(card({ id: 'C1', q: '¿Qué temperaturas se estimaron en Colorado?', accent: 'clim', body: e }));
  else {
    const rows = climRows();
    if (!rows.length) {
      const have = [...new Set(rowsOf('gold_climate').map((r) => r.state_code))].map(jurisdictionName).join(', ');
      out.push(card({ id: 'C1', q: '¿Qué temperatura hubo en los puntos consultados?', accent: 'clim', body: empty(`Sin temperaturas para ${stateName(state.st)} del ${dateLabel(state.startDate)} al ${dateLabel(state.endDate)}`, `La muestra solo cubre ${esc(have)} y 1–7 ene 2018.`) }));
    } else {
      const by = new Map();
      for (const r of rows) (by.get(r.point_id) || by.set(r.point_id, []).get(r.point_id)).push(r);
      const t0 = Date.parse(rows.map((r) => r.timestamp_utc).sort()[0]);
      const COL = ['#b45f06', '#7a4fd1', '#2b8fc4', '#c2410c'];
      const series = [...by.entries()].map(([id, rs], i) => ({ name: climatePlaceName(id), color: COL[i % COL.length], points: rs.map((r) => ({ x: (Date.parse(r.timestamp_utc) - t0) / 36e5, y: +r.temperature_c, tip: `${climatePlaceName(id)} · ${r.timestamp_utc.replace('T', ' ').replace('Z', '')} hora universal · ${r.temperature_c} °C` })) }));
      const maxH = Math.max(...series.flatMap((s) => s.points.map((p) => p.x)));
      const ticks = []; for (let d = 0; d * 24 <= maxH; d++) ticks.push({ x: d * 24, label: new Date(t0 + d * 864e5).toISOString().slice(5, 10) });
      const all = rows.map((r) => +r.temperature_c);
      const aria = `Temperatura estimada por hora en ${[...by.keys()].map(climatePlaceName).join(' y ')}; mínima ${nf(Math.min(...all), 1)} °C y máxima ${nf(Math.max(...all), 1)} °C.`;
      out.push(card({
        id: 'C1', q: 'Temperatura estimada en Colorado', accent: 'clim',
        body: slot((w) => lineChart({ width: w, series, xTicks: ticks, yLabel: 'Temperatura (°C)', xLabel: 'Día consultado', aria, yFmt: (v) => nf(v) })) + dataTable(['Ubicación', 'Fecha y hora (hora universal)', 'Temperatura (°C)'], rows.map((r) => [climatePlaceName(r.point_id), dateTimeLabel(r.timestamp_utc), +r.temperature_c]), 60),
        chips: chip('clim', ['°C', `${by.size} ubicaciones`, `${dateLabel(new Date(t0).toISOString())} – ${dateLabel(new Date(t0 + maxH * 36e5).toISOString())}`]),
        limit: 'Estimación meteorológica en dos puntos de Colorado.',
        more: esc(aria),
      }));
    }
  }
  if (store.manifest?.tables?.gold_climate_resstock_hourly) {
    const opts = { id: 'C2', q: 'Consumo simulado y temperatura en Colorado', accent: 'clim' };
    const unavailable = needTables(['gold_climate_resstock_hourly'], 'comparación del piloto');
    const rows = (rowsOf('gold_climate_resstock_hourly') || []).filter(r =>
      (state.st === 'CO' || state.st === 'ALL') &&
      r.timestamp_utc.slice(0, 10) >= state.startDate && r.timestamp_utc.slice(0, 10) <= state.endDate);
    const columns = ['Hora (UTC)', 'Consumo medio (kWh)', 'Denver (°C)', 'Grand Junction (°C)'];
    const body = rows.length
      ? `<p class="sub">${rows.length} horas en común · ${rows[0].profiles} viviendas simuladas.</p>` +
        dataTable(columns, rows.map(r => [dateTimeLabel(r.timestamp_utc), nf(r.mean_kwh, 4),
          nf(r.denver_c, 1), nf(r.grand_junction_c, 1)]), rows.length)
      : empty('Fuera de la cobertura del piloto', 'Selecciona Colorado y del 1 al 7 de enero de 2018.');
    out.push(card({ ...opts, body: unavailable || body,
      limit: 'ResStock y Open-Meteo. Las dos temperaturas son referencias regionales. La coincidencia horaria permite comparar, sin atribuir cambios de consumo al clima.',
    }));
  }
  return out.join('');
}

/* ---------- Anomalías: candidatos estadísticos y prueba sintética ---------- */
function viewAnomalias() {
  const err = needTables(['gold_anomaly_candidates', 'gold_anomaly_synthetic_eval'], 'salidas de detección');
  if (err) return card({ id: 'A1–A3', q: 'Cambios inusuales en EIA mensual', accent: 'syn', body: err });
  const all = rowsOf('gold_anomaly_candidates');
  const rows = all.filter((r) => (state.st === 'ALL' || r.state_code === state.st) && inRange(r.period))
    .sort((a, b) => Math.abs(+b.robust_z) - Math.abs(+a.robust_z));
  const evals = rowsOf('gold_anomaly_synthetic_eval');
  const counts = store.manifest?.analytics?.anomaly_counts || {};
  const table = dataTable(['Mes', 'Estado', 'Cambio frente al mismo mes anterior', 'Resultado'],
    rows.map((r) => [monthLabel(r.period), jurisdictionName(r.state_code), `${nf(+r.yoy_change_pct, 1)}%`, 'Conviene revisar']), 60);
  const metrics = dataTable(['Cambio añadido', 'Encontrados', 'Avisos justificados', 'Avisos innecesarios'],
    evals.map((r) => [`±${nf(+r.injection_pct)}%`, `${nf(+r.recall * 100, 1)}%`, `${nf(+r.precision * 100, 1)}%`, `${nf(+r.false_positive_rate * 100, 1)}%`]));
  const mediumTest = evals.find((r) => +r.injection_pct === 30);
  const testSummary = mediumTest
    ? `<p class="sub"><strong>En una prueba con cambios artificiales de 30%:</strong> detectó ${nf(Math.round(+mediumTest.recall * 100), 0)} de cada 100 cambios; casi ${nf(+mediumTest.precision * 100, 0)} de cada 100 alertas señalaron uno de esos cambios.</p>`
    : '<p class="sub">La tabla muestra los resultados de los cambios añadidos durante la prueba.</p>';
  return `<div class="banner syn" role="note"><strong>Son alertas para revisar, no fallas confirmadas.</strong> El sistema señala meses cuyo cambio se aparta de lo habitual.</div>`
    + `<div class="grid g3">${card({ id: 'A1', q: 'Cambios inusuales en datos definitivos', accent: 'eia', body: `<div class="big">${nf(counts.candidatos_entrenamiento + counts.candidatos_prueba)}<span class="unit">meses por revisar</span></div><p class="sub">Ventas definitivas de 2018–2025 en 51 estados y DC.</p>`, chips: '<span class="chip eia"><i></i><b>Fuente: EIA-861M</b></span>', limit: 'Cada alerta requiere contexto antes de interpretarse.' })}
    ${card({ id: 'A2', q: 'Cambios en meses preliminares', accent: 'eia', body: `<div class="big">${nf(counts.candidatos_preliminares_2026)}<span class="unit">por revisar</span></div><p class="sub">Enero–agosto de 2026</p>`, chips: preChip('EIA puede corregir estos datos'), limit: 'Se separan de los datos definitivos.' })}
    ${card({ id: 'A3', q: '¿Cómo respondió ante cambios de prueba?', accent: 'syn', body: testSummary + metrics, chips: '<span class="chip syn"><i></i><b>Prueba con cambios añadidos</b></span>', limit: 'La prueba usa cambios artificiales; no confirma eventos reales.', more: '“Encontrados” es el porcentaje de cambios añadidos que el sistema detectó. “Avisos justificados” indica cuántas alertas correspondieron a esos cambios.' })}</div>`
    + card({ id: 'A4', q: `Meses que conviene revisar (${rows.length})`, accent: 'eia', body: table, chips: chip('eia', ['comparación con el mismo mes del año anterior', `${state.from}…${state.to}`]), limit: 'Un cambio inusual es una señal para investigar, no una explicación de su causa.', more: 'El método compara cada mes con el mismo mes de otros años para identificar variaciones alejadas de su comportamiento habitual.' })
    + resstockAnomalySection();
}

/* ---------- Estimaciones: backtest temporal, no proyección futura ---------- */
function viewEstimaciones() {
  const err = needTables(['gold_forecast_metrics', 'gold_forecast_series'], 'backtest EIA');
  if (err) return card({ id: 'E1–E4', q: 'Evaluación temporal de una línea base', body: err });
  const metrics = rowsOf('gold_forecast_metrics');
  const all = rowsOf('gold_forecast_series');
  const byState = state.st === 'ALL' ? metrics : metrics.filter((r) => r.state_code === state.st);
  const picked = state.st === 'ALL' ? all : all.filter((r) => r.state_code === state.st);
  const periods = [...new Set(picked.map((r) => r.period))].sort();
  const toSeries = (key, name, color, dash) => ({
    name, color, dash, markers: false,
    points: periods.map((p, i) => {
      const rr = picked.filter((r) => r.period === p);
      const y = rr.length ? rr.reduce((s, r) => s + +r[key], 0) : null;
      return { x: i, y, tip: `${monthLabel(p)} · ${name}: ${nf(y)} MWh` };
    }),
  });
  // Ticks adaptativos: trimestral en escritorio, semestral en tablet, anual en móvil.
  const tickStep = (w) => (w < 480 ? 12 : w < 760 ? 6 : 3);
  const chart = slot((w) => lineChart({
    width: w, height: w < 480 ? 280 : 330,
    series: [toSeries('actual_mwh', 'Ventas registradas', 'var(--eia)'), toSeries('naive_mwh', 'Repetición del año anterior', 'var(--ink-2)', '6 4'), toSeries('model_mwh', 'Estimación del sistema', 'var(--res)')],
    xTicks: periods.map((p, i) => ({ p, i })).filter(({ i }) => i % tickStep(w) === 0).map(({ p, i }) => ({ x: i, label: monthLabel(p) })), xDomain: [0, periods.length - 1],
    yLabel: 'Ventas de electricidad (MWh)', xLabel: 'Mes evaluado', aria: 'Comparación mensual de ventas observadas, repetición del patrón anual y estimación del modelo.', zeroBase: false,
    yFmt: (v) => cmp(v),
  }));
  const smapeN = byState.map((r) => +r.naive_smape_pct).sort((a,b) => a-b);
  const smapeM = byState.map((r) => +r.model_smape_pct).sort((a,b) => a-b);
  const median = (a) => a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : null;
  const selectedMetrics = state.st === 'ALL' ? null : byState[0];
  const modelMetric = selectedMetrics ? +selectedMetrics.model_smape_pct : median(smapeM);
  const naiveMetric = selectedMetrics ? +selectedMetrics.naive_smape_pct : median(smapeN);
  const nWins = state.st === 'ALL' ? byState.filter((r) => +r.model_smape_pct < +r.naive_smape_pct).length : Number(modelMetric < naiveMetric);
  const detail = picked.map((r) => [r.period, +r.actual_mwh, +r.naive_mwh, +r.model_mwh]);
  const lineTable = dataTable(['Mes', 'Ventas reales (MWh)', 'Repetición del año anterior (MWh)', 'Estimación (MWh)'], detail.map(([period, ...values]) => [monthLabel(period), ...values]), 48);
  const stateLabel = state.st === 'ALL' ? '51 estados y DC' : jurisdictionName(state.st);
  return `<div class="banner warn" role="note"><strong>Evaluación de meses pasados.</strong> No es una predicción para meses futuros.</div>`
    + `<div class="grid g3">${card({ id: 'E1', q: 'Error típico de las estimaciones', accent: 'eia', body: `<div class="big">${nf(modelMetric, 2)}<span class="unit">%</span></div><p class="sub">${state.st === 'ALL' ? 'Valor típico entre estados' : jurisdictionName(state.st)}</p>`, chips: chip('eia', ['revisión 2024–2025']), limit: 'Un porcentaje menor significa que la estimación se acercó más a las ventas observadas.', more: 'Compara cada estimación con el dato real del mismo mes. No es una probabilidad de acierto.' })}
    ${card({ id: 'E2', q: 'Comparación con el año anterior', accent: 'none', body: `<div class="big">${nf(naiveMetric, 2)}<span class="unit">%</span></div><p class="sub">El modelo tuvo menor error en ${nf(nWins)} de ${nf(byState.length)} estados.</p>`, chips: chip('eia', ['referencia: mismo mes del año previo']), limit: 'La referencia supone que se repetirá el patrón del año anterior.' })}
    ${card({ id: 'E3', q: 'Periodo revisado', accent: 'none', body: `<div class="big">24<span class="unit">meses</span></div><p class="sub">${stateLabel} · ene 2024–dic 2025</p>`, chips: chip('eia', ['ventas definitivas']), limit: 'El resultado describe este periodo; puede variar en otros años.' })}</div>`
    + card({ id: 'E4', q: `Ventas observadas y estimadas · ${stateLabel}`, accent: 'eia', body: chart + lineTable, chips: chip('eia', ['MWh', 'comparación mensual']), limit: 'No representa un pronóstico de 2026 o años futuros.', more: 'El modelo aprende de los años 2018–2023 y se compara con los datos reales de 2024–2025.' })
    + mlStateSection()
    + (state.st === 'CO' ? coProjectionSection() : '');
}

/* ---------- Bloque 3: modelo ML estatal (backtest con origen móvil) ---------- */
const ML_MODELS = [
  { key: 'naive', name: 'Repetición del año anterior', color: 'var(--ink-2)', dash: '6 4' },
  { key: 'loglin', name: 'Tendencia con estacionalidad', color: 'var(--ink-2)', dash: '2 3' },
  { key: 'ml_primary', name: 'Modelo ML (principal)', color: 'var(--res)' },
  { key: 'ml_climate', name: 'Modelo ML con clima (exploratorio)', color: 'var(--clim)', dash: '8 3' },
];
const medianOf = (a) => { const s = a.filter((v) => v != null).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
function mlStateSection() {
  const err = needTables(['gold_ml_state_forecast', 'gold_ml_state_metrics'], 'modelo ML estatal');
  if (err) return card({ id: 'E5', q: 'Modelo ML del proyecto', body: err });
  const metrics = rowsOf('gold_ml_state_metrics');
  const all = rowsOf('gold_ml_state_forecast');
  const st = state.st;
  const stateLabel = st === 'ALL' ? '51 estados y DC' : jurisdictionName(st);
  const test = metrics.filter((r) => r.partition === 'test' && (st === 'ALL' || r.state_code === st));
  const val = metrics.filter((r) => r.partition === 'validation' && (st === 'ALL' || r.state_code === st));
  const testRows = all.filter((x) => x.partition === 'test' && (st === 'ALL' || x.state_code === st));
  // sMAPE agregado sobre todas las filas de la prueba (mismo cálculo que el resumen del modelo)
  const pooled = (key) => (testRows.length
    ? 100 * testRows.reduce((s, x) => s + 2 * Math.abs(x[`${key}_mwh`] - x.actual_mwh) / (Math.abs(x[`${key}_mwh`]) + Math.abs(x.actual_mwh)), 0) / testRows.length
    : null);
  const rowsTbl = (rows, label) => ML_MODELS.map((m) => [label, m.name, medianOf(rows.map((r) => r[`${m.key}_smape_pct`]))]);
  const tbl = dataTable(['Periodo', 'Método', st === 'ALL' ? 'Error típico entre estados (sMAPE, %)' : 'Error (sMAPE, %)'],
    [...rowsTbl(val, 'Validación 2024'), ...rowsTbl(test, 'Prueba 2025')].map(([p, n, v]) => [p, n, v == null ? '—' : nf(v, 2)]));
  const prim = medianOf(test.map((r) => r.ml_primary_smape_pct));
  const bestBase = Math.min(medianOf(test.map((r) => r.naive_smape_pct)) ?? Infinity, medianOf(test.map((r) => r.loglin_smape_pct)) ?? Infinity);
  const wins = test.filter((r) => r.ml_primary_smape_pct < Math.min(r.naive_smape_pct, r.loglin_smape_pct)).length;
  const picked = all.filter((r) => st === 'ALL' || r.state_code === st);
  const periods = [...new Set(picked.map((r) => r.period))].sort();
  const series = [{ key: 'actual', name: 'Ventas registradas', color: 'var(--eia)' }, ...ML_MODELS.filter((m) => m.key !== 'loglin')].map((m) => ({
    name: m.name, color: m.color, dash: m.dash, markers: false,
    points: periods.map((p, i) => {
      const rr = picked.filter((r) => r.period === p);
      const y = rr.length ? rr.reduce((s, r) => s + r[`${m.key}_mwh`], 0) : null;
      return { x: i, y, tip: `${monthLabel(p)} · ${m.name}: ${nf(y)} MWh` };
    }),
  }));
  const chart = slot((w) => lineChart({
    width: w, height: w < 480 ? 280 : 330, series,
    xTicks: periods.map((p, i) => ({ p, i })).filter(({ i }) => i % (w < 480 ? 12 : w < 760 ? 6 : 3) === 0).map(({ p, i }) => ({ x: i, label: monthLabel(p) })),
    xDomain: [0, periods.length - 1], yLabel: 'Ventas de electricidad (MWh)', xLabel: 'Mes evaluado', zeroBase: false, yFmt: (v) => cmp(v),
    aria: 'Ventas registradas frente a la repetición del año anterior y los modelos ML, 2024 y 2025.',
  }));
  const climMed = medianOf(test.map((r) => r.ml_climate_smape_pct));
  return `<div class="banner warn" role="note"><strong>Modelo ML del proyecto: sin mejora demostrada.</strong> En 2025 su error es parecido al de los métodos simples, pero no les gana a ambos en el total; por eso no se presenta como mejor.</div>`
    + `<div class="grid g3">${card({ id: 'E5', q: 'Error del modelo ML en 2025', accent: 'res', body: `<div class="big">${prim == null ? '—' : nf(prim, 2)}<span class="unit">%</span></div><p class="sub">${stateLabel} · mejor método simple: ${Number.isFinite(bestBase) ? nf(bestBase, 2) : '—'}%</p>`, chips: chip('eia', ['prueba 2025, evaluada una vez']), limit: 'Un porcentaje menor significa estimaciones más cercanas a las ventas reales.', more: 'Random Forest con ancla estacional. Para estimar cada año usa solo datos hasta diciembre del año anterior.' })}
    ${card({ id: 'E6', q: '¿Gana a los dos métodos simples?', accent: 'none', body: `<div class="big">${nf(wins)}<span class="unit">de ${nf(test.length)}</span></div><p class="sub">${st === 'ALL' ? 'estados donde el modelo tuvo menor error que ambos' : (wins ? 'Sí, en este estado' : 'No, en este estado')}</p>`, chips: chip('eia', ['comparación en los mismos meses']), limit: `Error total 2025: modelo ${nf(pooled('ml_primary'), 2)}% · repetición del año anterior ${nf(pooled('naive'), 2)}%.`, more: 'El criterio del proyecto exige superar a ambos métodos simples. En el total de 2025 no se cumple.' })}
    ${card({ id: 'E7', q: 'Con datos de clima', accent: 'none', body: `<div class="big">${climMed == null ? '—' : nf(climMed, 2)}<span class="unit">%</span></div><p class="sub">Variante exploratoria · ${stateLabel}</p>`, chips: '<span class="chip clim"><i></i><b>NOAA nClimDiv</b> · normales y anomalía del año previo</span>', limit: 'Es una segunda mirada a 2025: no sustituye al modelo principal.', more: 'Usa las normales climáticas del periodo de entrenamiento y cómo se desvió el clima del mismo mes del año anterior; nunca el clima del mes estimado.' })}</div>`
    + card({ id: 'E8', q: `Modelo ML frente a ventas registradas · ${stateLabel}`, accent: 'res', body: chart + tbl, chips: chip('eia', ['MWh', 'validación 2024 y prueba 2025']), limit: 'Evaluación de meses pasados; no es un pronóstico de 2026.', more: 'Detalle y reglas de evaluación en docs/modelo-ml-y-anomalias.md.' });
}

/* ---------- Proyección futura 2027 · solo Colorado (separada de la evaluación 2024–2025) ---------- */
const CO_STATUS = { provisional: 'Provisional (EIA)', estimated: 'Estimado por el modelo', projected: 'Proyección' };
function coProjectionSection() {
  const err = needTables(['gold_ml_co_projection_2027'], 'proyección 2027 de Colorado');
  if (err) return card({ id: 'P1', q: 'Proyección 2027 · Colorado', body: err });
  const all = rowsOf('gold_ml_co_projection_2027').filter((r) => r.state_code === 'CO');
  const inp = all.filter((r) => r.row_type === 'input_2026');
  const proj = all.filter((r) => r.row_type === 'projection_2027');
  if (proj.length !== 12 || inp.length !== 12) return card({ id: 'P1', q: 'Proyección 2027 · Colorado', body: empty('Información no disponible por ahora', 'La proyección no tiene los doce meses esperados, por eso no se muestra.', '', true) });
  const total = proj.reduce((s, r) => s + r.value_mwh, 0);
  const est = inp.filter((r) => r.value_status === 'estimated');
  const maxDiff = Math.max(...proj.map((r) => Math.abs(r.sensitivity_mwh / r.value_mwh - 1) * 100));
  const periods = [...inp, ...proj].map((r) => r.period);
  const mk = (rows, name, color, dash) => ({ name, color, dash, markers: true, points: rows.map((r) => ({ x: periods.indexOf(r.period), y: r.value_mwh, tip: `${monthLabel(r.period)} · ${name}: ${nf(r.value_mwh)} MWh` })) });
  const chart = slot((w) => lineChart({
    width: w, height: w < 480 ? 280 : 330,
    series: [mk(inp.filter((r) => r.value_status === 'provisional'), 'Ventas 2026 provisionales', 'var(--eia)'), mk(est, 'Meses 2026 estimados', 'var(--ink-2)', '2 3'), mk(proj, 'Proyección 2027', 'var(--res)', '8 3'), mk(proj.map((r) => ({ ...r, value_mwh: r.seasonal_anchor_mwh })), 'Referencia 2027: mismo mes de 2026', 'var(--ink-2)', '5 4')],
    xTicks: periods.map((p, i) => ({ p, i })).filter(({ i }) => i % (w < 480 ? 6 : 3) === 0).map(({ p, i }) => ({ x: i, label: monthLabel(p) })),
    xDomain: [0, periods.length - 1], yLabel: 'Ventas de electricidad (MWh)', xLabel: 'Mes', zeroBase: false, yFmt: (v) => cmp(v),
    aria: 'Ventas residenciales de Colorado: 2026 con meses provisionales y estimados, y proyección mensual de 2027.',
  }));
  const tbl = dataTable(['Mes', 'Estado del dato', 'Ventas (MWh)', 'Depende de meses 2026 estimados'],
    [...inp, ...proj].map((r) => [monthLabel(r.period), CO_STATUS[r.value_status], nf(r.value_mwh),
      r.row_type === 'input_2026' ? '—' : (r.dependency_scope === 'direct_lag12_and_annual_anchor' ? 'Sí, directamente y por el total de 2026' : 'Sí, por el total de 2026')]), 48);
  return `<div class="banner warn" role="note"><strong>Proyección futura, solo Colorado.</strong> No es la evaluación de 2024–2025 de arriba, que se conserva sin cambios. Los 12 meses de 2027 dependen de ${nf(est.length)} meses de 2026 que EIA aún no publica y que el modelo estimó (sep–dic 2026).</div>`
    + `<div class="grid g3">${card({ id: 'P1', q: 'Ventas proyectadas en 2027', accent: 'res', body: `<div class="big">${cmp(total)}<span class="unit">MWh</span></div><p class="sub">Colorado · suma de 12 meses</p>`, chips: chip('eia', ['MWh', 'proyección']), limit: 'Estimación del modelo ML, que no demostró mejorar al método simple; sin validación posterior.' })}
    ${card({ id: 'P2', q: 'Datos de 2026 usados', accent: 'none', body: `<div class="big">${nf(inp.length - est.length)} + ${nf(est.length)}<span class="unit">meses</span></div><p class="sub">ene–ago provisionales de EIA + sep–dic estimados</p>`, chips: chip('eia', ['EIA-861M', 'corte 17-nov-2026']), limit: 'Ningún mes de 2026 es definitivo; EIA puede revisar los provisionales. No se usaron ceros.' })}
    ${card({ id: 'P3', q: 'Sensibilidad a los meses estimados', accent: 'none', body: `<div class="big">${nf(maxDiff, 1)}<span class="unit">% máx.</span></div><p class="sub">cambio mensual con otro escenario para sep–dic 2026</p>`, chips: chip('eia', ['escenario alterno']), limit: 'Escenario alterno: 2025 por la razón acumulada ene–ago 2026 / ene–ago 2025.' })}</div>`
    + card({ id: 'P4', q: 'Colorado · proyección mensual 2027', accent: 'res', body: chart + tbl, chips: chip('eia', ['MWh', 'proyección 2027']), limit: 'Proyección, no observación. La referencia repite el mismo mes de 2026, con valores provisionales o estimados según el mes.', more: 'Mismo Random Forest con referencia estacional de la evaluación histórica, entrenado con meses definitivos hasta 2025. Trazabilidad en docs/proyeccion-co-2027.md.' });
}

/* ---------- Bloque 3: anomalías en viviendas simuladas (evaluación sintética) ---------- */
const AN_CAT = { aumento: 'Aumento', caida: 'Caída', faltante: 'Hora faltante', 'aumento+caida': 'Aumento y caída' };
const AN_MAG = { low: 'leve', mid: 'media', high: 'fuerte', all: 'todas' };
const AN_MAG_DESC = { aumento: { low: '×1.5', mid: '×2', high: '×3' }, caida: { low: '×0.5', mid: '×0.2', high: '×0.05' } };
function resstockAnomalySection() {
  const err = needTables(['gold_resstock_anomaly_metrics', 'gold_resstock_anomaly_cases'], 'anomalías en viviendas simuladas');
  if (err) return card({ id: 'A5', q: 'Anomalías en viviendas simuladas', body: err });
  const m = rowsOf('gold_resstock_anomaly_metrics');
  const pct = (v) => (v == null ? '—' : `${nf(v * 100, 0)}%`);
  const get = (set, c, mag = 'all') => m.find((r) => r.eval_set === set && r.category === c && r.magnitude === mag);
  const main = ['aumento', 'caida', 'faltante'].map((c) => {
    const cal = get('calibration', c);
    const ev = get('evaluation', c);
    return [AN_CAT[c], `${ev.n_detected} de ${ev.n_events}`, pct(ev.recall), pct(ev.precision), `${pct(cal.recall)} / ${pct(cal.precision)}`];
  });
  const tbl = dataTable(['Tipo de evento', 'Detectados en Colorado', 'Encontrados', 'Avisos justificados', 'Ajuste en Nueva York (encontrados / justificados)'], main);
  const mag = dataTable(['Tipo', 'Intensidad', 'Encontrados en Colorado'],
    m.filter((r) => r.eval_set === 'evaluation' && ['aumento', 'caida'].includes(r.category) && r.magnitude !== 'all')
      .map((r) => [AN_CAT[r.category], `${AN_MAG[r.magnitude]} (${AN_MAG_DESC[r.category][r.magnitude]})`, pct(r.recall)]));
  const cases = rowsOf('gold_resstock_anomaly_cases').filter((r) => !r.is_synthetic && (!['CO', 'NY'].includes(state.st) || r.state_code === state.st));
  const casesTbl = dataTable(['Vivienda simulada', 'Tipo', 'Inicio (EST)', 'Horas', 'Consumo (kWh)', 'Patrón habitual (kWh)'],
    cases.map((r) => [`${housingTypeName(r.housing_type)} · ${jurisdictionName(r.state_code)}`, AN_CAT[r.category], r.start_est.replace('T', ' '), r.n_hours, r.observed_kwh, r.baseline_kwh]), 40);
  const up = get('evaluation', 'aumento');
  return `<div class="banner syn" role="note"><strong>Detector en viviendas simuladas (ResStock).</strong> Se probó añadiendo eventos artificiales: se ajustó con 5 viviendas de Nueva York y se evaluó una sola vez con 5 de Colorado.</div>`
    + `<div class="grid g3">${card({ id: 'A5', q: 'Horas sin datos', accent: 'syn', body: `<div class="big">${pct(get('evaluation', 'faltante').recall)}<span class="unit">encontradas</span></div><p class="sub">sin avisos de más</p>`, chips: chip('res', ['eventos artificiales']), limit: 'Los datos reales del piloto no tienen horas faltantes.' })}
    ${card({ id: 'A6', q: 'Caídas de consumo', accent: 'syn', body: `<div class="big">${pct(get('evaluation', 'caida').recall)}<span class="unit">encontradas</span></div><p class="sub">Bien las caídas fuertes; casi nunca las leves (×0.5)</p>`, chips: chip('res', ['Colorado']), limit: 'Cerca de la mitad de los avisos de caída corresponden a un evento añadido.' })}
    ${card({ id: 'A7', q: 'Aumentos de consumo', accent: 'syn', body: `<div class="big">${up.n_detected}<span class="unit">de ${up.n_events}</span></div><p class="sub">aumentos encontrados: el detector no funciona para este tipo</p>`, chips: chip('res', ['resultado negativo']), limit: 'El consumo de estas viviendas varía por sí solo tanto como los aumentos añadidos (hasta ×3).' })}</div>`
    + card({ id: 'A8', q: 'Resultados de la prueba del detector', accent: 'syn', body: `<h3>Por tipo de evento</h3>${tbl}<h3>Por intensidad (Colorado)</h3>${mag}`, chips: chip('res', ['10 viviendas', '2018', 'por hora']), limit: 'Cifras de una prueba con eventos artificiales en 10 viviendas; no se extrapolan a otros estados ni años.', more: '“Encontrados” es la parte de los eventos añadidos que el detector señaló. “Avisos justificados” es la parte de sus avisos que correspondió a un evento añadido.' })
    + card({ id: 'A9', q: `Avisos sobre los datos originales (${cases.length})`, accent: 'res', body: casesTbl, chips: chip('res', ['sin etiqueta']), limit: 'Son avisos para revisar, no fallas: los datos vienen de una simulación física.', more: 'Se muestran los avisos de Colorado o de Nueva York según el estado elegido; con otro estado se muestran ambos.' });
}

/* ---------- Flujo / Calidad ---------- */
function historicalReplayCard() {
  const unavailable = needTables(['gold_resstock_daily'], 'reproducción histórica');
  return card({
    id: 'Q3', q: 'Reproducción histórica de consumo', accent: 'res',
    body: unavailable || `<p class="sub">ResStock 2018 · piloto de Colorado · un día simulado por segundo.</p>
      <div class="seg" role="group" aria-label="Controles de reproducción">
        <button type="button" data-replay="play">Iniciar</button>
        <button type="button" data-replay="reset" disabled>Reiniciar</button>
      </div>
      <p id="replay-state" class="sub" role="status">Listo para iniciar</p>
      <progress id="replay-progress" aria-label="Días reproducidos" max="1" value="0"></progress>
      <dl class="kv">
        <div><dt>Última fecha local</dt><dd id="replay-date">—</dd></div>
        <div><dt>Lecturas reproducidas</dt><dd id="replay-count">0</dd></div>
        <div><dt>Consumo acumulado</dt><dd id="replay-energy">0 kWh</dd></div>
      </dl>
      <h3>Consumo por día y umbral de aviso</h3>
      <div id="replay-chart" class="chart-slot"></div>
      <p id="replay-assessment" class="sub">Inicia la reproducción para ver el primer día.</p>
      <p class="sub">Avisos de prueba <strong id="replay-alerts">0</strong></p>
      <p id="replay-latest" class="sub">Aún no hay avisos.</p>`,
    limit: 'Los indicadores se actualizan en esta demostración con datos simulados de 2018.',
    more: 'Se emite un aviso de prueba si el consumo diario del piloto supera en 50 % el promedio de los siete días anteriores.',
  });
}

let replayTimer;
function bindHistoricalReplay(main) {
  const play = main.querySelector('[data-replay="play"]');
  if (!play) return;
  const reset = main.querySelector('[data-replay="reset"]');
  const progress = main.querySelector('#replay-progress');
  const status = main.querySelector('#replay-state');
  const byDate = new Map();
  for (const row of rowsOf('gold_resstock_daily')) {
    if (row.state_code !== 'CO') continue;
    const day = byDate.get(row.date) || { kwh: 0, readings: 0, profiles: 0 };
    day.kwh += row.kwh;
    day.readings += row.intervals;
    day.profiles++;
    byDate.set(row.date, day);
  }
  const days = [...byDate].sort(([a], [b]) => a.localeCompare(b));
  const maxProfiles = Math.max(0, ...days.map(([, day]) => day.profiles));
  const events = days.filter(([, day]) => day.profiles === maxProfiles);
  if (!events.length) {
    play.disabled = true;
    status.textContent = 'Sin días completos para reproducir.';
    return;
  }
  progress.max = events.length;
  let position = 0, readings = 0, kwh = 0, alerts = 0;
  const history = [];
  const chart = main.querySelector('#replay-chart');
  const assessment = main.querySelector('#replay-assessment');
  function replayChart(width) {
    if (!history.length) return '';
    const xTicks = history.flatMap(({ date, x }, i) => i % (width < 500 ? 5 : 3) === 0
      ? [{ x, label: date.slice(8, 10) + '/' + date.slice(5, 7) }] : []);
    return lineChart({ width, height: 235, xTicks, xLabel: 'Fecha local (día/mes)',
      aria: 'Consumo diario de las cinco viviendas y umbral de aviso en kWh',
      series: [
        { name: 'Consumo diario (kWh)', color: '#0f8a6d', points: history, markers: true },
        { name: 'Umbral de aviso (kWh)', color: '#b45309', dash: '5 4',
          points: history.map(({ x, threshold }) => ({ x, y: threshold })), markers: true },
      ],
    });
  }
  charts.push({ id: chart.id, fn: replayChart });
  function updateCounters(date) {
    progress.value = position;
    main.querySelector('#replay-date').textContent = date ? dateLabel(date) : '—';
    main.querySelector('#replay-count').textContent = nf(readings);
    main.querySelector('#replay-energy').textContent = nf(kwh, 2) + ' kWh';
    main.querySelector('#replay-alerts').textContent = nf(alerts);
  }
  function stop() {
    clearInterval(replayTimer);
    replayTimer = undefined;
  }
  function next() {
    const [date, day] = events[position];
    const baseline = position < 7 ? null
      : events.slice(position - 7, position).reduce((sum, [, row]) => sum + row.kwh, 0) / 7;
    const threshold = baseline > 0 ? baseline * 1.5 : null;
    const exceeded = threshold !== null && day.kwh > threshold;
    history.push({ x: position, y: day.kwh, date, threshold, tip: `${dateLabel(date)} · ${nf(day.kwh, 2)} kWh` });
    if (history.length > 14) history.shift();
    chart.innerHTML = replayChart(chart.clientWidth || 600);
    assessment.textContent = threshold === null
      ? `${nf(day.kwh, 2)} kWh · reuniendo siete días previos para calcular el umbral.`
      : `${nf(day.kwh, 2)} kWh · umbral de ${nf(threshold, 2)} kWh · ${exceeded ? 'Aviso activado' : 'Dentro del umbral'}.`;
    if (exceeded) {
      alerts++;
      main.querySelector('#replay-latest').textContent =
        `Último aviso: ${dateLabel(date)} · ${nf(day.kwh, 2)} kWh superó el umbral de ${nf(threshold, 2)} kWh.`;
    }
    position++;
    readings += day.readings;
    kwh += day.kwh;
    updateCounters(date);
    if (position === events.length) {
      stop();
      status.textContent = 'Reproducción terminada';
      play.disabled = true;
    }
  }
  play.addEventListener('click', () => {
    if (replayTimer !== undefined) {
      stop();
      play.textContent = 'Continuar';
      status.textContent = 'En pausa';
      return;
    }
    play.textContent = 'Pausar';
    reset.disabled = false;
    status.textContent = 'En reproducción';
    replayTimer = setInterval(next, 1000);
    next();
  });
  reset.addEventListener('click', () => {
    stop();
    position = readings = kwh = alerts = 0;
    history.length = 0;
    chart.innerHTML = '';
    assessment.textContent = 'Inicia la reproducción para ver el primer día.';
    updateCounters();
    status.textContent = 'Listo para iniciar';
    main.querySelector('#replay-latest').textContent = 'Aún no hay avisos.';
    play.textContent = 'Iniciar';
    play.disabled = false;
    reset.disabled = true;
    play.focus();
  });
}

function gridDemandCard() {
  const opts = { id: 'grid-demand', q: 'Demanda horaria de la red · PJM', accent: 'eia' };
  const unavailable = needTables(['gold_eia930_hourly'], 'demanda horaria de la red');
  if (unavailable) return card({ ...opts, body: unavailable });
  const rows = rowsOf('gold_eia930_hourly');
  const points = rows.map((r, x) => ({ x, y: r.demand_mw,
    tip: `${dateTimeLabel(r.timestamp_end_utc)} UTC · ${nf(r.demand_mw)} MW` }));
  return card({ ...opts,
    body: '<p class="sub">2–8 ene 2025 · 168 horas · fin de hora en UTC.</p>' +
      slot(width => lineChart({ width, height: 250, aria: 'Demanda horaria total reportada por PJM en MW',
        xLabel: 'Fecha y hora (UTC)', yLabel: 'Demanda eléctrica (MW)',
        padding: { l: 96, r: 20, t: 16, b: 46 },
        xTicks: rows.flatMap((r, x) => x % (width < 500 ? 48 : 24) === 0
          ? [{ x, label: `${Number(r.timestamp_end_utc.slice(8, 10))} ene` }] : []),
        series: [{ name: 'Demanda de la red (MW)', color: '#2453c7', points }] })) +
      dataTable(['Fin de hora (UTC)', 'Demanda total (MW)'],
        rows.map(r => [dateTimeLabel(r.timestamp_end_utc), nf(r.demand_mw)]), rows.length),
    limit: 'EIA-930 · demanda de todos los sectores de la zona eléctrica PJM. Se muestra como contexto de red.',
    more: '<a href="https://www.eia.gov/electricity/gridmonitor/" target="_blank" rel="noopener noreferrer">Consultar el monitor oficial de EIA</a>',
  });
}

function awsFlowCard() {
  const flow = store.awsFlow;
  if (flow.status === 'loading') {
    return card({ id: 'Q5', q: 'Flujo de datos probado en AWS', accent: 'res', body: '<p class="sub">Verificando el resultado guardado del flujo…</p>' });
  }
  if (flow.status !== 'ok') {
    return card({ id: 'Q5', q: 'Flujo de datos probado en AWS', accent: 'res', body: `<div class="empty"><strong>No se pudo verificar el resultado del flujo.</strong><p>${esc(flow.message || 'Evidencia no disponible.')}</p></div>` });
  }
  const { row, manifest } = flow;
  const source = manifest.source;
  const hash = source.input_events_sha256;
  const stage = (number, title, text) => `<li class="flow-stage"><span class="flow-stage-n">${number}</span><div><strong>${title}</strong><span>${text}</span></div></li>`;
  const sampleDate = dateLabel(row.primera_utc);
  const endDate = row.ultima_utc.slice(0, 10) === row.primera_utc.slice(0, 10) ? '' : `–${dateLabel(row.ultima_utc)}`;
  return card({
    id: 'Q5', q: 'Flujo de datos probado en AWS', accent: 'res',
    body: `<p class="sub">Una muestra histórica de 12 lecturas se procesó y guardó en S3.</p>
      <ol class="flow-path" aria-label="Etapas verificadas del flujo de AWS">
        ${stage('1', 'Kinesis', 'recibió las lecturas')}
        ${stage('2', 'Spark en EMR', 'verificó y procesó los eventos')}
        ${stage('3', 'S3 · resultado Gold', 'guardó el resumen final')}
      </ol>
      <dl class="flow-metrics">
        <div><dt>Eventos íntegros</dt><dd>${nf(row.ids_unicos)} de ${nf(row.eventos)}</dd></div>
        <div><dt>Perfiles</dt><dd>${nf(row.perfiles)}</dd></div>
        <div><dt>Energía de la muestra</dt><dd>${nf(row.kwh, 6)} kWh</dd></div>
      </dl>
      <p class="flow-period"><strong>Fecha de la muestra:</strong> ${sampleDate}${endDate} · ${row.primera_utc.slice(11, 16)}–${row.ultima_utc.slice(11, 16)} UTC.</p>`,
    chips: '<span class="chip res"><i></i><b>Resultado AWS verificado</b> · 12 de 12 lecturas</span>',
    limit: 'Prueba puntual con datos históricos. La página muestra una copia validada del resultado; no transmite ni consulta datos en vivo.',
    more: `Gold es el resumen final que generó Spark. En S3 quedó como <code>${esc(source.object_key)}</code> (${nf(source.object_bytes)} bytes). Corrida: <code>${esc(row.stream)}</code>. SHA-256 del resultado: <code>${esc(source.object_sha256)}</code>. SHA-256 de los eventos de origen: <code>${esc(hash)}</code>. En S3 se comprobaron ${nf(source.silver_parquet_objects)} archivos de datos Silver, ${nf(source.checkpoint_objects)} objetos de checkpoint y ${nf(source.gold_objects)} objetos Gold.`,
  });
}

function viewCalidad() {
  const out = [];
  out.push(awsFlowCard());
  const showEia = state.source === 'ALL' || state.source === 'eia';
  const e = needTables(['gold_eia_monthly'], 'cobertura EIA');
  if (showEia) {
    if (e) out.push(card({ id: 'Q1', q: '¿Qué meses tiene cada estado en EIA?', accent: 'eia', body: e }));
    else {
      const rows = rowsOf('gold_eia_monthly'), years = [...new Set(rows.map((r) => r.period.slice(0, 4)))].sort();
      const cnt = new Map();
      for (const r of rows) { const k = `${r.state_code}|${r.period.slice(0, 4)}`, c = cnt.get(k) || { f: 0, p: 0 }; r.data_status === 'Final' ? c.f++ : c.p++; cnt.set(k, c); }
      const sts = eiaStates();
      const cell = (s, y) => { const c = cnt.get(`${s}|${y}`) || { f: 0, p: 0 }; const m = 12 - c.f - c.p; return `<td aria-label="${jurisdictionName(s)} ${y}: ${c.f} definitivos, ${c.p} preliminares, ${m} meses sin dato"><span class="cell12" title="${c.f} definitivos · ${c.p} preliminares · ${m} meses sin dato">${'<i></i>'.repeat(c.f)}${'<i class="p"></i>'.repeat(c.p)}${'<i class="m"></i>'.repeat(m)}</span></td>`; };
      const tot = years.map((y) => rows.filter((r) => r.period.startsWith(y) && r.data_status !== 'Final').length);
      out.push(card({
        id: 'Q1', q: '¿Qué meses tiene cada estado en EIA?', accent: 'eia',
        body: `<p class="sub">Cada fila es un estado; cada columna, un año. Cada cuadrito representa un mes, de enero a diciembre.</p><ul class="legend"><li><span class="cell12"><i></i></span>confirmado</li><li><span class="cell12"><i class="p"></i></span>provisional</li><li><span class="cell12"><i class="m"></i></span>sin dato</li></ul>
        <div class="tbl-wrap" style="max-height:420px"><table class="t coverage-table"><caption class="sr">Meses definitivos, preliminares y sin dato por estado y año</caption><thead><tr><th scope="col">Estado</th>${years.map((y) => `<th scope="col">${y}</th>`).join('')}</tr></thead><tbody>${sts.map((s) => `<tr class="${s === state.st ? 'sel' : ''}"><th scope="row">${esc(jurisdictionName(s))}</th>${years.map((y) => cell(s, y)).join('')}</tr>`).join('')}</tbody></table></div>
        <p class="tbl-hint" aria-hidden="true">Desliza la tabla para ver más años →</p><p class="sub">${sts.length} estados y DC. Meses provisionales: ${years.map((y, i) => `${y}: ${Math.round(tot[i] / sts.length)} por estado`).filter((_, i) => tot[i]).join(', ') || 'ninguno'}.</p>`,
        chips: chip('eia', ['cobertura mensual', `${years[0]}–${years[years.length - 1]}`, `${sts.length} estados y DC`]),
        limit: 'Faltan meses de 2026 porque EIA aún no los publica; no es un error.',
      }));
    }
  }
  // Fuentes: descripción orientada a la persona que consulta el tablero.
  const eiaRows = rowsOf('gold_eia_monthly') || [];
  const eiaPeriods = eiaRows.map((r) => r.period).sort();
  const eiaFinal = eiaRows.filter((r) => r.data_status === 'Final').length;
  const resProfiles = rowsOf('gold_resstock_profile_summary') || [];
  const resStatesList = [...new Set(resProfiles.map((r) => r.state_code))].map(jurisdictionName).join(' y ');
  const climateRows = rowsOf('gold_climate') || [];
  const climateDays = [...new Set(climateRows.map((r) => r.timestamp_utc.slice(0, 10)))];
  const climatePlaces = [...new Set(climateRows.map((r) => r.point_id))].map(climatePlaceName).join(' y ');
  const demoData = rowsOf('gold_demography_state_year') || [];
  const sources = [
    ['EIA · Energía de EE. UU.', 'Agencia federal que publica las ventas eléctricas de los hogares por estado y mes.', `${monthLabel(eiaPeriods[0] || '2018-01')} a ${monthLabel(eiaPeriods.at(-1) || '2026-08')} · ${nf(eiaRows.length)} datos estado-mes; ${nf(eiaFinal)} confirmados.`, 'Comparar cómo cambian las ventas con el tiempo.', 'https://www.eia.gov/electricity/data/eia861m/'],
    ['ResStock · viviendas simuladas', 'Colección de viviendas modeladas para estudiar su consumo; no son lecturas de medidores.', `2018 · ${rowsOf('gold_resstock_state_annual')?.length === 51 ? 'Resumen anual de los 50 estados y DC. ' : ''}Piloto de ${nf(resProfiles.length)} viviendas en ${resStatesList || 'Colorado y Nueva York'}.`, 'Explorar diferencias por tipo de vivienda y horario.', 'https://data.openei.org/submissions/4520'],
    ['Censo de EE. UU. + EIA', 'Población estimada por el Censo y ventas eléctricas residenciales de EIA.', `2020–2025 · ${nf(demoData.length)} datos anuales por estado.`, 'Comparar estados de distinto tamaño.', 'https://www.census.gov/data/datasets/time-series/demo/popest/2020s-state-total.html'],
    ['Open-Meteo', 'Temperaturas históricas calculadas con modelos meteorológicos.', `${climateDays.length ? `${dateLabel(climateDays[0])} a ${dateLabel(climateDays.at(-1))}` : '1–7 ene 2018'} · ${nf(climateRows.length)} horas en ${climatePlaces || 'Denver y Grand Junction'}.`, 'Dar contexto climático al consumo simulado del piloto.', 'https://open-meteo.com/en/docs/historical-weather-api'],
    ['NOAA / Servicio Meteorológico', 'Mapa de condados usado para asignar la hora local; no aporta datos de consumo.', 'Referencia geográfica de Estados Unidos.', 'Interpretar correctamente los horarios de consumo.', 'https://www.weather.gov/gis/Counties'],
  ];
  const sourceCards = sources.map(([name, what, coverage, use, href]) => `<article class="source-card"><h4><a class="source-anchor" href="${href}" target="_blank" rel="noopener noreferrer">${esc(name)} <span aria-hidden="true">↗</span></a></h4><p>${esc(what)}</p><dl><div><dt>Datos disponibles</dt><dd>${esc(coverage)}</dd></div><div><dt>Para qué se usan</dt><dd>${esc(use)}</dd></div></dl></article>`).join('');
  out.push(card({
    id: 'Q2', q: 'Fuentes de información y cómo se usan', accent: 'none',
    body: `<p class="sub">Qué aporta cada fuente y cómo ayuda al análisis. Selecciona una fuente para abrir su sitio.</p><div class="source-grid">${sourceCards}</div>`,
  }));
  const qc = store.manifest?.qc_rules;
  const qcSummary = qc
    ? `<div class="quality-score"><strong>${nf(qc.passed_rules)} de ${nf(qc.total_rules)} revisiones correctas</strong><span>${nf(qc.failed_rules)} con error</span></div><p class="sub">Se revisaron cobertura, valores faltantes, duplicados y consistencia antes de mostrar los resultados.</p>`
    : empty('Revisión no disponible', 'No se pudo consultar el resumen de calidad de los datos.');
  out.push(card({
    id: 'Q4', q: '¿Cómo revisamos que los datos sean confiables?', accent: 'none',
    body: qcSummary + `<p class="quality-note"><strong>Alcance:</strong> la temperatura se analiza por separado de la electricidad. Una diferencia entre estados no explica por sí sola su causa.</p>`,
  }));
  out.push(historicalReplayCard());
  if (store.manifest?.tables?.gold_eia930_hourly) out.push(gridDemandCard());
  return out.join('');
}

/* ---------- filtros ---------- */
function rules() {
  const v = state.view, on = { on: true }, off = (why) => ({ on: false, why });
  const nothing = (why) => ({ st: off(why), period: off(why), type: off(why), source: off(why), gran: off(why), prelim: off(why), profile: off(why) });
  if (v === 'anomalias') {
    const R = nothing('Aquí puedes elegir estado y periodo.');
    R.st = on; R.period = on;
    return R;
  }
  if (v === 'estimaciones') {
    const R = nothing('La evaluación cubre 2024–2025; aquí puedes cambiar el estado.');
    R.st = on;
    return R;
  }
  const R = { st: on, period: on, type: on, source: on, gran: on, prelim: on, profile: on };
  if (v === 'resumen') R.gran = off('El resumen combina indicadores de distintas frecuencias.');
  if (v === 'patrones') { R.source = off('Esta vista ya muestra por separado cada fuente.'); R.prelim = off('El estado de publicación se indica junto a las ventas EIA.'); if (state.gran === 'monthly') R.prelim = on; }
  if (v === 'clima') { R.type = off('El clima no se divide por tipo de vivienda.'); R.source = off('Esta vista muestra únicamente temperaturas.'); R.gran = off('NOAA se muestra por mes y Open-Meteo por hora.'); R.prelim = off('La fuente climática no usa datos definitivos o provisionales.'); R.profile = off('El clima no se divide por vivienda.'); }
  if (v === 'calidad') { R.type = off('Esta vista muestra el alcance completo de las fuentes.'); R.gran = off('Aquí se muestran todos los periodos disponibles.'); R.prelim = off('Los datos confirmados y provisionales aparecen juntos.'); R.profile = off('Esta vista no se limita a una vivienda.'); R.period = off('Aquí se muestra todo el periodo disponible.'); }
  if (v === 'patrones' && state.gran !== 'hourly') R.profile = off('Elige una vivienda en la gráfica por hora.');
  // Estado: si la vista depende de ResStock/clima y el estado no existe, se explica, no se oculta
  return R;
}
// Los filtros que no aplican a la vista se ocultan (su valor se conserva) y se listan en una nota.
const fld = (id, label, control, why, r = { on: true }) => (r.on ? `<div class="fld"><label for="${id}">${label}</label>${control}${why ? `<span class="why" id="why-${id}">${esc(why)}</span>` : ''}</div>` : '');
function endOfMonth(month) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

function setPeriod(start, end) {
  state.startDate = start;
  state.endDate = end;
  state.from = start.slice(0, 7);
  state.to = end.slice(0, 7);
}

const periodSummary = (start, end) => {
  const days = Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 864e5) + 1;
  return { text: start === end ? dateLabel(start) : `${dateLabel(start)} – ${dateLabel(end)}`, days: `${days} ${days === 1 ? 'día' : 'días'}` };
};
const addDays = (value, n) => new Date(Date.parse(value + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

function openPeriodCalendar(min, max) {
  const dialog = document.createElement('dialog');
  dialog.className = 'period-calendar';
  dialog.setAttribute('aria-labelledby', 'calendar-title');
  dialog.innerHTML = `<h2 id="calendar-title">Elegir periodo</h2>
    <p class="cal-help">Elige qué fecha editar y toca un día. La otra fecha se conserva.</p>
    <div class="cal-fields" role="group" aria-label="Fechas del periodo">
      <button type="button" data-field="start" aria-pressed="true"><small>Fecha inicial</small><strong></strong></button>
      <span class="cal-arrow" aria-hidden="true">→</span>
      <button type="button" data-field="end" aria-pressed="false"><small>Fecha final</small><strong></strong></button>
    </div>
    <div class="calendar-month"><button type="button" data-nav="-1" aria-label="Mes anterior">‹</button><select aria-label="Mes"></select><select aria-label="Año"></select><button type="button" data-nav="1" aria-label="Mes siguiente">›</button></div>
    <div class="calendar-days" role="group" aria-label="Días del mes"></div>
    <ul class="cal-legend" aria-hidden="true"><li><i class="k-edge"></i>Inicio / fin</li><li><i class="k-mid"></i>Días incluidos</li></ul>
    <div class="cal-state"><p class="cal-applied"></p><p class="calendar-range" role="status" aria-live="polite"></p></div>
    <div class="calendar-actions" role="group" aria-label="Atajos"><button type="button" data-span="day">Un solo día</button><button type="button" data-span="month">Mes completo</button><button type="button" data-span="year">Año completo</button><button type="button" data-span="all">Todo el periodo</button></div>
    <p class="cal-note">Clima usa días UTC. Las series mensuales y anuales muestran el periodo completo al que pertenece la fecha.</p>
    <div class="calendar-actions cal-final"><button type="button" data-close>Cancelar</button><button type="button" data-apply>Aplicar</button></div>`;
  document.body.append(dialog);
  const [month, year] = dialog.querySelectorAll('select');
  for (let y = +min.slice(0, 4); y <= +max.slice(0, 4); y++) year.add(new Option(y, y));
  const formatter = new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' });
  for (let m = 0; m < 12; m++) month.add(new Option(formatter.format(new Date(Date.UTC(2018, m))), String(m + 1).padStart(2, '0')));
  const applied = { start: state.startDate, end: state.endDate };
  let start = applied.start, end = applied.end, active = 'start', notice = '';
  year.value = start.slice(0, 4);
  month.value = start.slice(5, 7);
  const grid = dialog.querySelector('.calendar-days');
  const clamp = (v) => (v < min ? min : v > max ? max : v);
  const showMonth = (value) => { year.value = value.slice(0, 4); month.value = value.slice(5, 7); };
  function draw(focusDate) {
    const lower = year.value === min.slice(0, 4) ? min.slice(5, 7) : '01';
    const upper = year.value === max.slice(0, 4) ? max.slice(5, 7) : '12';
    for (const option of month.options) option.disabled = option.value < lower || option.value > upper;
    if (month.value < lower) month.value = lower;
    if (month.value > upper) month.value = upper;
    const prefix = year.value + '-' + month.value;
    dialog.querySelector('[data-nav="-1"]').disabled = prefix <= min.slice(0, 7);
    dialog.querySelector('[data-nav="1"]').disabled = prefix >= max.slice(0, 7);
    for (const f of ['start', 'end']) {
      const b = dialog.querySelector(`[data-field="${f}"]`);
      b.setAttribute('aria-pressed', String(active === f));
      b.querySelector('strong').textContent = dateLabel(f === 'start' ? start : end);
      b.setAttribute('aria-label', `${f === 'start' ? 'Fecha inicial' : 'Fecha final'}: ${dateLabel(f === 'start' ? start : end)}${active === f ? ', en edición' : ''}`);
    }
    const offset = (new Date(prefix + '-01T00:00:00Z').getUTCDay() + 6) % 7;
    const target = focusDate && focusDate.startsWith(prefix) ? focusDate : (start.startsWith(prefix) ? start : (end.startsWith(prefix) ? end : prefix + '-01'));
    grid.innerHTML = ['L','M','X','J','V','S','D'].map(d => `<span aria-hidden="true">${d}</span>`).join('');
    for (let d = 1; d <= Number(endOfMonth(prefix).slice(-2)); d++) {
      const value = prefix + '-' + String(d).padStart(2, '0');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = d;
      btn.dataset.date = value;
      const isStart = value === start, isEnd = value === end, inside = value > start && value < end;
      const role = isStart && isEnd ? 'Fecha inicial y final' : isStart ? 'Fecha inicial' : isEnd ? 'Fecha final' : inside ? 'Dentro del periodo' : '';
      btn.setAttribute('aria-label', dateLabel(value) + (role ? ', ' + role : ''));
      btn.setAttribute('aria-pressed', String(isStart || isEnd || inside));
      btn.tabIndex = value === target ? 0 : -1;
      btn.disabled = value < min || value > max;
      if (isStart || isEnd) btn.className = 'boundary' + (isStart && isEnd ? ' is-start is-end' : isStart ? ' is-start' : ' is-end');
      else if (inside) btn.className = 'in-range';
      if (d === 1) btn.style.gridColumnStart = offset + 1;
      grid.append(btn);
    }
    const sum = periodSummary(start, end), cur = periodSummary(applied.start, applied.end);
    const changed = start !== applied.start || end !== applied.end;
    dialog.querySelector('.cal-applied').innerHTML = `<b>Aplicado:</b> ${cur.text} · ${cur.days}`;
    dialog.querySelector('.calendar-range').innerHTML = `<b>${changed ? 'Borrador sin aplicar' : 'Sin cambios'}:</b> ${sum.text} · ${sum.days}${notice ? ` <em>${notice}</em>` : ''}`;
    dialog.querySelector('.cal-state').classList.toggle('draft', changed);
    dialog.querySelector('[data-apply]').disabled = !changed;
    if (focusDate) grid.querySelector(`[data-date="${target}"]`)?.focus();
  }
  month.onchange = year.onchange = () => draw();
  function pick(date) {
    notice = '';
    if (active === 'start' && date > end) { notice = 'Se intercambiaron las fechas.'; [start, end] = [end, date]; }
    else if (active === 'end' && date < start) { notice = 'Se intercambiaron las fechas.'; [start, end] = [date, start]; }
    else if (active === 'start') start = date; else end = date;
    active = active === 'start' ? 'end' : 'start';
    draw(date);
  }
  grid.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    const cur = event.target.dataset?.date;
    if (!step || !cur) return;
    event.preventDefault();
    const next = clamp(addDays(cur, step));
    showMonth(next);
    draw(next);
  });
  dialog.onclick = event => {
    const btn = event.target.closest('button');
    if (!btn) return;
    const { date, span, field, nav } = btn.dataset;
    if (date) pick(date);
    else if (field) {
      active = field;
      showMonth(field === 'start' ? start : end);
      draw();
    } else if (nav) {
      const d = new Date(Date.UTC(+year.value, +month.value - 1 + Number(nav), 1)).toISOString().slice(0, 7);
      showMonth(d);
      draw();
    } else if (span) {
      const prefix = year.value + '-' + month.value;
      notice = '';
      if (span === 'day') end = start;
      else {
        start = span === 'all' ? min : span === 'year' ? year.value + '-01-01' : prefix + '-01';
        end = span === 'all' ? max : span === 'year' ? year.value + '-12-31' : endOfMonth(prefix);
        start = clamp(start); end = clamp(end);
      }
      draw();
    } else {
      if (btn.hasAttribute('data-apply')) {
        setPeriod(start, end);
        render();
      }
      dialog.close();
    }
  };
  dialog.addEventListener('close', () => { dialog.remove(); $('#f-period')?.focus(); }, {once:true});
  draw();
  dialog.showModal();
}

function renderFilters() {
  const focus = document.activeElement?.id;
  const R = rules(), [lo, hi] = periodBounds();
  const minDate = lo + '-01', maxDate = endOfMonth(hi);
  if (!state.from) setPeriod(minDate, maxDate);
  const sel = (id, opts, val, r, extra = '') => `<select id="${id}" ${r.on ? '' : 'disabled'} ${r.on ? '' : `aria-describedby="why-${id}"`} ${extra}>${opts.map(([v, l, d]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''} ${d ? 'disabled' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const climateCoverage = state.view === 'clima' ? climateCoverageByState() : null;
  const climateHint = (stateCode) => {
    const range = climateCoverage.get(stateCode);
    return range ? climateRangeLabel(range) : 'sin datos NOAA';
  };
  const sts = [['ALL', 'Todo EE. UU. (50 estados + DC)'], ...eiaStates().map(s => [
    s, climateCoverage ? `${jurisdictionName(s)} · ${climateHint(s)}`
      : `${jurisdictionName(s)}${resStates().includes(s) ? ' · perfiles individuales' : ''}`,
  ])];
  if (sts.length === 1) for (const s of ['CO', 'NY']) sts.push([s, s]);
  const stWhy = climateCoverage
    ? (state.st === 'ALL' ? 'Elige un estado para consultar su cobertura mensual.'
      : `NOAA mensual: ${climateHint(state.st)}.${state.st === 'CO' ? ' Piloto horario: 1–7 ene 2018.' : ''}`)
    : ['patrones', 'resumen'].includes(state.view)
      ? `Perfiles individuales: ${resStates().map(jurisdictionName).join(' y ') || '—'} · temperatura: Colorado.`
      : 'Elige un estado o todo EE. UU.';
  const types = resTypes();
  const typeWhy = R.type.on ? (statusOf('gold_resstock_profile_summary') === 'ok' ? 'Solo cambia las viviendas simuladas.' : 'Esperando la tabla de viviendas simuladas.') : R.type.why;
  const ps = profiles(), cp = currentProfile();
  const html = [
    fld('f-st', 'Estado', sel('f-st', sts, state.st, R.st), stWhy, R.st),
    fld('f-period', 'Periodo', `<button type="button" class="dropdown-trigger period-trigger" id="f-period" aria-haspopup="dialog" aria-label="Periodo: ${periodSummary(state.startDate, state.endDate).text}, ${periodSummary(state.startDate, state.endDate).days}. Cambiar"><span>${periodSummary(state.startDate, state.endDate).text}</span><small>${periodSummary(state.startDate, state.endDate).days} · Cambiar</small></button>`, '', R.period),
    fld('f-type', 'Tipo de vivienda', sel('f-type', [['ALL', 'Todos los tipos'], ...types.map((t) => [t, housingTypeName(t)])], state.type, R.type), typeWhy, R.type),
    fld('f-profile', 'Vivienda', sel('f-profile', [
      ['ALL', 'Promedio de la muestra'],
      ...ps.map((p, i) => [p.bldg_id, `Muestra ${i + 1} · ${housingTypeName(p.housing_type)} · ${jurisdictionName(p.state_code)}`])
    ], state.profile || 'ALL', R.profile), 'El promedio o una vivienda concreta.', R.profile),
    fld('f-source', 'Mostrar datos de', sel('f-source', [['ALL', 'Todas las fuentes'], ['eia', 'Ventas · EIA'], ['res', 'Viviendas simuladas · ResStock'], ['clim', 'Temperatura · Open-Meteo'], ['demo', 'Población + ventas · Census y EIA']], state.source, R.source), '', R.source),
    fld('f-gran', 'Frecuencia', sel('f-gran', [['monthly', 'Por mes' + (state.view === 'clima' ? ' (no aplica: 7 días)' : ''), state.view === 'clima'], ['hourly', 'Por hora del día'], ...(state.view === 'patrones' && store.manifest?.tables?.gold_resstock_daily ? [['daily', 'Días, temporadas y festivos']] : [])], state.view === 'clima' ? 'hourly' : state.gran, R.gran), state.view === 'clima' ? 'La temperatura se muestra por hora.' : 'Elige la agrupación de los datos.', R.gran),
    fld('f-prelim', 'Datos provisionales de EIA', `<label class="tog"><input type="checkbox" id="f-prelim" ${state.prelim ? 'checked' : ''}> Incluir</label>`, '', R.prelim),
  ].join('');
  $('#filters').innerHTML = html;
  enhanceDropdowns($('#filters'));
  $('#f-period')?.addEventListener('click', () => openPeriodCalendar(minDate, maxDate));
  if (focus && $('#' + focus)) $('#' + focus).focus();
}

// Sustituye el popup nativo por un menú propio; el select original conserva el valor
// contractual y emite change para reutilizar el flujo de filtros existente.
function enhanceDropdowns(root) {
  root.querySelectorAll('select:not([data-dropdown-ready])').forEach((select) => {
    select.dataset.dropdownReady = 'true';
    const wrap = document.createElement('div');
    wrap.className = 'select-wrap';
    select.before(wrap);
    wrap.append(select);
    select.classList.add('select-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const label = root.querySelector(`label[for="${CSS.escape(select.id)}"]`)?.textContent.trim()
      || select.closest('label')?.childNodes[0]?.textContent.trim()
      || 'Seleccionar';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'dropdown-trigger';
    trigger.id = `combo-${select.id}`;
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-label', label);
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', `listbox-${select.id}`);
    if (select.getAttribute('aria-describedby')) trigger.setAttribute('aria-describedby', select.getAttribute('aria-describedby'));
    if (select.disabled) trigger.disabled = true;
    const value = document.createElement('span');
    value.className = 'dropdown-value';
    const caret = document.createElement('span');
    caret.className = 'dropdown-caret';
    caret.setAttribute('aria-hidden', 'true');
    trigger.append(value, caret);

    const list = document.createElement('div');
    list.className = 'dropdown-menu';
    list.id = `listbox-${select.id}`;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', label);
    for (const option of select.options) {
      if (option.disabled) continue;
      const item = document.createElement('div');
      item.className = 'dropdown-option';
      item.setAttribute('role', 'option');
      item.tabIndex = -1;
      item.dataset.value = option.value;
      item.textContent = option.textContent.trim();
      if (option.selected) item.setAttribute('aria-selected', 'true');
      item.addEventListener('click', () => {
        select.value = option.value;
        pendingDropdownFocus = select.id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        closeDropdown(wrap);
      });
      item.addEventListener('keydown', (event) => moveDropdown(event, wrap, item));
      list.append(item);
    }
    wrap.append(trigger, list);
    wrap.addEventListener('focusout', () => setTimeout(() => {
      if (!wrap.contains(document.activeElement)) closeDropdown(wrap);
    }, 0));
    const sync = () => {
      const selected = select.selectedOptions[0];
      value.textContent = selected?.textContent.trim() || 'Seleccionar';
      list.querySelectorAll('[role="option"]').forEach((item) => {
        const active = item.dataset.value === select.value;
        item.setAttribute('aria-selected', String(active));
      });
    };
    select.addEventListener('change', sync);
    sync();
    trigger.addEventListener('click', () => {
      const wasOpen = wrap.classList.contains('is-open');
      document.querySelectorAll('.select-wrap.is-open').forEach(closeDropdown);
      if (!wasOpen) openDropdown(wrap, select.value);
    });
    trigger.addEventListener('keydown', (event) => {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        openDropdown(wrap, select.value);
        const items = [...list.querySelectorAll('[role="option"]')];
        const selected = items.find((item) => item.dataset.value === select.value) || items[0];
        selected?.focus();
      }
    });
  });
}
function openDropdown(wrap, value) {
  wrap.classList.add('is-open');
  wrap.querySelector('.dropdown-trigger')?.setAttribute('aria-expanded', 'true');
  const selected = [...wrap.querySelectorAll('[role="option"]')].find((item) => item.dataset.value === value);
  selected?.scrollIntoView({ block: 'nearest' });
}
function closeDropdown(wrap, restoreFocus = false) {
  wrap.classList.remove('is-open');
  wrap.querySelector('.dropdown-trigger')?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) wrap.querySelector('.dropdown-trigger')?.focus();
}
function moveDropdown(event, wrap, item) {
  const items = [...wrap.querySelectorAll('[role="option"]')];
  const index = items.indexOf(item);
  let next = null;
  if (event.key === 'ArrowDown') next = items[Math.min(items.length - 1, index + 1)];
  if (event.key === 'ArrowUp') next = items[Math.max(0, index - 1)];
  if (event.key === 'Home') next = items[0];
  if (event.key === 'End') next = items.at(-1);
  if (event.key === 'Escape') { event.preventDefault(); closeDropdown(wrap, true); }
  else if (event.key === 'Tab') closeDropdown(wrap);
  else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); item.click(); }
  else if (next) { event.preventDefault(); next.focus(); }
}
document.addEventListener('click', (event) => {
  if (!event.target.closest('.select-wrap')) document.querySelectorAll('.select-wrap.is-open').forEach(closeDropdown);
});

function onFilter(e) {
  const id = e.target.id, val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  const map = { 'f-st': 'st', 'f-type': 'type', 'f-source': 'source', 'f-gran': 'gran', 'f-prelim': 'prelim', 'f-profile': 'profile' };
  if (!map[id]) return;
  state[map[id]] = val;
  if (id === 'f-st' || id === 'f-type') state.profile = null;
  render();
}

/* ---------- render ---------- */
const BUILD = { resumen: viewResumen, patrones: viewPatrones, clima: viewClima, anomalias: viewAnomalias, estimaciones: viewEstimaciones, calidad: viewCalidad };
function renderRail() {
  $('#rail').innerHTML = `<div class="brand"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l12 7v12l-12 7-12-7V10z" fill="#2453c7"/><path d="M16 3l12 7-12 7-12-7z" fill="#7aa2f7"/><path d="M16 17v12l12-7V10z" fill="#1b3f9c"/></svg><span><b>Consumo eléctrico</b><small>residencial · EE. UU.</small></span></div>`
    + `<p class="rail-h">Vistas</p><ul class="nav">${VIEWS.map((x) => `<li><a href="#${x.id}" ${x.id === state.view ? 'aria-current="page"' : ''} aria-label="${esc(x.label)}">${x.icon}<span class="rail-lbl"><span class="lbl-full">${esc(x.label)}</span><span class="lbl-short">${esc(x.short || x.label)}</span></span></a></li>`).join('')}</ul>`
    + `<div class="legend-src"><p class="rail-h">Colores</p><ul><li><i class="eia"></i>Ventas oficiales</li><li><i class="res"></i>Viviendas simuladas</li><li><i class="demo"></i>Población oficial</li><li><i class="clim"></i>Temperatura estimada</li><li><i class="syn"></i>Prueba con cambios añadidos</li><li><i class="pre"></i>Dato provisional</li></ul></div>`;
}
function renderStatus() {
  const ms = store.manifestStatus;
  $('#load-status').innerHTML = ms === 'loading' ? '<span class="pill">Preparando información…</span>' : `<span class="pill ${ms === 'ok' ? 'ok' : 'bad'}" title="Datos de esta versión revisados; no se actualizan en tiempo real"><i></i>${{ ok: 'Datos revisados', missing: 'Datos sin revisión', error: 'Datos con problema' }[ms]}</span>`;
  const b = [];
  if (store.manifestStatus === 'missing') b.push('<div class="banner warn" role="status">No se pudo revisar la información antes de mostrarla.</div>');
  if (store.manifestStatus === 'error') b.push('<div class="banner err" role="alert">No se pudo verificar esta versión de los datos; las cifras relacionadas no se mostrarán.</div>');
  if (store.manifestStatus !== 'error' && Object.values(store.tables).some((t) => t.status === 'error')) b.push('<div class="banner err" role="alert">Algunos datos no pudieron verificarse; omitimos esos resultados para no mostrar cifras incorrectas.</div>');
  $('#banners').innerHTML = b.join('');
}
function drawCharts() {
  for (const c of charts) { const el = document.getElementById(c.id); if (el) el.innerHTML = c.fn(el.clientWidth || 600); }
}
let ready = false;
function render() {
  clearInterval(replayTimer);
  replayTimer = undefined;
  const focusedDropdown = pendingDropdownFocus || document.activeElement?.closest('.select-wrap')?.querySelector('select')?.id;
  pendingDropdownFocus = null;
  const V = VIEWS.find((x) => x.id === state.view);
  document.title = `${V.label} · Consumo eléctrico residencial`;
  $('#view-title').textContent = V.label; $('#view-question').textContent = V.q;
  renderRail(); renderFilters(); renderStatus();
  charts.length = 0; uid = 0;
  const main = $('#main');
  if (!ready) { main.innerHTML = '<div class="grid g4"><div class="skel"></div><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>'; return; }
  const prevView = main.dataset.view;
  main.innerHTML = `<div class="view" ${prevView === state.view ? 'style="animation:none"' : ''}>${BUILD[state.view]()}</div>`;
  main.dataset.view = state.view;
  enhanceDropdowns(main);
  bindHistoricalReplay(main);
  if (focusedDropdown) document.getElementById(`combo-${focusedDropdown}`)?.focus({ preventScroll: true });
  drawCharts();
  main.querySelector('#sel-profile')?.addEventListener('change', (e) => { state.profile = e.target.value; render(); });
  main.querySelector('#sel-tz')?.addEventListener('change', (e) => { state.tz = e.target.value; render(); });
  main.querySelectorAll('[data-pick-type]').forEach((b) => b.addEventListener('click', () => { state.type = b.dataset.pickType; state.profile = null; render(); }));
  main.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => { state.day = b.dataset.day; render(); }));
  main.querySelectorAll('[data-demo-year]').forEach((b) => b.addEventListener('click', () => {
    state.demoYear = Number(b.dataset.demoYear);
    render();
  }));
  main.querySelector('#chk-demo-dc')?.addEventListener('change', (e) => {
    state.demoIncludeDc = e.target.checked;
    render();
  });
  main.querySelectorAll('[data-demo-sort]').forEach((th) => th.addEventListener('click', () => {
    const col = th.dataset.demoSort;
    if (state.demoSortCol === col) {
      state.demoSortAsc = !state.demoSortAsc;
    } else {
      state.demoSortCol = col;
      state.demoSortAsc = false;
    }
    render();
  }));
}
function route() {
  const id = location.hash.slice(1);
  if (VIEWS.some((x) => x.id === id)) state.view = id;
  render();
  if (location.hash && ready) $('#main').focus({ preventScroll: true });
}
$('#filters').addEventListener('change', onFilter);
window.addEventListener('hashchange', route);
let rt; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(drawCharts, 120); }).observe(document.body);
route();
Promise.all([loadAll(), loadAwsFlowEvidence()]).then(() => { buildEia(); ready = true; state.from = null; render(); }).catch((e) => { $('#banners').innerHTML = `<div class="banner err" role="alert">Error inesperado: ${esc(e.message)}</div>`; });
