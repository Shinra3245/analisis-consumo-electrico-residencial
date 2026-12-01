// Ruta base de las exportaciones JSON de Gold. Cambiar aquí (o con ?data=<url/>)
// no requiere tocar el esquema: el tablero solo lee <base>/manifest.json y las tablas que liste.
export const SCHEMA_VERSION = '1.0';

const param = new URLSearchParams(location.search).get('data');
export const DATA_BASE = (param || 'data/v2/').replace(/\/?$/, '/');

// Tablas que el tablero sabe leer. `columns` son obligatorias: si faltan, la tabla se rechaza
// (no hay alias silenciosos entre nombres distintos, ver docs/especificacion-tablero.md §9).
export const TABLES = {
  gold_resstock_scale10k_monthly: {
    columns: ['state_code', 'period', 'profiles', 'mean_kwh'],
    source: 'resstock',
  },
  gold_eia930_hourly: {
    columns: ['timestamp_end_utc', 'balancing_authority', 'demand_mw'],
    source: 'eia',
  },
  gold_eia_monthly: {
    columns: ['period', 'state_code', 'data_status', 'sales_mwh'],
    source: 'eia',
  },
  gold_resstock_state_annual: {
    columns: ['state_code', 'year', 'models', 'total_mwh', 'mean_kwh', 'housing_types'],
    source: 'resstock',
  },
  gold_resstock_daily: {
    columns: ['bldg_id', 'date', 'state_code', 'housing_type', 'kwh', 'intervals', 'day_type', 'season'],
    source: 'resstock',
  },
  gold_resstock_monthly: {
    columns: ['bldg_id', 'source_period', 'kwh_month', 'state_code', 'housing_type'],
    source: 'resstock',
  },
  gold_resstock_pattern: {
    columns: ['bldg_id', 'period_local', 'day_type', 'hour_local', 'utc_offset_minutes',
      'is_partial_period', 'median_kwh', 'state_code', 'housing_type', 'time_zone'],
    source: 'resstock',
    lazy: true,
  },
  gold_resstock_pattern_aggregate: {
    columns: ['state_code', 'housing_type', 'time_zone', 'period_local', 'day_type', 'hour_local', 'utc_offset_minutes',
      'is_partial_period', 'median_kwh', 'mean_kwh', 'p10_kwh', 'p90_kwh', 'min_kwh', 'max_kwh',
      'n_obs', 'n_profiles'],
    source: 'resstock',
    lazy: true,
  },
  gold_resstock_profile_summary: {
    columns: ['bldg_id', 'source_year', 'annual_kwh', 'mean_hour_kwh', 'peak_hour_kwh',
      'n_hours', 'state_code', 'housing_type'],
    source: 'resstock',
  },
  gold_climate_resstock_hourly: {
    columns: ['timestamp_utc', 'profiles', 'mean_kwh', 'denver_c', 'grand_junction_c'],
    source: 'climate',
  },
  gold_climate_noaa_monthly: {
    columns: ['state_code', 'period', 'temperature_mean_c', 'precipitation_mm', 'hdd', 'cdd', 'climate_data_status'],
    source: 'climate',
  },
  gold_climate: {
    columns: ['point_id', 'state_code', 'timestamp_utc', 'temperature_c', 'model'],
    source: 'climate',
  },
  gold_demography_state_year: {
    columns: ['state_fips', 'state_code', 'year', 'population_estimate', 'land_area_sq_mi_2020',
      'population_density_per_sq_mi', 'residential_sales_mwh', 'residential_kwh_per_capita',
      'eia_data_status', 'census_vintage', 'source_version'],
    source: 'demography',
  },
  gold_anomaly_candidates: {
    columns: ['period', 'state_code', 'yoy_change_pct', 'season', 'robust_z', 'partition', 'classification'],
    source: 'eia',
  },
  gold_anomaly_synthetic_eval: {
    columns: ['injection_pct', 'k_mad', 'tp', 'fn', 'fp', 'tn', 'recall', 'precision', 'false_positive_rate', 'evaluation_scope'],
    source: 'eia',
  },
  gold_forecast_metrics: {
    columns: ['state_code', 'naive_mae_mwh', 'naive_rmse_mwh', 'naive_smape_pct', 'model_mae_mwh', 'model_rmse_mwh', 'model_smape_pct', 'model_smape_improvement_pct'],
    source: 'eia',
  },
  gold_ml_state_forecast: {
    columns: ['state_code', 'period', 'partition', 'actual_mwh', 'naive_mwh', 'loglin_mwh', 'ml_primary_mwh', 'ml_climate_mwh'],
    source: 'eia',
  },
  gold_ml_state_metrics: {
    columns: ['partition', 'state_code', 'naive_smape_pct', 'loglin_smape_pct', 'ml_primary_smape_pct', 'ml_climate_smape_pct'],
    source: 'eia',
  },
  gold_ml_co_projection_2027: {
    columns: ['period', 'state_code', 'row_type', 'value_mwh', 'value_status', 'depends_on_estimated_2026', 'dependency_scope', 'seasonal_anchor_mwh', 'sensitivity_mwh'],
    source: 'eia',
  },
  gold_resstock_anomaly_metrics: {
    columns: ['eval_set', 'category', 'magnitude', 'n_events', 'n_detected', 'recall', 'n_alerts', 'precision', 'f1'],
    source: 'resstock',
  },
  gold_resstock_anomaly_cases: {
    columns: ['case_id', 'kind', 'bldg_id', 'state_code', 'housing_type', 'category', 'start_est', 'end_est', 'n_hours', 'observed_kwh', 'baseline_kwh', 'is_synthetic'],
    source: 'resstock',
  },
  gold_forecast_series: {
    columns: ['state_code', 'period', 'actual_mwh', 'naive_mwh', 'model_mwh', 'partition'],
    source: 'eia',
  },
};
