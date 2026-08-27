// Modo demo — este fork é a versão pública de portfólio.
//
// Não há banco nem chaves de API: todos os endpoints servem de um dataset
// sintético em memória (lib/demo/dataset.ts). A autenticação é dispensada e
// um usuário fictício de leitura é injetado, para que o link possa ser aberto
// por qualquer pessoa.
//
// Na versão de produção este valor é `false` e os mesmos endpoints consultam
// Postgres (Supabase) via a função `run_metric_sql`.

export const DEMO = true

export const DEMO_USER = {
  id: "demo-user",
  email: "visitante@orbitaedu.com.br",
  nome: "Visitante da Demo",
  apelido: "Visitante",
  role: "admin" as const,
  ativo: true,
}
