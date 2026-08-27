"""Valida YAMLs de métricas contra _schema.json.

Rodar:
    pip install pyyaml jsonschema
    python scripts/jobs/validate_yamls.py

CI: rodar em todo PR que mexer em contexto/metricas/ (.github/workflows/validate_yaml.yml).
"""

import json
import sys
from pathlib import Path

try:
    import yaml
    from jsonschema import validate, ValidationError
except ImportError:
    print("pip install pyyaml jsonschema", file=sys.stderr)
    sys.exit(1)

ROOT = Path(__file__).resolve().parents[2]
METRICAS_DIR = ROOT / "contexto" / "metricas"
SCHEMA_FILE = METRICAS_DIR / "_schema.json"


def main():
    if not SCHEMA_FILE.exists():
        print(f"✗ schema não encontrado: {SCHEMA_FILE}")
        sys.exit(1)

    schema = json.loads(SCHEMA_FILE.read_text(encoding="utf-8"))
    yaml_files = sorted(METRICAS_DIR.glob("*.yaml")) + sorted(METRICAS_DIR.glob("*.yml"))

    if not yaml_files:
        print(f"⚠ nenhum YAML em {METRICAS_DIR}")
        sys.exit(0)

    errors = 0
    for f in yaml_files:
        try:
            data = yaml.safe_load(f.read_text(encoding="utf-8"))
            validate(instance=data, schema=schema)
            print(f"✓ {f.name}")
        except yaml.YAMLError as e:
            print(f"✗ {f.name} (YAML inválido): {e}")
            errors += 1
        except ValidationError as e:
            print(f"✗ {f.name} (schema): {e.message} @ {'/'.join(map(str, e.path))}")
            errors += 1

    if errors:
        print(f"\n{errors} arquivo(s) com erro")
        sys.exit(2)
    print(f"\n{len(yaml_files)} YAMLs válidos")


if __name__ == "__main__":
    main()
