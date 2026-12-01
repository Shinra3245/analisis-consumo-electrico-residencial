#!/usr/bin/env python3
"""Candidatos de anomalia en los 10 perfiles ResStock piloto (granularidad horaria).

Protocolo: docs/modelo-ml-y-anomalias.md, seccion 4.1. Contrato: docs/contrato-gold-propuesta.md, 2.9.
  * Tiempo: timestamp_fin_local es fin de intervalo en EST fijo (UTC-5). Se convierte
    EST -> UTC -> zona IANA del estado; hora, tipo de dia y estacion salen del inicio local.
  * Baseline (ronda 1, seccion 4.1.9): por perfil x tipo de dia x hora local, mediana/MAD de los dias
    a +/-14 dias del dia local evaluado, sobre la serie analizada.
  * Reglas: aumento (z robusto en logaritmo), caida (razon a la mediana), faltante (hora ausente en la
    rejilla UTC). aumento y caida exigen min_run_hours horas consecutivas; un faltante de 1 hora ya alerta.
  * Calibracion de (z_up, ratio_down, min_run_hours) con inyecciones sinteticas en NY;
    evaluacion en CO una sola vez (--evaluar). Las inyecciones se hacen en una copia en memoria.
  * Las alertas sobre datos originales son candidatos sin etiqueta, no anomalias confirmadas.

Uso:
  python scripts/detectar_anomalias_resstock.py              # calibracion NY + candidatos observados
  python scripts/detectar_anomalias_resstock.py --evaluar    # ademas, evaluacion en CO
"""
import argparse
import hashlib
import json
import math
from itertools import product
from pathlib import Path

import numpy as np
import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
PARQUET = RAIZ / "datos" / "resstock_perfiles_piloto.parquet"
SELECCION = RAIZ / "datos" / "releases" / "resstock-seleccion-final-v2" / "resstock_seleccion_propuesta.csv"
SALIDA = RAIZ / "datos" / "analitica_v2"
SUFIJO = "v1"
SEMILLA = 42

ZONAS = {"CO": "America/Denver", "NY": "America/New_York"}   # estados de zona unica; otros requieren crosswalk por condado
CONJUNTO = {"NY": "calibration", "CO": "evaluation"}
ESTACION = {12: "DEF", 1: "DEF", 2: "DEF", 3: "MAM", 4: "MAM", 5: "MAM",
            6: "JJA", 7: "JJA", 8: "JJA", 9: "SON", 10: "SON", 11: "SON"}
K_MAD, PISO_LOG, PISO_ABS = 1.4826, 0.05, 0.01
VENTANA_DIAS = 14
MALLA_Z = (2, 3, 4, 5, 6, 8)
MALLA_RATIO = (0.7, 0.6, 0.5, 0.4, 0.3)
MALLA_RUN = (1, 2, 3)
RUNS_SENSIBILIDAD = (1, 2, 3, 4, 6)
EVENTOS_POR_CELDA, N_FALTANTES = 4, 12
DURACIONES = (1, 2, 3, 6, 12)
MAG_AUMENTO = {"low": 0.5, "mid": 1.0, "high": 2.0}     # factor = 1 + m
MAG_CAIDA = {"low": 0.5, "mid": 0.8, "high": 0.95}      # factor = 1 - m
MARGEN_BORDE_H, SEPARACION_H, CONTEXTO_H = 48, 12, 4   # contexto 4 h: decision de salida (4.2)
CATS = ("aumento", "caida", "faltante")
GRUPOS = (("aumento", ("aumento",)), ("caida", ("caida",)), ("faltante", ("faltante",)),
          ("aumento+caida", ("aumento", "caida")))
METODO = "mediana/MAD movil (+/-14 dias) por perfil, tipo de dia y hora local; z en logaritmo"
METRICA = {"aumento": "robust_z_max", "caida": "ratio_min", "faltante": "horas_faltantes"}


