#!/usr/bin/env python3
"""Proyeccion mensual 2027 de ventas residenciales EIA de Colorado (CO) con el Random Forest existente.

Reutiliza SIN modificar scripts/modelo_ml_consumo_estatal.py: variante `ml_ancla` (Random Forest global con
referencia estacional), hiperparametros elegidos en la validacion 2024 (datos/analitica_v2/ml_resumen_r2.json) y
el mismo entrenamiento (objetivos 2021-2025, solo meses EIA Final). No reentrena con meses preliminares.

Corte de datos: datos/eia_residencial_mensual.csv (EIA-861M, consulta del 17-nov-2026, ver datos/README.md).
En Colorado 2025-12 es el ultimo mes Final; 2026-01..2026-08 son Preliminary (publicados, provisionales) y
2026-09..2026-12 no existen en el corte. El origen de 2027 es diciembre de 2026, asi que el modelo necesita los
doce meses de 2026:
  * ene-ago 2026: se usan los valores preliminares tal como estan (provisionales).
  * sep-dic 2026: se ESTIMAN con el mismo modelo (objetivo 2026, origen dic 2025). Nunca se rellenan con ceros.
Toda proyeccion 2027 depende de esas estimaciones: la ancla anual y el crecimiento del ultimo ano usan el total
de 2026; ademas sep-dic 2027 las usan directamente como rezago de 12 meses. Se informa una sensibilidad con otro
escenario para sep-dic 2026 (2025 x razon preliminar acumulada ene-ago 2026 / ene-ago 2025).

Uso:
  python scripts/proyeccion_co_2027.py [--salida datos/analitica_v2]
Salidas nuevas: ml_proyeccion_co_2027_r1.csv y ml_proyeccion_co_2027_resumen_r1.json. No toca las existentes.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestRegressor

sys.path.insert(0, str(Path(__file__).resolve().parent))
import analitica_anomalias_pronostico as base  # noqa: E402
import modelo_ml_consumo_estatal as ml  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
ESTADO = "CO"
ANIO_ORIGEN_ENTRENAMIENTO = 2025
ANIO_PROYECCION = 2027
GRUPO = "ml_ancla"
SUFIJO = "r1"


def filas_objetivo(s, anio):
    """Mismas variables de ml.construir_filas para un estado, sin requerir el objetivo (solo datos <= dic(anio-1))."""
    s = s[s.index <= pd.Period(f"{anio - 1}-12", "M")]
    if len(s) % 12 or s.isna().any() or s.index.max() != pd.Period(f"{anio - 1}-12", "M"):
        raise SystemExit(f"Serie de entrada incompleta para el origen dic {anio - 1}")
    L = np.log(s)
    anual = s.groupby(s.index.year).sum()
    nivel = np.log(anual / 12)
    ltm = float(np.log(anual[anio - 1] / anual[anio - 2]))
    share = pd.Series(L.values - nivel.loc[s.index.year].values, index=s.index)
    filas = []
    for m in range(1, 13):
        t = pd.Period(f"{anio}-{m:02d}", "M")
        perfil = share[(share.index.month == m)].mean()   # anios <= anio-1
        filas.append({"estado": ESTADO, "period": str(t), "anio": anio, "mes": m,
                      "lag12_log": L[t - 12], "lag24_log": L[t - 24], "yoy_prev": L[t - 12] - L[t - 24],
                      "ltm_growth": ltm, "perfil": perfil, "desv_prev": share[t - 12] - perfil,
                      "ancla": nivel[anio - 1] + perfil})
    return pd.DataFrame(filas)


def predecir(rf, df, estados):
    cols = ml.GRUPOS[GRUPO][0]
    return np.exp(df.ancla.values + rf.predict(ml.matriz(df, cols, estados)))


def entrenar(p, demo, hasta_anio, estados, params):
    tr = ml.filas_entrenamiento(p, demo, hasta_anio)
    cols = ml.GRUPOS[GRUPO][0]
    rf = RandomForestRegressor(n_estimators=ml.N_ARBOLES, random_state=ml.SEMILLA, n_jobs=-1, **params)
    rf.fit(ml.matriz(tr, cols, estados), tr.objetivo_ancla.values)
    return rf, len(tr)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--eia", default=str(ml.EIA))
    ap.add_argument("--salida", default=str(ml.SALIDA))
    ap.add_argument("--r2", default=str(ml.SALIDA / "ml_resumen_r2.json"))
    ap.add_argument("--pred-r2", default=str(ml.SALIDA / "ml_predicciones_estatales_r2.csv"))
    a = ap.parse_args(argv)

    d = base.cargar_eia(a.eia)
    p = base.serie_final(d)
    demo, _ = ml.cargar_demografia(ml.DEMO, ml.DEMO_MANIFEST)
    estados = sorted(p.columns)
    params = json.loads(Path(a.r2).read_text(encoding="utf-8"))["hiperparametros_elegidos_en_validacion"][GRUPO]
    co = d[d.estado == ESTADO].set_index("fecha")
    final_end = p[ESTADO].index.max()
    prel = co[co.estado_dato == "Preliminary"].ventas_mwh
    if final_end != pd.Period("2025-12", "M") or str(prel.index.min()) != "2026-01" or any(co.estado_dato.eq("Final") & (co.index > final_end)):
        raise SystemExit("El corte EIA ya no es el documentado (Final hasta 2025-12, preliminar desde 2026-01)")
    prel_meses = [str(i) for i in prel.index]
    faltan_2026 = [f"2026-{m:02d}" for m in range(1, 13) if f"2026-{m:02d}" not in prel_meses]
    if str(prel.index.max()) != "2026-08" or len(faltan_2026) != 4:
        raise SystemExit("Los meses de 2026 del corte no son ene-ago preliminar + sep-dic ausente")

    # --- Verificacion de reutilizacion: el constructor propio reproduce ml.construir_filas y las predicciones r2 ---
    rf24, _ = entrenar(p, demo, 2024, estados, params)
    ref = ml.construir_filas(p, demo, 2025)
    ref = ref[ref.estado == ESTADO].reset_index(drop=True)
    mio = filas_objetivo(p[ESTADO], 2025)
    cols_chk = ml.GRUPOS[GRUPO][0] + ["ancla"]
    dif_feat = float(np.abs(mio[cols_chk].values - ref[cols_chk].values).max())
    pred_r2 = pd.read_csv(a.pred_r2)
    pr = pred_r2[(pred_r2.estado == ESTADO) & (pred_r2.particion == "prueba")].sort_values("period")
    dif_pred = float(np.abs(predecir(rf24, mio, estados) / pr[f"{GRUPO}_mwh"].values - 1).max())
    if dif_feat > 1e-9 or dif_pred > 1e-4:
        raise SystemExit(f"El constructor no reproduce el pipeline existente (features {dif_feat}, predicciones {dif_pred})")

    # --- Entrenamiento del modelo vigente (objetivos 2021-2025, solo Final) ---
    rf, n_tr = entrenar(p, demo, ANIO_ORIGEN_ENTRENAMIENTO, estados, params)

    # --- 2026: estimacion de los meses faltantes con el mismo modelo (origen dic 2025) ---
    f26 = filas_objetivo(p[ESTADO], 2026)
    est26 = pd.Series(predecir(rf, f26, estados), index=pd.PeriodIndex(f26.period, freq="M"))
    obs26 = prel.copy()
    # chequeo informativo: error del modelo en los meses preliminares ya publicados
    comun = obs26.index
    smape_prelim = float(np.mean(2 * np.abs(est26[comun] - obs26) / (np.abs(est26[comun]) + np.abs(obs26))) * 100)
    s26 = pd.Series({pd.Period(m, "M"): (float(obs26[pd.Period(m, "M")]) if m in prel_meses else float(est26[pd.Period(m, "M")]))
                     for m in [f"2026-{k:02d}" for k in range(1, 13)]})
    estado26 = {m: ("provisional" if m in prel_meses else "estimated") for m in [f"2026-{k:02d}" for k in range(1, 13)]}
    serie = pd.concat([p[ESTADO], s26])

    # --- 2027: proyeccion principal ---
    f27 = filas_objetivo(serie, ANIO_PROYECCION)
    proy = predecir(rf, f27, estados)

    # --- Sensibilidad: otro escenario para sep-dic 2026 ---
    ytd26 = float(obs26.sum())
    ytd25 = float(sum(p[ESTADO][pd.Period(f"2025-{m:02d}", "M")] for m in range(1, 9)))
    razon = ytd26 / ytd25
    s26b = s26.copy()
    for m in range(9, 13):
        s26b[pd.Period(f"2026-{m:02d}", "M")] = float(p[ESTADO][pd.Period(f"2025-{m:02d}", "M")]) * razon
    proy_b = predecir(rf, filas_objetivo(pd.concat([p[ESTADO], s26b]), ANIO_PROYECCION), estados)

    filas = []
    for m in range(1, 13):
        per = f"2026-{m:02d}"
        filas.append({"period": per, "state_code": ESTADO, "row_type": "input_2026", "value_mwh": s26[pd.Period(per, "M")],
                      "value_status": estado26[per], "depends_on_estimated_2026": "", "dependency_scope": "",
                      "seasonal_anchor_mwh": "", "sensitivity_mwh": s26b[pd.Period(per, "M")] if estado26[per] == "estimated" else ""})
    for i, m in enumerate(range(1, 13)):
        directa = m >= 9
        filas.append({"period": f"2027-{m:02d}", "state_code": ESTADO, "row_type": "projection_2027", "value_mwh": proy[i],
                      "value_status": "projected", "depends_on_estimated_2026": True,
                      "dependency_scope": "direct_lag12_and_annual_anchor" if directa else "annual_anchor_only",
                      "seasonal_anchor_mwh": float(np.exp(f27.ancla[i])), "sensitivity_mwh": proy_b[i]})
    out = pd.DataFrame(filas)
    sens = np.abs(proy_b / proy - 1) * 100
    resumen = {
        "ronda": SUFIJO, "estado": ESTADO, "anio_proyeccion": ANIO_PROYECCION, "modelo": f"{GRUPO} (Random Forest + referencia estacional)",
        "reutiliza": ["scripts/modelo_ml_consumo_estatal.py", "datos/analitica_v2/ml_resumen_r2.json (hiperparametros)"],
        "hiperparametros": params, "entrenamiento_objetivos": [ml.PRIMER_ANIO_OBJETIVO, ANIO_ORIGEN_ENTRENAMIENTO],
        "filas_entrenamiento": n_tr, "semilla": ml.SEMILLA, "n_arboles": ml.N_ARBOLES,
        "corte_eia": {"archivo": "datos/eia_residencial_mensual.csv", "sha256": ml.sha256(a.eia),
                      "fuente": "EIA-861M Monthly-States, sector RES; consulta 2026-11-17 (datos/README.md)",
                      "ultimo_mes_final_co": "2025-12", "meses_2026_publicados_provisionales": prel_meses,
                      "meses_2026_faltantes": faltan_2026, "meses_2026_finales": []},
        "tratamiento_2026": {"ene_ago": "valores preliminares EIA sin ajuste (provisionales)",
                             "sep_dic": "estimados con el mismo modelo (objetivo 2026, origen dic 2025); no se usan ceros ni observaciones inventadas",
                             "estimados_mwh": {str(k): float(v) for k, v in est26.items() if str(k) in faltan_2026},
                             "smape_modelo_vs_preliminares_ene_ago_2026_pct": smape_prelim},
        "dependencia": "Los 12 meses de 2027 dependen de las estimaciones sep-dic 2026 (ancla anual y crecimiento de 2026); "
                       "sep-dic 2027 ademas las usan directamente como rezago de 12 meses.",
        "sensibilidad": {"escenario": "sep-dic 2026 = 2025 x razon preliminar acumulada ene-ago 2026 / ene-ago 2025",
                         "razon": razon, "diferencia_abs_max_pct": float(sens.max()), "diferencia_media_pct": float(sens.mean()),
                         "total_2027_principal_mwh": float(proy.sum()), "total_2027_sensibilidad_mwh": float(proy_b.sum())},
        "verificacion_reutilizacion": {"max_dif_features_vs_pipeline": dif_feat, "max_dif_relativa_pred_2025_vs_r2": dif_pred},
        "evaluacion_historica_conservada": "datos/analitica_v2/ml_predicciones_estatales_r2.csv y ml_metricas_por_estado_r2.csv (2024-2025) sin cambios",
        "versiones": {"pandas": pd.__version__, "numpy": np.__version__, "scikit-learn": sklearn.__version__},
        "advertencias": [
            "Proyeccion futura sin validacion posterior: no es la evaluacion historica 2024-2025.",
            "El modelo no demostro mejorar a la repeticion del anio anterior (docs/modelo-ml-y-anomalias.md).",
            "Los meses preliminares de 2026 pueden ser revisados por EIA.",
            "El modelo se entrena solo con meses Final (hasta 2025); 2026 entra unicamente como entrada de rezago/ancla.",
            "Solo Colorado: no se proyecta ningun otro estado."]}
    salida = Path(a.salida)
    out.to_csv(salida / f"ml_proyeccion_co_2027_{SUFIJO}.csv", index=False, float_format="%.4f", lineterminator="\n")
    with open(salida / f"ml_proyeccion_co_2027_resumen_{SUFIJO}.json", "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(ml.redondear(resumen), indent=2, ensure_ascii=False))
    print(out.to_string(index=False))
    print(f"\nverificacion: features {dif_feat:.2e}, pred 2025 {dif_pred:.2e}; sensibilidad max {sens.max():.2f}%; sMAPE vs prelim {smape_prelim:.2f}%")


if __name__ == "__main__":
    main()
