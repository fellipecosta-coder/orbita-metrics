"use client"

// Guia de utilização do chat — acessível pelo botão "?" no header.
// Linguagem amigável, exemplos concretos, sem jargão técnico.

import {
  MessageSquare,
  Sparkles,
  Mic,
  RotateCw,
  Copy,
  ThumbsUp,
  Share2,
  Pin,
  History,
  Lightbulb,
} from "lucide-react"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"

interface Props {
  onSendExample?: (text: string) => void
}

const EXAMPLES: Array<{ category: string; questions: string[] }> = [
  {
    category: "Vendas e meta",
    questions: [
      "Como está a meta do mês? Quanto falta?",
      "Quanto faturamos essa semana vs a semana passada?",
      "Quais closers estão puxando esse mês?",
    ],
  },
  {
    category: "Diagnóstico rápido",
    questions: [
      "Tem alguma coisa estranha nas métricas hoje?",
      "Por que a taxa de no-show subiu?",
      "O que mudou desde ontem?",
    ],
  },
  {
    category: "Histórico e contexto",
    questions: [
      "O que foi decidido na última abertura de sprint?",
      "Que feedback a Lívia recebeu nos últimos comitês?",
      "Qual o playbook pra lead frio?",
    ],
  },
  {
    category: "Projeção e cenário",
    questions: [
      "Forecast de receita pros próximos 30 dias",
      "Se reduzirmos no-show em 10%, quanto recupera de receita?",
    ],
  },
]

export function ChatHelpSheet({ onSendExample }: Props) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 rounded-full px-2.5 text-[11px] text-muted-foreground hover:text-foreground"
          aria-label="Como usar o chat"
        >
          <Lightbulb className="size-3.5" />
          Como usar
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-cyan-400" />
            Como usar o chat
          </SheetTitle>
          <SheetDescription className="text-[12.5px]">
            Pergunte como se fosse para o seu analista de plantão — em português,
            do jeito que você fala no dia a dia.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-7 px-4 pb-8">
          {/* Exemplos por categoria */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground/80">
              <MessageSquare className="size-3" />
              Exemplos de perguntas
            </h3>
            <p className="mb-3 text-[12px] text-muted-foreground">
              Clique em qualquer exemplo pra enviar direto.
            </p>
            <div className="space-y-3">
              {EXAMPLES.map((cat) => (
                <div key={cat.category}>
                  <div className="mb-1.5 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground/80">
                    {cat.category}
                  </div>
                  <ul className="space-y-1">
                    {cat.questions.map((q) => (
                      <li key={q}>
                        <button
                          type="button"
                          onClick={() => onSendExample?.(q)}
                          className="w-full rounded-lg border border-border/60 bg-card/40 px-3 py-1.5 text-left text-[12.5px] text-foreground/85 transition hover:border-primary/30 hover:bg-card/70 hover:text-foreground"
                        >
                          {q}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          {/* Atalhos de teclado + áudio */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground/80">
              <Mic className="size-3" />
              Como enviar
            </h3>
            <ul className="space-y-1.5 text-[12.5px] text-foreground/85">
              <Tip>
                <Kbd>Enter</Kbd> envia a pergunta.
              </Tip>
              <Tip>
                <Kbd>Shift</Kbd> + <Kbd>Enter</Kbd> quebra linha sem enviar.
              </Tip>
              <Tip>
                Toque no <Mic className="inline size-3" /> pra falar — transcreve em PT-BR.
              </Tip>
            </ul>
          </section>

          {/* Ações na resposta */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground/80">
              <ThumbsUp className="size-3" />
              No final de cada resposta
            </h3>
            <ul className="space-y-1.5 text-[12.5px] text-foreground/85">
              <Tip>
                <ThumbsUp className="inline size-3" /> / <span className="opacity-60">👎</span>{" "}
                ajuda a treinar o quanto a resposta foi útil.
              </Tip>
              <Tip>
                <Copy className="inline size-3" /> copia a resposta inteira.
              </Tip>
              <Tip>
                <RotateCw className="inline size-3" /> gera outra resposta pra mesma pergunta.
              </Tip>
            </ul>
          </section>

          {/* Histórico + compartilhar */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground/80">
              <History className="size-3" />
              Histórico e compartilhar
            </h3>
            <ul className="space-y-1.5 text-[12.5px] text-foreground/85">
              <Tip>
                A barra da esquerda lista suas conversas anteriores. Clique pra retomar.
              </Tip>
              <Tip>
                <Share2 className="inline size-3" /> &quot;Copiar link&quot; (no topo) gera um
                link que abre essa conversa.
              </Tip>
            </ul>
          </section>

          {/* Memória */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground/80">
              <Pin className="size-3" />
              Memória — fatos que ficam guardados
            </h3>
            <p className="mb-2 text-[12.5px] text-foreground/85">
              Você pode salvar fatos que o chat considera em <strong>toda</strong> conversa —
              meta de receita, time em férias, regras específicas. Exemplo:
            </p>
            <div className="rounded-lg border border-border/60 bg-card/40 px-3 py-2 text-[12px] italic text-foreground/80">
              &quot;Minha meta de receita é R$1,2M/mês. Ignore deals com ano = 1899.&quot;
            </div>
            <a
              href="/admin/memoria"
              className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
            >
              Gerenciar memória →
            </a>
          </section>

          {/* Boas práticas */}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-foreground/80">
              <Lightbulb className="size-3" />
              Dicas pra ter boas respostas
            </h3>
            <ul className="space-y-1.5 text-[12.5px] text-foreground/85">
              <Tip>
                Diga o <strong>período</strong> quando importar — &quot;mês&quot;,
                &quot;semana&quot;, &quot;últimos 30 dias&quot;.
              </Tip>
              <Tip>
                Se a resposta parou sem fechar o assunto, pergunte de volta —
                &quot;e por quê?&quot;, &quot;cava mais isso&quot;.
              </Tip>
              <Tip>
                Para análises grandes, peça explicitamente — &quot;monta uma análise
                completa&quot; ou &quot;um plano de N passos&quot;.
              </Tip>
            </ul>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Tip({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 leading-relaxed">
      <span className="mt-[7px] inline-block h-1 w-1 shrink-0 rounded-full bg-muted-foreground/60" />
      <span className="flex-1">{children}</span>
    </li>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/90">
      {children}
    </kbd>
  )
}
