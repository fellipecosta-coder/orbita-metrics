# Órbita Metrics

Dashboard de inteligência comercial para uma operação de ed-tech B2C: funil de
aquisição, metas e ritmo, forecast de receita, saúde da carteira (CS) e um chat
analítico sobre os próprios dados.

> ### ⚠️ Case de portfólio — dados 100% fictícios
> "Órbita Educação", as pessoas, os produtos, as campanhas e todos os números
> são inventados. Este repositório **não contém** dado de operação real, de
> cliente ou de colaborador, e não se conecta a nenhum banco ou API externa.
> O dataset é gerado em memória a cada build (`lib/demo/`).

## O que dá para ver na demo

| Tela | O que mostra |
|---|---|
| **Comercial · Executiva** | KPIs do mês, ritmo vs. meta, projeção de fechamento, ranking de closers |
| **Comercial · Funil** | Conversão por score de lead (A/B/C/D), motivos de desqualificação |
| **Comercial · Pipeline** | Deals abertos por estágio, valor ponderado, distribuição por SDR |
| **Aquisição Global** | Receita consolidada: vendas novas + renovações + ascensões + eventos, CAC |
| **Marketing** | Investimento, CPL, ROAS, mix de canal, qualidade de lead por origem |
| **Produto / CS** | Health score da carteira, renovações a vencer, churn, NPS, vozes do cliente |
| **Chat** | Perguntas em linguagem natural sobre os números do período |

## Stack

- **Next.js 16** (App Router, Route Handlers) · **TypeScript** · **Tailwind v4**
- **Recharts** para as visualizações
- **Vitest** + **Playwright** para testes

## Como a demo funciona

Na versão de produção, cada endpoint consultava Postgres — a maioria via uma
função `run_metric_sql` com whitelist de SELECT, mais jobs Python de ingestão
(Slack, planilhas, CRM) que normalizavam identidade de pessoas e produtos.

Neste fork público não há banco. O que mudou e o que ficou:

- **`lib/demo/dataset.ts`** gera ~18 meses de fatos comerciais (leads,
  agendamentos, vendas) a partir de um seed fixo, com sazonalidade semanal,
  tendência de crescimento e ruído. É determinístico: o mesmo dia produz sempre
  os mesmos números.
- **`lib/demo/payload-*.ts`** agregam esse dataset nos mesmos shapes que as
  queries SQL devolviam. Os endpoints e o frontend não mudaram de contrato.
- Toda a lógica de apresentação, cálculo de metas, projeção e os componentes de
  gráfico são os mesmos do projeto original.

O dataset é reconstruído quando a data vira, então a demo nunca mostra dados
velhos — mas por isso os números mudam de um dia para o outro.

## Rodando local

```bash
npm install
npm run dev      # http://localhost:3000
```

Não é preciso configurar nada: sem `.env`, sem banco, sem chave de API. A demo
é pública e dispensa login — todo visitante entra como usuário fictício de
leitura.

```bash
npm run typecheck
npm run test
npm run build
```

## Deploy

Configurado para Netlify (`netlify.toml`), usando o runtime de Next. Não é
possível exportar como site estático: as rotas de API leem query params de
período, e `output: 'export'` descartaria esses handlers.

## Licença

Código de portfólio, para avaliação. Não reutilize os dados sintéticos como se
fossem benchmark de mercado — eles são inventados.
