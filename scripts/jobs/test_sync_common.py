"""Testes do módulo canônico de sync (_sync_common). Puro, sem banco.

Roda: python scripts/jobs/test_sync_common.py
Sai != 0 se algum caso falhar. Cobre paridade com a lógica que estava
espalhada nos syncs + os comportamentos novos (alias closer/sdr, fallback).
"""
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
import _sync_common as sc  # noqa: E402

CASES = []


def check(got, expected, label):
    CASES.append((label, got == expected, got, expected))


# ── pessoas: alias + fallback (acento/caixa-insensível) ────────────────────
check(sc.canonical_sdr("júlia"), "Julia Rocha", "sdr alias 1o nome")
check(sc.canonical_sdr("Júlia Rocha"), "Julia Rocha", "sdr alias acento")
check(sc.canonical_sdr("JULIA ROCHA"), "Julia Rocha", "sdr alias caixa")
check(sc.canonical_sdr("Vitoria de Aguiar Camargo"), "Vitória Camargo", "sdr alias composto")
check(sc.canonical_sdr("lívia souza"), "Lívia Souza", "sdr alias lidia")
check(sc.canonical_sdr(""), "Não atribuído", "sdr vazio→fallback")
check(sc.canonical_sdr(None), "Não atribuído", "sdr None→fallback")
check(sc.canonical_sdr("Não atribuído"), "Não atribuído", "sdr ja fallback")
check(sc.canonical_sdr("Bianca Teixeira"), "Bianca Teixeira", "sdr bianca")
check(sc.canonical_sdr("fernanda teixeira"), "Fernanda Teixeira", "sdr fernanda teixeira")
check(sc.canonical_sdr("denise silva"), "Denise Fontes", "sdr denise")
check(sc.canonical_sdr("  Fulano   Novo "), "Fulano Novo", "sdr desconhecido preservado+limpo")
check(sc.canonical_closer("julia rocha"), "Julia Rocha", "closer alias")
check(sc.canonical_closer("joao pedro nunes"), "João Pedro Nunes", "closer alias acento")
check(sc.canonical_closer("helena bracco"), "Helena Bracco", "closer alias helena")
check(sc.canonical_closer(None), "Não atribuído", "closer None→fallback")
# menção Slack: ID conhecido resolve pro nome; desconhecido → fallback/None
check(sc.canonical_closer("<@U0665FAA312>"), "Estefany Aragão", "closer mention→nome CS")
check(sc.alias_closer("<@U0665FAA312>"), "Estefany Aragão", "alias_closer mention→nome CS")
check(sc.canonical_sdr("<@U999XYZ>"), "Não atribuído", "sdr mention desconhecida→fallback")
check(sc.alias_sdr("<@U999XYZ>"), None, "alias_sdr mention desconhecida→None")
# time de CS
check(sc.is_cs("Estefany Aragão"), True, "is_cs Estefany")
check(sc.is_cs("estefany aragao"), True, "is_cs sem acento/caixa")
check(sc.is_cs("Helena Bracco"), False, "is_cs comercial→False")
check(sc.is_cs(None), False, "is_cs None→False")
# variantes keep-none (leads/agendamentos): resolve alias mas preserva nulo
check(sc.alias_sdr("vitoria de aguiar camargo"), "Vitória Camargo", "alias_sdr resolve")
check(sc.alias_sdr(""), None, "alias_sdr vazio→None")
check(sc.alias_sdr("Não atribuído"), None, "alias_sdr placeholder→None")
check(sc.alias_closer("helena bracco"), "Helena Bracco", "alias_closer resolve")
check(sc.alias_closer(None), None, "alias_closer None→None")

# ── produto ────────────────────────────────────────────────────────────────
check(sc.canonical_produto("PDA Pro"), "PDA Pro", "produto pro")
check(sc.canonical_produto("PDA PRO"), "PDA Pro", "produto PRO (caixa)")
check(sc.canonical_produto("pda starter"), "PDA Starter", "produto starter")
check(sc.canonical_produto("PDA STARTER"), "PDA Starter", "produto STARTER (caixa)")
check(sc.canonical_produto("AURORA"), "Aurora", "produto AURORA→Aurora")
check(sc.canonical_produto("AUR"), "Aurora", "produto AUR→Aurora (canônico único)")
check(sc.canonical_produto("Aurora"), "Aurora", "produto aurora")
check(sc.canonical_produto("Mentoria Anual"), "Mentoria Anual", "produto mentoria anual")
check(sc.canonical_produto("Semestral antecipada"), "Mentoria Semestral", "produto semestral antecipada→Mentoria Semestral")
check(sc.canonical_produto("PDA Pro → Aurora"), "Aurora", "produto ascensão→alvo")
check(sc.canonical_produto("AUR - 2ª cadeira"), "Aurora", "produto AUR 2ª cadeira→Aurora")
check(sc.canonical_produto("*AUR - 2ª cadeira*"), "Aurora", "produto *AUR 2ª cadeira* (markdown)→Aurora")
check(sc.canonical_produto("xyz"), None, "produto desconhecido→None")
check(sc.canonical_produto(None), None, "produto None")

