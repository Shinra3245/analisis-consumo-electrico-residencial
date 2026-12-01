// Consultas de ejemplo para mongosh o MongoDB Compass (pestaña Aggregations).
// Uso: mongosh "mongodb://127.0.0.1:27018/consumo_electrico" mongodb/consultas.js
// Mismas consultas que scripts/consultas_mongodb.py.

print('1. Estados con mayor venta residencial por habitante en 2025');
printjson(db.demography_state_year.aggregate([
  { $match: { year: 2025 } }, { $sort: { residential_kwh_per_capita: -1 } }, { $limit: 5 },
  { $project: { _id: 0, state_code: 1, kwh_per_capita: { $round: ['$residential_kwh_per_capita', 0] } } },
]).toArray());

print('2. Ventas residenciales anuales de Colorado (Final, MWh)');
printjson(db.eia_monthly.aggregate([
  { $match: { state_code: 'CO', data_status: 'Final' } },
  { $group: { _id: { $substrBytes: ['$period', 0, 4] }, mwh: { $sum: '$sales_mwh' }, months: { $sum: 1 } } },
  { $match: { months: 12 } }, { $sort: { _id: 1 } },
  { $project: { _id: 0, year: '$_id', mwh: { $round: ['$mwh', 0] } } },
]).toArray());

print('3. Clima y ventas de Nueva York por mes en 2024 ($lookup)');
printjson(db.climate_noaa_monthly.aggregate([
  { $match: { state_code: 'NY', period: { $regex: '^2024-' } } },
  { $lookup: { from: 'eia_monthly', let: { s: '$state_code', p: '$period' },
      pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$state_code', '$$s'] }, { $eq: ['$period', '$$p'] }] } } },
                 { $project: { _id: 0, sales_mwh: 1 } }], as: 'eia' } },
  { $unwind: '$eia' }, { $sort: { period: 1 } },
  { $project: { _id: 0, period: 1, temp_c: { $round: ['$temperature_mean_c', 1] }, hdd: 1, cdd: 1, sales_mwh: '$eia.sales_mwh' } },
]).toArray());

print('4. Prueba 2025: estados donde el ML principal gana a ambas baselines');
printjson(db.ml_state_metrics.aggregate([
  { $match: { partition: 'test', $expr: { $lt: ['$ml_primary_smape_pct', { $min: ['$naive_smape_pct', '$loglin_smape_pct'] }] } } },
  { $group: { _id: null, states: { $sum: 1 }, list: { $push: '$state_code' } } },
]).toArray());

print('5. Detector ResStock en Colorado por tipo de evento (sintético)');
printjson(db.resstock_anomaly_metrics.find({ eval_set: 'evaluation', magnitude: 'all' },
  { _id: 0, category: 1, n_events: 1, n_detected: 1, recall: 1, precision: 1 }).toArray());

print('6. Avisos sin etiqueta sobre datos originales (no son fallas)');
printjson(db.resstock_anomaly_cases.aggregate([
  { $match: { is_synthetic: false } },
  { $group: { _id: { state: '$state_code', category: '$category' }, alerts: { $sum: 1 } } },
  { $sort: { '_id.state': 1, '_id.category': 1 } },
]).toArray());

print('7. Vivienda con mayor consumo anual y su mes pico (documento anidado)');
printjson(db.resstock_profiles.aggregate([
  { $sort: { annual_kwh: -1 } }, { $limit: 1 }, { $unwind: '$monthly' },
  { $sort: { 'monthly.kwh_month': -1 } }, { $limit: 1 },
  { $project: { _id: 0, bldg_id: 1, state_code: 1, housing_type: 1, peak_month: '$monthly.source_period', peak_kwh: '$monthly.kwh_month' } },
]).toArray());

print('8. Última carga registrada');
printjson(db.pipeline_runs.find({}, { _id: 0, loaded_at_utc: 1, source_manifest_sha256: 1, collections_count: 1 })
  .sort({ loaded_at_utc: -1 }).limit(1).toArray());
