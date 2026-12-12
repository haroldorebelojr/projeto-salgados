// Dados que o sistema precisa para abrir: parâmetros, primeiro gestor e catálogo de produtos.
import { gerarHash } from './auth.js';
import { q, tx } from './db.js';
import { lancarFichas } from './fichas.js';
import { lancarPrecos, lancarSugeridos } from './precos.js';

const PARAMETROS: [string, string, string][] = [
  ['salgados_por_pessoa', '12', 'Salgados por convidado no cálculo dos kits festa'],
  ['validade_congelado_dias', '90', 'Validade interna do congelado a −18 °C, em dias'],
  ['limite_evento_grande', '500', 'Pedido acima desta quantidade é tratado como evento grande'],
  ['antecedencia_evento_dias', '7', 'Antecedência mínima para evento grande, em dias'],
  ['meta_perda_pct', '3', 'Meta de perda total sobre o produzido, em %'],
  ['margem_desejada_pct', '30', 'Margem desejada sobre o preço de venda, em %'],
  ['taxa_pagamento_pct', '0', 'Taxa do meio de pagamento (PagSeguro), em % — preencher'],
  ['taxa_ifood_pct', '0', 'Comissão do iFood, em % — preencher'],
  ['imposto_pct', '0', 'Imposto sobre a venda, em % — preencher'],
  ['custo_fritura_cento', '0', 'Custo de fritar um cento, em R$ (óleo e gás), para o pedido entregue frito — preencher'],
  ['producao_prevista_kg_mes', '0', 'Produção prevista no mês, em kg de salgado (500 centos de 20 g = 1.000 kg) — preencher'],
  ['n8n_webhook_url', '', 'Endereço do webhook do n8n que envia as listas de compras por WhatsApp'],
  ['n8n_webhook_pedidos', '', 'Endereço do webhook do n8n que notifica o cliente quando o pedido é confirmado ou expedido'],
  ['n8n_token', '', 'Senha combinada com o n8n (vai no cabeçalho X-Salgados-Token)'],
  ['whatsapp_equipe_compras', '', 'Celulares da equipe que recebem as listas de compras: DDD + número, separados por vírgula'],
];

const TAMANHOS = { P: { peso: 12, bico: 1 }, M: { peso: 20, bico: 2 }, G: { peso: 100, bico: 4 } } as const;

// Catálogo do documento (seção 3). ordem: do recheio mais suave ao mais forte, para a fila sequencial.
// Ativos na estreia, conforme a sugestão do documento: 5 primeiros Padrão e 3 primeiros Nobres, tamanho M.
const CATALOGO: { nome: string; cod: string; cat: 'padrao' | 'nobre'; formato: string; tam: string; ordem: number; alerg?: boolean; estreia?: boolean }[] = [
  { nome: 'Coxinha de frango', cod: 'CX', cat: 'padrao', formato: 'Gota', tam: 'PMG', ordem: 2, estreia: true },
  { nome: 'Bolinha de queijo', cod: 'BQ', cat: 'padrao', formato: 'Circular', tam: 'PM', ordem: 1, estreia: true },
  { nome: 'Risole de presunto e queijo', cod: 'RP', cat: 'padrao', formato: 'Travesseiro', tam: 'PMG', ordem: 3, estreia: true },
  { nome: 'Croquete de carne', cod: 'CR', cat: 'padrao', formato: 'Circular alongado', tam: 'PM', ordem: 4, estreia: true },
  { nome: 'Enroladinho de salsicha', cod: 'ES', cat: 'padrao', formato: 'Circular alongado', tam: 'MG', ordem: 5, estreia: true },
  { nome: 'Quibe tradicional', cod: 'QB', cat: 'padrao', formato: 'Gota', tam: 'PMG', ordem: 4 },
  { nome: 'Travesseirinho de pizza', cod: 'TP', cat: 'padrao', formato: 'Travesseiro', tam: 'PM', ordem: 3 },
  { nome: 'Empada de frango', cod: 'EF', cat: 'padrao', formato: 'Forminha', tam: 'MG', ordem: 2 },
  { nome: 'Empada de camarão', cod: 'EC', cat: 'padrao', formato: 'Forminha', tam: 'MG', ordem: 6, alerg: true },
  { nome: 'Coxinha de frango com requeijão cremoso', cod: 'CQ', cat: 'nobre', formato: 'Gota', tam: 'PMG', ordem: 2, estreia: true },
  { nome: 'Risole de camarão', cod: 'RC', cat: 'nobre', formato: 'Travesseiro', tam: 'PM', ordem: 6, alerg: true, estreia: true },
  { nome: 'Coxinha de caranguejo', cod: 'CC', cat: 'nobre', formato: 'Gota', tam: 'PM', ordem: 7, alerg: true, estreia: true },
  { nome: 'Bolinho de bacalhau', cod: 'BB', cat: 'nobre', formato: 'Circular alongado', tam: 'PM', ordem: 8, alerg: true },
  { nome: 'Coxinha de pato no tucupi com jambu', cod: 'CP', cat: 'nobre', formato: 'Gota', tam: 'MG', ordem: 4 },
  { nome: 'Bolinha de queijo do Marajó', cod: 'BM', cat: 'nobre', formato: 'Circular', tam: 'PM', ordem: 1 },
];

export async function semear() {
  for (const [chave, valor, descricao] of PARAMETROS) {
    await q(`insert into parametro (chave, valor, descricao) values ($1,$2,$3) on conflict (chave) do nothing`, [chave, valor, descricao]);
  }

  const [{ n }] = await q<{ n: number }>(`select count(*)::int as n from usuario where perfil = 'gestor'`);
  if (n === 0) {
    const email = process.env.GESTOR_EMAIL;
    const senha = process.env.GESTOR_SENHA;
    if (!email || !senha || senha.length < 8) {
      throw new Error('Defina GESTOR_EMAIL e GESTOR_SENHA (mínimo de 8 caracteres) para criar o primeiro gestor.');
    }
    await q(`insert into usuario (nome, perfil, email, senha_hash) values ($1,'gestor',$2,$3)`,
      [process.env.GESTOR_NOME ?? 'Gestor', email.toLowerCase(), gerarHash(senha)]);
    console.log(`gestor criado: ${email}`);
  }

  const [{ p }] = await q<{ p: number }>(`select count(*)::int as p from produto`);
  if (p === 0) {
    for (const c of CATALOGO) {
      for (const t of c.tam.split('') as (keyof typeof TAMANHOS)[]) {
        await q(
          `insert into produto (nome, categoria, tamanho, peso_g, formato, bico, alergenico, ordem_recheio, codigo, ativo)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [c.nome, c.cat, t, TAMANHOS[t].peso, c.formato, c.formato === 'Forminha' ? null : TAMANHOS[t].bico,
            !!c.alerg, c.ordem, `${c.cod}${t}`, !!c.estreia && t === 'M']);
      }
    }
    console.log('catálogo de produtos criado');
  }

  await tx(lancarFichas);
  await tx(lancarPrecos);
  await tx(lancarSugeridos);
}
