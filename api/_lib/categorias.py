"""Roteamento canônico de categorias comerciais (espinha dorsal do pré-processamento).

Fonte da verdade: docs/levantamento_preprocessamento_areas.md (v7).

Esta camada existe pra eliminar string-match inline disperso pelos endpoints.
Toda lógica de categoria/natureza passa por aqui. Endpoints (aquisicao, receita,
marketing) chamam `roteia()`/`natureza_de()` em vez de inspecionar `tipo_venda`.

Mantenha sincronizado com `lib/types/categoria.ts`.

# Modelo

Escada de tiers: Starter < PRO < AUR
5 categorias fechadas de `tipo_venda` (matching por substring, case-insensitive).

# Árvore de decisão (§1.1 do doc)

    É primeira compra do cliente?
    ├── SIM → AQUISICAO  (Nova Venda PDA Starter/PRO)
    └── NÃO (cliente já existente) →
          Mentoria antiga migrando p/ PRO?
          ├── SIM →
          │     ├── ANUAL → PRO     = RENOVACAO  (mesmo nível)
          │     └── SEMESTRAL → PRO = ASCENSAO   (sobe de nível)
          └── NÃO →
                Sobe de tier?
                ├── SIM → ASCENSAO  (StarterPRO=PDA · PROATM=AUR)
                └── NÃO → RENOVACAO (Mentoria · AUR)

# Corte Novo × Recorrente

- NOVO       = AQUISICAO + ASCENSAO   (dinheiro novo: cliente novo ou upgrade)
- RECORRENTE = RENOVACAO              (manutenção da base no mesmo tier)

Marketing NÃO entra na soma — é etapa 0 (investimento → ROI).
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from enum import Enum
from typing import Optional


class Tier(str, Enum):
    """Escada de tiers do produto. Comparação ordinal via `_RANK`."""
    STARTER = "Starter"
    PRO = "PRO"
    AUR = "AUR"


# Ordem ordinal — usado por `subiu_tier()`.
_TIER_RANK: dict[Tier, int] = {Tier.STARTER: 0, Tier.PRO: 1, Tier.AUR: 2}


def subiu_tier(de: Tier, para: Tier) -> bool:
    """True se o movimento `de` → `para` sobe na escada (upgrade)."""
    return _TIER_RANK[para] > _TIER_RANK[de]


class Categoria(str, Enum):
    """3 categorias canônicas que somam ao faturamento do mês."""
    AQUISICAO = "Aquisicao"   # nova compra · cliente novo
    RENOVACAO = "Renovacao"   # recompra no mesmo tier
    ASCENSAO = "Ascensao"     # recompra subindo de tier


class Natureza(str, Enum):
    """Lente derivada — natureza econômica do faturamento."""
    NOVO = "Novo"             # AQUISICAO + ASCENSAO
    RECORRENTE = "Recorrente" # RENOVACAO


# ---------------------------------------------------------------------------
# 5 categorias fechadas de `tipo_venda` (regex word-boundary, case-insensitive).
# Ordem importa: o primeiro match vence. Padrões mais específicos vêm antes.
#
# Match usa `\b<padrao>\b` pra evitar false positives — ex: 'nova' não pode
# bater dentro de 'renovacao' (que contém 'nova' como substring literal).
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class TipoVendaSpec:
    """Mapeamento de uma string de `tipo_venda` para Categoria + tiers envolvidos."""
    label: str                      # nome canônico no glossário
    substrings: tuple[str, ...]     # padrões pra match (lowercase, word boundary)
    categoria: Categoria
    tier_origem: Optional[Tier]     # None pra aquisição (não tem origem)
    tier_destino: Tier


# Ordem CRÍTICA: padrões mais específicos primeiro. PDA antes de AUR
# pq Ascensao AUR tem 'ascensao' catch-all que casaria com 'ascensao pda'.
TIPOS_VENDA: tuple[TipoVendaSpec, ...] = (
    TipoVendaSpec(
        label="Nova Venda PDA Starter/PRO",
        # 'nova', 'nova venda' (curto, vindo direto do hub view), e formas
        # longas. 'nova' usa word-boundary então NÃO bate em 'renovacao'.
        substrings=(
            "nova venda pda", "nova venda starter", "nova venda pro",
            "nova venda", "nova",
        ),
        categoria=Categoria.AQUISICAO,
        tier_origem=None,
        tier_destino=Tier.PRO,
    ),
    TipoVendaSpec(
        label="Ascensao StarterPRO (Ascensao PDA)",
        # 'migração pda pro' / 'migracao pda' (alias legado no Zoho)
        substrings=(
            "ascensao pda", "ascensão pda",
            "starter pro", "starter→pro", "starter->pro",
            "migração pda", "migracao pda",
        ),
        categoria=Categoria.ASCENSAO,
        tier_origem=Tier.STARTER,
        tier_destino=Tier.PRO,
    ),
    TipoVendaSpec(
        label="Ascensao PROATM (Ascensao AUR)",
        # 'ascensao' / 'ascensão' sozinho = catch-all genérico (default AUR
        # — não há info de tier no label curto do hub).
        substrings=(
            "ascensao atm", "ascensão atm",
            "pro atm", "pro→atm", "pro->atm",
            "ascensao", "ascensão",
        ),
        categoria=Categoria.ASCENSAO,
        tier_origem=Tier.PRO,
        tier_destino=Tier.AUR,
    ),
    TipoVendaSpec(
        label="Renovacao AUR",
        substrings=("renovacao atm", "renovação atm"),
        categoria=Categoria.RENOVACAO,
        tier_origem=Tier.AUR,
        tier_destino=Tier.AUR,
    ),
    TipoVendaSpec(
        label="Renovacao Mentoria",
        # 'renovacao'/'renovação' sozinho = catch-all (default Mentoria/PRO)
        substrings=(
            "renovacao mentoria", "renovação mentoria",
            "renovacao pro", "renovação pro",
            "renovacao", "renovação",
        ),
        categoria=Categoria.RENOVACAO,
        tier_origem=Tier.PRO,
        tier_destino=Tier.PRO,
    ),
)


# ---------------------------------------------------------------------------
# API pública
# ---------------------------------------------------------------------------

def _normalize(s: Optional[str]) -> str:
    return (s or "").strip().lower()


def _compile_pattern(sub: str) -> "re.Pattern[str]":
    """Compila padrão com word-boundary. Cache LRU-like via global dict."""
    return re.compile(rf"(?<![A-Za-zÀ-ÿ0-9_]){re.escape(sub)}(?![A-Za-zÀ-ÿ0-9_])", re.IGNORECASE)


# Cache de patterns compilados — `roteia()` é chamado milhares de vezes em loops.
_PATTERN_CACHE: dict[str, "re.Pattern[str]"] = {}


def _matches(sub: str, normalized: str) -> bool:
    pat = _PATTERN_CACHE.get(sub)
    if pat is None:
        pat = _compile_pattern(sub)
        _PATTERN_CACHE[sub] = pat
    return bool(pat.search(normalized))


def roteia(tipo_venda: str) -> Optional[Categoria]:
    """Roteia uma string raw de `tipo_venda` para a categoria canônica.

    Implementa §1.1 do doc (árvore de decisão). Retorna `None` se não casar
    com nenhuma das 5 categorias fechadas — caller decide o que fazer
    (logar, contar como "desconhecida", etc.).

    Usa **word-boundary** pra evitar false positives — ex: 'nova' NÃO bate
    em 'renovacao' (que contém n-o-v-a como substring literal).

    Casos especiais cobertos pelos substrings:
      - Mentoria Anual → PRO  → 'renovacao mentoria' → RENOVACAO  ✓
      - Mentoria Semestral → PRO → caller passa 'ascensao pda' se souber
        identificar pelo prazo. Se vier 'renovacao mentoria', cai em
        RENOVACAO (default seguro).
      - 'Nova' (label curto do hub view) → AQUISICAO via word-boundary
      - 'Migração PDA Pro' (alias legado Zoho) → ASCENSAO StarterPRO

    Casos inexistentes no modelo (sempre None):
      - Starter→AUR direto
      - Qualquer downgrade
    """
    n = _normalize(tipo_venda)
    if not n:
        return None
    for spec in TIPOS_VENDA:
        for sub in spec.substrings:
            if _matches(sub, n):
                return spec.categoria
    return None


def spec_de(tipo_venda: str) -> Optional[TipoVendaSpec]:
    """Mesmo que `roteia()`, mas retorna a spec inteira (com tier origem/destino)."""
    n = _normalize(tipo_venda)
    if not n:
        return None
    for spec in TIPOS_VENDA:
        for sub in spec.substrings:
            if _matches(sub, n):
                return spec
    return None


def natureza_de(cat: Categoria) -> Natureza:
    """Lente derivada: AQUISICAO+ASCENSAO = Novo · RENOVACAO = Recorrente."""
    if cat in (Categoria.AQUISICAO, Categoria.ASCENSAO):
        return Natureza.NOVO
    return Natureza.RECORRENTE


# ---------------------------------------------------------------------------
# Filtros SQL canônicos por categoria
# ---------------------------------------------------------------------------

# Filtro estrito (decisão #5 do doc): só vendas formalmente assinadas.
WHERE_VENDA_VALIDA_STRICT = "assinatura = 'Assinado' AND ano != 1899"

# Filtro relaxado pra CS (decisão #7): inclui contratos em rota de assinatura.
# Usado nos endpoints de Renovacao/Ascensao (CS) enquanto refresh Jan–Abr não sobe.
WHERE_VENDA_VALIDA_INCLUDING_PENDENTE = (
    "assinatura IN ('Assinado', 'Pendente') AND ano != 1899"
)


def where_filter(categoria: Optional[Categoria] = None, *, include_pendente: bool = False) -> str:
    """Retorna o filtro SQL canônico apropriado.

    Defaults:
      - categoria=None ou AQUISICAO → strict (só 'Assinado')
      - categoria in (RENOVACAO, ASCENSAO) + include_pendente=True → relaxado

    Caller pode forçar `include_pendente=True` em qualquer categoria se quiser.
    """
    if include_pendente:
        return WHERE_VENDA_VALIDA_INCLUDING_PENDENTE
    if categoria in (Categoria.RENOVACAO, Categoria.ASCENSAO):
        # Por padrão, CS pode incluir Pendente — controlado pelo caller via flag.
        return WHERE_VENDA_VALIDA_STRICT
    return WHERE_VENDA_VALIDA_STRICT


# ---------------------------------------------------------------------------
# Helpers de agregação (usados pelos endpoints depois)
# ---------------------------------------------------------------------------

def split_por_natureza(linhas_por_categoria: dict[Categoria, float]) -> dict[Natureza, float]:
    """Recebe {Categoria: valor} e devolve {Natureza: valor} agregando lente Novo×Recorrente."""
    out: dict[Natureza, float] = {Natureza.NOVO: 0.0, Natureza.RECORRENTE: 0.0}
    for cat, valor in linhas_por_categoria.items():
        out[natureza_de(cat)] += float(valor or 0)
    return out


# ---------------------------------------------------------------------------
# Helpers SQL — geram CASE WHEN canônico pra Postgres
# ---------------------------------------------------------------------------

def _escape_sql_literal(s: str) -> str:
    """Escapa aspas simples pra literal SQL. Não use isso pra input do usuário —
    aqui as substrings vêm de constantes do módulo, sem dados externos."""
    return s.replace("'", "''")


def categoria_sql_case(column: str = "tipo_venda") -> str:
    """Gera expressão SQL `CASE WHEN <coluna> ~* '\\m<padrao>\\M' THEN ... END`
    derivada do spec de TIPOS_VENDA. Use em queries pra agregar por categoria
    canônica direto no Postgres (mais rápido que normalizar em Python).

    Usa **regex word-boundary** (`\\m...\\M` no Postgres ERE) — case-insensitive
    via `~*`. Mantém paridade com `roteia()` em Python.

    Ordem das cláusulas espelha TIPOS_VENDA (mais específico primeiro:
    Ascensão PDA antes de AUR, etc.).
    """
    clauses: list[str] = []
    for spec in TIPOS_VENDA:
        # Une os patterns dessa spec em uma alternation: \m(p1|p2|...)\M
        # — escapa cada sub e junta com |, pra um único regex check por spec.
        alts = "|".join(_escape_sql_literal(s).replace("|", r"\|") for s in spec.substrings)
        clauses.append(
            f"WHEN {column} ~* '\\m({alts})\\M' THEN '{spec.categoria.value}'"
        )
    return "CASE\n  " + "\n  ".join(clauses) + "\n  ELSE 'Outros'\nEND"


def natureza_sql_case(column: str = "tipo_venda") -> str:
    """Gera SQL `CASE WHEN <categoria_case> IN ('Aquisicao','Ascensao') THEN 'Novo' ...`.
    Útil pra agregar por natureza (lente Novo×Recorrente) direto na query.
    """
    cat = categoria_sql_case(column)
    return (
        f"CASE ({cat})\n"
        f"  WHEN '{Categoria.AQUISICAO.value}' THEN '{Natureza.NOVO.value}'\n"
        f"  WHEN '{Categoria.ASCENSAO.value}' THEN '{Natureza.NOVO.value}'\n"
        f"  WHEN '{Categoria.RENOVACAO.value}' THEN '{Natureza.RECORRENTE.value}'\n"
        f"  ELSE 'Outros'\n"
        f"END"
    )


def closers_aquisicao_sql_list() -> str:
    """Retorna a allowlist do roster NORMALIZADA (lower+sem acento) como literal
    SQL `('helena bracco','helena',...)` — nomes canônicos + formas curtas do CRM.

    IMPORTANTE: compare SEMPRE contra `f_unaccent_lower(btrim(closer))`. Match
    exato com acento quebrava após a hub canônica (usuarios.nome='Julia Rocha'
    sem acento ≠ roster 'Júlia Rocha') → 105 vendas da Júlia caíam como
    não-atribuídas. Fonte única: `api._lib.roster`.
    """
    # Import lazy pra evitar circular import
    from . import roster
    quoted = ",".join(
        f"'{n.replace(chr(39), chr(39)+chr(39))}'"
        for n in sorted(roster.closers_aquisicao_norm())
    )
    return f"({quoted})"


def atribuicao_sql_case(
    closer_col: str = "closer",
    sem_closer_col: str | None = None,
    categoria_col_expr: str | None = None,
) -> str:
    """Gera SQL `CASE WHEN ... THEN 'atribuida' ELSE 'nao_atribuida' END`.

    Regra (spec §4): vendas de **Aquisição** com `Sem_Closer='SIM'` OU closer
    fora do roster (CLOSERS_AQUISICAO) viram `nao_atribuida`. Outras categorias
    (Renovação/Ascensão) são sempre 'atribuida' (atribuição via Guardiã —
    TODO Anexo A pendente).

    `categoria_col_expr` deve ser uma expressão que avalia pra string
    'Aquisicao'/'Renovacao'/'Ascensao' (use `categoria_sql_case()`).

    `sem_closer_col` é opcional: se a view `hub` não expõe essa coluna,
    passe `None` e o CASE só checa closer IN allowlist.
    """
    cat = categoria_col_expr or categoria_sql_case()
    closers_list = closers_aquisicao_sql_list()
    sem_closer_branch = (
        f"  WHEN {sem_closer_col} = 'SIM' THEN 'nao_atribuida'\n"
        if sem_closer_col else ""
    )
    return (
        f"CASE\n"
        f"  WHEN ({cat}) <> '{Categoria.AQUISICAO.value}' THEN 'atribuida'\n"
        f"{sem_closer_branch}"
        f"  WHEN {closer_col} IS NULL OR btrim({closer_col}) = '' THEN 'nao_atribuida'\n"
        f"  WHEN f_unaccent_lower(btrim({closer_col})) IN {closers_list} THEN 'atribuida'\n"
        f"  ELSE 'nao_atribuida'\n"
        f"END"
    )


# ---------------------------------------------------------------------------
# Smoke test self-contained (rodar com `python -m api._lib.categorias`)
# ---------------------------------------------------------------------------

if __name__ == "__main__":  # pragma: no cover
    # Sanity check sem dep externa — equivalente Python dos testes Vitest.
    # Labels longas (do glossário)
    assert roteia("Nova Venda PDA Starter") == Categoria.AQUISICAO
    assert roteia("Renovação Mentoria") == Categoria.RENOVACAO
    assert roteia("Ascensão AUR") == Categoria.ASCENSAO
    assert roteia("Ascensao PDA") == Categoria.ASCENSAO
    assert roteia("Renovacao AUR") == Categoria.RENOVACAO
    # Labels curtas (vindo direto do hub view)
    assert roteia("Nova") == Categoria.AQUISICAO, "label curto 'Nova' deve bater"
    assert roteia("Nova venda") == Categoria.AQUISICAO
    assert roteia("Renovacao") == Categoria.RENOVACAO, "label curto 'Renovacao' deve bater"
    assert roteia("Ascensao") == Categoria.ASCENSAO, "label curto 'Ascensao' deve bater"
    # Alias legado Zoho
    assert roteia("Migração PDA Pro") == Categoria.ASCENSAO, "Migração PDA Pro → Ascensao PDA"
    # Word boundary: 'nova' não pode bater em 'renovacao' (que contém 'nova')
    assert roteia("Renovacao") == Categoria.RENOVACAO, "renovacao NÃO pode virar aquisicao"
    # Empty / inválidos
    assert roteia("") is None
    assert roteia(None) is None  # type: ignore[arg-type]
    assert roteia("Starter AUR") is None  # inexistente
    # Natureza
    assert natureza_de(Categoria.AQUISICAO) == Natureza.NOVO
    assert natureza_de(Categoria.ASCENSAO) == Natureza.NOVO
    assert natureza_de(Categoria.RENOVACAO) == Natureza.RECORRENTE
    # Tier
    assert subiu_tier(Tier.STARTER, Tier.PRO) is True
    assert subiu_tier(Tier.PRO, Tier.PRO) is False
    # SQL CASE gera regex
    assert "Aquisicao" in categoria_sql_case()
    assert "Recorrente" in natureza_sql_case()
    assert "~*" in categoria_sql_case()
    print("OK · api/_lib/categorias.py self-check passou (incl. labels curtas + word-boundary)")
