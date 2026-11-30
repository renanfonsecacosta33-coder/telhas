import { hojeLocalISO } from "./dataLocal";
import { modeloColagem } from "./colagemResumoHelper";

const DIA_MS = 86400000;
const DIA_PARADO = 0; // domingo

/** Jornada real do galpão: 8h às 16h com 1h de almoço. */
export const HORAS_POR_DIA_UTIL = 7;

/** Máquina por onde o modelo de telha passa na perfilagem. */
export function maquinaDoModelo(label) {
  const l = String(label || "").toUpperCase();
  if (l.includes("40")) return "TP - 40";
  if (l.includes("25")) return "TP - 25";
  if (l.includes("ONDUL")) return "ONDULADA";
  if (l.includes("COLON")) return "COLONIAL";
  if (l.includes("BANDEJA")) return "BANDEJA";
  if (l.includes("CUMEEIRA")) return "CUMEEIRA";
  if (l.includes("BOBININHA")) return "DESBOBINADOR";
  return null;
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

/** Primeiro dia do mês anterior — o histórico sempre considera o mês passado inteiro. */
export function inicioMesAnterior(hojeISO = hojeLocalISO()) {
  const d = dataDeISO(hojeISO);
  return isoDeData(new Date(d.getFullYear(), d.getMonth() - 1, 1, 12, 0, 0));
}

// Feriados nacionais de data fixa (a fábrica não produz neles)
const FERIADOS_FIXOS = ["01-01", "21-04", "01-05", "07-09", "12-10", "02-11", "15-11", "20-11", "25-12"];

export function ehFeriado(data) {
  const mmdd = `${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
  return FERIADOS_FIXOS.includes(mmdd);
}

export function ehDiaUtil(data) {
  return data.getDay() !== DIA_PARADO && !ehFeriado(data);
}

/** Dias úteis (seg-sáb) entre duas datas, inclusive nas pontas. */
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

/** Avança N dias úteis a partir de uma data. */
export function adicionarDiasUteis(iso, quantidade) {
  const cursor = dataDeISO(iso);
  let restantes = Math.max(0, Math.ceil(Number(quantidade) || 0));
  while (restantes > 0) {
    cursor.setDate(cursor.getDate() + 1);
    if (ehDiaUtil(cursor)) restantes -= 1;
  }
  return isoDeData(cursor);
}

/** Lista os últimos N dias úteis (do mais recente para o mais antigo). */
export function ultimosDiasUteis(hojeISO, quantidade) {
  const cursor = dataDeISO(hojeISO);
  const dias = [];
  while (dias.length < quantidade) {
    if (ehDiaUtil(cursor)) dias.push(isoDeData(cursor));
    cursor.setDate(cursor.getDate() - 1);
  }
  return dias;
}

/** Janela do histórico: os últimos 20 dias úteis. */
export const DIAS_JANELA_RITMO = 20;

/** Primeiro dia da janela: o 20º dia útil contando de hoje para trás. */
export function inicioJanelaRitmo(hojeISO = hojeLocalISO(), dias = DIAS_JANELA_RITMO) {
  const lista = ultimosDiasUteis(hojeISO, dias);
  return lista[lista.length - 1] || hojeISO;
}

/**
 * Agrupa as OPs finalizadas por dia e por unidade — formato do histórico diário
 * recalculado todo dia às 05h.
 */
export function agregarDias(pedidosFinalizados = [], opcoes = {}) {
  const { hoje = hojeLocalISO() } = opcoes;
  const inicioISO = opcoes.inicioISO || inicioJanelaRitmo(hoje);
  const mapa = {};

  (pedidosFinalizados || []).forEach((p) => {
    if (!p) return;
    const data = String(p.data_finalizacao || "").slice(0, 10);
    if (!data || data < inicioISO || data > hoje) return;
    const unidade = String(p.unidade || "").trim() || "—";
    const chave = `${data}|${unidade}`;
    const dia = mapa[chave] || (mapa[chave] = { data, unidade, metros: 0, metros_colagem: 0, maquinas: {} });
    const m = Number(p.metros) || Number(p.metragem_utilizada) || 0;
    dia.metros += m;
    if (modeloColagem(p)) dia.metros_colagem += m;
    const maquina = String(p.maquina || p.maquina_origem || "").trim();
    if (maquina) dia.maquinas[maquina] = (dia.maquinas[maquina] || 0) + m;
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
      dia.maquinas[nome] = (dia.maquinas[nome] || 0) + (Number(valor) || 0);
    });
  });
  return Object.values(mapa);
}

/**
 * Ritmo real de produção medido nos dias trabalhados.
 * Metros tirados e colados por dia trabalhado e por hora de jornada (7h).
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
    metrosPorData[d.data] = (metrosPorData[d.data] || 0) + m;
    if (mc > 0) colagemPorData[d.data] = (colagemPorData[d.data] || 0) + mc;
    Object.entries(d.maquinas || {}).forEach(([nome, valor]) => {
      if (!maquinaPorData[nome]) maquinaPorData[nome] = {};
      maquinaPorData[nome][d.data] = (maquinaPorData[nome][d.data] || 0) + (Number(valor) || 0);
    });
  });

  const diasUteis = Math.max(1, contarDiasUteis(inicioISO, hoje));
  const dias7 = ultimosDiasUteis(hoje, 7);
  const metros7 = dias7.reduce((total, dia) => total + (metrosPorData[dia] || 0), 0);
  // Base do ritmo: metros totais divididos pelos dias úteis em que realmente se trabalhou
  // (nunca o pior dia nem dias parados entrando na conta).
  const diasTrabalhados = Math.max(1, Object.keys(metrosPorData).length);
  const diasTrabalhadosColagem = Math.max(1, Object.keys(colagemPorData).length);

  // Fluxo real de cada máquina: metros por dia trabalhado e por hora de jornada.
  const maquinas = {};
  Object.entries(maquinaPorData).forEach(([nome, porData]) => {
    const total = Object.values(porData).reduce((soma, v) => soma + v, 0);
    const dias = Math.max(1, Object.keys(porData).length);
    const metrosDia = total / dias;
    maquinas[nome] = {
      nome,
      metros: total,
      metrosPorDiaTrabalhado: metrosDia,
      metrosPorHora: metrosDia / HORAS_POR_DIA_UTIL,
      diasComProducao: dias,
      capacidade: mediaMelhoresDias(porData),
    };
  });
  const porMaquina = Object.values(maquinas).sort(
    (a, b) => b.metrosPorDiaTrabalhado - a.metrosPorDiaTrabalhado
  );

  return {
    maquinas,
    porMaquina,
    hoje,
    inicioISO,
    janelaDias,
    diasUteis,
    diasComRegistro: Object.keys(metrosPorData).length,
    metros,
    diasTrabalhados,
    diasTrabalhadosColagem,
    metrosPorDiaTrabalhado: metros / diasTrabalhados,
    metrosPorHora: metros / diasTrabalhados / HORAS_POR_DIA_UTIL,
    metrosPorDiaUtil: metros / diasUteis,
    metrosPorDiaCorrido: metros / janelaDias,
    metrosColagem,
    colagemPorDiaTrabalhado: metrosColagem / diasTrabalhadosColagem,
    colagemPorHora: metrosColagem / diasTrabalhadosColagem / HORAS_POR_DIA_UTIL,
    colagemPorDiaUtil: metrosColagem / diasUteis,
    ritmo7: metros7 / Math.max(1, dias7.filter((dia) => (metrosPorData[dia] || 0) > 0).length),
    diasComColagem: Object.keys(colagemPorData).length,
    // Capacidade = média dos melhores 20% dos dias com produção daquela etapa.
    capacidadePerfilagem: mediaMelhoresDias(metrosPorData),
    capacidadeColagem: mediaMelhoresDias(colagemPorData),
  };
}

/** Atalho: calcula o ritmo direto a partir das OPs finalizadas. */
export function calcularRitmo(pedidosFinalizados = [], opcoes = {}) {
  return calcularRitmoDeDias(agregarDias(pedidosFinalizados, opcoes), opcoes);
}

function mediana(valores = []) {
  if (!valores.length) return 0;
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

/**
 * Velocidade real de cada máquina (m/h) pelo tempo de produção dos pedidos finalizados.
 * Mede só o tempo com a máquina rodando, então o tempo parado (sem pedido) não entra.
 */
export function medirVelocidadesMaquinas(pedidosFinalizados = []) {
  const mapa = {};
  (pedidosFinalizados || []).forEach((p) => {
    if (!p) return;
    const maquina = String(p.maquina || p.maquina_origem || "").trim();
    const metros = Number(p.metros) || Number(p.metragem_utilizada) || 0;
    const colagem = maquina.toUpperCase() === "COLAGEM";
    const seg = colagem
      ? Number(p.tempo_colagem_seg) || Number(p.tempo_producao_seg) || 0
      : Number(p.tempo_producao_seg) || Number(p.tempo_colagem_seg) || 0;
    if (!maquina || metros <= 0 || seg < 60) return;
    const b = mapa[maquina] || (mapa[maquina] = { nome: maquina, metros: 0, horas: 0, velocidades: [] });
    b.metros += metros;
    b.horas += seg / 3600;
    b.velocidades.push(metros / (seg / 3600));
  });
  return Object.values(mapa).map((b) => ({
    nome: b.nome,
    metros: Math.round(b.metros),
    horas: +b.horas.toFixed(2),
    amostras: b.velocidades.length,
    mediana_m_h: +mediana(b.velocidades).toFixed(1),
  }));
}

/** Junta a velocidade medida (m/h) das máquinas ao ritmo calculado pelos dias. */
export function aplicarVelocidadesMaquinas(ritmo = {}, medidas = []) {
  const mapa = { ...(ritmo.maquinas || {}) };
  (medidas || []).forEach((m) => {
    const nome = String(m?.nome || "").trim();
    const mH = Number(m?.mediana_m_h) || 0;
    if (!nome || mH <= 0) return;
    const base =
      mapa[nome] || { nome, metros: 0, metrosPorDiaTrabalhado: 0, metrosPorHora: 0, diasComProducao: 0, capacidade: 0 };
    mapa[nome] = {
      ...base,
      metrosPorHoraMedido: mH,
      metrosPorDiaVelocidade: mH * HORAS_POR_DIA_UTIL,
      amostrasTempo: Number(m.amostras) || 0,
    };
  });
  return {
    ...ritmo,
    maquinas: mapa,
    porMaquina: Object.values(mapa).sort((a, b) => b.metrosPorDiaTrabalhado - a.metrosPorDiaTrabalhado),
  };
}

function mediaMelhoresDias(metrosPorData) {
  const valores = Object.values(metrosPorData || {})
    .filter((v) => v > 0)
    .sort((a, b) => b - a);
  if (valores.length === 0) return 0;
  const top = Math.max(1, Math.ceil(valores.length * 0.2));
  return valores.slice(0, top).reduce((total, v) => total + v, 0) / top;
}

/** Projeta quantos dias úteis faltam e a data de conclusão de cada etapa. */
export function projetarConclusao({
  metrosPerfilagem = 0,
  metrosColagem = 0,
  metrosJaProntos = 0,
  ritmo = {},
} = {}) {
  const ritmoPerfilagem = Number(ritmo.metrosPorDiaUtil) || 0;
  const ritmoColagemAtual = Number(ritmo.colagemPorDiaUtil) || 0;
  // A velocidade medida (m/h com a máquina rodando) manda: o tempo em que a colagem
  // fica sem material perfilado não é falta de capacidade dela.
  const velocidadeColagem = Number(ritmo?.maquinas?.COLAGEM?.metrosPorDiaVelocidade) || 0;
  const usarVelocidadeColagem = velocidadeColagem > 0;
  const usarCapacidadeColagem =
    !usarVelocidadeColagem &&
    ritmoColagemAtual > 0 &&
    Number(ritmo.capacidadeColagem) > ritmoColagemAtual &&
    metrosColagem > ritmoColagemAtual * 10;
  const ritmoColagem = usarVelocidadeColagem
    ? velocidadeColagem
    : usarCapacidadeColagem
      ? Number(ritmo.capacidadeColagem)
      : ritmoColagemAtual;
  const hoje = ritmo.hoje || hojeLocalISO();

  const diasPerfilagem = ritmoPerfilagem > 0 ? Math.ceil(metrosPerfilagem / ritmoPerfilagem) : null;
  const diasColagem = ritmoColagem > 0 ? Math.ceil(metrosColagem / ritmoColagem) : null;
  const dataPerfilagem = diasPerfilagem !== null ? adicionarDiasUteis(hoje, diasPerfilagem) : null;
  const dataColagem = diasColagem !== null ? adicionarDiasUteis(hoje, diasColagem) : null;

  const candidatos = [diasPerfilagem, diasColagem].filter((n) => n !== null);
  const diasTotais = candidatos.length > 0 ? Math.max(...candidatos) : null;
  const dataConclusao = diasTotais !== null ? adicionarDiasUteis(hoje, diasTotais) : null;

  let gargalo = "equilibrado";
  if (diasPerfilagem !== null && diasColagem !== null) {
    if (diasColagem > diasPerfilagem * 1.05) gargalo = "colagem";
    else if (diasPerfilagem > diasColagem * 1.05) gargalo = "perfilagem";
  }

  return {
    hoje,
    ritmoPerfilagem,
    ritmoColagem,
    ritmoColagemAtual,
    modoColagem: usarVelocidadeColagem ? "velocidade" : usarCapacidadeColagem ? "capacidade" : "ritmo",
    diasPerfilagem,
    diasColagem,
    dataPerfilagem,
    dataColagem,
    diasTotais,
    dataConclusao,
    gargalo,
    metrosJaProntos,
    metrosColagemPendente: Math.max(0, metrosColagem - metrosJaProntos),
  };
}

/**
 * Fila de colagem dia a dia: quanto entra (metros perfilados que exigem colagem)
 * e quanto sai (metros colados) em cada dia útil, até a fila zerar.
 * A fila nunca fica negativa: a colagem só cola o que já está perfilado.
 */
export function simularFilaColagem({
  prontos = 0,
  aPerfilar = 0,
  ritmoPerfilagem = 0,
  ritmoColagem = 0,
  fracaoColagem = 1,
  hoje = hojeLocalISO(),
  maxDias = 40,
} = {}) {
  const entradaDia =
    Math.max(0, Number(ritmoPerfilagem) || 0) * Math.min(1, Math.max(0, Number(fracaoColagem) || 0));
  const saidaDia = Math.max(0, Number(ritmoColagem) || 0);
  let fila = Math.max(0, Number(prontos) || 0);
  let restante = Math.max(0, Number(aPerfilar) || 0);
  const dias = [{ data: hoje, hoje: true, entrada: 0, saida: 0, fila }];
  let cursor = hoje;
  for (let i = 0; i < maxDias; i++) {
    if (fila <= 0 && restante <= 0) break;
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
 * Data prevista por modelo, considerando que a fila é produzida na ordem exibida
 * (acumula os metros de cada modelo sobre o mesmo ritmo).
 */
/**
 * Distribui a fila pelas máquinas (cada modelo sai pela sua perfiladeira) e projeta
 * dias/data por máquina. As máquinas rodam em paralelo: a fila total termina quando
 * a máquina mais carregada termina.
 */
export function projetarFilaPorMaquina(porModelo = [], ritmo = {}, hoje = hojeLocalISO()) {
  const mapa = ritmo.maquinas || {};
  const ritmoFabrica = Number(ritmo.metrosPorDiaTrabalhado) || 0;
  const filaPorMaquina = {};
  // Cada máquina projeta pela velocidade medida enquanto roda; sem tempo registrado,
  // cai na média por dia trabalhado.
  const ritmoDaMaquina = (nome) => {
    const base = mapa[nome];
    const velocidade = Number(base?.metrosPorDiaVelocidade) || 0;
    const media = Number(base?.metrosPorDiaTrabalhado) || 0;
    return velocidade > 0 ? velocidade : media > 0 ? media : ritmoFabrica;
  };
  const linhas = (porModelo || []).map((m) => {
    const nome = maquinaDoModelo(m.label) || "OUTRAS";
    const base = mapa[nome];
    const metrosDia = ritmoDaMaquina(nome);
    filaPorMaquina[nome] = (filaPorMaquina[nome] || 0) + (Number(m.metros) || 0);
    const dias = metrosDia > 0 ? Math.ceil(filaPorMaquina[nome] / metrosDia) : null;
    return {
      ...m,
      maquina: nome,
      metrosPorDiaUtil: metrosDia,
      metrosPorHora: metrosDia / HORAS_POR_DIA_UTIL,
      dias,
      data: dias !== null ? adicionarDiasUteis(hoje, dias) : null,
    };
  });

  const maquinas = Object.entries(filaPorMaquina)
    .map(([nome, metros]) => {
      const base = mapa[nome];
      const metrosDia = ritmoDaMaquina(nome);
      const dias = metrosDia > 0 ? Math.ceil(metros / metrosDia) : null;
      return {
        nome,
        metros,
        metrosPorDiaUtil: metrosDia,
        metrosPorHora: metrosDia / HORAS_POR_DIA_UTIL,
        capacidade: base?.capacidade || 0,
        diasComProducao: base?.diasComProducao || 0,
        dias,
        data: dias !== null ? adicionarDiasUteis(hoje, dias) : null,
      };
    })
    .sort((a, b) => (b.dias || 0) - (a.dias || 0) || b.metros - a.metros);

  const comDias = maquinas.filter((m) => m.dias !== null);
  const diasPerfilagem = comDias.length ? Math.max(...comDias.map((m) => m.dias)) : null;
  return {
    porModelo: linhas,
    maquinas,
    diasPerfilagem,
    dataPerfilagem: diasPerfilagem !== null ? adicionarDiasUteis(hoje, diasPerfilagem) : null,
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