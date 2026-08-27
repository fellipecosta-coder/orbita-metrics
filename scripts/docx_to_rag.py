"""
docx_to_rag.py — Converte reuniões .docx em arquivos .md RAG ricos para Órbita Metrics v3.

Pipeline:
  1. Parse estrutural do .docx (python-docx) preservando headings/listas/tabelas
  2. Enriquecimento via Claude (system prompt cacheado) que devolve JSON com
     chunks anotados, anchor questions, entidades e profundidades
  3. Render Markdown com frontmatter compatível com contexto/business/

Uso:
  python scripts/docx_to_rag.py                     # processa toda a pasta padrão
  python scripts/docx_to_rag.py --limit 1           # só 1 arquivo (smoke test)
  python scripts/docx_to_rag.py --dry-run           # parse + render sem chamar API
  python scripts/docx_to_rag.py --model sonnet      # usa Sonnet 4.6 ao invés de Opus 4.7
  python scripts/docx_to_rag.py --file caminho.docx # arquivo único
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

import anthropic
import docx as python_docx
from docx.document import Document as DocxDocument
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = Path("/Users/usuarioaja0032/Documents/CONTEXTO REUNIOES")
DEFAULT_OUT_REUNIOES = ROOT / "contexto" / "business" / "reunioes"
DEFAULT_OUT_ONBOARDING = ROOT / "contexto" / "business" / "onboarding"
METRICAS_DIR = ROOT / "contexto" / "metricas"
PESSOAS_DIR = ROOT / "contexto" / "business" / "pessoas"

MODEL_IDS = {
    "opus": "claude-opus-4-7",
    "sonnet": "claude-sonnet-4-6",
    "haiku": "claude-haiku-4-5-20251001",
}

# ---------------------------------------------------------------------------
# 1. Parse do nome do arquivo (tipo + data + formato)
# ---------------------------------------------------------------------------

FILENAME_PATTERNS = [
    (re.compile(r"\[Closers\]\s*Daily\s*Fores?cast", re.I), "daily_forecast_closers"),
    (re.compile(r"\[Pré-Vendas\]\s*Daily\s*Blitz", re.I), "daily_blitz_sdrs"),
    (re.compile(r"\[Pré-Vendas\].*Alinhamento", re.I), "alinhamento_pre_vendas"),
    (re.compile(r"Abertura\s+de\s+Sprint", re.I), "abertura_sprint"),
    (re.compile(r"Fechamento\s+de\s+Sprint", re.I), "fechamento_sprint"),
    (re.compile(r"Fechamento\s*-\s*\[Time", re.I), "fechamento_time"),
    (re.compile(r"Ata\s*-\s*Abertura\s+de\s+Sprint", re.I), "ata_abertura_sprint"),
    (re.compile(r"Comit[eê]\s+[Cc]omercial", re.I), "comite_comercial"),
    (re.compile(r"Daily\s+Comercial.*Segunda", re.I), "daily_comercial_segunda"),
    (re.compile(r"Daily\s+Comercial", re.I), "daily_comercial"),
    (re.compile(r"Alinhamento\s*-\s*Lideran[cç]a", re.I), "alinhamento_lideranca"),
    (re.compile(r"Alinhamento\s+do\s+Fluxo\s+de\s+Renova[cç][aã]o", re.I), "alinhamento_renovacao"),
    (re.compile(r"\[Performance\s*&\s*Infra\]\s*Daily\s*Ops", re.I), "daily_ops"),
    (re.compile(r"SALA\s+DE\s+GUERRA", re.I), "sala_de_guerra"),
    (re.compile(r"Treinamento\s+Pr[eé]\s*vendas", re.I), "treinamento_pre_vendas"),
    (re.compile(r"Apresenta[cç][aã]o\s+de\s+Rotina", re.I), "apresentacao_rotina"),
    (re.compile(r"Gest[aã]o\s+de\s+Projetos", re.I), "gestao_projetos"),
    (re.compile(r"Feedback\s+CRM", re.I), "feedback_crm"),
    (re.compile(r"Órbita\s+DADOS\s*&\s*COM", re.I), "aja_dados_com"),
    (re.compile(r"Reuni[aã]o\s+iniciada\s+[aà]s", re.I), "reuniao_ad_hoc"),
    (re.compile(r"FORMUL[AÁ]RIO.*ONBOARDING\s+SDR|Onboarding\s*-\s*SDR", re.I), "onboarding_sdr"),
    (re.compile(r"FORMUL[AÁ]RIO.*ONBOARDING\s+CLOSER|Onboarding\s*-\s*Closer", re.I), "onboarding_closer"),
]

ONBOARDING_TYPES = {"onboarding_sdr", "onboarding_closer"}

# Padrões pra pular arquivos lixo / duplicados
SKIP_PATTERNS = [
    re.compile(r"\(Ingl[eê]s\)", re.I),         # versão em inglês — pega só PT
    re.compile(r"^Documento\s+sem\s+t[ií]tulo", re.I),  # provavelmente vazio
]

DATE_RE = re.compile(r"(\d{4})_(\d{2})_(\d{2})")
FORMAT_RE = re.compile(r"(Transcript|Anota[cç][õo]es do Gemini)", re.I)


def infer_metadata(filename: str) -> dict[str, str]:
    # macOS guarda nomes em NFD; normalizar pra NFC pra regex casarem
    filename = unicodedata.normalize("NFC", filename)
    stem = Path(filename).stem
    tipo = "outro"
    for pat, name in FILENAME_PATTERNS:
        if pat.search(stem):
            tipo = name
            break
    date_match = DATE_RE.search(stem)
    if date_match:
        y, m, d = date_match.groups()
        data_iso = f"{y}-{m}-{d}"
    else:
        data_iso = ""
    fmt_match = FORMAT_RE.search(stem)
    if fmt_match:
        raw = fmt_match.group(1).lower()
        formato = "transcript" if "transcript" in raw else "gemini_notes"
    elif "FORMUL" in stem.upper() or "Onboarding" in stem:
        formato = "formulario"
    else:
        formato = "outro"
    is_onboarding = tipo in ONBOARDING_TYPES
    return {
        "tipo": tipo,
        "data": data_iso,
        "formato": formato,
        "stem": stem,
        "categoria": "onboarding" if is_onboarding else "reuniao",
    }


def should_skip(filename: str) -> str | None:
    """Retorna motivo se deve pular, None caso contrário."""
    filename = unicodedata.normalize("NFC", filename)
    for pat in SKIP_PATTERNS:
        if pat.search(filename):
            return pat.pattern
    return None


def collect_docx(source: Path, recursive: bool) -> list[Path]:
    """Coleta .docx (recursivo se pedido) e dedup por basename — primeira ocorrência ganha."""
    if recursive:
        all_files = sorted(source.rglob("*.docx"))
    else:
        all_files = sorted(source.glob("*.docx"))
    seen: dict[str, Path] = {}
    skipped_dup = 0
    skipped_filter = 0
    for p in all_files:
        if p.name.startswith("~$"):  # lock do Word
            continue
        if should_skip(p.name):
            skipped_filter += 1
            continue
        if p.name not in seen:
            seen[p.name] = p
        else:
            skipped_dup += 1
    print(f"  Total varrido: {len(all_files)} · únicos: {len(seen)} · dups: {skipped_dup} · filtrados: {skipped_filter}")
    return list(seen.values())


# ---------------------------------------------------------------------------
# 2. Extração estrutural do .docx
# ---------------------------------------------------------------------------


@dataclass
class DocxBlock:
    kind: str  # heading | paragraph | list_item | table
    level: int
    text: str


def extract_blocks(path: Path) -> list[DocxBlock]:
    doc: DocxDocument = python_docx.Document(str(path))
    blocks: list[DocxBlock] = []
    for para in doc.paragraphs:
        text = para.text.strip()
        if not text:
            continue
        style = (para.style.name or "").lower()
        if style.startswith("heading"):
            level = 1
            m = re.search(r"\d+", style)
            if m:
                level = int(m.group(0))
            blocks.append(DocxBlock("heading", level, text))
        elif style.startswith("list") or para.text.startswith(("•", "-", "*", "·")):
            blocks.append(DocxBlock("list_item", 0, text))
        else:
            blocks.append(DocxBlock("paragraph", 0, text))
    for table in doc.tables:
        rows: list[str] = []
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            rows.append(" | ".join(cells))
        if rows:
            blocks.append(DocxBlock("table", 0, "\n".join(rows)))
    return blocks


def blocks_to_text(blocks: list[DocxBlock]) -> str:
    out: list[str] = []
    for b in blocks:
        if b.kind == "heading":
            out.append(f"\n{'#' * min(b.level, 6)} {b.text}\n")
        elif b.kind == "list_item":
            out.append(f"- {b.text}")
        elif b.kind == "table":
            out.append("\n[TABELA]\n" + b.text + "\n")
        else:
            out.append(b.text)
    return "\n".join(out).strip()


# ---------------------------------------------------------------------------
# 3. Entidades conhecidas (ancora prompt no vocabulário real do projeto)
# ---------------------------------------------------------------------------


def list_known_metrics() -> list[str]:
    if not METRICAS_DIR.exists():
        return []
    return sorted(p.stem for p in METRICAS_DIR.glob("*.yaml") if not p.stem.startswith("_"))


def list_known_people_files() -> list[str]:
    if not PESSOAS_DIR.exists():
        return []
    return sorted(p.stem for p in PESSOAS_DIR.glob("*.md"))


# ---------------------------------------------------------------------------
# 4. Claude API — anotador
# ---------------------------------------------------------------------------

SYSTEM_PROMPT_TEMPLATE = """Você é um anotador RAG para o sistema conversacional Órbita Metrics — \
aplicativo que ajuda diretores comerciais da Órbita Educação a entender o time de vendas.

