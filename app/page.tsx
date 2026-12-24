import { alertarErroCritico } from "@/lib/alertas";
import { categoriasPublicas, instagram, linkCategoria, loja, mapa, origem, slugCategoria } from "@/lib/loja-local";
import { cache } from "react";
import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import Image from "next/image";
import Link from "next/link";
import Catalogo from "@/components/Catalogo";
import AvisoReajuste from "@/components/AvisoReajuste";
import Manutencao from "@/components/Manutencao";
import {
  siteEmManutencao,
  horarioAberturaDoDia,
  normalizarDiasSemEntrega,
  diaSemEntrega,
} from "@/lib/site-config";
import MonitorManutencao from "@/components/MonitorManutencao";
import { supabase } from "@/lib/supabase";
import { obterProdutosMaisVendidosDaSemana } from "@/lib/resumo-sorteio";

export const dynamic = "force-dynamic";

// Apenas a ordem da vitrine pode esperar; preços e estoque seguem atualizados.
const obterRankingVitrine = unstable_cache(
  obterProdutosMaisVendidosDaSemana,
  ["ranking-vitrine-semanal-v1"],
  { revalidate: 300 }
);

type Props = { params?: Promise<{ categoria?: string | string[] }> };

const carregarCardapio = cache(async () => {
  const [
    { data: categorias, error: erroCategorias },
    { data: produtos, error: erroProdutos },
    { data: configuracoes, error: erroConfiguracoes },
    produtosMaisVendidos,
  ] = await Promise.all([
    supabase.from("categorias").select("id,nome,icone").order("nome"),
    supabase
      .from("produtos")
      .select(
        "id,categoria_id,nome,descricao,preco,estoque,imagem,destaque,promocao,tipo_venda,produto_base_id,grupo_estoque,unidades_por_venda,estoque_unidades,estoque_opcoes"
      )
      .eq("disponivel", true)
      .order("nome"),
    supabase
      .from("configuracoes")
      .select("chave,valor")
      .in("chave", [
        "tempo_entrega",
        "horario_abertura",
        "horario_fechamento",
        "somente_retirada",
        "dias_sem_entrega",
        "detalhes_essencias",
      ]),
    obterRankingVitrine().catch(() => { alertarErroCritico("catalogo_ranking"); return []; }),
  ]);

  if (erroCategorias || erroProdutos || erroConfiguracoes) {
    alertarErroCritico("catalogo_carregamento");
    throw new Error("Não foi possível carregar os produtos. Tente novamente.");
  }
  const secoes = categoriasPublicas(categorias ?? [], produtos ?? []);
  return { categorias, produtos, configuracoes, produtosMaisVendidos, secoes };
});

async function vitrine({ params }: Props = {}) {
  const chave = (await params)?.categoria;
  const dados = await carregarCardapio();
  const inicial = dados.secoes.find(c => slugCategoria(c.nome) === chave);
  return { ...dados, inicial };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  if (siteEmManutencao()) return {
    title: "Guetto Delivery", robots: { index: false, follow: false, nocache: true },
  };
  const { inicial } = await vitrine(props);
  if (!inicial && (await props.params)?.categoria) return { robots: { index: false, follow: true } };
  const nome = inicial?.nome === "Erva para Terere" ? "Erva para tereré" : inicial?.nome;
  const title = nome ? `${nome} em Paranacity | Guetto Delivery`
    : "Guetto Delivery | Distribuidora de bebidas em Paranacity";
  const description = nome
    ? `Confira a seleção de ${nome.toLowerCase()} da Guetto em Paranacity, PR. Veja preços, disponibilidade e opções de atendimento no cardápio.`
    : "Cervejas, destilados, combos, vinhos, gelo, carvão, conveniência e tabacaria em Paranacity, PR. Confira o cardápio e os preços da Guetto.";
  const url = new URL(inicial ? linkCategoria(inicial.nome) : "/", origem);
  return {
    title, description, alternates: { canonical: url },
    openGraph: { title, description, url, locale: "pt_BR", siteName: "Guetto Delivery",
      type: "website", images: ["/og-guetto-delivery.png"] },
    twitter: { card: "summary_large_image", title, description, images: ["/og-guetto-delivery.png"] },
  };
}

