"""Paridade: api/services/canonical_pessoa (bundle Vercel) == _sync_common / shared_constants.

Garante que a cópia bundlada usada pelos endpoints Sheets (reunioes_data,
daily_control, individual_data) resolve nomes IDENTICAMENTE à fonte única dos
syncs (_sync_common, que delega a shared_constants). Se alguém adicionar um alias
num só lugar, este teste quebra.

Roda standalone (`python test_canonical_pessoa_parity.py`) ou via pytest.
"""
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_REPO = os.path.normpath(os.path.join(_HERE, "..", ".."))
_API = os.path.join(_REPO, "api")
for p in (_REPO, _API, _HERE):
    if p not in sys.path:
        sys.path.insert(0, p)

from api.services.canonical_pessoa import (  # noqa: E402
    canonical_sdr as cp_sdr,
    canonical_closer as cp_closer,
    SDR_ALIASES as CP_SDR_ALIASES,
    CLOSER_ALIASES as CP_CLOSER_ALIASES,
    SLACK_ID_TO_PESSOA as CP_SLACK,
)
import _sync_common as sc  # noqa: E402
import shared_constants as scc  # noqa: E402

# Bateria de nomes: variantes de acento/caixa, menção Slack, vazios, placeholders,
# desconhecidos (fallback = original limpo).
NOMES = [
    "Júlia Rocha", "Julia Rocha", "júlia", "JULIA ROCHA",
    "Helena Bracco", "helena bracco", "Marina Rocha",
    "João Pedro Nunes", "Joao Pedro Nunes", "joão pedro nunes",
    "Vitória Camargo", "Vitoria de Aguiar Camargo", "Vitória Aguiar", "Vitoria Nogueira",
    "Lívia Souza", "Livia Souza", "Ana Carolina", "Bianca Teixeira", "Ana Alves",
    "Fernanda Teixeira", "Fabiana Souto", "Denise Fontes", "Beatriz Kohl",
    "  Helena   Bracco  ", "<@U0665FAA312|Estefany>", "<@UDESCONHECIDO|X>",
    "", "  ", "-", "?", "none", "Não atribuído", None,
    "Fulano da Silva",  # desconhecido → original limpo
]


def test_parity_sdr():
    for n in NOMES:
        assert cp_sdr(n) == sc.canonical_sdr(n), f"SDR divergiu em {n!r}: {cp_sdr(n)!r} != {sc.canonical_sdr(n)!r}"


def test_parity_closer():
    for n in NOMES:
        assert cp_closer(n) == sc.canonical_closer(n), f"closer divergiu em {n!r}: {cp_closer(n)!r} != {sc.canonical_closer(n)!r}"


def test_alias_dicts_match_source():
    assert CP_SDR_ALIASES == scc.SDR_ALIASES, "SDR_ALIASES divergiu de shared_constants"
    assert CP_CLOSER_ALIASES == scc.CLOSER_ALIASES, "CLOSER_ALIASES divergiu de shared_constants"
    assert CP_SLACK == scc.SLACK_ID_TO_PESSOA, "SLACK_ID_TO_PESSOA divergiu de shared_constants"


if __name__ == "__main__":
    test_parity_sdr()
    test_parity_closer()
    test_alias_dicts_match_source()
    print(f"OK — paridade em {len(NOMES)} nomes (SDR+closer) + 3 dicts de alias batem com a fonte única.")