Seu trabalho: ler reuniões internas (transcrições brutas ou anotações Gemini) \
e devolver JSON estruturado pronto pra alimentar busca por contexto.

# Glossário (vocabulário fixo da Órbita)
- SDR (pré-venda): faz primeira abordagem, qualifica e agenda reunião
- Closer: vendedor sênior que conduz a Sessão Signature e fecha
- Agendamento: reunião marcada (com horário e closer atribuído)
- No-show: lead que não comparece à reunião agendada
- Abordagem: primeira mensagem do SDR com o script "equipe da Renata Villas"
- Daily Forecast (Closers): reunião diária 08:30 dos closers pra revisar pipeline
- Daily Blitz (Pré-Vendas): reunião diária 09:00 dos SDRs pra revisar abordagens/agendamentos
- Comitê comercial: reunião semanal de liderança
- Abertura de Sprint / Sprint: ciclo quinzenal de metas
- Mentoria Signature: produto principal da Órbita (Renata Villas fundadora)
- Cash Collected: receita efetivamente recebida; Faturamento/Montante: receita contratada

# Métricas canônicas (slugs YAML conhecidos pelo sistema)
{metrics_list}

# Pessoas/categorias mapeadas
{people_list}

# Schema de saída — VOCÊ DEVE responder com JSON puro, sem markdown fences, exatamente neste formato:

