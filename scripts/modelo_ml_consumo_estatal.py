#!/usr/bin/env python3
"""Modelo ML (Random Forest global) para ventas residenciales mensuales por estado.

Protocolo (ver docs/modelo-ml-y-anomalias.md, seccion 1; ronda 1 en 1.7):
  * Origen anual movil: el origen de cada anio objetivo Y es diciembre de Y-1.
    Horizonte 1..12 meses; no hay variable posterior al origen.
  * Validacion: entrena con objetivos 2021-2023, predice 2024 (elige hiperparametros).
  * Prueba: reajusta con objetivos 2021-2024 y predice 2025. Solo con --evaluar-test.
  * Las baselines (Seasonal Naive y log-lineal) se calculan con la MISMA funcion
    de scripts/analitica_anomalias_pronostico.py, truncando la serie en cada origen.

Uso:
  python scripts/modelo_ml_consumo_estatal.py                  # solo validacion 2024
  python scripts/modelo_ml_consumo_estatal.py --evaluar-test   # ademas, prueba 2025
  python scripts/modelo_ml_consumo_estatal.py --clima datos/clima_estatal/noaa_state_climate_monthly_v1.csv \
      --evaluar-test                                           # ronda r2: anade ml_ancla_clima (seccion 1.10)
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestRegressor

sys.path.insert(0, str(Path(__file__).resolve().parent))
import analitica_anomalias_pronostico as base  # noqa: E402  (baselines existentes, sin modificar)

RAIZ = Path(__file__).resolve().parent.parent
EIA = RAIZ / "datos" / "eia_residencial_mensual.csv"
DEMO = RAIZ / "datos" / "demografia_estatal" / "energy_demography_state_year_v1.csv"
DEMO_MANIFEST = RAIZ / "datos" / "demografia_estatal" / "manifest.json"
CLIMA_MANIFEST = RAIZ / "datos" / "clima_estatal" / "manifest.json"
SALIDA = RAIZ / "datos" / "analitica_v2"
COLS_CONTRATO_CLIMA = ["state_fips", "state_code", "period", "temperature_mean_c", "precipitation_mm", "hdd", "cdd",
                       "climate_data_status", "climate_source", "climate_vintage", "source_version"]
VARS_CLIMA = ["temperature_mean_c", "hdd", "cdd"]
COLS_CLIMA = [f"norm_{v}" for v in VARS_CLIMA] + [f"anom12_{v}" for v in VARS_CLIMA]
PRIMER_ANIO_CLIMA = 2020

SEMILLA = 42
PRIMER_ANIO_OBJETIVO = 2021   # lag24 y poblacion del anio previo (2020) disponibles
ANIO_VAL, ANIO_TEST = 2024, 2025
N_ARBOLES = 300
MESES_MIN_ENT = 48

COLS_CAL = ["mes", "lag12_log", "lag24_log", "yoy_prev", "ltm_growth"]
COLS_DEMO = ["log_pop_prev", "dens_prev", "kwh_pc_prev"]
COLS_ANCLA = ["perfil", "desv_prev"]
# grupo -> (columnas, usa_ancla_estacional)
GRUPOS = {"ml_calendario_lags": (COLS_CAL, False),
          "ml_demografia": (COLS_CAL + COLS_DEMO, False),
          "ml_ancla": (COLS_CAL + COLS_ANCLA, True),
          "ml_ancla_demografia": (COLS_CAL + COLS_ANCLA + COLS_DEMO, True)}
MALLA = [{"min_samples_leaf": l, "max_features": f} for l in (3, 5, 10, 20) for f in (0.2, 0.33, 0.6)]
SUFIJO = "r1"
MODELOS = ["naive_mwh", "loglin_mwh"] + [f"{g}_mwh" for g in GRUPOS]


def sha256(ruta):
    h = hashlib.sha256()
    with open(ruta, "rb") as f:
        for bloque in iter(lambda: f.read(1 << 20), b""):
            h.update(bloque)
    return h.hexdigest()


def redondear(o, nd=12):
    """Flotantes a nd cifras significativas: el RandomForest en paralelo varia el ultimo digito entre corridas."""
    if isinstance(o, dict):
        return {k: redondear(v, nd) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [redondear(v, nd) for v in o]
    if isinstance(o, (float, np.floating)):
        return float(f"{float(o):.{nd}g}")
    return o


def cargar_demografia(ruta, ruta_manifest):
    m = json.loads(Path(ruta_manifest).read_text(encoding="utf-8"))
    real = sha256(ruta)
    if real != m["artifact"]["sha256"]:
        raise SystemExit(f"SHA-256 de {ruta} no coincide con su manifest ({real})")
    d = pd.read_csv(ruta, dtype={"state_fips": str})
    req = {"state_code", "year", "population_estimate", "population_density_per_sq_mi",
           "residential_kwh_per_capita", "eia_data_status"}
    if not req <= set(d.columns):
        raise SystemExit(f"Demografia: faltan columnas {req - set(d.columns)}")
    if d.duplicated(["state_code", "year"]).any() or (d.eia_data_status != "Final").any():
        raise SystemExit("Demografia con duplicados o filas no Final")
    return d, m


def cargar_clima(ruta, ruta_manifest):
    """Tabla estatal mensual de clima (contrato de Christian), verificada contra su manifest."""
    m = json.loads(Path(ruta_manifest).read_text(encoding="utf-8"))
    real = sha256(ruta)
    if real != m["output"]["sha256"]:
        raise SystemExit(f"SHA-256 de {ruta} no coincide con su manifest ({real})")
    c = pd.read_csv(ruta, dtype={"state_fips": str, "period": str})
    if list(c.columns) != COLS_CONTRATO_CLIMA:
        raise SystemExit(f"Clima: esquema distinto del contrato: {list(c.columns)}")
    if c.duplicated(["state_code", "period"]).any():
        raise SystemExit("Clima con claves (state_code, period) duplicadas")
    if not c.period.str.fullmatch(r"\d{4}-\d{2}").all():
        raise SystemExit("Clima: period debe tener formato YYYY-MM")
    c["anio"] = c.period.str[:4].astype(int)
    c["mes"] = c.period.str[5:].astype(int)
    return c, m


def agregar_clima(df, clima, ultimo_anio):
    """Normales por estado y mes con los anios de clima PRIMER_ANIO_CLIMA..ultimo_anio (entrenamiento)
    y anomalia del mes t-12 respecto de esa normal. Nunca usa clima del anio objetivo."""
    if clima is None:
        return df
    if (df.anio - 1 > ultimo_anio).any():
        raise SystemExit("agregar_clima: el mes t-12 de alguna fila es posterior al periodo de las normales")
    ent = clima[clima.anio.between(PRIMER_ANIO_CLIMA, ultimo_anio)]
    norm = ent.groupby(["state_code", "mes"])[VARS_CLIMA].mean()
    norm.columns = [f"norm_{v}" for v in VARS_CLIMA]
    prev = clima.assign(anio=clima.anio + 1).set_index(["state_code", "anio", "mes"])[VARS_CLIMA]
    out = df.merge(norm, left_on=["estado", "mes"], right_index=True, how="left")
    out = out.merge(prev.add_prefix("prev_"), left_on=["estado", "anio", "mes"], right_index=True, how="left")
    for v in VARS_CLIMA:
        out[f"anom12_{v}"] = out[f"prev_{v}"] - out[f"norm_{v}"]
    return out.drop(columns=[f"prev_{v}" for v in VARS_CLIMA])


def construir_filas(p, demo, anio):
    """Una fila por estado x mes del anio objetivo. Origen: diciembre de anio-1."""
    L = np.log(p)
    anual = p.groupby(p.index.year).sum()
    ltm = np.log(anual.shift(1) / anual.shift(2))   # fila Y: crecimiento de Y-1 vs Y-2
    nivel = np.log(anual / 12)                       # log del promedio mensual de cada anio
    share = pd.DataFrame(L.values - nivel.loc[p.index.year].values, index=p.index, columns=p.columns)
    dprev = pd.DataFrame({
        "estado": demo.state_code, "anio": demo.year + 1,   # dato del anio previo
        "log_pop_prev": np.log(demo.population_estimate),
        "dens_prev": demo.population_density_per_sq_mi,
        "kwh_pc_prev": demo.residential_kwh_per_capita})
    partes = []
    for t in p.index[p.index.year == anio]:
        previos = share[(share.index.month == t.month) & (share.index.year <= anio - 1)]
        perfil = previos.mean().values                # perfil estacional con datos hasta dic(anio-1)
        ancla = nivel.loc[anio - 1].values + perfil
        partes.append(pd.DataFrame({
            "estado": list(p.columns), "period": str(t), "anio": anio, "mes": t.month,
            "y_obs": p.loc[t].values, "y_lag12": p.loc[t - 12].values,
            "lag12_log": L.loc[t - 12].values, "lag24_log": L.loc[t - 24].values,
            "yoy_prev": (L.loc[t - 12] - L.loc[t - 24]).values,
            "ltm_growth": ltm.loc[anio].values,
            "perfil": perfil, "desv_prev": share.loc[t - 12].values - perfil,
            "ancla": ancla,
            "objetivo": (L.loc[t] - L.loc[t - 12]).values,
            "objetivo_ancla": (L.loc[t] - ancla).values}))
    df = pd.concat(partes, ignore_index=True).merge(dprev, on=["estado", "anio"], how="left")
    if df[COLS_DEMO + COLS_CAL + COLS_ANCLA + ["ancla", "objetivo_ancla"]].isna().any().any():
        raise SystemExit(f"Features con NaN para el anio {anio}")
    return df


def matriz(df, cols, estados):
    X = df[cols].astype(float).reset_index(drop=True)
    D = pd.get_dummies(df["estado"]).reindex(columns=estados, fill_value=0).astype(float)
    D.columns = [f"est_{e}" for e in estados]
    return pd.concat([X, D.reset_index(drop=True)], axis=1)


def ajustar_predecir(tr, te, cols, usa_ancla, estados, params):
    rf = RandomForestRegressor(n_estimators=N_ARBOLES, random_state=SEMILLA, n_jobs=-1, **params)
    rf.fit(matriz(tr, cols, estados), (tr.objetivo_ancla if usa_ancla else tr.objetivo).values)
    pred = rf.predict(matriz(te, cols, estados))
    return np.exp(te.ancla.values + pred) if usa_ancla else te.y_lag12.values * np.exp(pred)


def filas_entrenamiento(p, demo, hasta_anio, clima=None):
    df = pd.concat([construir_filas(p, demo, a) for a in range(PRIMER_ANIO_OBJETIVO, hasta_anio + 1)],
                   ignore_index=True)
    return agregar_clima(df, clima, hasta_anio)


def baselines(p, anio):
    """Naive y log-lineal existentes, ajustados con datos hasta dic(anio-1)."""
    hasta = pd.Period(f"{anio - 1}-12", "M")
    ent = p[p.index <= hasta]
    # pronosticar() reserva las ultimas n_test filas: se agregan 12 meses reales del anio objetivo
    corte = p[p.index <= pd.Period(f"{anio}-12", "M")]
    res, e, pr = base.pronosticar(corte, 12, MESES_MIN_ENT)
    if res is None or len(e) != len(ent):
        raise SystemExit("Baselines: entrenamiento inesperado")
    filas = [{"estado": est, "period": str(per), "y_base": y[i], "naive_mwh": nv[i], "loglin_mwh": md[i]}
             for est, (y, nv, md) in res.items() for i, per in enumerate(pr.index)]
    return pd.DataFrame(filas)


def predecir_anio(p, demo, anio, estados, params_por_grupo, particion, clima=None):
    tr = filas_entrenamiento(p, demo, anio - 1, clima)
    te = agregar_clima(construir_filas(p, demo, anio), clima, anio - 1)
    salida = te[["estado", "period", "y_obs"]].rename(columns={"y_obs": "observado_mwh"}).copy()
    for g, (cols, usa_ancla) in GRUPOS.items():
        salida[f"{g}_mwh"] = ajustar_predecir(tr, te, cols, usa_ancla, estados, params_por_grupo[g])
    b = baselines(p, anio)
    salida = salida.merge(b, on=["estado", "period"], how="left")
    if not np.allclose(salida.observado_mwh, salida.y_base):
        raise SystemExit("Observados de baseline y de ML no coinciden")
    salida["particion"] = particion
    return salida.drop(columns="y_base"), len(tr)


def seleccionar_hiperparametros(p, demo, estados, clima=None):
    tr = filas_entrenamiento(p, demo, ANIO_VAL - 1, clima)
    va = agregar_clima(construir_filas(p, demo, ANIO_VAL), clima, ANIO_VAL - 1)
    elegidos, registro = {}, {}
    for g, (cols, usa_ancla) in GRUPOS.items():
        pruebas = []
        for params in MALLA:
            f = ajustar_predecir(tr, va, cols, usa_ancla, estados, params)
            pruebas.append({**params, "sMAPE_pooled_val": base.metricas(va.y_obs, f)["sMAPE"]})
        mejor = min(pruebas, key=lambda r: r["sMAPE_pooled_val"])
        elegidos[g] = {k: mejor[k] for k in ("min_samples_leaf", "max_features")}
        registro[g] = pruebas
    return elegidos, registro


def tabla_metricas(pred):
    filas = []
    for (part, est), g in pred.groupby(["particion", "estado"]):
        fila = {"particion": part, "estado": est}
        for m in MODELOS:
            fila.update({f"{m[:-4]}_{k}": v for k, v in base.metricas(g.observado_mwh, g[m]).items()})
        filas.append(fila)
    return pd.DataFrame(filas)


def resumen_particion(pred, tabla, part):
    g, t = pred[pred.particion == part], tabla[tabla.particion == part]
    out = {"filas": int(len(g)), "estados": int(g.estado.nunique()), "global_pooled": {},
           "sMAPE_mediana_por_estado": {}}
    for m in MODELOS:
        k = m[:-4]
        out["global_pooled"][k] = base.metricas(g.observado_mwh, g[m])
        out["sMAPE_mediana_por_estado"][k] = float(t[f"{k}_sMAPE"].median())
    mejor_base = np.minimum(t.naive_sMAPE, t.loglin_sMAPE)
    for k in GRUPOS:
        out[f"estados_donde_{k}_supera_ambas_baselines"] = int((t[f"{k}_sMAPE"] < mejor_base).sum())
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--eia", default=str(EIA))
    ap.add_argument("--demografia", default=str(DEMO))
    ap.add_argument("--demografia-manifest", default=str(DEMO_MANIFEST))
    ap.add_argument("--clima", default=None,
                    help="Tabla estatal mensual de clima; activa la variante ml_ancla_clima (ronda r2, seccion 1.10).")
    ap.add_argument("--clima-manifest", default=str(CLIMA_MANIFEST))
    ap.add_argument("--salida", default=str(SALIDA))
    ap.add_argument("--evaluar-test", action="store_true",
                    help="Ademas de la validacion 2024, evalua la prueba final 2025 (usar una sola vez).")
    a = ap.parse_args(argv)

    p = base.serie_final(base.cargar_eia(a.eia))
    demo, man = cargar_demografia(a.demografia, a.demografia_manifest)
    estados = sorted(p.columns)
    if set(estados) != set(demo.state_code):
        raise SystemExit("Los estados de EIA y de la tabla demografica no coinciden")
    if p.index.max() < pd.Period(f"{ANIO_TEST}-12", "M"):
        raise SystemExit("La serie EIA Final no llega a 2025-12")

    global SUFIJO, MODELOS
    clima, man_clima = (None, None)
    if a.clima:
        clima, man_clima = cargar_clima(a.clima, a.clima_manifest)
        GRUPOS["ml_ancla_clima"] = (COLS_CAL + COLS_ANCLA + COLS_CLIMA, True)
        SUFIJO = "r2"
        MODELOS = ["naive_mwh", "loglin_mwh"] + [f"{g}_mwh" for g in GRUPOS]

    params, registro = seleccionar_hiperparametros(p, demo, estados, clima)
    pred_val, n_tr_val = predecir_anio(p, demo, ANIO_VAL, estados, params, "validacion", clima)
    partes, n_tr_test = [pred_val], None
    if a.evaluar_test:
        pred_test, n_tr_test = predecir_anio(p, demo, ANIO_TEST, estados, params, "prueba", clima)
        partes.append(pred_test)
    pred = pd.concat(partes, ignore_index=True)
    tabla = tabla_metricas(pred)

    resumen = {
        "ronda": SUFIJO,
        "protocolo": "origen anual movil (dic de Y-1); validacion 2024; prueba 2025 solo con --evaluar-test",
        "objetivo": "grupos sin ancla: log(ventas_t / ventas_t-12), prediccion = ventas_t-12 * exp(pred); "
                    "grupos ml_ancla*: log(ventas_t) - ancla, con ancla = log(promedio mensual del anio previo) "
                    "+ perfil estacional medio de los anios <= Y-1",
        "entrenamiento_objetivos": {"validacion": [PRIMER_ANIO_OBJETIVO, ANIO_VAL - 1],
                                    "prueba": [PRIMER_ANIO_OBJETIVO, ANIO_TEST - 1]},
        "filas_entrenamiento": {"validacion": n_tr_val, "prueba": n_tr_test},
        "baselines_entrenamiento_desde": str(p.index.min()),
        "semilla": SEMILLA, "n_arboles": N_ARBOLES,
        "hiperparametros_elegidos_en_validacion": params,
        "features": {g: cols + ["est_<estado> (one-hot, 51 columnas)"] for g, (cols, _) in GRUPOS.items()},
        "features_usan_ancla_estacional": {g: usa for g, (_, usa) in GRUPOS.items()},
        "cobertura": {
            "estados": estados, "n_estados": len(estados),
            "eia_periodos": [str(p.index.min()), str(p.index.max())],
            "particiones": {part: {"periodos": [g.period.min(), g.period.max()], "filas": int(len(g)),
                                   "estados": int(g.estado.nunique())} for part, g in pred.groupby("particion")},
            "entrenamiento": {"validacion": {"objetivos": [PRIMER_ANIO_OBJETIVO, ANIO_VAL - 1], "filas": n_tr_val},
                              "prueba": {"objetivos": [PRIMER_ANIO_OBJETIVO, ANIO_TEST - 1], "filas": n_tr_test}}},
        "malla": MALLA, "malla_validacion_sMAPE_pooled": registro,
        "test_evaluado": bool(a.evaluar_test),
        "entradas": {
            "eia_sha256": sha256(a.eia),
            "eia_sha256_coincide_con_manifest_demografia": sha256(a.eia) == man["sources"]["electricity"]["sha256"],
            "demografia_sha256": sha256(a.demografia), "demografia_source_version": man["source_version"],
            **({"clima_sha256": sha256(a.clima), "clima_dataset": man_clima["dataset"],
                "clima_source_version": man_clima["source"]["source_version"],
                "clima_vintage": man_clima["source"]["climate_vintage"],
                "clima_normales": "media por estado y mes, anios 2020..ultimo anio objetivo de entrenamiento",
                "clima_faltantes": "DC sin clima; AK y HI sin HDD/CDD; NaN nativo del RandomForest, sin imputar"}
               if clima is not None else {})},
        "versiones": {"pandas": pd.__version__, "numpy": np.__version__, "scikit-learn": sklearn.__version__},
        "resultados": {part: resumen_particion(pred, tabla, part) for part in pred.particion.unique()},
        "advertencias": [
            "La poblacion usa un solo vintage del Censo (2025), con revisiones posteriores al origen.",
            ("Clima solo en ml_ancla_clima (normales de entrenamiento y anomalia de t-12); su prueba 2025 es "
             "exploratoria porque 2025 ya fue observado por las variantes r1 (seccion 1.10)."
             if clima is not None else "Sin clima en esta ronda; la variante con clima es la ronda r2 (seccion 1.10)."),
            "Una sola ventana de validacion de 12 meses y 3-4 anios de entrenamiento por estado.",
            "Backtest historico; no es una proyeccion futura."],
    }
    salida = Path(a.salida)
    salida.mkdir(parents=True, exist_ok=True)
    pred.sort_values(["particion", "estado", "period"]).to_csv(
        salida / f"ml_predicciones_estatales_{SUFIJO}.csv", index=False, float_format="%.4f", lineterminator="\n")
    tabla.to_csv(salida / f"ml_metricas_por_estado_{SUFIJO}.csv", index=False, float_format="%.6f", lineterminator="\n")
    with open(salida / f"ml_resumen_{SUFIJO}.json", "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(redondear(resumen), indent=2, ensure_ascii=False))

    for part, r in resumen["resultados"].items():
        print(f"\n== {part} ({r['filas']} filas, {r['estados']} estados) ==")
        for k, v in r["sMAPE_mediana_por_estado"].items():
            print(f"  sMAPE mediana por estado  {k:<20} {v:6.2f}   (pooled {r['global_pooled'][k]['sMAPE']:.2f})")
        for k in GRUPOS:
            print(f"  estados donde {k} supera a ambas baselines: {r[f'estados_donde_{k}_supera_ambas_baselines']}")
    print(f"\nHiperparametros: {params}\nSalida: {salida}")


if __name__ == "__main__":
    main()
