"""
refine_meeting_types.py — corrige meeting_type "outro" no frontmatter de .md já gerados.

Quando docx_to_rag.py rodou, o Claude às vezes classificou `meeting.type` como "outro"
para reuniões cujo nome do arquivo segue um padrão conhecido pelos regexes do parser.
Este script:
  1. Lê cada .md em reunioes/ e onboarding/
  2. Extrai `fonte: docx:NOME` do frontmatter
  3. Reaplica infer_metadata sobre o NOME
  4. Se inferido != "outro" e o frontmatter atual == "outro": substitui e renomeia o arquivo
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from docx_to_rag import (  # type: ignore
    DEFAULT_OUT_ONBOARDING,
    DEFAULT_OUT_REUNIOES,
    infer_metadata,
    slugify,
)

FRONT_RE = re.compile(r"^---\n(.*?)\n---", re.DOTALL)
FONTE_RE = re.compile(r"^fonte: docx:(.+)$", re.M)
TYPE_RE = re.compile(r"^meeting_type: (.+)$", re.M)
TITLE_RE = re.compile(r'^title: "?(.+?)"?$', re.M)
DATE_RE = re.compile(r"^date: (.+)$", re.M)


# Casos onde o tipo inferido pelo nome é mais específico que a classificação do Claude.
# Formato: (tipo_atual_no_md, prefixo_no_nome_docx) → confiar no inferido.
NAME_OVERRIDES_CLAUDE = {
    ("daily_blitz_sdrs", "Daily Comercial"): True,
}


def refine_file(path: Path) -> tuple[str, Path | None]:
    text = path.read_text(encoding="utf-8")
    fm_match = FRONT_RE.match(text)
    if not fm_match:
        return ("sem-frontmatter", None)
    fm = fm_match.group(1)
    fonte = FONTE_RE.search(fm)
    type_match = TYPE_RE.search(fm)
    if not (fonte and type_match):
        return ("sem-fonte-ou-type", None)
    current_type = type_match.group(1).strip()
    nome_docx = fonte.group(1).strip() + ".docx"
    inferred = infer_metadata(nome_docx)["tipo"]

    if current_type != "outro":
        # checar override: se nome começa com prefixo registrado e tipo atual está na lista, sobrescreve
        should_override = any(
            current_type == ct and nome_docx.startswith(prefix)
            for (ct, prefix) in NAME_OVERRIDES_CLAUDE
        )
        if not should_override:
            return ("ja-classificado", None)
    if inferred == "outro":
        return ("nao-bate-padrao", None)
    if inferred == current_type:
        return ("ja-classificado", None)

    new_text = text.replace(
        f"meeting_type: {current_type}",
        f"meeting_type: {inferred}",
        1,
    )

    date_m = DATE_RE.search(fm)
    title_m = TITLE_RE.search(fm)
    date = date_m.group(1).strip() if date_m else ""
    title = title_m.group(1).strip() if title_m else inferred
    new_slug = slugify(f"{inferred}_{title}")
    new_name = f"{date}_{new_slug}.md" if date else f"{new_slug}.md"
    new_path = path.parent / new_name

    if new_path.exists() and new_path != path:
        return (f"colisao:{new_name}", None)

    path.write_text(new_text, encoding="utf-8")
    if new_path != path:
        path.rename(new_path)
    return (f"{current_type}→{inferred}", new_path or path)


def main() -> int:
    dirs = [DEFAULT_OUT_REUNIOES, DEFAULT_OUT_ONBOARDING]
    summary: dict[str, int] = {}
    changes: list[str] = []
    for d in dirs:
        if not d.exists():
            continue
        for p in sorted(d.glob("*.md")):
            result, new_path = refine_file(p)
            summary[result] = summary.get(result, 0) + 1
            if "→" in result:
                changes.append(f"  {p.name[:60]:<60} → {result}")
    print("=== Resumo ===")
    for k, v in sorted(summary.items()):
        print(f"  {k:<30} {v}")
    if changes:
        print("\n=== Renomeações ===")
        for c in changes[:50]:
            print(c)
        if len(changes) > 50:
            print(f"  ... +{len(changes) - 50}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
