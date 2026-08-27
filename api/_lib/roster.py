"""Roster canônico Órbita — Anexo A do spec_pipeline_preprocessamento.md v1.0.

Constantes do time consolidadas. Quando o pipeline classificar uma operação de
Aquisição cujo `closer` não está em CLOSERS_AQUISICAO, marca `nao_atribuida=True`
em vez de descartar a linha (decisão #4 do levantamento v7).

Sincronizar com `lib/types/roster.ts` (mirror TS).

Fonte primária: histórico consolidado do projeto. Validação cruzada via Zoho
CRM / Hub da Trilha / Slack — ver Anexo B do spec pra algoritmo de
consolidação automática (a fazer).
"""
from __future__ import annotations

import re
import unicodedata
from typing import Final


# ---------------------------------------------------------------------------
# §A.1 — Comercial · Closers de Aquisição (vendem 1ª compra)
# ---------------------------------------------------------------------------
# Allowlist canônica. Vendas de tipo_venda=Aquisição cujo closer não está
# nesta lista → flag `nao_atribuida=True` (backlog 2026), NUNCA descartar.

CLOSERS_AQUISICAO: Final[tuple[str, ...]] = (
    "Helena Bracco",
    "João Pedro Nunes",
    "Marina Rocha",
    "Júlia Rocha",
)

# Aliases / formas curtas que aparecem no CRM Zoho. Descoberto via
# scripts/build_facts.py (drift detection): a view `hub` retorna closer
# como primeiro nome em ~52% das vendas. Mapeamento explícito pra evitar
# heurística por prefixo (que poderia colidir se 2 closers tiverem mesmo
# primeiro nome).
CLOSER_ALIASES: Final[dict[str, str]] = {
    # forma normalizada (lower, sem acento) → nome canônico do roster
    "helena": "Helena Bracco",
    "marina": "Marina Rocha",
    "julia": "Júlia Rocha",
    "joao pedro": "João Pedro Nunes",
}


# ---------------------------------------------------------------------------
# §A.2 — Comercial · SDRs (topo de funil / agendamentos)
# ---------------------------------------------------------------------------

SDRS: Final[tuple[str, ...]] = (
    "Bianca Teixeira",
    "Fernanda Teixeira",
    "Carol Prado",
    "Vitória Camargo",
    "Alice Moreno",
    "Luana Freitas",
)

# Aliases / formas curtas dos SDRs no CRM/Slack → nome canônico.
# "Ana Carolina" é a MESMA pessoa que Carol Prado (Slack UID U0A48163C97,
# carolprado@, display "Carol"). NÃO confundir com a "Ane Carolina Souza"
# (UID U0F29D88501) do CS — homônima. Ver docs/padrao-identidade-slack-2026-06-10.md.
SDR_ALIASES: Final[dict[str, str]] = {
    "ana carolina": "Carol Prado",
    "carol": "Carol Prado",
    "bianca": "Bianca Teixeira",
    "luana": "Luana Freitas",
}


# ---------------------------------------------------------------------------
# §A.3 — Liderança
# ---------------------------------------------------------------------------

LIDERANCA: Final[tuple[str, ...]] = (
    "Rafael Duarte",
    "Rafael Tomé",
    "Diego Salles",
    "Otávio Reis",
)


# ---------------------------------------------------------------------------
# §A.6 — Ex-membros (relevantes pra atribuição em dados antigos)
# ---------------------------------------------------------------------------
# Aparecem no histórico (jul/2025 →). Manter pra não classificar como
# "desconhecido" durante backfill — flag `ativo=False`.

EX_CLOSERS: Final[tuple[str, ...]] = (
    "Beatriz Kohl",
    "Letícia Andrade",     # saiu 2025-12, manter histórico
    "Camila Serra",      # ex-closer comercial (≠ Camila Kuhn que é CS ativa)
)
EX_SDRS: Final[tuple[str, ...]] = ("Vitória Nogueira", "Lívia Souza")  # Lívia saiu 2026-06


# ---------------------------------------------------------------------------
# §A.4 — CS / Guardiãs — fecham Renovação + Ascensão (CS gera faturamento)
# ---------------------------------------------------------------------------
# Lista oficial (validada pela diretoria 2026-06-03).
# Vendas dessas pessoas com `tipo_venda='Nova'` no Zoho são SUSPEITAS
# (provavelmente mal classificadas) — `_atrib()` no `build_facts` sinaliza.

