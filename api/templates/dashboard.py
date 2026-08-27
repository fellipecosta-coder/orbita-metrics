"""Dashboard HTML template — presentation layer.

Receives a data dict and returns complete HTML string.
No business logic here, only rendering.
"""

import json


def render_error() -> str:
    return """<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Error</title>
<style>body{background:#0f172a;color:#e2e8f0;font-family:sans-serif;display:flex;
align-items:center;justify-content:center;height:100vh;flex-direction:column;gap:12px;}
h1{font-size:1.4rem;}p{color:#64748b;font-size:0.9rem;}</style></head>
<body><h1>Falha ao conectar com Google Sheets</h1>
<p>Verifique os logs do servidor ou tente novamente em alguns minutos.</p></body></html>"""


def _render_sdr_options(sdr_names: list[str]) -> str:
    opts = '<option value="">Todos os SDRs</option>'
    for name in sdr_names:
        opts += f'<option value="{name}">{name}</option>'
    return opts


def render(data: dict) -> str:
    data_json = json.dumps(data, ensure_ascii=False)
    sdr_options = _render_sdr_options(data.get("sdr_names", []))
    labels_json = json.dumps(data.get("labels", {}), ensure_ascii=False)
    period_keys = list(data.get("labels", {}).keys())
    period_buttons = ""
    for i, key in enumerate(period_keys):
        active = " active" if i == 0 else ""
        label = data["labels"][key]
        period_buttons += f'<button class="period-btn{active}" data-period="{key}">{label}</button>\n'

    return f'''<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Watchdog | Saude Comercial Órbita</title>
    <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
    <style>
        * {{ margin: 0; padding: 0; box-sizing: border-box; }}
        body {{
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: #0f172a;
            color: #e2e8f0;
            min-height: 100vh;
            padding: 20px;
        }}
        .header {{ text-align: center; margin-bottom: 24px; }}
        .header h1 {{ font-size: 1.6rem; color: #f1f5f9; margin-bottom: 4px; }}
        .header .subtitle {{ color: #64748b; font-size: 0.8rem; }}
        .header .update-time {{ color: #94a3b8; font-size: 0.85rem; margin-top: 4px; }}

        /* Filters bar */
        .filters-bar {{
            display: flex; justify-content: center; align-items: center;
            gap: 12px; margin-bottom: 20px; flex-wrap: wrap;
        }}
        .period-pills {{
            display: flex; gap: 6px; flex-wrap: wrap; justify-content: center;
        }}
        .period-btn {{
            padding: 8px 16px; border: 1px solid #334155; background: #1e293b;
            color: #94a3b8; border-radius: 8px; cursor: pointer; font-size: 0.85rem;
            transition: all 0.2s; white-space: nowrap;
        }}
        .period-btn.active {{ background: #3b82f6; color: #fff; border-color: #3b82f6; }}
        .period-btn:hover:not(.active) {{ background: #334155; }}
        .sdr-filter {{
            padding: 8px 12px; border: 1px solid #334155; background: #1e293b;
            color: #e2e8f0; border-radius: 8px; font-size: 0.85rem;
            cursor: pointer; min-width: 160px;
        }}
        .sdr-filter:focus {{ outline: none; border-color: #3b82f6; }}
        .sdr-filter option {{ background: #1e293b; color: #e2e8f0; }}

        /* KPI Grid */
        .kpi-grid {{
            display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr));
            gap: 12px; margin-bottom: 20px; max-width: 1100px;
            margin-left: auto; margin-right: auto;
        }}
        .kpi-card {{
            background: #1e293b; border-radius: 12px; padding: 16px 14px;
            text-align: center; border: 1px solid #334155;
        }}
        .kpi-card .label {{
            font-size: 0.7rem; color: #94a3b8; text-transform: uppercase;
            letter-spacing: 0.5px; margin-bottom: 6px;
        }}
        .kpi-card .value {{ font-size: 1.8rem; font-weight: 700; line-height: 1.2; }}
        .kpi-card .sub {{ font-size: 0.7rem; color: #64748b; margin-top: 4px; }}
        .kpi-card .delta {{
            font-size: 0.75rem; margin-top: 4px; font-weight: 600;
        }}
        .delta.up {{ color: #34d399; }}
        .delta.down {{ color: #f87171; }}
        .delta.neutral {{ color: #64748b; }}
        .kpi-card.leads .value {{ color: #60a5fa; }}
        .kpi-card.mql .value {{ color: #a78bfa; }}
        .kpi-card.appts .value {{ color: #34d399; }}
        .kpi-card.revenue .value {{ color: #fbbf24; }}
        .kpi-card.mql-rate .value {{ color: #a78bfa; }}
        .kpi-card.conversion .value {{ color: #38bdf8; }}
        .kpi-card.ticket .value {{ color: #fb923c; }}
        .on-target {{ color: #34d399 !important; }}
        .off-target {{ color: #f87171 !important; }}

        /* Insights panel */
        .insights-panel {{
            max-width: 1100px; margin: 0 auto 20px auto;
            display: flex; flex-wrap: wrap; gap: 10px;
        }}
        .insight {{
            flex: 1 1 300px; padding: 12px 16px; border-radius: 10px;
            font-size: 0.85rem; line-height: 1.4; border-left: 4px solid;
        }}
        .insight.positive {{ background: #0f2918; border-color: #34d399; color: #86efac; }}
        .insight.warning {{ background: #2a1a0a; border-color: #fbbf24; color: #fde68a; }}
        .insight.info {{ background: #0c1929; border-color: #3b82f6; color: #93c5fd; }}
        .empty-state {{
            text-align: center; padding: 40px 20px; color: #475569;
            font-size: 0.95rem;
        }}
        .empty-state .icon {{ font-size: 2rem; margin-bottom: 8px; }}

        /* Charts */
        .charts-grid {{
            display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
            gap: 16px; max-width: 1200px; margin: 0 auto 20px auto;
        }}
        .chart-card {{
            background: #1e293b; border-radius: 12px; padding: 20px;
            border: 1px solid #334155;
        }}
        .chart-card.full-width {{ grid-column: 1 / -1; }}
        .chart-card h3 {{ font-size: 0.95rem; color: #cbd5e1; margin-bottom: 14px; }}

        /* Table */
        .table-container {{
            max-width: 1100px; margin: 0 auto; background: #1e293b;
            border-radius: 12px; border: 1px solid #334155; overflow-x: auto;
        }}
        .table-container h3 {{ padding: 16px 20px 0; color: #cbd5e1; font-size: 0.95rem; }}
        table {{ width: 100%; border-collapse: collapse; margin-top: 12px; }}
        th {{
            text-align: left; padding: 10px 14px; color: #64748b; font-size: 0.7rem;
            text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid #334155;
            cursor: pointer; user-select: none; white-space: nowrap;
        }}
        th:hover {{ color: #94a3b8; }}
        th .sort-icon {{ margin-left: 4px; font-size: 0.6rem; }}
        td {{ padding: 10px 14px; border-bottom: 1px solid #1e293b; font-size: 0.85rem; }}
        tr:hover td {{ background: #334155; }}
        .revenue-cell {{ color: #fbbf24; font-weight: 600; }}
        .rank-cell {{ color: #64748b; font-weight: 700; font-size: 0.8rem; }}
        .alert-row td {{ border-left: 3px solid #f87171; }}
        .totals-row td {{
            font-weight: 700; border-top: 2px solid #334155;
            color: #f1f5f9; font-size: 0.9rem;
        }}

        @media (max-width: 600px) {{
            .charts-grid {{ grid-template-columns: 1fr; }}
            .kpi-card .value {{ font-size: 1.4rem; }}
            .kpi-grid {{ grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }}
            body {{ padding: 12px; }}
            .filters-bar {{ flex-direction: column; gap: 10px; }}
            .sdr-filter {{ min-width: 100%; }}
        }}
    </style>
</head>
<body>
    <div class="header">
        <h1>Watchdog Dashboard</h1>
        <div class="subtitle">Saude Comercial | Órbita Educacao</div>
        <div class="update-time">Atualizado em {data['today']}</div>
    </div>

    <div class="filters-bar">
        <div class="period-pills">
            {period_buttons}
        </div>
        <select class="sdr-filter" id="sdr-filter">
            {sdr_options}
        </select>
    </div>

    <div class="kpi-grid">
        <div class="kpi-card leads">
            <div class="label">Leads captados</div>
            <div class="value" id="kpi-leads">0</div>
            <div class="delta" id="delta-leads"></div>
            <div class="sub" id="kpi-leads-sub"></div>
        </div>
        <div class="kpi-card mql">
            <div class="label">Leads qualificados (MQL)</div>
            <div class="value" id="kpi-mql">0</div>
            <div class="delta" id="delta-mql"></div>
        </div>
        <div class="kpi-card mql-rate">
            <div class="label">Taxa de qualificacao</div>
            <div class="value" id="kpi-mql-rate">0%</div>
            <div class="sub">Meta: {int(data['mql_target'] * 100)}%</div>
        </div>
        <div class="kpi-card appts">
            <div class="label">Agendamentos</div>
            <div class="value" id="kpi-appts">0</div>
            <div class="delta" id="delta-appointments"></div>
        </div>
        <div class="kpi-card conversion">
            <div class="label">Lead &rarr; Agendamento</div>
            <div class="value" id="kpi-conversion">0%</div>
            <div class="sub">Funil global</div>
        </div>
        <div class="kpi-card revenue">
            <div class="label">Faturamento confirmado</div>
            <div class="value" id="kpi-revenue">R$ 0</div>
            <div class="delta" id="delta-revenue"></div>
        </div>
        <div class="kpi-card ticket">
            <div class="label">Ticket medio</div>
            <div class="value" id="kpi-ticket">R$ 0</div>
            <div class="sub">por agendamento</div>
        </div>
    </div>

    <div class="insights-panel" id="insights-panel"></div>

    <div class="charts-grid" id="charts-section">
        <div class="chart-card">
            <h3>Leads, MQL e Agendamentos por SDR</h3>
            <canvas id="chartLeads"></canvas>
        </div>
        <div class="chart-card">
            <h3>Faturamento por SDR (R$)</h3>
            <canvas id="chartRevenue"></canvas>
        </div>
        <div class="chart-card full-width">
            <h3>Tendencia diaria: Leads x Agendamentos</h3>
            <canvas id="chartTrend"></canvas>
        </div>
    </div>

    <div class="table-container">
        <h3>Performance individual por SDR</h3>
        <table>
            <thead>
                <tr>
                    <th data-col="rank"># <span class="sort-icon"></span></th>
                    <th data-col="name">SDR <span class="sort-icon"></span></th>
                    <th data-col="leads">Leads <span class="sort-icon"></span></th>
                    <th data-col="mql">MQL <span class="sort-icon"></span></th>
                    <th data-col="mql_rate">% MQL <span class="sort-icon"></span></th>
                    <th data-col="appointments">Agend. <span class="sort-icon"></span></th>
                    <th data-col="conversion">Conv. <span class="sort-icon"></span></th>
                    <th data-col="revenue">Faturamento <span class="sort-icon"></span></th>
                </tr>
            </thead>
            <tbody id="table-body"></tbody>
        </table>
    </div>

    <script>
        const DATA = {data_json};
        const PERIOD_ORDER = {json.dumps(period_keys)};
        let currentPeriod = PERIOD_ORDER[0];
        let currentSDR = '';
        let sortCol = 'revenue';
        let sortAsc = false;
        let chartLeads = null;
        let chartRevenue = null;
        let chartTrend = null;

        function fmtCurrency(val) {{
            return 'R$ ' + val.toLocaleString('pt-BR', {{minimumFractionDigits: 2, maximumFractionDigits: 2}});
        }}

        function fmtShort(val) {{
            if (val >= 1000000) return 'R$ ' + (val / 1000000).toFixed(1) + 'M';
            if (val >= 1000) return 'R$ ' + (val / 1000).toFixed(0) + 'k';
            return 'R$ ' + val.toFixed(0);
        }}

        function fmtPercent(val) {{
            return Math.round(val * 100) + '%';
        }}

        function fmtDelta(val) {{
            if (val === 0) return '';
            const pct = Math.round(val * 100);
            const arrow = val > 0 ? '&#9650;' : '&#9660;';
            const cls = val > 0 ? 'up' : 'down';
            return '<span class="delta ' + cls + '">' + arrow + ' ' + Math.abs(pct) + '%</span>';
        }}

        function setPeriod(period) {{
            currentPeriod = period;
            document.querySelectorAll('.period-btn').forEach(btn => {{
                btn.classList.toggle('active', btn.dataset.period === period);
            }});
            render();
        }}

        function getPeriodData() {{
            return DATA.periods[currentPeriod] || {{}};
        }}

        function getFilteredStats() {{
            const pd = getPeriodData();
            let stats = pd.stats ? [...pd.stats] : [];

            if (currentSDR) {{
                stats = stats.filter(s => s.name === currentSDR);
            }}

            stats.sort((a, b) => {{
                let va = a[sortCol], vb = b[sortCol];
                if (typeof va === 'string') {{ va = va.toLowerCase(); vb = vb.toLowerCase(); }}
                if (va < vb) return sortAsc ? -1 : 1;
                if (va > vb) return sortAsc ? 1 : -1;
                return 0;
            }});
            return stats;
        }}

        function computeTotalsFromStats(stats) {{
            const t = {{ leads: 0, mql: 0, appointments: 0, revenue: 0 }};
            stats.forEach(s => {{
                t.leads += s.leads;
                t.mql += s.mql;
                t.appointments += s.appointments;
                t.revenue += s.revenue;
            }});
            t.mql_rate = t.leads > 0 ? t.mql / t.leads : 0;
            t.mql_on_target = t.mql_rate >= DATA.mql_target;
            t.conversion_rate = t.leads > 0 ? t.appointments / t.leads : 0;
            t.avg_ticket = t.appointments > 0 ? t.revenue / t.appointments : 0;
            t.sdr_count = stats.length;
            return t;
        }}

        function renderInsights() {{
            const pd = getPeriodData();
            const insights = pd.insights || [];
            const panel = document.getElementById('insights-panel');

            if (!insights || insights.length === 0) {{
                panel.innerHTML = '';
                return;
            }}

            panel.innerHTML = insights.map(i => {{
                return `<div class="insight ${{i.type}}">${{i.text}}</div>`;
            }}).join('');
        }}

        function renderTrendChart(trend) {{
            const canvas = document.getElementById('chartTrend');
            if (!canvas) return;

            if (chartTrend) chartTrend.destroy();

            if (!trend || trend.length === 0) return;

            const labels = trend.map(t => t.date);
            const leadsData = trend.map(t => t.leads);
            const apptsData = trend.map(t => t.appointments);

            chartTrend = new Chart(canvas, {{
                type: 'line',
                data: {{
                    labels,
                    datasets: [
                        {{
                            label: 'Leads',
                            data: leadsData,
                            borderColor: '#3b82f6',
                            backgroundColor: 'rgba(59,130,246,0.1)',
                            borderWidth: 2,
                            fill: true,
                            tension: 0.3,
                            pointRadius: trend.length <= 7 ? 4 : 2,
                        }},
                        {{
                            label: 'Agendamentos',
                            data: apptsData,
                            borderColor: '#10b981',
                            backgroundColor: 'rgba(16,185,129,0.1)',
                            borderWidth: 2,
                            fill: true,
                            tension: 0.3,
                            pointRadius: trend.length <= 7 ? 4 : 2,
                        }}
                    ]
                }},
                options: {{
                    responsive: true,
                    plugins: {{
                        legend: {{ labels: {{ color: '#94a3b8', font: {{ size: 11 }} }} }}
                    }},
                    scales: {{
                        x: {{ ticks: {{ color: '#64748b', font: {{ size: 11 }} }}, grid: {{ color: '#1e293b' }} }},
                        y: {{ ticks: {{ color: '#64748b' }}, grid: {{ color: '#334155' }}, beginAtZero: true }}
                    }}
                }}
            }});
        }}

        function render() {{
            const pd = getPeriodData();
            const stats = getFilteredStats();
            const totals = currentSDR ? computeTotalsFromStats(stats) : (pd.totals || {{}});
            const delta = pd.delta || {{}};

            // KPIs
            document.getElementById('kpi-leads').textContent = totals.leads || 0;
            document.getElementById('kpi-leads-sub').textContent =
                (totals.sdr_count || 0) > 0 ? totals.sdr_count + ' SDRs ativos' : '';
            document.getElementById('kpi-mql').textContent = totals.mql || 0;

            const mqlRateEl = document.getElementById('kpi-mql-rate');
            mqlRateEl.textContent = fmtPercent(totals.mql_rate || 0);
            mqlRateEl.className = 'value ' + (totals.mql_on_target ? 'on-target' : 'off-target');

            document.getElementById('kpi-appts').textContent = totals.appointments || 0;
            document.getElementById('kpi-conversion').textContent = fmtPercent(totals.conversion_rate || 0);
            document.getElementById('kpi-revenue').textContent = fmtShort(totals.revenue || 0);
            document.getElementById('kpi-ticket').textContent = fmtShort(totals.avg_ticket || 0);

            // Deltas
            if (!currentSDR) {{
                document.getElementById('delta-leads').innerHTML = fmtDelta(delta.leads || 0);
                document.getElementById('delta-mql').innerHTML = fmtDelta(delta.mql || 0);
                document.getElementById('delta-appointments').innerHTML = fmtDelta(delta.appointments || 0);
                document.getElementById('delta-revenue').innerHTML = fmtDelta(delta.revenue || 0);
            }} else {{
                document.getElementById('delta-leads').innerHTML = '';
                document.getElementById('delta-mql').innerHTML = '';
                document.getElementById('delta-appointments').innerHTML = '';
                document.getElementById('delta-revenue').innerHTML = '';
            }}

            // Insights
            renderInsights();

            // Empty state
            const chartsSection = document.getElementById('charts-section');
            if (stats.length === 0) {{
                chartsSection.innerHTML = '<div class="empty-state"><div class="icon">&#128237;</div>Nenhum dado encontrado para este periodo.<br>Verifique se ha registros na planilha.</div>';
                document.getElementById('table-body').innerHTML = '<tr><td colspan="8" style="text-align:center;color:#475569;padding:24px;">Sem dados para exibir</td></tr>';
                return;
            }}

            // Reset charts section if it was in empty state
            if (!document.getElementById('chartLeads')) {{
                chartsSection.innerHTML = `
                    <div class="chart-card"><h3>Leads, MQL e Agendamentos por SDR</h3><canvas id="chartLeads"></canvas></div>
                    <div class="chart-card"><h3>Faturamento por SDR (R$)</h3><canvas id="chartRevenue"></canvas></div>
                    <div class="chart-card full-width"><h3>Tendencia diaria: Leads x Agendamentos</h3><canvas id="chartTrend"></canvas></div>
                `;
            }}

            const labels = stats.map(s => s.name);
            const leadsData = stats.map(s => s.leads);
            const mqlData = stats.map(s => s.mql);
            const apptsData = stats.map(s => s.appointments);
            const revenueData = stats.map(s => s.revenue);

            if (chartLeads) chartLeads.destroy();
            if (chartRevenue) chartRevenue.destroy();

            const commonOpts = {{
                responsive: true,
                plugins: {{
                    legend: {{ labels: {{ color: '#94a3b8', font: {{ size: 11 }} }} }}
                }},
                scales: {{
                    x: {{ ticks: {{ color: '#64748b', font: {{ size: 11 }} }}, grid: {{ color: '#1e293b' }} }},
                    y: {{ ticks: {{ color: '#64748b' }}, grid: {{ color: '#334155' }}, beginAtZero: true }}
                }}
            }};

            chartLeads = new Chart(document.getElementById('chartLeads'), {{
                type: 'bar',
                data: {{
                    labels,
                    datasets: [
                        {{ label: 'Leads', data: leadsData, backgroundColor: '#3b82f6', borderRadius: 4 }},
                        {{ label: 'MQL', data: mqlData, backgroundColor: '#8b5cf6', borderRadius: 4 }},
                        {{ label: 'Agend.', data: apptsData, backgroundColor: '#10b981', borderRadius: 4 }}
                    ]
                }},
                options: commonOpts
            }});

            chartRevenue = new Chart(document.getElementById('chartRevenue'), {{
                type: 'bar',
                data: {{
                    labels,
                    datasets: [
                        {{ label: 'Faturamento', data: revenueData, backgroundColor: '#f59e0b', borderRadius: 4 }}
                    ]
                }},
                options: {{
                    ...commonOpts,
                    scales: {{
                        ...commonOpts.scales,
                        y: {{ ...commonOpts.scales.y, ticks: {{ color: '#64748b', callback: v => fmtShort(v) }} }}
                    }},
                    plugins: {{
                        ...commonOpts.plugins,
                        tooltip: {{ callbacks: {{ label: ctx => fmtCurrency(ctx.raw) }} }}
                    }}
                }}
            }});

            // Trend chart
            renderTrendChart(pd.trend || []);

            // Table rows
            const tbody = document.getElementById('table-body');
            let rows = stats.map((s, i) => {{
                const rowClass = s.conversion_alert ? ' class="alert-row"' : '';
                return `<tr${{rowClass}}>
                    <td class="rank-cell">${{i + 1}}</td>
                    <td>${{s.name}}</td>
                    <td>${{s.leads}}</td>
                    <td>${{s.mql}}</td>
                    <td>${{fmtPercent(s.mql_rate)}}</td>
                    <td>${{s.appointments}}</td>
                    <td>${{fmtPercent(s.conversion)}}</td>
                    <td class="revenue-cell">${{fmtCurrency(s.revenue)}}</td>
                </tr>`;
            }}).join('');

            // Totals row
            rows += `<tr class="totals-row">
                <td></td>
                <td>TOTAL</td>
                <td>${{totals.leads}}</td>
                <td>${{totals.mql}}</td>
                <td>${{fmtPercent(totals.mql_rate || 0)}}</td>
                <td>${{totals.appointments}}</td>
                <td>${{fmtPercent(totals.conversion_rate || 0)}}</td>
                <td class="revenue-cell">${{fmtCurrency(totals.revenue)}}</td>
            </tr>`;

            tbody.innerHTML = rows;

            // Sort icons
            document.querySelectorAll('th[data-col]').forEach(th => {{
                const icon = th.querySelector('.sort-icon');
                if (th.dataset.col === sortCol) {{
                    icon.textContent = sortAsc ? ' \\u25B2' : ' \\u25BC';
                }} else {{
                    icon.textContent = '';
                }}
            }});
        }}

        // Period buttons
        document.querySelectorAll('.period-btn').forEach(btn => {{
            btn.addEventListener('click', () => setPeriod(btn.dataset.period));
        }});

        // SDR filter
        document.getElementById('sdr-filter').addEventListener('change', (e) => {{
            currentSDR = e.target.value;
            render();
        }});

        // Table sort
        document.querySelectorAll('th[data-col]').forEach(th => {{
            th.addEventListener('click', () => {{
                const col = th.dataset.col;
                if (sortCol === col) {{
                    sortAsc = !sortAsc;
                }} else {{
                    sortCol = col;
                    sortAsc = col === 'name';
                }}
                render();
            }});
        }});

        render();
    </script>
</body>
</html>'''
