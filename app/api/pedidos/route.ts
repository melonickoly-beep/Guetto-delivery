import { alertarErroCritico } from "@/lib/alertas";
import { dividirCervejaEmEmbalagens, subtotalCerveja } from "@/lib/preco-cervejas";
import { ehSedaZomoPromocional, subtotalSedaZomo } from "@/lib/preco-sedas";
import { subtotalBeats } from "@/lib/preco-beats";
import { subtotalChocolateBis } from "@/lib/preco-bis";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  avaliarPedidoMinimo,
  avaliarPedidoMinimoLongNeck,
  ehBairroEntrega,
  ehCidadeEntrega,
  mensagemPedidoMinimo,
  mensagemPedidoMinimoLongNeck,
  type CidadeEntrega,
} from "@/lib/pedido-minimo";
import { registrarPedidoNoResumo } from "@/lib/resumo-sorteio";
import {
  diaSemEntrega,
  normalizarDiasSemEntrega,
  siteEmManutencao,
} from "@/lib/site-config";
import { COMPONENTES_COMBO_SMIRNOFF, ehComboSmirnoff } from "@/lib/combo-smirnoff";
import { COPOS_COM_CANUDO_ID, COPOS_POR_COMBO } from "@/lib/estoque-combos";
import { createHash } from "node:crypto";

type ItemRecebido = {
  produto_id?: unknown;
  quantidade?: unknown;
  escolhas_combo?: unknown;
};

type TrocoRecebido = {
  precisa_troco?: unknown;
  troco_para?: unknown;
};

const normalizar = (valor: string) =>
  valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const separarEnderecoLegado = (endereco: string) => {
  const partes = endereco.match(/^(.*?),\s*(\d[\dA-Za-z\s/-]*)$/);
  return partes
    ? { rua: partes[1].trim(), numero: partes[2].trim() }
    : { rua: endereco, numero: "" };
};

const numeroEnderecoValido = (numero: string) =>
  /^\d[\dA-Za-z\s/-]{0,19}$/.test(numero.trim());

async function recuperarRegistro(pedidoId: string, resposta: Record<string, unknown> | null) {
  const { data, error } = await supabaseAdmin.from("pedidos").select("status").eq("id", pedidoId).maybeSingle();
  if (error) throw error;
  if (!data || ["concluido", "entregue", "cancelado"].includes(data.status)) {
    return { id: pedidoId, arquivado: true };
  }
  return resposta ?? { id: pedidoId, arquivado: true };
}