# Guardiãs Mentoria — fecham Renovação Mentoria + Ascensão PDA
GUARDIAS_MENTORIA: Final[tuple[str, ...]] = (
    "Amanda Bertoldi",
    "Ane Carolina",
    "Bruna Antunes",
    "Camila Kuhn",
    "Estefany Aragão",
    "Fernanda Pilon",
    "Isabelle Mendes",
    "Jamilly Serrão",
    "Larissa Vidal",
    "Mayra Otero",
    "Meena Eloá Serrato",
    "Priscilla Rangel",
    "Tainara Custódio",
    "Tâmara Salgado",
    "Viviane Rios",
)

# Guardiãs AUR/Aurora — fecham Renovação AUR + Ascensão AUR
GUARDIAS_ATM: Final[tuple[str, ...]] = (
    "Águeda Dorneles",
    "Tati Del Rio",
    "Talita Marques",
)

# Agregador — todas as Guardiãs CS. Use isto quando o critério é "é CS?".
GUARDIAS_CS: Final[tuple[str, ...]] = GUARDIAS_MENTORIA + GUARDIAS_ATM + ("Celina",)

# Aliases — formas curtas do CRM Zoho.
# Descoberto no drill: "Talita", "Águeda" vêm com primeiro nome.
# "Meena Serrato" (banco) → "Meena Eloá Serrato" (canônico — diretoria).
# NOTA: "Camila Serra" e "Camila Kuhn" são pessoas DIFERENTES:
#   - Camila Serra = ex-closer comercial → EX_CLOSERS
#   - Camila Kuhn      = CS ativa            → GUARDIAS_MENTORIA
GUARDIA_ALIASES: Final[dict[str, str]] = {
    "talita": "Talita Marques",
    "águeda": "Águeda Dorneles",
    "agueda": "Águeda Dorneles",
    "meena serrato": "Meena Eloá Serrato",
}

# Mantido pra compat
GUARDIAS_CONHECIDOS: Final[tuple[str, ...]] = GUARDIAS_CS

# Conta institucional do Zoho usada em registros sem closer humano
# (importação, parcelas, ops sem atribuição). NÃO é closer real.
CLOSER_INSTITUCIONAL: Final[tuple[str, ...]] = ("Órbita Suporte",)


# ---------------------------------------------------------------------------
# Helpers — normalização e classificação
# ---------------------------------------------------------------------------

def normalizar_nome(s: str | None) -> str:
    """Lowercase + remove acentos + dedupe espaços. Usado pra match tolerante."""
    if not s:
        return ""
    # Quebra camelCase ANTES de lower
    s = re.sub(r"([a-z])([A-Z])", r"\1 \2", str(s))
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return " ".join(s.lower().split())


# Set inclui nomes canônicos + aliases (todos pré-normalizados pra match O(1))
_CLOSERS_NORM = {normalizar_nome(c) for c in CLOSERS_AQUISICAO} | set(CLOSER_ALIASES.keys())
_SDRS_NORM = {normalizar_nome(s) for s in SDRS} | set(SDR_ALIASES.keys())
_LIDERANCA_NORM = {normalizar_nome(l) for l in LIDERANCA}
_EX_CLOSERS_NORM = {normalizar_nome(c) for c in EX_CLOSERS}
_EX_SDRS_NORM = {normalizar_nome(s) for s in EX_SDRS}
_GUARDIAS_NORM = {normalizar_nome(g) for g in GUARDIAS_CS} | set(GUARDIA_ALIASES.keys())
_INSTITUCIONAL_NORM = {normalizar_nome(c) for c in CLOSER_INSTITUCIONAL}


def closers_aquisicao_norm() -> frozenset[str]:
    """Roster de Aquisição NORMALIZADO (lower+sem acento): nomes canônicos dos 4
    closers + formas curtas do CRM ('helena', 'marina', 'julia', 'joao pedro').

    Acessor público pra montar match SQL tolerante a acento/caixa — compare
    sempre contra `f_unaccent_lower(btrim(closer))`. Espelha `eh_closer_aquisicao`.
    """
    return frozenset(_CLOSERS_NORM)


def eh_closer_aquisicao(nome: str | None, *, incluir_ex: bool = False) -> bool:
    """True se `nome` é closer válido pra Aquisição. Útil pra atribuição."""
    n = normalizar_nome(nome)
    if not n:
        return False
    if n in _CLOSERS_NORM:
        return True
    if incluir_ex and n in _EX_CLOSERS_NORM:
        return True
    return False


def eh_sdr(nome: str | None, *, incluir_ex: bool = False) -> bool:
    n = normalizar_nome(nome)
    if not n:
        return False
    if n in _SDRS_NORM:
        return True
    if incluir_ex and n in _EX_SDRS_NORM:
        return True
    return False


def eh_guardia(nome: str | None) -> bool:
    """True se `nome` é Guardia CS (vende Renovação/Ascensão)."""
    n = normalizar_nome(nome)
    if not n:
        return False
    return n in _GUARDIAS_NORM


