"""Auditoria completa dos deals no estágio Ganho."""

import time
import json
from datetime import datetime, timedelta, timezone
from collections import Counter, defaultdict
from dotenv import load_dotenv
load_dotenv()

from services.deals_service import DealsService


def _fatias_mensais(inicio, fim):
    cursor = inicio.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    while cursor < fim:
        prox = (cursor.replace(day=28) + timedelta(days=4)).replace(day=1)
        yield cursor, min(prox, fim)
        cursor = prox


def buscar_ganho(svc):
    inicio = datetime(2023, 1, 1, tzinfo=timezone.utc)
    fim = datetime.now(timezone.utc) + timedelta(days=1)
    fatias = list(_fatias_mensais(inicio, fim))
    todos = []
    print(f"  Buscando em {len(fatias)} fatias mensais...\n")

    for i, (fi, ff) in enumerate(fatias, 1):
        ini_s = fi.strftime("%Y-%m-%dT%H:%M:%S+00:00")
        fim_s = ff.strftime("%Y-%m-%dT%H:%M:%S+00:00")
        label = fi.strftime("%b/%Y")
        pg, ft = 1, 0
        while True:
            try:
                lote = svc.search_deals(
                    criteria=(
                        f"((Stage:equals:Ganho)"
                        f" and (Created_Time:greater_equal:{ini_s})"
                        f" and (Created_Time:less_than:{fim_s}))"
                    ),
                    page=pg, per_page=200,
                )
            except Exception as e:
                err = str(e)
                if "NO_CONTENT" in err or "INVALID_QUERY" in err or "LIMIT_REACHED" in err:
                    break
                if "Connection" in err or "timeout" in err.lower() or "Max retries" in err:
                    print(f"  [retry {label} — aguardando 5s]")
                    time.sleep(5)
                    continue
                print(f"  [AVISO] {label}: {err[:80]}")
                break
            if not lote:
                break
            todos.extend(lote)
            ft += len(lote)
            if len(lote) < 200:
                break
            pg += 1
            time.sleep(1)
        if ft:
            print(f"  [{i:02d}/{len(fatias)}] {label}: {ft} deal(s) | total: {len(todos)}")
        time.sleep(0.3)

    return list({d["id"]: d for d in todos}.values())


def _val(deal, campo):
    v = deal.get(campo)
    if v is None or v == "" or v == []:
        return None
    return v


def _nome(deal, campo):
    v = deal.get(campo)
    if isinstance(v, dict):
        return v.get("name", "")
    return v or ""


def _amount(deal):
    v = deal.get("Amount")
    if v is None:
        return None
    try:
        return float(v)
    except (ValueError, TypeError):
        return None


