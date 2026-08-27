#!/usr/bin/env python3
"""Testes do parser CS Slack — os 3 templates do #novas-vendas-atm + renovação.
Sem banco/rede (cache de guardiã pré-populado). Rodar: python scripts/jobs/test_sync_vendas_cs_slack.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync_vendas_cs_slack as cs  # noqa: E402

AUR = cs.CHANNELS["atm"]
RENOV = cs.CHANNELS["renovacoes"]

# Resolução de guardiã sem rede: pré-popula o cache de users.info.
cs._user_name_cache.update({
    "U05C884B2DD": "Talita Marques",
    "U0899ACC230": "Águeda Dorneles",
    "U0AE2EE9379": "Tainara",
    "U07C1FE4D1D": "Jamilly Serrão",
    "U087FBCAD72": "Renata Villas Vidigal",
    "U0EFB1290D4": "Tâmara",
})

PASS = FAIL = 0


def check(got, exp, label):
    global PASS, FAIL
    if got == exp:
        PASS += 1
    else:
        FAIL += 1
        print(f"FAIL: {label}: {got!r} != {exp!r}")


def parse(text, conf=AUR, ts="1781101848.141919"):
    return cs.parse_message({"text": text, "ts": ts}, conf, "x-token")


# ── Template 1 — NOVA VENDA AUR REGISTRADA! (PDA Pro → Aurora = Ascensão) ──
T1 = (
    ":rocket: *NOVA VENDA AUR REGISTRADA!*\n"
    ":bust_in_silhouette: Trilha: *Daniela Moretti*\n"
    ":package: Produto: PDA Pro → *Aurora*\n"
    ":credit_card: Pagamento: Outro\n"
    ":money_with_wings: Receita: R$ 9.820,00 | Montante: R$ 108.000,00\n"
    ":dart: Guardiã: <@U087FBCAD72>\n"
)
r = parse(T1)
check(r is not None, True, "T1 parseia")
check(r and r["nome_aluno"], "Daniela Moretti", "T1 nome")
check(r and r["produto"], "Aurora", "T1 produto")
check(r and r["tipo_venda"], "Ascensão", "T1 tipo (upgrade → ascensão)")
check(r and r["e_ascensao"], True, "T1 e_ascensao")
check(r and r["montante"], 108000.0, "T1 montante")

# ── Template 2 — UPGRADE PARA PRO REGISTRADO! (Starter → PDA Pro = Ascensão) ──
T2 = (
    ":arrow_up: *UPGRADE PARA PRO REGISTRADO!*\n"
    ":bust_in_silhouette: Trilha: *Thassyana da Silva Mota*\n"
    ":package: Produto: PDA Starter → *PDA Pro*\n"
    ":credit_card: Pagamento: Cartão de Crédito\n"
    ":money_with_wings: Receita: R$ 12.855,00 | Montante: R$ 12.855,00\n"
    ":dart: Guardiã: <@U07C1FE4D1D>\n"
)
r = parse(T2)
check(r is not None, True, "T2 parseia (antes era PERDIDO)")
check(r and r["produto"], "PDA Pro", "T2 produto")
check(r and r["tipo_venda"], "Ascensão", "T2 tipo")
check(r and r["montante"], 12855.0, "T2 montante")

# placeholder R$ 0,01 ("produto errado") → descartado
T2bad = T2.replace("R$ 12.855,00 | Montante: R$ 12.855,00",
                   "R$ 0,01 | Montante: R$ 0,01")
check(parse(T2bad), None, "T2 placeholder R$0,01 → skip")

# ── Template 3 — VENDA REALIZADA! 2ª cadeira (Nome:, valor na linha de pgto) ──
T3 = (
    ":moneybag: *VENDA REALIZADA!* <@U05C884B2DD>\n"
    ":bust_in_silhouette: Nome: *Marcelo Barros* - Cônjuge de *Renata Aparecida Barros Lima*\n"
    ":package: Produto: *AUR - 2ª cadeira*\n"
    ":credit_card: Pagamento: PIX - R$ 12.500,00\n"
    ":memo: Contrato: <@U0A5045E71F>\n"
)
r = parse(T3)
check(r is not None, True, "T3 parseia (antes era PERDIDO)")
check(r and r["nome_aluno"], "Marcelo Barros", "T3 nome (campo Nome:)")
check(r and r["produto"], "Aurora", "T3 produto (AUR 2ª cadeira)")
check(r and r["tipo_venda"], "Ascensão", "T3 tipo (2ª cadeira → ascensão)")
check(r and r["e_ascensao"], True, "T3 e_ascensao")
check(r and r["montante"], 12500.0, "T3 montante (linha de pagamento)")
check(r and r["guardia"], "Talita Marques", "T3 guardiã (header)")

# ── Renovação ──
RV = (
    ":moneybag: *RENOVAÇÃO REGISTRADA!*\n"
    ":bust_in_silhouette: Trilha: *Vanessa Correia*\n"
    ":package: Produto: *PDA Pro*\n"
    ":credit_card: Pagamento: Cartão de Crédito\n"
    ":money_with_wings: Receita: R$ 28.000,00 | Montante: R$ 28.000,00\n"
    ":dart: Guardiã: <@U0EFB1290D4>\n"
)
r = parse(RV, RENOV)
check(r and r["tipo_venda"], "Renovação", "RV tipo renovação")
check(r and r["e_renovacao"], True, "RV e_renovacao")
check(r and r["produto"], "PDA Pro", "RV produto")

# ── sanity: inversão Receita > Montante → usa o maior ──
INV = T1.replace("Receita: R$ 9.820,00 | Montante: R$ 108.000,00",
                 "Receita: R$ 108.000,00 | Montante: R$ 9.820,00")
check(parse(INV) and parse(INV)["montante"], 108000.0, "inversão → montante = maior")

# ── sem marcador → None ──
check(parse(":wave: bom dia time, bora bater meta"), None, "sem marcador → None")

print(f"\n{PASS}/{PASS + FAIL} casos OK")
sys.exit(1 if FAIL else 0)
