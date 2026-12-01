import { hojeLocalISO } from "./dataLocal";
import { modeloColagem } from "./colagemResumoHelper";
import { calcularMetrosPedido } from "./metrosHelper";
import {
  contabilizaNaColagem,
  contabilizaNaPerfilagem,
  jaPerfilada,
  maquinaDoModeloTelha,
  maquinaPerfilagemDaOp,
  normalizarNomeMaquina,
  velocidadeAmostraValida,
} from "./regrasEtapasTelhas";

const DIA_MS = 86400000;

/** Jornada real do galpão: Segunda a Sexta, 8h por dia útil. */
export const HORAS_POR_DIA_UTIL = 8;

/** Versão do snapshot de HistoricoRitmoTelhas esperada pelo frontend. */
export const VERSAO_SNAPSHOT_RITMO = 2;

/** Mínimo de amostras válidas na filial antes de cair no consolidado global da fábrica. */
export const MIN_AMOSTRAS_VELOCIDADE_FILIAL = 5;

/** Máquina por onde o modelo de telha passa na perfilagem. */
export function maquinaDoModelo(label) {
  return maquinaDoModeloTelha(label);
}

/** Converte "yyyy-MM-dd" em Date local no meio-dia (evita salto de fuso). */
export function dataDeISO(iso) {
  const [ano, mes, dia] = String(iso || "").slice(0, 10).split("-").map(Number);
  return new Date(ano || 1970, (mes || 1) - 1, dia || 1, 12, 0, 0);
}

