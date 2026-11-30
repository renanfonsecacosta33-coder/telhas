import { hojeLocalISO } from "./dataLocal";
import { modeloColagem } from "./colagemResumoHelper";

const DIA_MS = 86400000;
const DIA_PARADO = 0; // domingo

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

/**
 * Ritmo real de produção medido nas OPs finalizadas.
 * Metros por dia útil (seg-sáb) e por dia corrido, além do ritmo de colagem
 * (produtos que passam pela colagem) e da velocidade pura em m/h.
 */
export function calcularRitmo(pedidosFinalizados = [], opcoes = {}) {
  const { hoje = hojeLocalISO(), janelaDias = 30 } = opcoes;
  const inicioISO = isoDeData(new Date(dataDeISO(hoje).getTime() - janelaDias * DIA_MS));

  const janela = (pedidosFinalizados || []).filter((p) => {
    if (!p) return false;
    const data = String(p.data_finalizacao || "").slice(0, 10);
    return data && data >= inicioISO && data <= hoje;
  });

  let metros = 0;
  let ops = 0;
  let metrosColagem = 0;
  let opsColagem = 0;
  let horasPerfilagem = 0;
  let horasColagem = 0;
  const metrosPorData = {};
  const colagemPorData = {};

  for (const p of janela) {
    const m = Number(p.metros) || Number(p.metragem_utilizada) || 0;
    const data = String(p.data_finalizacao).slice(0, 10);
    metros += m;
    ops += 1;
    metrosPorData[data] = (metrosPorData[data] || 0) + m;
    if (modeloColagem(p)) {
      metrosColagem += m;
      opsColagem += 1;
      colagemPorData[data] = (colagemPorData[data] || 0) + m;
    }
    horasPerfilagem += (Number(p.tempo_producao_seg) || 0) / 3600;
    horasColagem += (Number(p.tempo_colagem_seg) || 0) / 3600;
  }

  const diasUteis = Math.max(1, contarDiasUteis(inicioISO, hoje));
  const dias7 = ultimosDiasUteis(hoje, 7);
  const metros7 = dias7.reduce((total, dia) => total + (metrosPorData[dia] || 0), 0);

  return {
    hoje,
    inicioISO,
    janelaDias,
    diasUteis,
    diasComRegistro: Object.keys(metrosPorData).length,
    ops,
    metros,
    metrosPorDiaUtil: metros / diasUteis,
    metrosPorDiaCorrido: metros / janelaDias,
    opsPorDiaUtil: ops / diasUteis,
    metrosColagem,
    opsColagem,
    colagemPorDiaUtil: metrosColagem / diasUteis,
    opsColagemPorDia: opsColagem / diasUteis,
    metrosPorHora: horasPerfilagem > 0 ? metros / horasPerfilagem : 0,
    horasPerfilagem,
    horasColagem,
    ritmo7: metros7 / dias7.length,
    diasComColagem: Object.keys(colagemPorData).length,
    // Capacidade = média dos melhores 20% dos dias com produção daquela etapa.
    capacidadePerfilagem: mediaMelhoresDias(metrosPorData),
    capacidadeColagem: mediaMelhoresDias(colagemPorData),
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
  // A saída média de colagem mede a demanda (pouco material perfilado pronto),
  // não a capacidade da máquina. Com fila grande, projeta-se pela capacidade.
  const usarCapacidadeColagem =
    ritmoColagemAtual > 0 &&
    Number(ritmo.capacidadeColagem) > ritmoColagemAtual &&
    metrosColagem > ritmoColagemAtual * 10;
  const ritmoColagem = usarCapacidadeColagem ? Number(ritmo.capacidadeColagem) : ritmoColagemAtual;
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
    modoColagem: usarCapacidadeColagem ? "capacidade" : "ritmo",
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
 * Data prevista por modelo, considerando que a fila é produzida na ordem exibida
 * (acumula os metros de cada modelo sobre o mesmo ritmo).
 */
export function projetarPorModelo(porModelo = [], metrosPorDiaUtil = 0, hoje = hojeLocalISO()) {
  if (!(metrosPorDiaUtil > 0)) return [];
  let acumulado = 0;
  return (porModelo || []).map((m) => {
    acumulado += Number(m.metros) || 0;
    const dias = Math.ceil(acumulado / metrosPorDiaUtil);
    return { ...m, dias, data: adicionarDiasUteis(hoje, dias) };
  });
}