def sha256(ruta):
    h = hashlib.sha256()
    with open(ruta, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def limpio(o):
    """JSON estricto: NaN -> null, tipos numpy -> nativos."""
    if isinstance(o, dict):
        return {str(k): limpio(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [limpio(v) for v in o]
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (float, np.floating)):
        return None if math.isnan(o) else float(o)
    if isinstance(o, (np.bool_,)):
        return bool(o)
    return o


# ---------------------------------------------------------------- datos y tiempo
def cargar(parquet, seleccion):
    p = pd.read_parquet(parquet)
    if not {"bldg_id", "timestamp_fin_local", "electricidad_kwh"} <= set(p.columns):
        raise SystemExit("Esquema inesperado en el Parquet de perfiles")
    if p.duplicated(["bldg_id", "timestamp_fin_local"]).any() or p.electricidad_kwh.isna().any():
        raise SystemExit("Perfiles con duplicados o nulos")
    s = pd.read_csv(seleccion, usecols=["bldg_id", "estado", "tipo_vivienda"])
    meta = s[s.bldg_id.isin(p.bldg_id.unique())].drop_duplicates("bldg_id").set_index("bldg_id")
    faltan = set(p.bldg_id.unique()) - set(meta.index)
    if faltan:
        raise SystemExit(f"Perfiles sin estado en la seleccion: {sorted(faltan)}")
    otros = sorted(set(meta.estado) - set(ZONAS))
    if otros:
        raise SystemExit(f"Estados sin zona configurada: {otros}. Requieren el crosswalk por condado del contrato.")
    return p, meta


def construir_rejilla(p, meta):
    """Rejilla horaria UTC por perfil. Hora = suma de 4 cuartos; hora con <4 cuartos o ausente = NaN."""
    partes = []
    for b, g in p.groupby("bldg_id"):
        ini = g.timestamp_fin_local - pd.Timedelta("15min")             # fin de intervalo -> inicio
        utc = ini.dt.tz_localize("Etc/GMT+5").dt.tz_convert("UTC")      # EST fijo = UTC-5
        s = pd.Series(g.electricidad_kwh.astype(float).to_numpy(), index=pd.DatetimeIndex(utc.dt.floor("h")))
        agg = s.groupby(level=0).agg(["sum", "count"])
        idx = pd.date_range(agg.index.min(), agg.index.max(), freq="h")
        agg = agg.reindex(idx)
        kwh = agg["sum"].where(agg["count"] == 4)
        loc = idx.tz_convert(ZONAS[meta.loc[b, "estado"]])
        off = ((loc.tz_localize(None) - idx.tz_localize(None)) / pd.Timedelta("1min")).astype(int)
        partes.append(pd.DataFrame({
            "bldg_id": b, "hora_utc": idx, "kwh_orig": kwh.to_numpy(),
            "hora_local": loc.hour.to_numpy(),
            "tipo_dia": np.where(loc.dayofweek < 5, "weekday", "weekend"),
            "estacion": pd.Index(loc.month).map(ESTACION).to_numpy(),
            "offset_min": np.asarray(off),
            "dia_local": ((loc.tz_localize(None).normalize() - pd.Timestamp("1970-01-01")).days).to_numpy(),
            "inicio_est": idx.tz_convert("Etc/GMT+5").tz_localize(None),
            "inicio_utc_txt": idx.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "inicio_local_txt": [t.isoformat() for t in loc]}))
    fr = pd.concat(partes, ignore_index=True)
    fr["estado"] = fr.bldg_id.map(meta.estado)
    fr["tipo_vivienda"] = fr.bldg_id.map(meta.tipo_vivienda)
    return fr


def ajustar_baseline(fr):
    """Mediana de kWh y mediana/MAD de ln(kWh) en la ventana movil de +/-VENTANA_DIAS dias locales,
    misma hora local y tipo de dia. Las horas ausentes (NaN) no entran en la ventana."""
    x = fr["kwh"].to_numpy(float)
    lx = np.log(np.maximum(x, PISO_ABS))
    dia = fr["dia_local"].to_numpy()
    base, lmed, lmad = (np.full(len(fr), np.nan) for _ in range(3))
    for _, ix in fr.groupby(["bldg_id", "tipo_dia", "hora_local"]).indices.items():
        ix = ix[np.argsort(dia[ix], kind="stable")]
        d, xv, lv = dia[ix], x[ix], lx[ix]
        lo = np.searchsorted(d, d - VENTANA_DIAS, "left")
        hi = np.searchsorted(d, d + VENTANA_DIAS, "right")
        for j, (a, b) in enumerate(zip(lo, hi)):
            w = ~np.isnan(xv[a:b])
            if not w.any():
                continue
            lw = lv[a:b][w]
            m = np.median(lw)
            base[ix[j]] = np.median(xv[a:b][w])
            lmed[ix[j]], lmad[ix[j]] = m, np.median(np.abs(lw - m))
    fr = fr.copy()
    fr["base"] = base
    fr["escala"] = np.maximum(K_MAD * lmad, PISO_LOG)          # en unidades de ln(kWh)
    fr["z"] = (np.log(np.maximum(fr["kwh"], PISO_ABS)) - lmed) / fr["escala"]
    fr["ratio"] = fr["kwh"] / fr["base"]
    return fr


# ---------------------------------------------------------------- deteccion
def detectar(fr, z_up, ratio_down, min_run_hours):
    """Horas en alerta: rachas >= min_run_hours de aumento o caida, dentro de cada perfil; faltante desde 1 hora."""
    flags = {"aumento": (fr.z >= z_up).to_numpy(), "caida": (fr.ratio <= ratio_down).to_numpy(),
             "faltante": fr.kwh.isna().to_numpy()}
    bl = fr.bldg_id.to_numpy()
    out = []
    for cat, fl in flags.items():
        nuevo = np.r_[True, (fl[1:] != fl[:-1]) | (bl[1:] != bl[:-1])]
        rid = np.cumsum(nuevo)
        largo = pd.Series(fl).groupby(rid).transform("size").to_numpy()
        ok = fl & (largo >= (1 if cat == "faltante" else min_run_hours))
        if ok.any():
            out.append(pd.DataFrame({"idx": np.flatnonzero(ok), "rid": rid[ok], "categoria": cat}))
    return pd.concat(out, ignore_index=True) if out else pd.DataFrame(
        {"idx": pd.Series(dtype=int), "rid": pd.Series(dtype=int), "categoria": pd.Series(dtype=object)})


def resumir_runs(fr, al):
    cols = ["categoria", "rid", "idx0", "idx1", "n_horas", "obs", "base", "trigger_metric", "trigger_value"]
    if al.empty:
        return pd.DataFrame(columns=cols)
    t = al.assign(z=fr.z.to_numpy()[al.idx], ratio=fr.ratio.to_numpy()[al.idx],
                  kwh=fr.kwh.to_numpy()[al.idx], base=fr.base.to_numpy()[al.idx])
    r = t.groupby(["categoria", "rid"]).agg(idx0=("idx", "min"), idx1=("idx", "max"), n_horas=("idx", "size"),
                                             obs=("kwh", "sum"), base=("base", "sum"),
                                             zmax=("z", "max"), rmin=("ratio", "min")).reset_index()
    r["trigger_metric"] = r.categoria.map(METRICA)
    r["trigger_value"] = np.select([r.categoria == "aumento", r.categoria == "caida"],
                                   [r.zmax, r.rmin], default=r.n_horas)
    r.loc[r.categoria == "faltante", "obs"] = np.nan
    return r[cols]


# ---------------------------------------------------------------- inyeccion sintetica
def inyectar(fr_orig, semilla):
    """Copia con anomalias sinteticas. Los datos originales (kwh_orig) no se modifican."""
    fr = fr_orig.copy()
    fr["kwh"] = fr["kwh_orig"]
    eventos = []
    for b, g in fr.groupby("bldg_id"):
        pos, n = g.index.to_numpy(), len(g)
        rng = np.random.default_rng([semilla, int(b)])
        plan = ([("aumento", m) for m in MAG_AUMENTO for _ in range(EVENTOS_POR_CELDA)]
                + [("caida", m) for m in MAG_CAIDA for _ in range(EVENTOS_POR_CELDA)]
                + [("faltante", "all")] * N_FALTANTES)
        plan = [plan[i] for i in rng.permutation(len(plan))]
        ocupado = np.zeros(n, bool)
        for cat, mag in plan:
            dur = int(rng.choice(DURACIONES))
            for _ in range(5000):
                ini = int(rng.integers(MARGEN_BORDE_H, n - MARGEN_BORDE_H - dur))
                if not ocupado[max(0, ini - SEPARACION_H):min(n, ini + dur + SEPARACION_H)].any():
                    break
            else:
                raise SystemExit("No se pudo ubicar un evento sintetico sin solaparse")
            ocupado[ini:ini + dur] = True
            ix = pos[ini:ini + dur]
            if cat == "aumento":
                fr.loc[ix, "kwh"] = fr.loc[ix, "kwh"] * (1 + MAG_AUMENTO[mag])
            elif cat == "caida":
                fr.loc[ix, "kwh"] = fr.loc[ix, "kwh"] * (1 - MAG_CAIDA[mag])
            else:
                fr.loc[ix, "kwh"] = np.nan
            eventos.append({"bldg_id": b, "categoria": cat, "magnitud": mag, "pos0": int(ix[0]), "n_horas": dur})
    ev = pd.DataFrame(eventos).sort_values(["bldg_id", "pos0"]).reset_index(drop=True)
    ev["evento"] = [f"syn-{r.bldg_id}-{fr.hora_utc.iloc[r.pos0]:%Y%m%d%H}-{r.categoria}" for r in ev.itertuples()]
    return fr, ev


def emparejar(fr, ev, al):
    """Evento detectado: hay una alerta de su categoria que se solapa >= 1 hora. Alerta verdadera: se solapa con un evento."""
    runs = resumir_runs(fr, al)
    ev = ev.copy()
    ev["rid"], ev["detectado"], runs["verdadera"] = np.nan, False, False
    if len(ev) and len(al):
        n = ev.n_horas.to_numpy()
        eh = pd.DataFrame({"evento": np.repeat(ev.evento.to_numpy(), n), "categoria": np.repeat(ev.categoria.to_numpy(), n),
                           "idx": np.concatenate([np.arange(a, a + k) for a, k in zip(ev.pos0, n)])})
        m = eh.merge(al, on=["idx", "categoria"])
        ev["rid"] = ev.evento.map(m.groupby("evento").rid.min())
        ev["detectado"] = ev.rid.notna()
        ok = set(zip(m.categoria, m.rid))
        runs["verdadera"] = [(c, r) in ok for c, r in zip(runs.categoria, runs.rid)]
    return ev, runs


def _f1(rec, pre):
    if not (rec == rec and pre == pre) or rec + pre == 0:
        return 0.0
    return 2 * rec * pre / (rec + pre)


def conteos(ev, runs, cats):
    e, r = ev[ev.categoria.isin(cats)], runs[runs.categoria.isin(cats)]
    ne, nd, na, nt = len(e), int(e.detectado.sum()), len(r), int(r.verdadera.sum())
    rec = nd / ne if ne else float("nan")
    pre = nt / na if na else float("nan")
    return {"n_events": ne, "n_detected": nd, "recall": rec, "n_alerts": na, "n_true_alerts": nt,
            "precision": pre, "f1": _f1(rec, pre)}


def calibrar(fr, ev):
    filas = []
    for z, r, m in product(MALLA_Z, MALLA_RATIO, MALLA_RUN):
        evm, runs = emparejar(fr, ev, detectar(fr, z, r, m))
        filas.append({"z_up": z, "ratio_down": r, "min_run_hours": m, **conteos(evm, runs, CATS)})
    return (pd.DataFrame(filas).sort_values(["f1", "n_alerts"], ascending=[False, True], kind="stable")
            .reset_index(drop=True))


# ---------------------------------------------------------------- tablas del contrato
def tabla_metricas(eval_set, ev, runs, params):
    filas = []
    for nombre, cats in GRUPOS:
        for mag in ("all", "low", "mid", "high"):
            e = ev[ev.categoria.isin(cats)]
            if mag != "all":
                e = e[e.magnitud == mag]
            if len(e) == 0:
                continue
            c = conteos(e, runs, cats) if mag == "all" else {
                **conteos(e, runs, cats), "n_alerts": np.nan, "n_true_alerts": np.nan,
                "precision": np.nan, "f1": np.nan}
            filas.append({"eval_set": eval_set, "category": nombre, "magnitude": mag,
                          **{k: c[k] for k in ("n_events", "n_detected", "recall", "n_alerts", "n_true_alerts",
                                               "precision", "f1")},
                          **params, "method": METODO, "is_synthetic_labels": True})
    return pd.DataFrame(filas)


def tabla_sensibilidad(fr, ev, z_up, ratio_down):
    filas = []
    for m in RUNS_SENSIBILIDAD:
        evm, runs = emparejar(fr, ev, detectar(fr, z_up, ratio_down, m))
        for nombre, cats in GRUPOS:
            c = conteos(evm, runs, cats)
            filas.append({"min_run_hours": m, "category": nombre, **c})
    return pd.DataFrame(filas)


def regla(p):
    return f"z_log>={p['z_up']} | ratio<={p['ratio_down']} | racha>={p['min_run_hours']}h (faltante: 1h)"


def casos_sinteticos(fr, ev, runs, params):
    filas = []
    for e in ev.itertuples():
        seg = fr.iloc[e.pos0:e.pos0 + e.n_horas]
        obs = seg.kwh.sum(min_count=1)
        base = seg.base.sum()
        disparo = (runs[(runs.categoria == e.categoria) & (runs.rid == e.rid)].iloc[0]
                   if e.detectado else None)
        filas.append({
            "case_id": e.evento, "kind": "synthetic_detected" if e.detectado else "synthetic_missed",
            "outcome": "detected" if e.detectado else "missed", "bldg_id": e.bldg_id,
            "state_code": seg.estado.iloc[0], "housing_type": seg.tipo_vivienda.iloc[0],
            "category": e.categoria, "magnitude": e.magnitud,
            "start_est": f"{seg.inicio_est.iloc[0]:%Y-%m-%dT%H:%M:%S}",
            "end_est": f"{seg.inicio_est.iloc[-1] + pd.Timedelta('1h'):%Y-%m-%dT%H:%M:%S}",
            "n_hours": e.n_horas, "observed_kwh": obs, "baseline_kwh": base,
            "diff_kwh": obs - base if obs == obs else np.nan,
            "trigger_metric": disparo.trigger_metric if disparo is not None else "",
            "trigger_value": disparo.trigger_value if disparo is not None else np.nan,
            "rule": regla(params), "is_synthetic": True})
    return pd.DataFrame(filas)


def casos_observados(fr, runs, params):
    filas = []
    for r in runs.itertuples():
        seg = fr.iloc[r.idx0:r.idx1 + 1]
        filas.append({
            "case_id": f"obs-{seg.bldg_id.iloc[0]}-{seg.hora_utc.iloc[0]:%Y%m%d%H}-{r.categoria}",
            "kind": "unlabeled_alert", "outcome": "unlabeled", "bldg_id": seg.bldg_id.iloc[0],
            "state_code": seg.estado.iloc[0], "housing_type": seg.tipo_vivienda.iloc[0],
            "category": r.categoria, "magnitude": "",
            "start_est": f"{seg.inicio_est.iloc[0]:%Y-%m-%dT%H:%M:%S}",
            "end_est": f"{seg.inicio_est.iloc[-1] + pd.Timedelta('1h'):%Y-%m-%dT%H:%M:%S}",
            "n_hours": r.n_horas, "observed_kwh": r.obs, "baseline_kwh": r.base,
            "diff_kwh": r.obs - r.base if r.obs == r.obs else np.nan,
            "trigger_metric": r.trigger_metric, "trigger_value": r.trigger_value,
            "rule": regla(params), "is_synthetic": False})
    return pd.DataFrame(filas)


def serie_casos(fr, al, ventanas):
    """Serie horaria por caso (+/- CONTEXTO_H horas). ventanas: (case_id, idx0, idx1) del caso."""
    if not ventanas:
        return pd.DataFrame()
    lim = fr.groupby("bldg_id").apply(lambda g: (g.index.min(), g.index.max()), include_groups=False)
    alerta = np.full(len(fr), "", dtype=object)
    alerta[al.idx.to_numpy()] = al.categoria.to_numpy()
    idx, cid = [], []
    for c, a, b in ventanas:
        lo, hi = lim[fr.bldg_id.iloc[a]]
        rango = np.arange(max(lo, a - CONTEXTO_H), min(hi, b + CONTEXTO_H) + 1)
        idx.append(rango)
        cid.append(np.repeat(c, len(rango)))
    idx, cid = np.concatenate(idx), np.concatenate(cid)
    s = fr.iloc[idx]
    return pd.DataFrame({
        "case_id": cid, "timestamp_start_est": s.inicio_est.dt.strftime("%Y-%m-%dT%H:%M:%S").to_numpy(),
        "event_time_utc": s.inicio_utc_txt.to_numpy(), "timestamp_start_local": s.inicio_local_txt.to_numpy(),
        "utc_offset_minutes": s.offset_min.to_numpy(), "observed_kwh": s.kwh.to_numpy(),
        "original_kwh": s.kwh_orig.to_numpy(), "baseline_kwh": s.base.to_numpy(),
        "score": s.z.to_numpy(), "ratio_to_baseline": s.ratio.to_numpy(), "alert": alerta[idx]})


def ventanas_sinteticas(ev):
    return [(e.evento, e.pos0, e.pos0 + e.n_horas - 1) for e in ev.itertuples()]


# ---------------------------------------------------------------- principal
def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--parquet", default=str(PARQUET))
    ap.add_argument("--seleccion", default=str(SELECCION))
    ap.add_argument("--salida", default=str(SALIDA))
    ap.add_argument("--evaluar", action="store_true",
                    help="Ademas de la calibracion en NY, evalua en CO (usar una sola vez).")
    a = ap.parse_args(argv)

    p, meta = cargar(a.parquet, a.seleccion)
    rej = construir_rejilla(p, meta)
    conj = {nombre: rej[rej.estado == st].reset_index(drop=True) for st, nombre in CONJUNTO.items()}
    for nombre, fr in conj.items():
        if fr.empty:
            raise SystemExit(f"Sin perfiles para el conjunto {nombre}")

    # 1) calibracion en NY
    cal_inj, ev_cal = inyectar(conj["calibration"], SEMILLA)
    cal_inj = ajustar_baseline(cal_inj)
    tab = calibrar(cal_inj, ev_cal)
    mejor = tab.iloc[0]
    params = {"z_up": float(mejor.z_up), "ratio_down": float(mejor.ratio_down),
              "min_run_hours": int(mejor.min_run_hours)}
    al_cal = detectar(cal_inj, **params)
    ev_cal_m, runs_cal = emparejar(cal_inj, ev_cal, al_cal)
    metricas = [tabla_metricas("calibration", ev_cal_m, runs_cal, params)]
    casos = [casos_sinteticos(cal_inj, ev_cal_m, runs_cal, params)]
    series = [serie_casos(cal_inj, al_cal, ventanas_sinteticas(ev_cal_m))]
    sensib, evaluado = pd.DataFrame(), None

    # 2) evaluacion en CO (una sola vez)
    if a.evaluar:
        ev_inj, ev_ev = inyectar(conj["evaluation"], SEMILLA)
        ev_inj = ajustar_baseline(ev_inj)
        al_ev = detectar(ev_inj, **params)
        ev_ev_m, runs_ev = emparejar(ev_inj, ev_ev, al_ev)
        metricas.append(tabla_metricas("evaluation", ev_ev_m, runs_ev, params))
        casos.append(casos_sinteticos(ev_inj, ev_ev_m, runs_ev, params))
        series.append(serie_casos(ev_inj, al_ev, ventanas_sinteticas(ev_ev_m)))
        sensib = tabla_sensibilidad(ev_inj, ev_ev, params["z_up"], params["ratio_down"])
        evaluado = {"eventos": int(len(ev_ev_m)), "detectados": int(ev_ev_m.detectado.sum())}

    # 3) candidatos observados (datos originales, todos los perfiles; sin etiqueta)
    obs_casos, obs_series, obs_conteo = [], [], {}
    for nombre, fr in conj.items():
        if nombre == "evaluation" and not a.evaluar:
            continue          # no se miran candidatos de CO antes de la evaluacion (seccion 4.1.9)
        fo = ajustar_baseline(fr.assign(kwh=fr.kwh_orig))
        al = detectar(fo, **params)
        runs = resumir_runs(fo, al)
        c = casos_observados(fo, runs, params)
        obs_casos.append(c)
        vent = [(f"obs-{fo.bldg_id.iloc[r.idx0]}-{fo.hora_utc.iloc[r.idx0]:%Y%m%d%H}-{r.categoria}", r.idx0, r.idx1)
                for r in runs.itertuples()]
        obs_series.append(serie_casos(fo, al, vent))
        obs_conteo[nombre] = {cat: int((runs.categoria == cat).sum()) for cat in CATS}
    casos_df = pd.concat(casos + obs_casos, ignore_index=True)
    series_df = pd.concat([s for s in series + obs_series if len(s)], ignore_index=True)
    metricas_df = pd.concat(metricas, ignore_index=True)

    resumen = {
        "protocolo": "docs/modelo-ml-y-anomalias.md, seccion 4.1", "granularidad": "horaria (suma de 4 cuartos de hora)",
        "metodo": METODO, "semilla": SEMILLA, "zonas_iana": ZONAS,
        "ronda": "1 (seccion 4.1.9)", "ventana_dias": VENTANA_DIAS,
        "conjuntos": {n: sorted(map(int, fr.bldg_id.unique())) for n, fr in conj.items()},
        "inyeccion": {"eventos_por_perfil": 6 * EVENTOS_POR_CELDA + N_FALTANTES, "duraciones_h": DURACIONES,
                      "magnitud_aumento": MAG_AUMENTO, "magnitud_caida": MAG_CAIDA, "separacion_h": SEPARACION_H,
                      "margen_borde_h": MARGEN_BORDE_H, "eventos_calibracion": int(len(ev_cal))},
        "malla": {"z_up": MALLA_Z, "ratio_down": MALLA_RATIO, "min_run_hours": MALLA_RUN},
        "min_run_hours_aplica_a": ["aumento", "caida"],
        "criterio_calibracion": "maximo F1 agrupado (aumento, caida, faltante); desempate: menos alertas, luego orden de malla",
        "parametros_elegidos": params,
        "parametros_en_borde_de_malla": {
            "z_up": params["z_up"] in (min(MALLA_Z), max(MALLA_Z)),
            "ratio_down": params["ratio_down"] in (min(MALLA_RATIO), max(MALLA_RATIO)),
            "min_run_hours": params["min_run_hours"] in (min(MALLA_RUN), max(MALLA_RUN))},
        "calibracion_top10": tab.head(10).to_dict("records"),
        "evaluacion_ejecutada": bool(a.evaluar), "evaluacion_resumen": evaluado,
        "candidatos_observados_por_conjunto": obs_conteo,
        "entradas": {"parquet_sha256": sha256(a.parquet), "seleccion_sha256": sha256(a.seleccion)},
        "versiones": {"pandas": pd.__version__, "numpy": np.__version__},
        "advertencias": [
            "Los candidatos observados no son fallas ni anomalias confirmadas; la fuente es una simulacion fisica.",
            "Las alertas fuera de eventos inyectados cuentan como falsas, e incluyen variaciones naturales (p. ej. dias festivos).",
            "Muestra de 10 perfiles de 2 estados; las cifras sinteticas no se extrapolan a otros estratos."]}

    salida = Path(a.salida)
    salida.mkdir(parents=True, exist_ok=True)
    kw = {"index": False, "float_format": "%.4f", "lineterminator": "\n"}
    metricas_df.to_csv(salida / f"anomalias_resstock_metricas_{SUFIJO}.csv", **kw)
    casos_df.to_csv(salida / f"anomalias_resstock_casos_{SUFIJO}.csv", **kw)
    series_df.to_csv(salida / f"anomalias_resstock_serie_casos_{SUFIJO}.csv", **kw)
    if len(sensib):
        sensib.to_csv(salida / f"anomalias_resstock_sensibilidad_{SUFIJO}.csv", **kw)
    with open(salida / f"anomalias_resstock_resumen_{SUFIJO}.json", "w", encoding="utf-8", newline="\n") as f:
        json.dump(limpio(resumen), f, indent=2, ensure_ascii=False)

    print(f"Parametros calibrados en NY: {params}")
    print("\nTop 5 de la malla (calibracion, NY):")
    print(tab.head(5)[["z_up", "ratio_down", "min_run_hours", "recall", "precision", "f1", "n_alerts"]].round(3).to_string(index=False))
    for es, g in metricas_df[metricas_df.magnitude == "all"].groupby("eval_set"):
        print(f"\n== {es} (categoria all) ==")
        print(g[["category", "n_events", "n_detected", "recall", "n_alerts", "precision", "f1"]].round(3).to_string(index=False))
    print(f"\nCandidatos observados sin etiqueta: {obs_conteo}")
    print(f"Salida: {salida}")


if __name__ == "__main__":
    main()