export function isoDeData(data) {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

/** Primeiro dia do mês anterior. */
export function inicioMesAnterior(hojeISO = hojeLocalISO()) {
  const d = dataDeISO(hojeISO);
  return isoDeData(new Date(d.getFullYear(), d.getMonth() - 1, 1, 12, 0, 0));
}

/** Janela do histórico de ritmo: os últimos 20 dias úteis (seg–sex). */
export const DIAS_HISTORICO = 20;

// Feriados nacionais de data fixa (a fábrica não produz neles)
const FERIADOS_FIXOS = ["01-01", "21-04", "01-05", "07-09", "12-10", "02-11", "15-11", "20-11", "25-12"];

export function ehFeriado(data) {
  const mmdd = `${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
  return FERIADOS_FIXOS.includes(mmdd);
}

/** Dias úteis reais da fábrica: Segunda a Sexta (exclui sábado, domingo e feriados). */
export function ehDiaUtil(data) {
  const dow = data.getDay();
  return dow !== 0 && dow !== 6 && !ehFeriado(data);
}

/** Primeiro dia da janela: o 20º dia útil (seg–sex) contando de hoje para trás. */
export function inicioJanelaRitmo(hojeISO = hojeLocalISO(), dias = DIAS_HISTORICO) {
  const lista = ultimosDiasUteis(hojeISO, dias);
  return lista[lista.length - 1] || hojeISO;
}

/** Dias úteis (seg–sex) entre duas datas, inclusive nas pontas. */
export function contarDiasUteis(inicioISO, fimISO) {
  const fim = dataDeISO(fimISO);
  const cursor = dataDeISO(inicioISO);
  let total = 0;
  while (cursor <= fim) {
    if (ehDiaUtil(cursor)) total += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return total;
}

/** Avança N dias úteis (seg–sex) a partir de uma data. */
export function adicionarDiasUteis(iso, quantidade) {
  const cursor = dataDeISO(iso);
  let restantes = Math.max(0, Math.ceil(Number(quantidade) || 0));
  while (restantes > 0) {
    cursor.setDate(cursor.getDate() + 1);
    if (ehDiaUtil(cursor)) restantes -= 1;
  }
  return isoDeData(cursor);
}

/** Lista os últimos N dias úteis (seg–sex, do mais recente para o mais antigo). */
export function ultimosDiasUteis(hojeISO, quantidade) {
  const cursor = dataDeISO(hojeISO);
  const dias = [];
  while (dias.length < quantidade) {
    if (ehDiaUtil(cursor)) dias.push(isoDeData(cursor));
    cursor.setDate(cursor.getDate() - 1);
  }
  return dias;
}

/**
 * Agrupa as OPs perfiladas e coladas por dia e por unidade.
 * - Perfilagem: conta OPs que realmente puxaram chapa (exclui colagem_final),
 *   usando data_perfilacao || data_finalizacao (inclui OPs em aguardando_colagem ou na CUMEEIRA).
 * - Colagem: conta OPs finalizadas que passam pela colagem (deduplicando tríade de Bandeja),
 *   usando data_finalizacao.
 */
export function agregarDias(pedidosHistorico = [], opcoes = {}) {
  const { hoje = hojeLocalISO() } = opcoes;
  const inicioISO = opcoes.inicioISO || inicioJanelaRitmo(hoje);
  const mapa = {};

  const obterDia = (data, unidade) => {
    const chave = `${data}|${unidade}`;
    return mapa[chave] || (mapa[chave] = { data, unidade, metros: 0, metros_colagem: 0, maquinas: {} });
  };

  (pedidosHistorico || []).forEach((p) => {
    if (!p || p.status === "cancelado") return;
    const m = calcularMetrosPedido(p);
    if (!(m > 0)) return;
    const unidade = String(p.unidade || "").trim() || "—";

    // 1. Produção real de perfilagem
    const perfilou = p.status === "finalizado" || jaPerfilada(p);
    if (perfilou && contabilizaNaPerfilagem(p)) {
      const dataPerf = String(p.data_perfilacao || p.data_finalizacao || "").slice(0, 10);
      if (dataPerf && dataPerf >= inicioISO && dataPerf <= hoje) {
        const dia = obterDia(dataPerf, unidade);
        dia.metros += m;
        const maqPerf = maquinaPerfilagemDaOp(p);
        if (maqPerf && maqPerf !== "COLAGEM") {
          dia.maquinas[maqPerf] = (dia.maquinas[maqPerf] || 0) + m;
        }
      }
    }

    // 2. Produção real de colagem
    if (p.status === "finalizado" && modeloColagem(p) && contabilizaNaColagem(p)) {
      const dataCol = String(p.data_finalizacao || "").slice(0, 10);
      if (dataCol && dataCol >= inicioISO && dataCol <= hoje) {
        const dia = obterDia(dataCol, unidade);
        dia.metros_colagem += m;
        dia.maquinas.COLAGEM = (dia.maquinas.COLAGEM || 0) + m;
      }
    }
  });

  return Object.values(mapa).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
}

/** Junta os dias de várias unidades em um único dia (soma metros e máquinas). */
export function mesclarDias(dias = []) {
  const mapa = {};
  (dias || []).forEach((d) => {
    if (!d || !d.data) return;
    const dia =
      mapa[d.data] || (mapa[d.data] = { data: d.data, unidade: "todas", metros: 0, metros_colagem: 0, maquinas: {} });
    dia.metros += Number(d.metros) || 0;
    dia.metros_colagem += Number(d.metros_colagem) || 0;
    Object.entries(d.maquinas || {}).forEach(([nome, valor]) => {
      const maq = normalizarNomeMaquina(nome) || nome;
      dia.maquinas[maq] = (dia.maquinas[maq] || 0) + (Number(valor) || 0);
    });
  });
  return Object.values(mapa);
}

function mediaMelhoresDias(metrosPorData) {
  const valores = Object.values(metrosPorData || {})
    .filter((v) => v > 0)
    .sort((a, b) => b - a);
  if (valores.length === 0) return 0;
  const top = Math.max(1, Math.ceil(valores.length * 0.2));
  return valores.slice(0, top).reduce((total, v) => total + v, 0) / top;
}

/**
 * Ritmo real de produção medido nos dias úteis com apontamento efetivo (seg–sex, jornada 8h).
 */
export function calcularRitmoDeDias(dias = [], opcoes = {}) {
  const { hoje = hojeLocalISO() } = opcoes;
  const inicioISO = opcoes.inicioISO || inicioJanelaRitmo(hoje);
  const janelaDias = Math.max(
    1,
    Math.round((dataDeISO(hoje).getTime() - dataDeISO(inicioISO).getTime()) / DIA_MS) + 1
  );

  let metros = 0;
  let metrosColagem = 0;
  const metrosPorData = {};
  const colagemPorData = {};
  const maquinaPorData = {};

  (dias || []).forEach((d) => {
    if (!d || !d.data || d.data < inicioISO || d.data > hoje) return;
    const m = Number(d.metros) || 0;
    const mc = Number(d.metros_colagem) || 0;
    metros += m;
    metrosColagem += mc;
    if (m > 0) metrosPorData[d.data] = (metrosPorData[d.data] || 0) + m;
    if (mc > 0) colagemPorData[d.data] = (colagemPorData[d.data] || 0) + mc;
    Object.entries(d.maquinas || {}).forEach(([nome, valor]) => {
      const maq = normalizarNomeMaquina(nome) || nome;
      const v = Number(valor) || 0;
      if (v <= 0) return;
      if (!maquinaPorData[maq]) maquinaPorData[maq] = {};
      maquinaPorData[maq][d.data] = (maquinaPorData[maq][d.data] || 0) + v;
    });
  });

  const diasUteis = Math.max(1, contarDiasUteis(inicioISO, hoje));
  const dias7 = ultimosDiasUteis(hoje, 7);
  const dias7ComProd = dias7.filter((dia) => (metrosPorData[dia] || 0) > 0);
  const metros7 = dias7ComProd.reduce((total, dia) => total + (metrosPorData[dia] || 0), 0);

  const diasComRegistro = Object.keys(metrosPorData).length;
  const diasComColagem = Object.keys(colagemPorData).length;
  const diasTrabalhados = Math.max(1, diasComRegistro);
  const diasTrabalhadosColagem = Math.max(1, diasComColagem);

  const maquinas = {};
  Object.entries(maquinaPorData).forEach(([nome, porData]) => {
    const total = Object.values(porData).reduce((soma, v) => soma + v, 0);
    const diasMaq = Math.max(1, Object.keys(porData).length);
    const metrosDia = total / diasMaq;
    maquinas[nome] = {
      nome,
      metros: total,
      metrosPorDiaTrabalhado: metrosDia,
      metrosPorHora: metrosDia / HORAS_POR_DIA_UTIL,
      diasComProducao: diasMaq,
      capacidade: mediaMelhoresDias(porData),
    };
  });
  const porMaquina = Object.values(maquinas).sort(
    (a, b) => b.metrosPorDiaTrabalhado - a.metrosPorDiaTrabalhado
  );

  const metrosPorDiaTrabalhado = diasComRegistro > 0 ? metros / diasTrabalhados : 0;
  const colagemPorDiaTrabalhado = diasComColagem > 0 ? metrosColagem / diasTrabalhadosColagem : 0;

  return {
    maquinas,
    porMaquina,
    hoje,
    inicioISO,
    janelaDias,
    diasUteis,
    diasComRegistro,
    metros,
    diasTrabalhados: diasComRegistro,
    diasTrabalhadosColagem: diasComColagem,
    metrosPorDiaTrabalhado,
    metrosPorHora: metrosPorDiaTrabalhado / HORAS_POR_DIA_UTIL,
    metrosPorDiaUtil: metros / diasUteis,
    metrosPorDiaCorrido: metros / janelaDias,
    metrosColagem,
    colagemPorDiaTrabalhado,
    colagemPorHora: colagemPorDiaTrabalhado / HORAS_POR_DIA_UTIL,
    colagemPorDiaUtil: metrosColagem / diasUteis,
    ritmo7: dias7ComProd.length > 0 ? metros7 / dias7ComProd.length : 0,
    diasComRegistro7: dias7ComProd.length,
    diasComColagem,
    capacidadePerfilagem: mediaMelhoresDias(metrosPorData),
    capacidadeColagem: mediaMelhoresDias(colagemPorData),
  };
}

/** Atalho: calcula o ritmo direto a partir das OPs do histórico. */
export function calcularRitmo(pedidosHistorico = [], opcoes = {}) {
  return calcularRitmoDeDias(agregarDias(pedidosHistorico, opcoes), opcoes);
}

function acumularVelocidade(mapa, nome, metros, seg) {
  const b = mapa[nome] || (mapa[nome] = { nome, metros: 0, horas: 0, amostras: 0 });
  b.metros += metros;
  b.horas += seg / 3600;
  b.amostras += 1;
}

function finalizarListaVelocidades(mapa) {
  return Object.values(mapa)
    .filter((b) => b.horas > 0 && b.amostras > 0)
    .map((b) => {
      const mh = +(b.metros / b.horas).toFixed(1);
      return {
        nome: b.nome,
        metros: Math.round(b.metros),
        horas: +b.horas.toFixed(2),
        amostras: b.amostras,
        metros_por_hora: mh,
        // Alias mantido para retrocompatibilidade com snapshots/consumidores antigos
        mediana_m_h: mh,
      };
    })
    .sort((a, b) => b.metros - a.metros);
}

/**
 * Velocidade real saneada de cada máquina (Σ metros válidos ÷ Σ horas válidas rodando).
 * - Separa tempo de perfilagem (tempo_producao_seg -> maquina_origem/maquina)
 *   do tempo de colagem (tempo_colagem_seg -> COLAGEM, sem fallback para tempo de perfilagem).
 * - Filtra outliers físicos de cronômetro (< 60s, > 12h, < 5 m/h, > 350 m/h perfiladeira / > 200 m/h colagem).
 * - Retorna consolidado global e separado por unidade (filial).
 */
export function medirVelocidadesPorUnidade(pedidosHistorico = []) {
  const global = {};
  const porUnidade = {};

  (pedidosHistorico || []).forEach((p) => {
    if (!p || p.status === "cancelado") return;
    const metros = calcularMetrosPedido(p);
    if (!(metros > 0)) return;
    const unidade = String(p.unidade || "").trim() || "—";
    const mapaUnid = porUnidade[unidade] || (porUnidade[unidade] = {});

    // 1. Perfiladeira (inclui OPs finalizadas e OPs já perfiladas aguardando colagem/cumeeira)
    if (contabilizaNaPerfilagem(p) && (p.status === "finalizado" || jaPerfilada(p))) {
      const maqPerf = maquinaPerfilagemDaOp(p);
      const segPerf = Number(p.tempo_producao_seg) || 0;
      if (maqPerf && maqPerf !== "COLAGEM" && maqPerf !== "OUTRAS" && velocidadeAmostraValida(metros, segPerf, false)) {
        acumularVelocidade(global, maqPerf, metros, segPerf);
        acumularVelocidade(mapaUnid, maqPerf, metros, segPerf);
      }
    }

    // 2. Colagem (usa exclusivamente tempo_colagem_seg)
    if (p.status === "finalizado" && modeloColagem(p) && contabilizaNaColagem(p)) {
      const segCol = Number(p.tempo_colagem_seg) || 0;
      if (velocidadeAmostraValida(metros, segCol, true)) {
        acumularVelocidade(global, "COLAGEM", metros, segCol);
        acumularVelocidade(mapaUnid, "COLAGEM", metros, segCol);
      }
    }
  });

  const porUnidadeFinal = {};
  Object.entries(porUnidade).forEach(([u, mapa]) => {
    porUnidadeFinal[u] = finalizarListaVelocidades(mapa);
  });

  return {
    global: finalizarListaVelocidades(global),
    porUnidade: porUnidadeFinal,
  };
}

/** Atalho compatível: retorna a lista de velocidades para uma filial (ou global). */
export function medirVelocidadesMaquinas(pedidosHistorico = [], opcoes = {}) {
  const { global, porUnidade } = medirVelocidadesPorUnidade(pedidosHistorico);
  const filial = String(opcoes.unidade || "").trim();
  if (!filial || filial.toLowerCase() === "todas") return global;
  return selecionarVelocidadesParaFilial(global, porUnidade, filial);
}

/**
 * Seleciona a velocidade saneada da filial por máquina; se a filial tiver poucas amostras
 * (< MIN_AMOSTRAS_VELOCIDADE_FILIAL), usa a velocidade global da fábrica como referência.
 */
export function selecionarVelocidadesParaFilial(medidasGlobal = [], medidasPorUnidade = {}, unidade = "") {
  const filial = String(unidade || "").trim();
  if (!filial || filial.toLowerCase() === "todas") {
    return (medidasGlobal || []).map((m) => ({ ...m, origemVelocidade: "fabrica" }));
  }

  const listaFilial = medidasPorUnidade?.[filial] || [];
  const mapaFilial = {};
  listaFilial.forEach((m) => {
    const nome = normalizarNomeMaquina(m?.nome) || m?.nome;
    if (nome) mapaFilial[nome] = m;
  });

  const mapaGlobal = {};
  (medidasGlobal || []).forEach((m) => {
    const nome = normalizarNomeMaquina(m?.nome) || m?.nome;
    if (nome) mapaGlobal[nome] = m;
  });

  const nomes = new Set([...Object.keys(mapaFilial), ...Object.keys(mapaGlobal)]);
  return Array.from(nomes).map((nome) => {
    const f = mapaFilial[nome];
    const g = mapaGlobal[nome];
    if (f && (Number(f.amostras) || 0) >= MIN_AMOSTRAS_VELOCIDADE_FILIAL) {
      return { ...f, nome, origemVelocidade: "filial" };
    }
    if (g) {
      return { ...g, nome, origemVelocidade: f ? "fabrica" : "fabrica" };
    }
    return { ...f, nome, origemVelocidade: "filial" };
  });
}

/** Junta a velocidade saneada (m/h) das máquinas ao ritmo calculado pelos dias. */
export function aplicarVelocidadesMaquinas(ritmo = {}, medidas = []) {
  const mapa = { ...(ritmo.maquinas || {}) };
  (medidas || []).forEach((m) => {
    const nome = normalizarNomeMaquina(m?.nome) || String(m?.nome || "").trim();
    const mH = Number(m?.metros_por_hora) || Number(m?.mediana_m_h) || 0;
    if (!nome || mH <= 0) return;
    const base =
      mapa[nome] || { nome, metros: 0, metrosPorDiaTrabalhado: 0, metrosPorHora: 0, diasComProducao: 0, capacidade: 0 };
    mapa[nome] = {
      ...base,
      metrosPorHoraMedido: mH,
      metrosPorDiaVelocidade: mH * HORAS_POR_DIA_UTIL,
      amostrasTempo: Number(m.amostras) || 0,
      origemVelocidade: m.origemVelocidade || "fabrica",
    };
  });
  return {
    ...ritmo,
    maquinas: mapa,
    porMaquina: Object.values(mapa).sort((a, b) => b.metrosPorDiaTrabalhado - a.metrosPorDiaTrabalhado),
  };
}

/**
 * Fila de colagem dia a dia (somente dias úteis seg–sex): quanto entra da perfilagem
 * (somente a fração dos metros ainda a perfilar que exigem colagem) e quanto sai da colagem.
 * A fila nunca fica negativa: a colagem só cola o que já está perfilado.
 */
export function simularFilaColagem({
  prontos = 0,
  aPerfilar = 0,
  ritmoPerfilagem = 0,
  ritmoColagem = 0,
  fracaoColagem = 0,
  hoje = hojeLocalISO(),
  maxDias = 90,
} = {}) {
  const entradaDia =
    Math.max(0, Number(ritmoPerfilagem) || 0) * Math.min(1, Math.max(0, Number(fracaoColagem) || 0));
  const saidaDia = Math.max(0, Number(ritmoColagem) || 0);
  let fila = Math.max(0, Number(prontos) || 0);
  let restante = Math.max(0, Number(aPerfilar) || 0);
  const dias = [{ data: hoje, hoje: true, entrada: 0, saida: 0, fila }];

  if (saidaDia <= 0 || (restante > 0 && entradaDia <= 0 && fila <= 0)) {
    return dias;
  }

  let cursor = hoje;
  for (let i = 0; i < maxDias; i++) {
    if (fila <= 0.01 && restante <= 0.01) break;
    // Se ainda falta material a perfilar mas não há ritmo de perfilagem, encerra após colar o pronto
    if (fila <= 0.01 && entradaDia <= 0) break;
    cursor = adicionarDiasUteis(cursor, 1);
    const entrada = Math.min(entradaDia, restante);
    const saida = Math.min(saidaDia, fila + entrada);
    fila = Math.max(0, fila + entrada - saida);
    restante = Math.max(0, restante - entrada);
    dias.push({ data: cursor, hoje: false, entrada, saida, fila });
  }
  return dias;
}

/**
 * Projeta quantos dias úteis (seg–sex) faltam e a data de conclusão de Perfilagem e Colagem.
 * Modelo híbrido realista: usa o ritmo real entregue por dia útil com apontamento da filial.
 */
export function projetarConclusao({
  metrosPerfilagem = 0,
  metrosColagem = 0,
  metrosJaProntos = 0,
  ritmo = {},
} = {}) {
  const ritmoPerfilagem = Number(ritmo.metrosPorDiaTrabalhado) || 0;
  const ritmoColagem = Number(ritmo.colagemPorDiaTrabalhado) || 0;
  const hoje = ritmo.hoje || hojeLocalISO();

  const mPerf = Math.max(0, Number(metrosPerfilagem) || 0);
  const mCol = Math.max(0, Number(metrosColagem) || 0);
  const mProntos = Math.min(mCol, Math.max(0, Number(metrosJaProntos) || 0));
  const metrosColagemPendente = Math.max(0, mCol - mProntos);

  // Fração real da fila ainda a perfilar que vai precisar passar pela colagem
  const fracaoColagem = mPerf > 0 ? Math.min(1, metrosColagemPendente / mPerf) : 0;

  const diasPerfilagem = mPerf <= 0 ? 0 : ritmoPerfilagem > 0 ? Math.ceil(mPerf / ritmoPerfilagem) : null;
  const dataPerfilagem = diasPerfilagem !== null ? adicionarDiasUteis(hoje, diasPerfilagem) : null;

  // Simulação dia a dia da colagem: garante que a colagem nunca termine antes da entrada perfilada
  const filaColagemDias = simularFilaColagem({
    prontos: mProntos,
    aPerfilar: metrosColagemPendente,
    ritmoPerfilagem,
    ritmoColagem,
    fracaoColagem,
    hoje,
    maxDias: 120,
  });

  let diasColagem = null;
  if (mCol <= 0) {
    diasColagem = 0;
  } else if (ritmoColagem > 0) {
    const ultimo = filaColagemDias[filaColagemDias.length - 1];
    const zerouNaSimulacao =
      filaColagemDias.length > 1 && ultimo && ultimo.fila <= 0.01 && (metrosColagemPendente <= 0 || ritmoPerfilagem > 0);
    if (zerouNaSimulacao) {
      diasColagem = filaColagemDias.length - 1;
    } else {
      const direto = Math.ceil(mCol / ritmoColagem);
      diasColagem = diasPerfilagem !== null && metrosColagemPendente > 0 ? Math.max(direto, diasPerfilagem) : direto;
    }
  }
  const dataColagem = diasColagem !== null ? adicionarDiasUteis(hoje, diasColagem) : null;

  const candidatos = [diasPerfilagem, diasColagem].filter((n) => n !== null);
  const diasTotais = candidatos.length > 0 ? Math.max(...candidatos) : null;
  const dataConclusao = diasTotais !== null ? adicionarDiasUteis(hoje, diasTotais) : null;

  let gargalo = "equilibrado";
  if (diasPerfilagem !== null && diasColagem !== null) {
    if (diasColagem > diasPerfilagem) gargalo = "colagem";
    else if (diasPerfilagem > diasColagem) gargalo = "perfilagem";
  }

  return {
    hoje,
    ritmoPerfilagem,
    ritmoColagem,
    ritmoColagemAtual: ritmoColagem,
    modoColagem: "ritmo",
    fracaoColagem,
    diasPerfilagem,
    diasColagem,
    dataPerfilagem,
    dataColagem,
    diasTotais,
    dataConclusao,
    gargalo,
    metrosJaProntos: mProntos,
    metrosColagemPendente,
    filaColagemDias,
    poucasAmostrasColagem: mCol > 0 && (Number(ritmo.diasComColagem) || 0) < 5,
  };
}

/**
 * Carga operacional por máquina (sem datas conflitantes de calendário).
 * Exibe fila (m), % da fila total, velocidade saneada (m/h rodando),
 * horas estimadas de máquina e turnos de 8h.
 */
export function projetarCargaPorMaquina(porMaquina = [], ritmo = {}, totalPerfilagem = 0) {
  const mapaVel = ritmo.maquinas || {};

  const lista = (porMaquina || [])
    .filter((m) => (Number(m?.metros) || 0) > 0)
    .map((m) => {
      const nome = normalizarNomeMaquina(m.nome) || m.nome;
      const hist = mapaVel[nome] || {};
      const mHMedido = Number(hist.metrosPorHoraMedido) || 0;
      const amostras = Number(hist.amostrasTempo) || 0;
      const metros = Number(m.metros) || 0;
      const tipo = m.tipo === "acabamento" ? "acabamento" : "perfilagem";
      const horasEstimadas = mHMedido > 0 ? +(metros / mHMedido).toFixed(1) : null;
      const turnosEstimados = horasEstimadas !== null ? +(horasEstimadas / HORAS_POR_DIA_UTIL).toFixed(1) : null;
      const pctFila = tipo === "perfilagem" && totalPerfilagem > 0 ? (metros / totalPerfilagem) * 100 : 0;

      return {
        nome,
        tipo,
        fila: metros,
        qtd: Number(m.qtd) || (m.itens?.length || 0),
        itens: m.itens || [],
        pctFila,
        mHMedido,
        amostras,
        origemVelocidade: hist.origemVelocidade || "fabrica",
        metrosPorDiaTrabalhado: Number(hist.metrosPorDiaTrabalhado) || 0,
        horasEstimadas,
        turnosEstimados,
        maiorCarga: false,
      };
    })
    .sort((a, b) => {
      if (a.tipo !== b.tipo) return a.tipo === "perfilagem" ? -1 : 1;
      const ha = a.horasEstimadas ?? -1;
      const hb = b.horasEstimadas ?? -1;
      if (hb !== ha) return hb - ha;
      return b.fila - a.fila;
    });

  const primeiraPerfiladeira = lista.find((m) => m.tipo === "perfilagem");
  if (primeiraPerfiladeira) primeiraPerfiladeira.maiorCarga = true;

  return lista;
}

/** Mantido para compatibilidade com eventuais chamadas externas. */
export function projetarFilaPorMaquina(porModelo = [], ritmo = {}, hoje = hojeLocalISO()) {
  const porMaquinaBase = {};
  (porModelo || []).forEach((m) => {
    const nome = maquinaDoModelo(m.label) || "OUTRAS";
    if (!porMaquinaBase[nome]) porMaquinaBase[nome] = { nome, metros: 0, qtd: 0, itens: [], tipo: "perfilagem" };
    porMaquinaBase[nome].metros += Number(m.metros) || 0;
    porMaquinaBase[nome].qtd += Number(m.qtd) || 0;
    if (Array.isArray(m.itens)) porMaquinaBase[nome].itens.push(...m.itens);
  });
  const total = Object.values(porMaquinaBase).reduce((s, x) => s + x.metros, 0);
  const maquinas = projetarCargaPorMaquina(Object.values(porMaquinaBase), ritmo, total);
  return {
    porModelo: (porModelo || []).map((m) => ({
      ...m,
      maquina: maquinaDoModelo(m.label) || "OUTRAS",
      pctFila: total > 0 ? ((Number(m.metros) || 0) / total) * 100 : 0,
    })),
    maquinas,
    hoje,
  };
}

export function projetarPorModelo(porModelo = [], metrosPorDiaUtil = 0, hoje = hojeLocalISO()) {
  if (!(metrosPorDiaUtil > 0)) return [];
  let acumulado = 0;
  return (porModelo || []).map((m) => {
    acumulado += Number(m.metros) || 0;
    const dias = Math.ceil(acumulado / metrosPorDiaUtil);
    return { ...m, dias, data: adicionarDiasUteis(hoje, dias) };
  });
}