{{
  "meeting": {{
    "title": "string curto descritivo, 5-10 palavras",
    "type": "daily_forecast_closers | daily_blitz_sdrs | comite_comercial | abertura_sprint | aja_dados_com | outro",
    "date": "YYYY-MM-DD",
    "participants": ["nomes próprios identificados no texto"],
    "tags": ["3-7 tags semânticas em snake_case"]
  }},
  "executive_summary": "2-3 frases. O QUE foi discutido + o resultado/decisão central. Linguagem direta pra diretor.",
  "decisions": [
    {{"text": "decisão tomada", "owner": "responsável ou null", "context": "por que foi tomada"}}
  ],
  "actions": [
    {{"text": "ação acordada", "owner": "responsável ou null", "due": "data ou null"}}
  ],
  "metrics_mentioned": [
    {{"slug": "casa com lista canônica acima quando possível", "raw_name": "como foi citado", "value": "número/percentual citado", "context": "frase curta"}}
  ],
  "chunks": [
    {{
      "heading": "título da seção (criado por você se não houver natural)",
      "depth": "overview | discussion | decision | metric_specific | action_item | individual_performance",
      "summary": "1 frase do conteúdo do chunk",
      "content": "parágrafos em prosa preservando números, percentuais, nomes e datas EXATOS. 150-500 palavras.",
      "anchor_questions": [
        "Pergunta que um diretor faria e este chunk responderia. 3-6 perguntas."
      ],
      "entities": {{
        "people": ["nomes próprios"],
        "metrics": ["slugs da lista canônica quando aplicável"],
        "deals_or_leads": ["nomes de leads/deals específicos citados"]
      }},
      "tags": ["2-5 tags em snake_case"]
    }}
  ]
}}