def eh_institucional(nome: str | None) -> bool:
    """True se `nome` é conta institucional do Zoho (ex: 'Órbita Suporte').

    NÃO é closer humano — geralmente vendas de import / parcelas / ops sem
    atribuição registradas com user-bot do CRM.
    """
    n = normalizar_nome(nome)
    if not n:
        return False
    return n in _INSTITUCIONAL_NORM


def papel(nome: str | None) -> str | None:
    """Retorna 'closer' | 'sdr' | 'lideranca' | 'guardia' | 'ex' | 'institucional' | None."""
    n = normalizar_nome(nome)
    if not n:
        return None
    if n in _CLOSERS_NORM:
        return "closer"
    if n in _GUARDIAS_NORM:
        return "guardia"   # CS vem antes de SDR — Talita é guardia, não sdr
    if n in _SDRS_NORM:
        return "sdr"
    if n in _LIDERANCA_NORM:
        return "lideranca"
    if n in _EX_CLOSERS_NORM or n in _EX_SDRS_NORM:
        return "ex"
    if n in _INSTITUCIONAL_NORM:
        return "institucional"
    return None


def deve_atribuir(closer: str | None, sem_closer_flag: str | None) -> bool:
    """Regra do spec §4: vendas de Aquisição com `Sem_Closer='SIM'` ou closer
    fora da allowlist viram `nao_atribuida=True`."""
    if sem_closer_flag and str(sem_closer_flag).strip().upper() == "SIM":
        return False
    return eh_closer_aquisicao(closer)


# ---------------------------------------------------------------------------
# Smoke test (rodar com `python -m api._lib.roster`)
# ---------------------------------------------------------------------------

if __name__ == "__main__":  # pragma: no cover
    # Identidade dos 4 closers
    assert eh_closer_aquisicao("Helena Bracco")
    assert eh_closer_aquisicao("João Pedro Nunes")
    assert eh_closer_aquisicao("Marina Rocha")
    assert eh_closer_aquisicao("Júlia Rocha")
    # Acento e case-insensitive
    assert eh_closer_aquisicao("HELENA BRACCO")
    assert eh_closer_aquisicao("Julia Rocha")  # sem acento
    assert eh_closer_aquisicao("joao pedro nunes")  # sem acento + lower
    # Aliases / formas curtas (CRM Zoho usa nome curto em ~52% das vendas)
    assert eh_closer_aquisicao("Helena")
    assert eh_closer_aquisicao("Marina")
    assert eh_closer_aquisicao("Júlia")
    assert eh_closer_aquisicao("Julia")  # sem acento
    assert eh_closer_aquisicao("João Pedro")
    assert eh_closer_aquisicao("Joao Pedro")  # sem acento
    # Não-allowlist
    assert not eh_closer_aquisicao("Random Person")
    assert not eh_closer_aquisicao(None)
    assert not eh_closer_aquisicao("")
    # Ex-membros só com flag
    assert not eh_closer_aquisicao("Beatriz Kohl")
    assert eh_closer_aquisicao("Beatriz Kohl", incluir_ex=True)
    # Papel
    assert papel("Helena Bracco") == "closer"
    assert papel("Alice Moreno") == "sdr"
    # Dedup: "Ana Carolina" == Carol Prado (mesma SDR, UID U0A48163C97)
    assert eh_sdr("Carol Prado")
    assert eh_sdr("Ana Carolina")   # alias → Carol Prado
    assert eh_sdr("Carol")          # display name do Slack
    assert papel("Ana Carolina") == "sdr"
    assert papel("Rafael Duarte") == "lideranca"
    assert papel("Celina") == "guardia"
    assert papel("Talita Marques") == "guardia"
    assert papel("Águeda Dorneles") == "guardia"
    assert papel("Órbita Suporte") == "institucional"
    assert papel("Random") is None
    # Ex-closer (Letícia saiu)
    assert papel("Letícia Andrade") == "ex"
    assert eh_closer_aquisicao("Letícia Andrade") is False
    assert eh_closer_aquisicao("Letícia Andrade", incluir_ex=True) is True
    # Guardia + aliases
    assert eh_guardia("Talita Marques")
    assert eh_guardia("Talita")   # alias
    assert eh_guardia("águeda")    # alias normalizado
    # Institucional
    assert eh_institucional("Órbita Suporte")
    # Atribuição
    assert deve_atribuir("Helena Bracco", None) is True
    assert deve_atribuir("Helena Bracco", "SIM") is False     # Sem_Closer ganha
    assert deve_atribuir("Random", None) is False
    assert deve_atribuir(None, None) is False
    print("OK · api/_lib/roster.py self-check passou")