# ── qualificação / score (inclui correção de 'perdidos') ───────────────────
check(sc.canonical_qualificacao("Muito Qualificado"), "Muito Qualificado", "qual muito")
check(sc.canonical_qualificacao("qualificado"), "Qualificado", "qual qualificado")
check(sc.canonical_qualificacao("Semi Desqualificado"), "Semi Desqualificado", "qual semi")
check(sc.canonical_qualificacao("Neutro"), "Neutro", "qual neutro")
check(sc.canonical_qualificacao(""), "Sem ScoreLead", "qual vazio→sem score")
check(sc.canonical_qualificacao(None), "Sem ScoreLead", "qual None→sem score")

# ── pagamento ───────────────────────────────────────────────────────────────
check(sc.canonical_pagamento("Pix + Recorrência"), "Pix + Recorrência", "pgto pix+recor")
check(sc.canonical_pagamento("pix"), "Pix", "pgto pix")
check(sc.canonical_pagamento("Cartão de Crédito"), "Cartão de Crédito", "pgto cartao")
check(sc.canonical_pagamento("recorrencia"), "Recorrência", "pgto recor")
check(sc.canonical_pagamento(None), None, "pgto None")

# ── funil + tipo_venda ──────────────────────────────────────────────────────
check(sc.canonical_funil("Sessão Signature Oficial"), "Sessão Signature Oficial", "funil oficial")
check(sc.canonical_funil("sessao signature"), "Sessão Signature", "funil signature")
check(sc.canonical_funil("Aplicação Direta"), "Aplicação Direta", "funil aplic direta")
check(sc.funil_to_tipo_venda("Ascensão"), "Ascensao", "tipo ascensao")
check(sc.funil_to_tipo_venda("Renovação"), "Renovacao", "tipo renovacao")
check(sc.funil_to_tipo_venda("renovacao_atm"), "Renovacao", "tipo renovacao_atm")
check(sc.funil_to_tipo_venda("Migração PDA Pro"), "Ascensao", "tipo migração→ascensao")
check(sc.funil_to_tipo_venda("Sócio/2ª Cadeira"), "Ascensao", "tipo 2ª cadeira→ascensao")
check(sc.funil_to_tipo_venda("Sócio/Membro"), "Nova", "tipo sócio/membro (comercial)→nova")
check(sc.funil_to_tipo_venda("Sessão Signature"), "Nova", "tipo default nova")
check(sc.funil_to_tipo_venda("Nova venda"), "Nova", "tipo nova venda→nova")
check(sc.funil_to_tipo_venda(None), "Nova", "tipo None→nova")

# ── moeda ───────────────────────────────────────────────────────────────────
check(sc.parse_money("R$ 1.234,56"), 1234.56, "money br")
check(sc.parse_money("36.000,00"), 36000.0, "money milhar")
check(sc.parse_money("3000"), 3000.0, "money simples")
check(sc.parse_money(""), 0.0, "money vazio→0")

# ── datas ───────────────────────────────────────────────────────────────────
check(sc.parse_date_iso("20/01/2026"), "2026-01-20", "data BR")
check(sc.parse_date_iso("2026-01-20"), "2026-01-20", "data ISO")
check(sc.parse_date_iso("2026-01-20T10:30:00-03:00"), "2026-01-20", "data ISO+hora")
check(sc.parse_date_iso("1899-12-30"), None, "data fora faixa→None")
check(sc.parse_date_iso("xx"), None, "data invalida→None")

# ── usuario_id (corrige 'unknown') ──────────────────────────────────────────
check(sc.resolve_usuario_id("Ana Carolina"), "6001041000076436003", "uid ana carolina")
check(sc.resolve_usuario_id("Lívia Souza"), "6001041000087269134", "uid lidia")
check(sc.resolve_usuario_id("Fulano"), "unknown", "uid desconhecido")

# ── relatório ───────────────────────────────────────────────────────────────
fails = [c for c in CASES if not c[1]]
for label, ok, got, exp in CASES:
    if not ok:
        print(f"FAIL  {label}: got={got!r} expected={exp!r}")
print(f"\n{len(CASES) - len(fails)}/{len(CASES)} casos OK")
sys.exit(1 if fails else 0)