# Regras
1. Preserve EXATAMENTE: números, percentuais, datas, nomes próprios, valores monetários
2. NUNCA invente fato não presente no texto. Se algo é vago, registre como vago
3. Em transcrições brutas, identifique speakers quando puder ("Rafael Tomé disse: ...")
4. Anchor questions devem ser específicas e variadas: factuais, comparativas, de tendência
5. Chunks devem ter granularidade útil pra retrieval — uma ideia/tópico por chunk
6. Quando uma métrica não bater com slug canônico, ainda assim registre em raw_name
7. JSON puro, sem ```json fences, sem comentários, sem texto antes ou depois"""


def build_system_prompt() -> str:
    metrics = list_known_metrics()
    people = list_known_people_files()
    return SYSTEM_PROMPT_TEMPLATE.format(
        metrics_list="\n".join(f"- {m}" for m in metrics) or "(nenhuma cadastrada)",
        people_list="\n".join(f"- {p}" for p in people) or "(nenhuma cadastrada)",
    )


def annotate_with_claude(
    client: anthropic.Anthropic,
    model: str,
    meta: dict[str, str],
    text: str,
) -> dict[str, Any]:
    system_prompt = build_system_prompt()
    user_message = (
        f"Arquivo original: {meta['stem']}\n"
        f"Tipo inferido pelo nome: {meta['tipo']}\n"
        f"Data inferida: {meta['data']}\n"
        f"Formato: {meta['formato']}\n\n"
        f"IMPORTANTE: use o tipo inferido ({meta['tipo']}) no campo meeting.type, "
        f"a menos que o conteúdo do documento contradiga claramente esse tipo. "
        f"Não classifique como 'outro' se houver um tipo válido inferido.\n\n"
        f"--- TEXTO ---\n{text}\n--- FIM ---"
    )
    response = client.messages.create(
        model=model,
        max_tokens=16000,
        system=[
            {
                "type": "text",
                "text": system_prompt,
                "cache_control": {"type": "ephemeral"},
            }
        ],
        messages=[{"role": "user", "content": user_message}],
    )
    raw = "".join(block.text for block in response.content if block.type == "text").strip()
    if raw.startswith("```"):
        raw = re.sub(r"^```[a-zA-Z]*\n?", "", raw)
        raw = re.sub(r"\n?```$", "", raw)
    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        snippet = raw[:400].replace("\n", " ")
        raise RuntimeError(f"Claude não devolveu JSON válido: {e}. Início: {snippet!r}") from e


# ---------------------------------------------------------------------------
# 5. Render Markdown
# ---------------------------------------------------------------------------


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    text = text.lower()
    text = re.sub(r"[^a-z0-9]+", "_", text)
    return text.strip("_")[:60]


def yaml_inline_list(values: list[Any]) -> str:
    if not values:
        return "[]"
    safe = []
    for v in values:
        s = str(v).replace('"', "'")
        if any(c in s for c in [":", "#", ",", "[", "]", "{", "}", "&", "*"]) or " " in s:
            safe.append(f'"{s}"')
        else:
            safe.append(s)
    return "[" + ", ".join(safe) + "]"