export default async function Home(props: Props) {
  if (siteEmManutencao()) {
    return <MonitorManutencao ativoInicial={true}><Manutencao /></MonitorManutencao>;
  }

  const { categorias, produtos, configuracoes, produtosMaisVendidos, secoes, inicial } = await vitrine(props);
  const configuracao = new Map(
    (configuracoes ?? []).map((item) => [item.chave, item.valor])
  );
  configuracao.set("horario_abertura", horarioAberturaDoDia(configuracao.get("horario_abertura") ?? ""));
  let detalhesEssencias: Record<
    string,
    Record<string, { descricao?: string; imagem?: string }>
  > = {};
  try {
    detalhesEssencias = JSON.parse(
      configuracao.get("detalhes_essencias") ?? "{}"
    );
  } catch {
    detalhesEssencias = {};
  }
  // Destaques manuais também recebem o selo de mais vendido.
  const posicaoMaisVendidos = new Map(
    produtosMaisVendidos.map((produtoId, indice) => [produtoId, indice + 1])
  );
  const produtosComDetalhes = (produtos ?? []).map((produto) => ({
    ...produto,
    detalhes_opcoes: detalhesEssencias[produto.id] ?? null,
    mais_vendido: produto.destaque || posicaoMaisVendidos.has(produto.id),
    posicao_mais_vendido: posicaoMaisVendidos.get(produto.id) ?? null,
  }));
  const categoriasMaisVendidas = Array.from(
    new Set(
      produtosMaisVendidos
        .map(
          (produtoId) =>
            produtosComDetalhes.find((produto) => produto.id === produtoId)
              ?.categoria_id
        )
        .filter((categoriaId): categoriaId is string => Boolean(categoriaId))
    )
  );
  const tempoEntrega = Number(configuracao.get("tempo_entrega")) || 20;
  const somenteRetiradaConfigurada =
    configuracao.get("somente_retirada") === "true";
  const diasSemEntrega = normalizarDiasSemEntrega(
    configuracao.get("dias_sem_entrega")
  );
  const somenteRetiradaHoje =
    somenteRetiradaConfigurada || diaSemEntrega(new Date(), diasSemEntrega);

  return (
    <MonitorManutencao ativoInicial={false}>
    <main className="min-h-screen text-white">
      <AvisoReajuste ativoInicial={
        Date.now() >= Date.parse("2026-09-30T00:00:00-03:00") &&
        Date.now() < Date.parse("2026-10-01T00:00:00-03:00")
      } />
      <section className="border-b border-white/10 px-4 py-2">
        <div
          className={`mx-auto flex max-w-[90rem] items-center justify-between gap-3 text-left sm:gap-5 sm:text-right ${
            somenteRetiradaHoje ? "" : "xl:pr-[21rem]"
          }`}
        >
          <Image
            src="/images/logo.png"
            alt="Guetto Delivery"
            width={220}
            height={220}
            sizes="(max-width: 640px) 56px, 64px"
            priority
            className="h-14 w-14 shrink-0 object-contain sm:h-16 sm:w-16"
          />
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-yellow-400 sm:text-xs">
              {somenteRetiradaHoje ? "Catálogo · compras na loja" : "Delivery"}
            </p>
            <h1 className="text-base font-black leading-tight sm:text-xl">
              Guetto Delivery em Paranacity
            </h1>
            <p className="mt-0.5 hidden text-xs text-zinc-300 sm:block">
              {somenteRetiradaHoje
                ? "Consulte nossos produtos e preços. Compras somente na loja."
              : "Escolha, monte e finalize seu pedido pelo WhatsApp."}
            </p>
          </div>
        </div>
      </section>

      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(loja).replace(/</g, "\\u003c") }} />
      <Catalogo
        categoriaInicial={inicial?.id}
        categorias={categorias ?? []}
        produtos={produtosComDetalhes}
        tempoEntrega={tempoEntrega}
        horarioAbertura={configuracao.get("horario_abertura") ?? ""}
        horarioFechamento={configuracao.get("horario_fechamento") ?? ""}
        somenteRetiradaConfigurada={somenteRetiradaConfigurada}
        diasSemEntrega={diasSemEntrega}
        categoriasMaisVendidas={categoriasMaisVendidas}
      />

      <footer
        className={`border-t border-white/10 bg-black/35 px-5 py-8 ${
          somenteRetiradaHoje ? "" : "xl:pr-[21rem]"
        }`}
      >
        <nav aria-label="Cardápio por categoria" className="mx-auto mb-7 max-w-6xl border-b border-white/10 pb-6">
          <h2 className="mb-3 font-bold text-yellow-400">Guetto Tabacaria e Distribuidora de Bebidas em Paranacity</h2>
          <div className="flex flex-wrap gap-x-5 gap-y-3 text-sm">
            {secoes.map(c => (
              <a key={c.id} href={linkCategoria(c.nome)} className="text-zinc-200 underline underline-offset-4 hover:text-yellow-300">
                {c.nome === "Erva para Terere" ? "Erva para tereré" : c.nome}
              </a>
            ))}
          </div>
        </nav>
        <div className="mx-auto grid max-w-6xl gap-6 text-sm text-zinc-300 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="font-black text-yellow-400">
              {somenteRetiradaHoje ? "Compras na loja" : "Entrega"}
            </p>
            {somenteRetiradaHoje ? (
              <p className="mt-2">
                Consulte produtos e preços. As compras são feitas presencialmente.
              </p>
            ) : (
              <>
                <p className="mt-2">
                  Paranacity, Vila Rural e Cruzeiro do Sul
                </p>
                <p>Sem taxa de entrega · respeitando o pedido mínimo</p>
              </>
            )}
          </div>
          <div>
            <p className="font-black text-yellow-400">Pagamento</p>
            <p className="mt-2">Pix, dinheiro, cartão de crédito ou débito</p>
          </div>
          <div>
            <p className="font-black text-yellow-400">Atendimento</p>
            <p className="mt-2">
              Das {configuracao.get("horario_abertura") ?? "--:--"} às{" "}
              {configuracao.get("horario_fechamento") ?? "--:--"}
            </p>
            <Link
              href="/privacidade"
              className="mt-2 inline-block font-semibold text-yellow-300 underline underline-offset-4"
            >
              Privacidade e dados
            </Link>
          </div>
          <div>
            <p className="font-black text-yellow-400">Loja física</p>
            <p className="mt-2">Rua Guilherme de Almeida, 566, Vila Progresso, Paranacity - PR</p>
            <a href={instagram} className="mt-2 block text-yellow-300 underline" target="_blank" rel="noreferrer">@guetto.tabacaria</a>
            <a
              href={mapa}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block rounded-lg border border-yellow-400/50 px-3 py-2 font-bold text-yellow-300 transition hover:bg-yellow-400/10"
            >
              Como chegar pelo Google
            </a>
          </div>
        </div>
      </footer>

    </main>
    </MonitorManutencao>
  );
}
