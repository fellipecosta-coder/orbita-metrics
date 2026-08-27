// Eventos · FC09 + Mansão — Maio 2026.
//
// Dataset SINTÉTICO. Números fictícios em ordem de grandeza plausível,
// gerados para a demo pública — não correspondem a nenhuma operação real.
//
// Por que snapshot estático: não há feed de eventos no banco metrics ainda
// (ingressos Guru vivem na Supabase de Eventos, separada; o `hub` comercial não
// tem atribuição FC09/Mansão). Quando a fonte live existir, trocar este módulo
// por um endpoint mantendo o mesmo shape `EventosData`.
//
// PII: nomes de cliente mascarados (primeiro nome + inicial). Closers são staff.

export interface EventoProduto { produto: string; n: number; valor: number; ticket: number }
export interface EventoTipo { tipo: string; n: number; valor: number }
export interface EventoCloser { nome: string; vendas: number; valor: number; ticket: number }
export interface EventoContrato { cliente: string; produto: string; tipo: string; valor: number; closer: string }

export interface EventosData {
  evento: string
  periodo: string
  fonte: string
  total: number
  clientes: number
  ticket_medio: number
  n_closers: number
  por_produto: EventoProduto[]
  por_tipo: EventoTipo[]
  closers: EventoCloser[]
  top_contratos: EventoContrato[]
}

export const EVENTOS_MAIO_2026: EventosData = {
  evento: "FC09 + Mansão",
  periodo: "Maio 2026",
  fonte: "Dataset sintético (demo)",
  total: 5099021,
  clientes: 176,
  ticket_medio: 28972,
  n_closers: 20,
  por_produto: [
    { produto: "PDA Pro", n: 124, valor: 2784356, ticket: 22454 },
    { produto: "Aurora", n: 34, valor: 2084950, ticket: 61322 },
    { produto: "PDA Starter", n: 16, valor: 207506, ticket: 12969 },
    { produto: "AUR 2ª Cadeira", n: 2, valor: 22208, ticket: 11104 },
  ],
  por_tipo: [
    { tipo: "Nova venda", n: 131, valor: 2821277 },
    { tipo: "Ascensão AURORA", n: 30, valor: 1839274 },
    { tipo: "Renovação AURORA", n: 4, valor: 245676 },
    { tipo: "Renovação", n: 9, valor: 170585 },
    { tipo: "2ª Cadeira", n: 2, valor: 22208 },
  ],
  closers: [
    { nome: "Talita Marques", vendas: 17, valor: 740498, ticket: 43559 },
    { nome: "Helena Bracco", vendas: 22, valor: 644610, ticket: 29300 },
    { nome: "Marina Rocha", vendas: 16, valor: 457457, ticket: 28591 },
    { nome: "Águeda Dorneles", vendas: 12, valor: 440921, ticket: 36743 },
    { nome: "João Pedro Nunes", vendas: 12, valor: 361435, ticket: 30120 },
    { nome: "Tâmara Salgado", vendas: 8, valor: 313978, ticket: 39247 },
    { nome: "Larissa Vidal", vendas: 8, valor: 278756, ticket: 34844 },
    { nome: "Julia Rocha", vendas: 9, valor: 238736, ticket: 26526 },
    { nome: "Amanda Bertoldi", vendas: 6, valor: 225897, ticket: 37650 },
    { nome: "Meena Eloa", vendas: 9, valor: 208200, ticket: 23133 },
    { nome: "Tainara Custódio", vendas: 8, valor: 178624, ticket: 22328 },
    { nome: "Mayra Otero", vendas: 8, valor: 170097, ticket: 21262 },
    { nome: "Camila Kuhn", vendas: 8, valor: 160314, ticket: 20039 },
    { nome: "Ane C", vendas: 7, valor: 142686, ticket: 20384 },
    { nome: "Jamilly", vendas: 5, valor: 119923, ticket: 23985 },
    { nome: "Carol Prado", vendas: 6, valor: 118258, ticket: 19710 },
    { nome: "Isabelle Mendes", vendas: 5, valor: 90914, ticket: 18183 },
    { nome: "Beatriz Vasques", vendas: 4, valor: 79463, ticket: 19866 },
    { nome: "Bruna Antunes", vendas: 4, valor: 78283, ticket: 19571 },
    { nome: "Estefany Aragão", vendas: 2, valor: 49968, ticket: 24984 },
  ],
  top_contratos: [
    { cliente: "Aline R.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 74952, closer: "Helena Bracco" },
    { cliente: "Carla M.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 74952, closer: "Talita Marques" },
    { cliente: "Denise F.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 74952, closer: "Julia Rocha" },
    { cliente: "Elaine V.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 74952, closer: "Marina Rocha" },
    { cliente: "Flávia G.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 74952, closer: "Talita Marques" },
    { cliente: "Gisele H.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 73564, closer: "Helena Bracco" },
    { cliente: "Heloísa L.", produto: "Aurora", tipo: "Renovação AURORA", valor: 70788, closer: "Águeda Dorneles" },
    { cliente: "Ingrid N.", produto: "Aurora", tipo: "Renovação AURORA", valor: 70788, closer: "Águeda Dorneles" },
    { cliente: "Joana O.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 66855, closer: "Talita Marques" },
    { cliente: "Karina P.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 66624, closer: "Amanda Bertoldi" },
    { cliente: "Lorena Q.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 66624, closer: "Larissa Vidal" },
    { cliente: "Milena R.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 66624, closer: "Helena Bracco" },
    { cliente: "Nádia S.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 66624, closer: "Amanda Bertoldi" },
    { cliente: "Olívia T.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 64079, closer: "Helena Bracco" },
    { cliente: "Paula U.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 63386, closer: "Tâmara Salgado" },
    { cliente: "Quezia V.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 62460, closer: "João Pedro Nunes" },
    { cliente: "Rita W.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 62287, closer: "Tâmara Salgado" },
    { cliente: "Sônia X.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 61766, closer: "João Pedro Nunes" },
    { cliente: "Tânia Y.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 58527, closer: "Águeda Dorneles" },
    { cliente: "Úrsula Z.", produto: "Aurora", tipo: "Ascensão AURORA", valor: 58527, closer: "Talita Marques" },
  ],
}