def render_markdown(annotated: dict[str, Any], meta: dict[str, str]) -> str:
    meeting = annotated.get("meeting", {})
    title = meeting.get("title", meta["stem"])
    date = meeting.get("date") or meta["data"] or "0000-00-00"
    tipo = meeting.get("type") or meta["tipo"]
    participants = meeting.get("participants", []) or []
    tags = meeting.get("tags", []) or []

    metrics_mentioned = annotated.get("metrics_mentioned", []) or []
    related_metrics = sorted({m.get("slug") for m in metrics_mentioned if m.get("slug")})

    related_people: set[str] = set()
    for chunk in annotated.get("chunks", []) or []:
        for p in (chunk.get("entities", {}) or {}).get("people", []) or []:
            related_people.add(p)
    related_people.update(participants)

    categoria = meta.get("categoria", "reuniao")
    fm_lines = [
        "---",
        f"title: {json.dumps(title, ensure_ascii=False)}",
        f"type: {categoria}",
        f"meeting_type: {tipo}",
        f"date: {date}",
        f"participants: {yaml_inline_list(participants)}",
        f"related_metrics: {yaml_inline_list(related_metrics)}",
        f"related_people: {yaml_inline_list(sorted(related_people))}",
        f"tags: {yaml_inline_list(tags)}",
        f"fonte: docx:{meta['stem']}",
        f"formato_original: {meta['formato']}",
        f"gerado_em: {datetime.now().strftime('%Y-%m-%d')}",
        "---",
        "",
    ]

    body: list[str] = [f"# {title}", ""]

    summary = annotated.get("executive_summary", "").strip()
    if summary:
        body += ["## Sumário executivo", "", summary, ""]

    decisions = annotated.get("decisions", []) or []
    if decisions:
        body += ["## Decisões", ""]
        for d in decisions:
            owner = d.get("owner") or "—"
            ctx = d.get("context", "")
            body.append(f"- **{d.get('text', '')}** (owner: {owner})")
            if ctx:
                body.append(f"  - _Por quê:_ {ctx}")
        body.append("")

    actions = annotated.get("actions", []) or []
    if actions:
        body += ["## Ações acordadas", ""]
        for a in actions:
            owner = a.get("owner") or "—"
            due = a.get("due") or "—"
            body.append(f"- [ ] {a.get('text', '')} (owner: {owner}, prazo: {due})")
        body.append("")

    if metrics_mentioned:
        body += ["## Métricas citadas", ""]
        for m in metrics_mentioned:
            slug = m.get("slug") or "—"
            raw = m.get("raw_name", "")
            val = m.get("value", "")
            ctx = m.get("context", "")
            body.append(f"- `{slug}` — {raw}: **{val}** ({ctx})")
        body.append("")

    chunks = annotated.get("chunks", []) or []
    if chunks:
        body += ["## Chunks (RAG)", ""]
        for i, c in enumerate(chunks, 1):
            heading = c.get("heading", f"Chunk {i}")
            depth = c.get("depth", "discussion")
            chunk_summary = c.get("summary", "")
            content = c.get("content", "")
            anchors = c.get("anchor_questions", []) or []
            ents = c.get("entities", {}) or {}
            chunk_tags = c.get("tags", []) or []

            body += [
                f"### {i}. {heading}",
                "",
                f"> **depth:** `{depth}` &nbsp;·&nbsp; **tags:** {', '.join(chunk_tags) or '—'}",
                "",
            ]
            if chunk_summary:
                body += [f"_Resumo:_ {chunk_summary}", ""]
            if content:
                body += [content, ""]
            if anchors:
                body += ["**Perguntas-âncora:**"]
                body += [f"- {q}" for q in anchors]
                body.append("")
            ent_lines = []
            if ents.get("people"):
                ent_lines.append("pessoas: " + ", ".join(ents["people"]))
            if ents.get("metrics"):
                ent_lines.append("métricas: " + ", ".join(ents["metrics"]))
            if ents.get("deals_or_leads"):
                ent_lines.append("leads/deals: " + ", ".join(ents["deals_or_leads"]))
            if ent_lines:
                body.append("_Entidades:_ " + " · ".join(ent_lines))
                body.append("")

    return "\n".join(fm_lines) + "\n".join(body).rstrip() + "\n"


def output_filename(annotated: dict[str, Any], meta: dict[str, str]) -> str:
    meeting = annotated.get("meeting", {}) if annotated else {}
    date = meeting.get("date") or meta["data"] or ""
    tipo = meeting.get("type") or meta["tipo"]
    title = meeting.get("title", meta["stem"])
    slug = slugify(f"{tipo}_{title}")
    if date:
        return f"{date}_{slug}.md"
    return f"{slug}.md"


def output_dir_for(meta: dict[str, str], out_reunioes: Path, out_onboarding: Path) -> Path:
    return out_onboarding if meta.get("categoria") == "onboarding" else out_reunioes


# ---------------------------------------------------------------------------
# 6. Dry-run renderer (sem LLM) — pra inspecionar parse
# ---------------------------------------------------------------------------


def dry_run_annotated(meta: dict[str, str], raw_text: str) -> dict[str, Any]:
    return {
        "meeting": {
            "title": f"[DRY-RUN] {meta['stem']}",
            "type": meta["tipo"],
            "date": meta["data"],
            "participants": [],
            "tags": ["dry_run"],
        },
        "executive_summary": "(dry-run — sem chamada à API; mostra apenas o texto extraído do .docx)",
        "decisions": [],
        "actions": [],
        "metrics_mentioned": [],
        "chunks": [
            {
                "heading": "Texto bruto extraído",
                "depth": "overview",
                "summary": f"{len(raw_text)} caracteres extraídos do .docx",
                "content": raw_text[:2000] + ("\n\n...[truncado]" if len(raw_text) > 2000 else ""),
                "anchor_questions": [],
                "entities": {"people": [], "metrics": [], "deals_or_leads": []},
                "tags": ["dry_run"],
            }
        ],
    }


