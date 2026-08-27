"""Cruzamento reuniões (cal.com) × cards do Zoho — lógica pura e testável.

Recebe bookings já simplificados do cal.com e deals já normalizados do Zoho
(via zoho_pipeline_service.normalize_deal) e produz:

  - funnel: agendado → compareceu → avançou (Zoho) → ganho (+ valores/taxas)
  - rows:   uma linha por REUNIÃO (outer-join), com o estado atual do card

Sem I/O: o endpoint injeta os dados reais. O matching é heurístico (não há
ID/e-mail compartilhado entre cal.com e Zoho): casa por similaridade de nome
+ proximidade de horário, escopo por closer quando disponível.

Self-test: `python -m api.services.reunioes_cross` (ou rodar este arquivo).
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timedelta

# Stages do Zoho (espelha zoho_pipeline_service.ALL_STAGES) ----------------
ADVANCED_STAGES = {
    "Em negociação", "Sinal/Entrada", "Ganho",
    "Onboarding", "Pré-Renovação: 90 Dias",
}
WON_STAGE = "Ganho"
LOST_STAGES = {"Perdido", "Perdido - SDR"}
# Stage indica que compareceu (mesmo sem flag do cal.com)
ATTENDED_STAGES = ADVANCED_STAGES | {"Compareceu"}

# Janela de proximidade pra considerar que duas datas são a mesma reunião.
MATCH_WINDOW = timedelta(days=2)


def _norm(s) -> str:
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", str(s))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s.lower().strip())


def _tokens(s) -> set[str]:
    # Ignora tokens curtos (de/da/e) e produtos comuns que poluem deal_name.
    stop = {"de", "da", "do", "e", "pda", "pro", "starter", "aurora", "atm"}
    return {t for t in re.split(r"[^a-z0-9]+", _norm(s)) if len(t) >= 2 and t not in stop}


def _name_match(a: str, b: str) -> bool:
    """Heurística: provavelmente a mesma pessoa por sobreposição de tokens."""
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return False
    common = ta & tb
    if len(common) >= 2:
        return True
    # 1 token em comum só vale se um dos lados tem um nome único (ex.: "Maria")
    return len(common) >= 1 and (len(ta) == 1 or len(tb) == 1)


def _parse_dt(s):
    if not s:
        return None
    if isinstance(s, datetime):
        return s
    txt = str(s).replace("Z", "").strip()
    try:
        return datetime.fromisoformat(txt[:19])
    except ValueError:
        return None


def _stage_bucket(stage: str) -> str:
    if stage == WON_STAGE:
        return "ganho"
    if stage in LOST_STAGES:
        return "perdido"
    if stage in ADVANCED_STAGES:
        return "avancou"
    return "inicial"  # ainda em estágio inicial / parado


def build_cross(bookings, deals, today=None):
    """bookings: [{name, closer, sdr, start, status}]  (status: pendente|realizada|no_show)
       deals:    [normalize_deal(...)]  com deal_name, closer, hora_reuniao, stage, amount, ...
       Retorna {funnel, rows, meta}."""
    today = today or (datetime.utcnow() - timedelta(hours=3))

    # Indexa deals e parseia hora_reuniao
    deal_items = []
    for d in deals or []:
        deal_items.append({
            "deal": d,
            "dt": _parse_dt(d.get("hora_reuniao")),
            "used": False,
        })

    def _best_deal(name, closer, start_dt):
        best, best_score = None, -1.0
        for it in deal_items:
            if it["used"]:
                continue
            d = it["deal"]
            if not _name_match(name, d.get("deal_name", "")):
                continue
            score = 1.0
            # bônus por closer igual
            if closer and d.get("closer") and _norm(closer) == _norm(d["closer"]):
                score += 1.0
            # bônus por horário próximo
            if start_dt and it["dt"]:
                delta = abs((start_dt - it["dt"]).total_seconds())
                if delta <= MATCH_WINDOW.total_seconds():
                    score += 1.0 - (delta / MATCH_WINDOW.total_seconds())
            if score > best_score:
                best, best_score = it, score
        return best

    rows = []

    # 1) Cada booking do cal.com → casa com um card (ou marca "sem card")
    for b in bookings or []:
        start_dt = _parse_dt(b.get("start"))
        match = _best_deal(b.get("name", ""), b.get("closer", ""), start_dt)
        d = None
        if match:
            match["used"] = True
            d = match["deal"]
        rows.append(_row(b, d, start_dt))

    # 2) Cards do Zoho com hora_reuniao no período e SEM booking casado →
    #    "sem agendamento no cal.com" (reunião só existe no Zoho).
    for it in deal_items:
        if it["used"] or it["dt"] is None:
            continue
        d = it["deal"]
        rows.append({
            "name": d.get("deal_name", "—"),
            "closer": d.get("closer") or "—",
            "sdr": d.get("sdr") or "",
            "when": it["dt"].strftime("%d/%m %H:%M"),
            "when_iso": it["dt"].isoformat(),
            "cal_status": None,          # não há booking no cal.com
            "stage": d.get("stage", ""),
            "amount": float(d.get("amount") or 0),
            "days_in_stage": d.get("days_in_stage"),
            "modified_time": d.get("modified_time"),
            "bucket": _stage_bucket(d.get("stage", "")),
            "flag": "sem_agendamento",
            "source": "zoho",
        })

    rows.sort(key=lambda r: r.get("when_iso") or "", reverse=True)

    # Funil agregado ---------------------------------------------------------
    cal_rows = [r for r in rows if r["source"] in ("cal", "ambos")]
    agendado = len(cal_rows) + sum(1 for r in rows if r["source"] == "zoho")
    compareceu = sum(1 for r in rows if r.get("cal_status") == "realizada"
                     or (r.get("stage") in ATTENDED_STAGES))
    no_show = sum(1 for r in rows if r.get("cal_status") == "no_show")
    avancou = sum(1 for r in rows if r["bucket"] in ("avancou", "ganho"))
    ganho = sum(1 for r in rows if r["bucket"] == "ganho")
    fat_ganho = sum(r["amount"] for r in rows if r["bucket"] == "ganho")

    funnel = {
        "agendado": agendado,
        "compareceu": compareceu,
        "avancou": avancou,
        "ganho": ganho,
        "fat_ganho": fat_ganho,
        "taxa_show": round(compareceu / agendado * 100) if agendado else 0,
        "taxa_avanco": round(avancou / compareceu * 100) if compareceu else 0,
        "taxa_ganho": round(ganho / avancou * 100) if avancou else 0,
    }
    meta = {
        "sem_card": sum(1 for r in rows if r["flag"] == "sem_card"),
        "sem_agendamento": sum(1 for r in rows if r["flag"] == "sem_agendamento"),
        "travados": sum(1 for r in rows if r["flag"] == "travado"),
        "total_reunioes": len(rows),
    }
    return {"funnel": funnel, "rows": rows, "meta": meta}


def _row(b, d, start_dt):
    cal_status = b.get("status")  # pendente | realizada | no_show
    out = {
        "name": b.get("name") or "—",
        "closer": b.get("closer") or "—",
        "sdr": b.get("sdr") or "",
        "when": start_dt.strftime("%d/%m %H:%M") if start_dt else (b.get("when") or ""),
        "when_iso": start_dt.isoformat() if start_dt else "",
        "cal_status": cal_status,
        "stage": d.get("stage", "") if d else "",
        "amount": float(d.get("amount") or 0) if d else 0.0,
        "days_in_stage": d.get("days_in_stage") if d else None,
        "modified_time": d.get("modified_time") if d else None,
        "bucket": _stage_bucket(d.get("stage", "")) if d else "sem_card",
        "source": "ambos" if d else "cal",
    }
    # Flag de divergência
    if d is None:
        out["flag"] = "sem_card"
    elif cal_status == "realizada" and out["bucket"] == "inicial":
        out["flag"] = "travado"      # compareceu mas o card não avançou
    elif out["bucket"] == "ganho":
        out["flag"] = "ganho"
    elif out["bucket"] == "perdido":
        out["flag"] = "perdido"
    else:
        out["flag"] = "ok"
    return out


# --------------------------------------------------------------------------
def _selftest():
    bookings = [
        {"name": "Maria Silva", "closer": "Helena Bracco", "sdr": "Bianca Teixeira",
         "start": "2026-06-12T14:00:00", "status": "realizada"},
        {"name": "João Pereira", "closer": "Marina Rocha", "sdr": "Fernanda Teixeira",
         "start": "2026-06-13T10:00:00", "status": "pendente"},
        {"name": "Ana Rodrigues", "closer": "João Pedro Nunes", "sdr": "",
         "start": "2026-06-09T16:00:00", "status": "realizada"},
    ]
    deals = [
        {"deal_name": "Maria Silva - PDA Pro", "closer": "Helena Bracco",
         "hora_reuniao": "2026-06-12T14:00:00", "stage": "Em negociação",
         "amount": 12000, "days_in_stage": 3, "modified_time": "2026-06-12T18:00:00"},
        {"deal_name": "Ana Rodrigues", "closer": "João Pedro Nunes",
         "hora_reuniao": "2026-06-09T16:00:00", "stage": "Novo Deal",
         "amount": 0, "days_in_stage": 6, "modified_time": "2026-06-03T10:00:00"},
        {"deal_name": "Carlos Mendes", "closer": "Helena Bracco",
         "hora_reuniao": "2026-06-20T11:00:00", "stage": "Ganho",
         "amount": 30000, "days_in_stage": 1, "modified_time": "2026-06-20T15:00:00"},
    ]
    r = build_cross(bookings, deals, today=datetime(2026, 6, 14, 12, 0))
    f, meta = r["funnel"], r["meta"]
    by_flag = {row["name"]: row["flag"] for row in r["rows"]}
    by_bucket = {row["name"]: row["bucket"] for row in r["rows"]}
    assert by_flag["Maria Silva"] == "ok", by_flag           # casou, avançou
    assert by_flag["João Pereira"] == "sem_card", by_flag    # sem card no Zoho
    assert by_flag["Ana Rodrigues"] == "travado", by_flag    # realizada, card parado
    # Carlos só existe no Zoho → divergência "sem_agendamento", desfecho "ganho"
    assert by_flag["Carlos Mendes"] == "sem_agendamento", by_flag
    assert by_bucket["Carlos Mendes"] == "ganho", by_bucket
    assert f["agendado"] == 4, f       # 3 bookings + 1 card-only
    assert f["ganho"] == 1, f
    assert f["avancou"] == 2, f        # Maria (negociação) + Carlos (ganho)
    assert meta["sem_card"] == 1 and meta["sem_agendamento"] == 1 and meta["travados"] == 1, meta
    print("reunioes_cross self-test OK:", f, meta)


if __name__ == "__main__":
    _selftest()