async function executarPOST(request: Request) {
  const body = await request.json().catch(() => null);
  const chave = request.headers.get("Idempotency-Key") ?? "";
  if (!body || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chave)) {
    return NextResponse.json({ error: "Atualize a página para enviar seu pedido com segurança." }, { status: 400 });
  }
  const assinatura = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  const { data: tentativaAnterior, error: erroTentativa } = await supabaseAdmin
    .from("pedidos_idempotencia").select("pedido_id,assinatura,resposta").eq("chave", chave).maybeSingle();
  if (erroTentativa) {
    return NextResponse.json({ error: "Não foi possível verificar o envio. Tente novamente." }, { status: 503 });
  }
  if (tentativaAnterior) {
    if (tentativaAnterior.assinatura !== assinatura) {
      return NextResponse.json({
        codigo: "PEDIDO_JA_REGISTRADO",
        error: "Esta compra já foi registrada. Confira o pedido original antes de enviá-lo pelo WhatsApp.",
        pedido: await recuperarRegistro(tentativaAnterior.pedido_id, tentativaAnterior.resposta),
      }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(await recuperarRegistro(tentativaAnterior.pedido_id, tentativaAnterior.resposta), { status: 200 });
  }
  if (siteEmManutencao()) {
    return NextResponse.json(
      { error: "Site em manutenção. Voltamos em 01/10, às 10h, com os preços atualizados." },
      { status: 503 }
    );
  }
  const itens: ItemRecebido[] = Array.isArray(body?.itens) ? body.itens : [];
  const tipoAtendimento =
    body?.tipo_atendimento === undefined
      ? "delivery"
      : body?.tipo_atendimento === "delivery" ||
          body?.tipo_atendimento === "retirada"
        ? body.tipo_atendimento
        : "";
  const {
    data: configuracoesAtendimento,
    error: erroConfiguracaoRetirada,
  } = await supabaseAdmin
    .from("configuracoes")
    .select("chave,valor")
    .in("chave", ["somente_retirada", "dias_sem_entrega"]);

  if (erroConfiguracaoRetirada) {
    return NextResponse.json(
      { error: "Não foi possível verificar o tipo de atendimento." },
      { status: 503 }
    );
  }

  const somenteRetiradaHoje =
    configuracoesAtendimento?.find(
      (configuracao) => configuracao.chave === "somente_retirada"
    )?.valor === "true" ||
    diaSemEntrega(
      new Date(),
      normalizarDiasSemEntrega(
        configuracoesAtendimento?.find(
          (configuracao) => configuracao.chave === "dias_sem_entrega"
        )?.valor
      )
    );

  if (!tipoAtendimento) {
    return NextResponse.json(
      { error: "Tipo de atendimento inválido." },
      { status: 400 }
    );
  }

  if (somenteRetiradaHoje) {
    return NextResponse.json(
      {
        error:
          "Hoje o site está disponível apenas para consulta. As compras devem ser feitas presencialmente na loja.",
      },
      { status: 403 }
    );
  }

  if (!somenteRetiradaHoje && tipoAtendimento !== "delivery") {
    return NextResponse.json(
      { error: "Atualize a página para conferir o atendimento disponível." },
      { status: 409 }
    );
  }

  const cidadeEntrega = ehCidadeEntrega(body?.cidade_entrega)
    ? body.cidade_entrega
    : "";
  const enderecoRecebido =
    typeof body?.endereco === "string" ? body.endereco.trim() : "";
  const enderecoLegado = separarEnderecoLegado(enderecoRecebido);
  const numeroEnderecoRecebido =
    typeof body?.numero_endereco === "string"
      ? body.numero_endereco.trim()
      : "";
  const rua = numeroEnderecoRecebido
    ? enderecoRecebido
    : enderecoLegado.rua;
  const numeroEndereco = numeroEnderecoRecebido || enderecoLegado.numero;
  const endereco =
    rua && numeroEndereco ? `${rua}, ${numeroEndereco}` : enderecoRecebido;
  const bairro = typeof body?.bairro === "string" ? body.bairro.trim() : "";

  if (!cidadeEntrega || !ehBairroEntrega(cidadeEntrega, bairro)) {
    return NextResponse.json(
      { error: "Escolha um bairro válido para a área de entrega." },
      { status: 400 }
    );
  }

  const enderecoNormalizado = normalizar(endereco);
  if (
    cidadeEntrega !== "Vila Rural" &&
    (enderecoNormalizado.includes("panizza") ||
      enderecoNormalizado.includes("vila rural"))
  ) {
    return NextResponse.json(
      {
        error:
          "Endereços na Vila Rural ou atrás do Panizza devem usar a área Vila Rural.",
      },
      { status: 400 }
    );
  }

  if (
    typeof body?.cliente_nome !== "string" ||
    typeof body?.telefone !== "string" ||
    !body.cliente_nome.trim() ||
    !body.telefone.trim() ||
    rua.length < 3 ||
    !numeroEnderecoValido(numeroEndereco) ||
    !cidadeEntrega ||
    !Array.isArray(body?.pagamento) ||
    body.pagamento.length < 1 ||
    body.pagamento.length > 3 ||
    body.pagamento.some(
      (pagamento: unknown) =>
        typeof pagamento !== "string" || !pagamento.trim()
    ) ||
    itens.length === 0 ||
    itens.length > 50
  ) {
    return NextResponse.json({ error: "Dados do pedido inválidos." }, { status: 400 });
  }

  const troco: Array<TrocoRecebido | null> = Array.isArray(body?.troco)
    ? body.troco
    : [];
  const pagamentoEmDinheiroInvalido = body.pagamento.some(
    (pagamento: string, indice: number) => {
      const pagamentoNormalizado = normalizar(pagamento);
      if (!pagamentoNormalizado.startsWith("dinheiro:")) return false;

      const confirmacao = troco[indice];
      if (
        !confirmacao ||
        typeof confirmacao.precisa_troco !== "boolean"
      ) {
        return true;
      }

      return (
        confirmacao.precisa_troco &&
        (typeof confirmacao.troco_para !== "number" ||
          !Number.isFinite(confirmacao.troco_para) ||
          confirmacao.troco_para <= 0)
      );
    }
  );

  if (pagamentoEmDinheiroInvalido) {
    return NextResponse.json(
      {
        error:
          "Informe se vai precisar de troco ou não e, quando necessário, o valor para o troco.",
      },
      { status: 400 }
    );
  }

  for (const item of itens) {
    const id = typeof item.produto_id === "string" ? item.produto_id : "";
    const quantidade = Number(item.quantidade);
    if (!id || !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 100) {
      return NextResponse.json({ error: "Item do pedido inválido." }, { status: 400 });
    }
  }

  const [{ data: produtos, error: erroProdutos }, { data: categorias, error: erroCategorias }] =
    await Promise.all([
      supabaseAdmin
        .from("produtos")
        .select(
          "id,nome,descricao,preco,categoria_id,disponivel,tipo_venda,estoque,estoque_opcoes,produto_base_id,grupo_estoque,unidades_por_venda"
        ),
      supabaseAdmin.from("categorias").select("id,nome"),
    ]);

  if (erroProdutos || erroCategorias) {
    return NextResponse.json(
      { error: "Não foi possível validar o pedido." },
      { status: 500 }
    );
  }

  const produtosPorId = new Map(
    (produtos ?? []).map((produto) => [produto.id, produto])
  );
  const categoriasPorId = new Map(
    (categorias ?? []).map((categoria) => [
      categoria.id,
      normalizar(categoria.nome),
    ])
  );
  const contextoPrecos = itens.map(item => ({
    id: String(item.produto_id), quantidade: Number(item.quantidade),
  }));
  const contextoBis = itens.map(item => ({
    nome: produtosPorId.get(String(item.produto_id))?.nome ?? "",
    quantidade: Number(item.quantidade),
  }));
  const itensValidados = itens.flatMap((item, indice) => {
    const produto =
      typeof item.produto_id === "string"
        ? produtosPorId.get(item.produto_id)
        : undefined;
    if (!produto || !produto.disponivel) return [];

    const quantidade = Number(item.quantidade);
    const subtotal =
      subtotalBeats(contextoPrecos, indice) ??
      subtotalChocolateBis(contextoBis, indice) ?? (ehSedaZomoPromocional(produto.nome)
        ? subtotalSedaZomo(quantidade, Number(produto.preco))
        : subtotalCerveja(produto, quantidade, produtos ?? [], categoriasPorId.get(produto.categoria_id) ?? "",
          { itens: contextoPrecos, indice }));

    return [
      {
        produto,
        quantidade,
        subtotal,
        categoria: categoriasPorId.get(produto.categoria_id) ?? "",
      },
    ];
  });

  if (itensValidados.length !== itens.length) {
    return NextResponse.json(
      { error: "Um ou mais produtos não estão disponíveis." },
      { status: 409 }
    );
  }

  const produtosPorNome = new Map(
    (produtos ?? []).map((produto) => [normalizar(produto.nome), produto])
  );
  const consumoProdutos = new Map<string, number>();
  const consumoOpcoes = new Map<string, Map<string, number>>();
  const adicionarConsumoProduto = (produtoId: string, quantidade: number) => {
    consumoProdutos.set(
      produtoId,
      (consumoProdutos.get(produtoId) ?? 0) + quantidade
    );
  };
  const adicionarConsumoOpcao = (
    produtoId: string,
    opcao: string,
    quantidade: number
  ) => {
    const opcoesDoProduto = consumoOpcoes.get(produtoId) ?? new Map();
    opcoesDoProduto.set(
      opcao,
      (opcoesDoProduto.get(opcao) ?? 0) + quantidade
    );
    consumoOpcoes.set(produtoId, opcoesDoProduto);
  };

  for (const item of itens) {
    const produto =
      typeof item.produto_id === "string"
        ? produtosPorId.get(item.produto_id)
        : undefined;
    if (!produto) continue;

    const quantidade = Number(item.quantidade);
    const escolhas =
      item.escolhas_combo &&
      typeof item.escolhas_combo === "object" &&
      !Array.isArray(item.escolhas_combo)
        ? (item.escolhas_combo as Record<string, unknown>)
        : null;
    const nomeProduto = normalizar(produto.nome);

    if (ehComboSmirnoff(produto)) {
      if (escolhas && Object.keys(escolhas).length > 0) {
        return NextResponse.json(
          { error: "O Combo Smirnoff tem composição fixa. Adicione-o novamente ao carrinho." },
          { status: 400 }
        );
      }
      for (const componente of COMPONENTES_COMBO_SMIRNOFF) {
        if (!produtosPorId.get(componente.produtoId)?.disponivel) {
          return NextResponse.json(
            { error: "Um dos itens do Combo Smirnoff está indisponível." },
            { status: 409 }
          );
        }
        adicionarConsumoProduto(componente.produtoId, quantidade * componente.quantidade);
      }
      continue;
    }

    if (!nomeProduto.startsWith("combo ")) {
      adicionarConsumoProduto(produto.id, quantidade);

      if (produto.estoque_opcoes) {
        const sabor = escolhas?.sabor;
        if (
          typeof sabor !== "string" ||
          !sabor.trim() ||
          !(sabor in produto.estoque_opcoes)
        ) {
          return NextResponse.json(
            { error: `Escolha um sabor disponível de ${produto.nome}.` },
            { status: 400 }
          );
        }
        adicionarConsumoOpcao(produto.id, sabor, quantidade);
      }
      continue;
    }

    const energetico = escolhas?.energetico;
    const gelos = escolhas?.gelos;
    const escolhaDestilado =
      nomeProduto === "combo askov" ? escolhas?.askov : escolhas?.whisky;
    const exigeEscolhaDestilado =
      nomeProduto === "combo askov" ||
      nomeProduto === "combo gin eternity" ||
      nomeProduto === "combo jack daniels";

    if (
      typeof energetico !== "string" ||
      !energetico.trim() ||
      !Array.isArray(gelos) ||
      gelos.length !== 6 ||
      gelos.some((sabor) => typeof sabor !== "string" || !sabor.trim()) ||
      (exigeEscolhaDestilado &&
        (typeof escolhaDestilado !== "string" ||
          !escolhaDestilado.trim()))
    ) {
      return NextResponse.json(
        {
          error:
            "Monte novamente o combo escolhendo o destilado, o energético e os 6 gelos.",
        },
        { status: 400 }
      );
    }

    const produtoEnergetico = produtosPorNome.get(
      normalizar(`Furioso 2L - ${energetico}`)
    );
    const produtoGelo = produtosPorNome.get("gelo de sabor");
    if (!produtoEnergetico?.disponivel || !produtoGelo?.disponivel) {
      return NextResponse.json(
        { error: "Um dos itens escolhidos para o combo está indisponível." },
        { status: 409 }
      );
    }

    adicionarConsumoProduto(produtoEnergetico.id, quantidade);
    const coposComCanudo = produtosPorId.get(COPOS_COM_CANUDO_ID);
    if (!coposComCanudo?.disponivel) {
      return NextResponse.json(
        { error: "Os copos com canudo do combo estão indisponíveis." },
        { status: 409 }
      );
    }
    adicionarConsumoProduto(coposComCanudo.id, quantidade * COPOS_POR_COMBO);
    adicionarConsumoProduto(produtoGelo.id, quantidade * gelos.length);
    for (const sabor of gelos as string[]) {
      if (
        produtoGelo.estoque_opcoes &&
        !(sabor in produtoGelo.estoque_opcoes)
      ) {
        return NextResponse.json(
          { error: `O gelo de ${sabor} está indisponível.` },
          { status: 409 }
        );
      }
      if (produtoGelo.estoque_opcoes) {
        adicionarConsumoOpcao(produtoGelo.id, sabor, quantidade);
      }
    }

    if (nomeProduto === "combo askov") {
      const vodka = produtosPorNome.get(
        normalizar(`Askov 1L - ${String(escolhaDestilado)}`)
      );
      if (!vodka?.disponivel) {
        return NextResponse.json(
          { error: `A Askov ${String(escolhaDestilado)} está indisponível.` },
          { status: 409 }
        );
      }
      adicionarConsumoProduto(vodka.id, quantidade);
    } else if (produto.produto_base_id) {
      const base = produtosPorId.get(produto.produto_base_id);
      if (!base?.disponivel) {
        return NextResponse.json(
          { error: `O destilado de ${produto.nome} está indisponível.` },
          { status: 409 }
        );
      }
      adicionarConsumoProduto(base.id, quantidade);
      if (base.estoque_opcoes) {
        const opcao = String(escolhaDestilado ?? "");
        if (!opcao || !(opcao in base.estoque_opcoes)) {
          return NextResponse.json(
            { error: `Escolha um sabor disponível de ${base.nome}.` },
            { status: 409 }
          );
        }
        adicionarConsumoOpcao(base.id, opcao, quantidade);
      }
    } else {
      adicionarConsumoProduto(produto.id, quantidade);
    }
  }

  for (const [produtoId, quantidade] of consumoProdutos) {
    const produto = produtosPorId.get(produtoId);
    if (!produto || produto.estoque < quantidade) {
      return NextResponse.json(
        { error: `Estoque insuficiente para ${produto?.nome ?? "um dos itens"}.` },
        { status: 409 }
      );
    }
  }

  for (const [produtoId, opcoes] of consumoOpcoes) {
    const produto = produtosPorId.get(produtoId);
    for (const [opcao, quantidade] of opcoes) {
      if ((produto?.estoque_opcoes?.[opcao] ?? 0) < quantidade) {
        return NextResponse.json(
          { error: `Estoque insuficiente para ${produto?.nome ?? "item"} ${opcao}.` },
          { status: 409 }
        );
      }
    }
  }

  const itensParaPedidoMinimo = itensValidados.map((item) => ({
    categoria: item.categoria,
    tipoVenda: item.produto.tipo_venda,
    nome: item.produto.nome,
    descricao: item.produto.descricao,
    subtotal: item.subtotal,
    quantidade: item.quantidade,
  }));
  const avaliacaoPedidoMinimo = avaliarPedidoMinimo(
    itensParaPedidoMinimo,
    cidadeEntrega as CidadeEntrega
  );

  if (!avaliacaoPedidoMinimo.atingido) {
    return NextResponse.json(
      {
        error: mensagemPedidoMinimo(
          avaliacaoPedidoMinimo,
          cidadeEntrega as CidadeEntrega
        ),
      },
      { status: 400 }
    );
  }

  const avaliacaoPedidoMinimoLongNeck = avaliarPedidoMinimoLongNeck(
    itensParaPedidoMinimo,
    cidadeEntrega as CidadeEntrega
  );

  if (!avaliacaoPedidoMinimoLongNeck.atingido) {
    return NextResponse.json(
      {
        error: mensagemPedidoMinimoLongNeck(avaliacaoPedidoMinimoLongNeck),
      },
      { status: 400 }
    );
  }

  const quantidadeGarrafas300 = itensValidados
    .filter((item) => normalizar(item.produto.nome).includes("garrafa 300ml"))
    .reduce((total, item) => total + item.quantidade, 0);

  if (quantidadeGarrafas300 > 0 && quantidadeGarrafas300 < 10) {
    return NextResponse.json(
      {
        error:
          "O pedido mínimo para cervejas em garrafa de 300 ml é de 10 unidades.",
      },
      { status: 400 }
    );
  }

  if (quantidadeGarrafas300 > 0 && body?.vasilhame_confirmado !== true) {
    return NextResponse.json(
      {
        error:
          "Confirme que o vasilhame é obrigatório e não está incluso no pedido.",
      },
      { status: 400 }
    );
  }

  const totalServidor = itensValidados.reduce((soma, item) => soma + item.subtotal, 0);
  if (typeof body.total_esperado !== "number" || !Number.isFinite(body.total_esperado) ||
      Math.round(body.total_esperado * 100) !== Math.round(totalServidor * 100)) {
    return NextResponse.json({ error: "Os preços mudaram. Atualize o catálogo e revise o pedido." }, { status: 409 });
  }
  const { data: pedidoConferido, error } = await supabaseAdmin.rpc("criar_pedido_conferido", {
    p_total: body.total_esperado,
    p_chave: chave,
    p_assinatura: assinatura,
    p_cliente_nome: body.cliente_nome,
    p_telefone: body.telefone,
    p_endereco: `${endereco} — Bairro: ${bairro}`,
    p_referencia: typeof body.referencia === "string" ? body.referencia : "",
    p_itens: itens.flatMap((item) => {
      const produto = produtosPorId.get(String(item.produto_id))!;
      return dividirCervejaEmEmbalagens(
        produto, Number(item.quantidade), produtos ?? [],
        categoriasPorId.get(produto.categoria_id) ?? ""
      ).map((parte) => ({ ...item, produto_id: parte.produto.id, quantidade: parte.quantidade }));
    }),
    p_pagamento: Array.isArray(body.pagamento) ? body.pagamento.slice(0, 3) : [],
    p_tempo_entrega: Number(body.tempo_entrega) || 20,
    p_observacao: typeof body.observacao === "string" ? body.observacao : "",
  });

  if (error) {
    const conflito = /estoque insuficiente|produto indisponível|tentativa já pertence|preços mudaram/i.test(error.message);
    return NextResponse.json(
      { error: conflito ? error.message : "Não foi possível registrar o pedido." },
      { status: conflito ? 409 : 500 }
    );
  }

  try {
    await registrarPedidoNoResumo(String(pedidoConferido.id));
  } catch (erroResumo) {
    alertarErroCritico("pedido_resumo");
    console.error("Falha no resumo:", erroResumo instanceof Error ? erroResumo.name : "erro");
  }

  return NextResponse.json(pedidoConferido, { status: 201 });
}

export async function POST(...args: Parameters<typeof executarPOST>) {
  try {
    const resposta = await executarPOST(...args);
    if (resposta.status >= 500) alertarErroCritico("pedido_post", resposta.status);
    return resposta;
  } catch {
    alertarErroCritico("pedido_post_excecao");
    return NextResponse.json({ error: "Não foi possível confirmar a operação. Atualize ou tente novamente com os mesmos dados." }, { status: 503 });
  }
}

// A chave aleatória funciona como capacidade de recuperação; nunca retorna dados pessoais.
export async function GET(request: Request) {
  const chave = request.headers.get("Idempotency-Key") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chave)) return NextResponse.json({ error: "Chave inválida" }, { status: 400 });
  try {
    const { data, error } = await supabaseAdmin.from("pedidos_idempotencia").select("pedido_id,resposta").eq("chave", chave).maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "Ainda não localizamos a confirmação. Tente confirmar novamente: a mesma chave será mantida." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(await recuperarRegistro(data.pedido_id, data.resposta), { headers: { "Cache-Control": "no-store" } });
  } catch {
    alertarErroCritico("pedido_recuperacao");
    return NextResponse.json({ error: "Consulta indisponível. Tente novamente." }, { status: 503 });
  }
}