# ---------------------------------------------------------------------------
# 7. Orquestração
# ---------------------------------------------------------------------------


def process_file(
    path: Path,
    out_reunioes: Path,
    out_onboarding: Path,
    client: anthropic.Anthropic | None,
    model: str,
    dry_run: bool,
    overwrite: bool,
) -> Path | None:
    meta = infer_metadata(path.name)
    blocks = extract_blocks(path)
    text = blocks_to_text(blocks)
    if not text.strip():
        print(f"  ! vazio, pulando: {path.name}", file=sys.stderr)
        return None

    if dry_run:
        annotated = dry_run_annotated(meta, text)
    else:
        assert client is not None
        annotated = annotate_with_claude(client, model, meta, text)

    md = render_markdown(annotated, meta)
    fname = output_filename(annotated, meta)
    out_dir = output_dir_for(meta, out_reunioes, out_onboarding)
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / fname
    if target.exists() and not overwrite:
        print(f"  ↷ já existe, pulando ({fname}). Use --overwrite pra refazer.")
        return target
    target.write_text(md, encoding="utf-8")
    return target


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--out-reunioes", type=Path, default=DEFAULT_OUT_REUNIOES)
    parser.add_argument("--out-onboarding", type=Path, default=DEFAULT_OUT_ONBOARDING)
    parser.add_argument("--file", type=Path, default=None, help="processa só este .docx")
    parser.add_argument("--model", choices=list(MODEL_IDS), default="opus")
    parser.add_argument("--limit", type=int, default=0, help="0 = sem limite")
    parser.add_argument("--recursive", action="store_true", help="varre subpastas (ex: drive-download-*)")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--list-only", action="store_true", help="só lista arquivos que processaria, não roda")
    args = parser.parse_args()

    load_dotenv(ROOT / ".env.local")
    load_dotenv(ROOT / ".env")

    if args.file:
        files = [args.file]
    else:
        if not args.source.exists():
            print(f"Pasta não existe: {args.source}", file=sys.stderr)
            return 1
        print(f"Coletando .docx de {args.source} (recursive={args.recursive})...")
        files = collect_docx(args.source, args.recursive)
    if args.limit:
        files = files[: args.limit]
    if not files:
        print("Nenhum .docx encontrado.", file=sys.stderr)
        return 1

    if args.list_only:
        print("\n=== Arquivos que seriam processados ===")
        by_type: dict[str, list[str]] = {}
        for p in files:
            meta = infer_metadata(p.name)
            key = f"{meta['categoria']}:{meta['tipo']}"
            by_type.setdefault(key, []).append(p.name)
        for k in sorted(by_type):
            print(f"\n[{k}] ({len(by_type[k])})")
            for n in by_type[k][:5]:
                print(f"  - {n}")
            if len(by_type[k]) > 5:
                print(f"  ... +{len(by_type[k]) - 5}")
        print(f"\nTotal: {len(files)}")
        return 0

    args.out_reunioes.mkdir(parents=True, exist_ok=True)
    args.out_onboarding.mkdir(parents=True, exist_ok=True)

    client = None
    if not args.dry_run:
        key = os.getenv("ANTHROPIC_API_KEY")
        if not key:
            print("ANTHROPIC_API_KEY não configurada (procurei em .env.local e .env)", file=sys.stderr)
            return 1
        client = anthropic.Anthropic(api_key=key)

    model_id = MODEL_IDS[args.model]
    print(f"\nModo: {'DRY-RUN' if args.dry_run else f'API ({model_id})'}")
    print(f"Pasta entrada:      {args.source}")
    print(f"Pasta saída reuni.: {args.out_reunioes}")
    print(f"Pasta saída onbo.:  {args.out_onboarding}")
    print(f"Arquivos:           {len(files)}\n")

    ok = 0
    fail = 0
    for i, path in enumerate(files, 1):
        print(f"[{i}/{len(files)}] {path.name}")
        try:
            target = process_file(
                path,
                args.out_reunioes,
                args.out_onboarding,
                client,
                model_id,
                args.dry_run,
                args.overwrite,
            )
            if target:
                print(f"  ✓ {target.relative_to(ROOT)}")
                ok += 1
        except Exception as e:
            print(f"  ✗ erro: {e}", file=sys.stderr)
            fail += 1

    print(f"\nResumo: {ok} ok, {fail} erros, {len(files)} totais")
    return 0 if fail == 0 else 2


if __name__ == "__main__":
    sys.exit(main())