def auditar(deals):
    total = len(deals)
    print(f"\n{'='*70}")
    print(f"  AUDITORIA DE DEALS — ESTÁGIO GANHO")
    print(f"  Total de deals analisados: {total}")
    print(f"{'='*70}\n")

    # ---------------------------------------------------------------
    # 1. CAMPOS CRÍTICOS VAZIOS
    # ---------------------------------------------------------------
    campos_criticos = {
        "Amount": "Valor do deal",
        "Owner": "Proprietário",
        "E_mail": "E-mail",
        "Telefone": "Telefone",
        "Pipeline": "Pipeline",
        "Contact_Name": "Contato",
        "Oferta": "Oferta",
        "Tipo_de_Venda": "Tipo de Venda",
        "Status_de_pagamento": "Status de Pagamento",
        "Data_e_hora_de_compra": "Data de Compra",
        "Executiva_de_Vendas": "Executiva de Vendas",
        "Executiva_de_Pre_Vendas": "Executiva de Pré-vendas",
        "Origem": "Origem",
        "Funil": "Funil",
        "M_todo_de_Pagamento": "Método de Pagamento",
        "Valor_recebido": "Valor Recebido",
    }

    print("1. CAMPOS CRÍTICOS — PREENCHIMENTO")
    print("-" * 60)
    vazios_por_campo = {}
    for campo, label in campos_criticos.items():
        sem = [d for d in deals if _val(d, campo) is None]
        pct = len(sem) / total * 100
        vazios_por_campo[campo] = sem
        status = "✅" if pct == 0 else "⚠️" if pct < 20 else "🔴"
        print(f"  {status} {label:<28} {len(sem):>4} vazios ({pct:.1f}%)")
    print()

    # ---------------------------------------------------------------
    # 2. DEALS COM VALOR R$ 0 OU NEGATIVO
    # ---------------------------------------------------------------
    print("2. ANÁLISE DE VALORES (Amount)")
    print("-" * 60)
    sem_valor = [d for d in deals if _amount(d) is None]
    zero = [d for d in deals if _amount(d) is not None and _amount(d) == 0]
    negativo = [d for d in deals if _amount(d) is not None and _amount(d) < 0]
    com_valor = [d for d in deals if _amount(d) is not None and _amount(d) > 0]

    print(f"  Sem valor (nulo):    {len(sem_valor)}")
    print(f"  Valor = R$ 0:        {len(zero)}")
    print(f"  Valor negativo:      {len(negativo)}")
    print(f"  Valor > 0:           {len(com_valor)}")

    if com_valor:
        valores = [_amount(d) for d in com_valor]
        valores.sort()
        print(f"\n  Estatísticas (deals com valor > 0):")
        print(f"    Mínimo:   R$ {min(valores):,.2f}")
        print(f"    Máximo:   R$ {max(valores):,.2f}")
        print(f"    Média:    R$ {sum(valores)/len(valores):,.2f}")
        print(f"    Mediana:  R$ {valores[len(valores)//2]:,.2f}")
        total_faturamento = sum(valores)
        print(f"    TOTAL:    R$ {total_faturamento:,.2f}")

    # Valores suspeitamente baixos (< R$ 100)
    muito_baixo = [d for d in com_valor if _amount(d) < 100]
    if muito_baixo:
        print(f"\n  ⚠️  Deals com valor < R$100 ({len(muito_baixo)}):")
        for d in muito_baixo[:10]:
            print(f"    - {d.get('Deal_Name','')} | R$ {_amount(d):,.2f} | {_nome(d,'Owner')}")
    print()

    # ---------------------------------------------------------------
    # 3. DUPLICATAS (mesmo nome)
    # ---------------------------------------------------------------
    print("3. POSSÍVEIS DUPLICATAS (mesmo Deal_Name)")
    print("-" * 60)
    nomes = Counter(d.get("Deal_Name", "") for d in deals)
    duplicados = {n: c for n, c in nomes.items() if c > 1 and n}
    if duplicados:
        print(f"  {len(duplicados)} nomes duplicados ({sum(c for c in duplicados.values())} deals total):")
        for nome, count in sorted(duplicados.items(), key=lambda x: -x[1])[:20]:
            ds = [d for d in deals if d.get("Deal_Name") == nome]
            vals = [_amount(d) or 0 for d in ds]
            print(f"    - {nome} (x{count}) | Valores: {['R$ {:,.0f}'.format(v) for v in vals]}")
        if len(duplicados) > 20:
            print(f"    ... e mais {len(duplicados) - 20} nomes duplicados")
    else:
        print("  ✅ Nenhuma duplicata encontrada.")
    print()

    # ---------------------------------------------------------------
    # 4. CONSISTÊNCIA DE DATAS
    # ---------------------------------------------------------------
    print("4. CONSISTÊNCIA DE DATAS")
    print("-" * 60)

    # Deals ganhos sem data de compra
    sem_dt_compra = vazios_por_campo.get("Data_e_hora_de_compra", [])
    print(f"  Sem data de compra: {len(sem_dt_compra)} ({len(sem_dt_compra)/total*100:.1f}%)")

    # Ciclo de vendas
    ciclos = []
    vendas_rapidas = []  # < 1 dia
    for d in deals:
        ct = d.get("Created_Time", "")
        dt_compra = d.get("Data_e_hora_de_compra", "")
        if ct and dt_compra:
            try:
                t_criado = datetime.fromisoformat(str(ct).replace("+00:00", "+00:00").replace("Z", "+00:00"))
                t_compra = datetime.fromisoformat(str(dt_compra).replace("+00:00", "+00:00").replace("Z", "+00:00"))
                dias = (t_compra - t_criado).days
                ciclos.append(dias)
                if dias < 1:
                    vendas_rapidas.append(d)
            except Exception:
                pass

    if ciclos:
        ciclos.sort()
        print(f"\n  Ciclo de vendas (Created → Data de Compra):")
        print(f"    Mínimo:  {min(ciclos)} dias")
        print(f"    Máximo:  {max(ciclos)} dias")
        print(f"    Médio:   {sum(ciclos)/len(ciclos):.0f} dias")
        print(f"    Mediana: {ciclos[len(ciclos)//2]} dias")

        negativos_ciclo = [c for c in ciclos if c < 0]
        if negativos_ciclo:
            print(f"\n  🔴 {len(negativos_ciclo)} deals com data de compra ANTERIOR à criação!")

    if vendas_rapidas:
        print(f"\n  ⚠️  {len(vendas_rapidas)} deals ganhos no mesmo dia da criação (ciclo < 1 dia)")
    print()

    # ---------------------------------------------------------------
    # 5. DISTRIBUIÇÃO POR OWNER
    # ---------------------------------------------------------------
    print("5. DISTRIBUIÇÃO POR OWNER (Deal Owner)")
    print("-" * 60)
    owners = Counter(_nome(d, "Owner") for d in deals)
    for owner, count in owners.most_common():
        valor_owner = sum(_amount(d) or 0 for d in deals if _nome(d, "Owner") == owner)
        print(f"  {owner:<30} {count:>4} deals  |  R$ {valor_owner:>12,.2f}")
    print()

    # ---------------------------------------------------------------
    # 6. DISTRIBUIÇÃO POR EXECUTIVA DE VENDAS
    # ---------------------------------------------------------------
    print("6. DISTRIBUIÇÃO POR EXECUTIVA DE VENDAS")
    print("-" * 60)
    execs = Counter(_nome(d, "Executiva_de_Vendas") for d in deals)
    for ex, count in execs.most_common():
        label = ex if ex else "(vazio)"
        print(f"  {label:<30} {count:>4} deals")
    print()

    # ---------------------------------------------------------------
    # 7. OWNER ≠ EXECUTIVA DE VENDAS
    # ---------------------------------------------------------------
    print("7. INCONSISTÊNCIA: OWNER ≠ EXECUTIVA DE VENDAS")
    print("-" * 60)
    inconsistentes = []
    for d in deals:
        owner = _nome(d, "Owner")
        exec_v = _nome(d, "Executiva_de_Vendas")
        if exec_v and owner and owner != exec_v:
            inconsistentes.append(d)
    pct = len(inconsistentes) / total * 100
    status = "✅" if pct < 5 else "⚠️" if pct < 20 else "🔴"
    print(f"  {status} {len(inconsistentes)} deals ({pct:.1f}%) com Owner ≠ Executiva de Vendas")
    if inconsistentes:
        for d in inconsistentes[:10]:
            print(f"    - {d.get('Deal_Name','')[:30]} | Owner: {_nome(d,'Owner')} | Exec: {_nome(d,'Executiva_de_Vendas')}")
        if len(inconsistentes) > 10:
            print(f"    ... e mais {len(inconsistentes) - 10}")
    print()

    # ---------------------------------------------------------------
    # 8. STATUS DE PAGAMENTO
    # ---------------------------------------------------------------
    print("8. STATUS DE PAGAMENTO")
    print("-" * 60)
    status_pag = Counter(d.get("Status_de_pagamento", "(vazio)") or "(vazio)" for d in deals)
    for st, count in status_pag.most_common():
        valor_st = sum(_amount(d) or 0 for d in deals if (d.get("Status_de_pagamento") or "(vazio)") == st)
        print(f"  {st:<30} {count:>4} deals  |  R$ {valor_st:>12,.2f}")
    print()

    # ---------------------------------------------------------------
    # 9. VALOR RECEBIDO vs AMOUNT
    # ---------------------------------------------------------------
    print("9. VALOR RECEBIDO vs AMOUNT (VALOR DO DEAL)")
    print("-" * 60)
    divergentes = []
    sem_recebido = 0
    recebido_ok = 0
    for d in deals:
        amt = _amount(d)
        vr = d.get("Valor_recebido")
        if vr is None or vr == "":
            sem_recebido += 1
            continue
        try:
            vr_f = float(vr)
        except (ValueError, TypeError):
            sem_recebido += 1
            continue
        if amt is not None and amt > 0 and abs(vr_f - amt) > 1:
            divergentes.append((d, amt, vr_f))
        else:
            recebido_ok += 1

    print(f"  Sem Valor Recebido:       {sem_recebido}")
    print(f"  Valor Recebido = Amount:  {recebido_ok}")
    print(f"  Valor Recebido ≠ Amount:  {len(divergentes)}")
    if divergentes:
        print(f"\n  Divergências:")
        for d, amt, vr in sorted(divergentes, key=lambda x: abs(x[1]-x[2]), reverse=True)[:15]:
            diff = vr - amt
            print(f"    - {d.get('Deal_Name','')[:28]:<30} Amount: R$ {amt:>10,.2f} | Recebido: R$ {vr:>10,.2f} | Diff: R$ {diff:>+10,.2f}")
    print()

    # ---------------------------------------------------------------
    # 10. DISTRIBUIÇÃO TEMPORAL (vendas por mês)
    # ---------------------------------------------------------------
    print("10. DISTRIBUIÇÃO TEMPORAL (mês de compra)")
    print("-" * 60)
    vendas_mes = defaultdict(lambda: {"count": 0, "valor": 0})
    sem_data = 0
    for d in deals:
        dt = d.get("Data_e_hora_de_compra") or d.get("Modified_Time") or ""
        if not dt:
            sem_data += 1
            continue
        mes = str(dt)[:7]  # YYYY-MM
        vendas_mes[mes]["count"] += 1
        vendas_mes[mes]["valor"] += _amount(d) or 0

    for mes in sorted(vendas_mes.keys()):
        info = vendas_mes[mes]
        barra = "█" * min(info["count"], 50)
        print(f"  {mes}  {info['count']:>4} deals  R$ {info['valor']:>12,.2f}  {barra}")
    if sem_data:
        print(f"  (sem data: {sem_data})")
    print()

    # ---------------------------------------------------------------
    # 11. PIPELINE / FUNIL
    # ---------------------------------------------------------------
    print("11. DISTRIBUIÇÃO POR PIPELINE / FUNIL")
    print("-" * 60)
    pipelines = Counter()
    funis = Counter()
    for d in deals:
        p = d.get("Pipeline")
        if isinstance(p, dict):
            p = p.get("display_value", p.get("name", ""))
        pipelines[p or "(vazio)"] += 1
        funis[d.get("Funil") or "(vazio)"] += 1

    print("  Pipelines:")
    for p, c in pipelines.most_common():
        print(f"    {p:<35} {c:>4} deals")
    print("\n  Funis:")
    for f, c in funis.most_common():
        print(f"    {f:<35} {c:>4} deals")
    print()

    # ---------------------------------------------------------------
    # 12. RESUMO / SCORE DE CONFIABILIDADE
    # ---------------------------------------------------------------
    print("=" * 70)
    print("  SCORE DE CONFIABILIDADE")
    print("=" * 70)

    problemas = 0
    total_checks = 0

    checks = [
        ("Deals com Amount > 0", len(com_valor), total, 90),
        ("Deals com E-mail", total - len(vazios_por_campo.get("E_mail", [])), total, 70),
        ("Deals com Telefone", total - len(vazios_por_campo.get("Telefone", [])), total, 60),
        ("Deals com Status Pagamento", total - len(vazios_por_campo.get("Status_de_pagamento", [])), total, 80),
        ("Deals com Data de Compra", total - len(sem_dt_compra), total, 85),
        ("Deals com Valor Recebido", total - sem_recebido, total, 75),
        ("Deals sem duplicata de nome", total - sum(c for c in duplicados.values()) if duplicados else total, total, 90),
        ("Owner = Executiva Vendas", total - len(inconsistentes), total, 60),
        ("Deals com Oferta preenchida", total - len(vazios_por_campo.get("Oferta", [])), total, 70),
        ("Deals com Origem preenchida", total - len(vazios_por_campo.get("Origem", [])), total, 65),
    ]

    score_total = 0
    peso_total = 0

    for label, ok, tot, peso in checks:
        pct = ok / tot * 100 if tot > 0 else 0
        icon = "✅" if pct >= 90 else "⚠️" if pct >= 60 else "🔴"
        print(f"  {icon} {label:<40} {ok:>4}/{tot}  ({pct:.1f}%)  [peso: {peso}]")
        score_total += pct * peso
        peso_total += peso

    score_final = score_total / peso_total if peso_total else 0
    print()

    if score_final >= 85:
        grade = "🟢 ALTA"
    elif score_final >= 65:
        grade = "🟡 MÉDIA"
    elif score_final >= 45:
        grade = "🟠 BAIXA"
    else:
        grade = "🔴 MUITO BAIXA"

    print(f"  📊 SCORE GERAL DE CONFIABILIDADE: {score_final:.1f}/100 — {grade}")
    print()
    print("=" * 70)
    print()


def main():
    svc = DealsService()
    print("\n=== AUDITORIA — DEALS EM GANHO ===\n")
    deals = buscar_ganho(svc)

    if not deals:
        print("  Nenhum deal em Ganho encontrado.\n")
        return

    auditar(deals)


if __name__ == "__main__":
    main()
