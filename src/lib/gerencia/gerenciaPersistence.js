import { base44 } from "@/api/base44Client";
import { SCRAP_THRESHOLDS } from "@/lib/gerencia/scrapMethod";

const STORAGE_PREFIX = "ajl_gerencia_v2_";
const CATEGORIA_PATH_PREFIX = "__gerencia_v2__";

const memoryFallbackStore = new Map();
const entidadesIndisponiveis = new Set();

export const DEFAULT_GERENCIA_PARAMS = Object.freeze({
  unidade: "Matriz AJL",
  aco_gl_kg: 7.2,
  aco_gv_kg: 7.1,
  aco_pp_kg: 8.65,
  ipi_aco_pct: 3.25,
  espessura_padrao_mm: 0.43,
  largura_padrao_mm: 1200,
  cola_preco_kg: 28.0,
  cola_consumo_kg_m: 0.15,
  cola_fator_sanduiche: 2.0,
  eps_30mm_m: 13.5,
  eps_50mm_m: 19.5,
  eps_bandeja_m: 14.5,
  filme_preco_m: 1.8,
  operacional_hora: 60.0,
  operacional_metro: 0.85,
  custo_hora_maquina_cd: 85.0,
  custo_operacional_retrabalho_kg: 0.85,
  venda_tp40_m: 46.0,
  venda_tp25_m: 44.0,
  venda_sanduiche_m: 98.0,
  venda_forro_m: 78.0,
  meta_diaria_telhas_m: 3000,
  meta_diaria_cd_ton: 10.0,
  oee_telhas_m_hora: 360,
  oee_cd_ton_hora: 1.5,
  preco_sucata_carbono_kg: 0.85,
  preco_sucata_galvalume_kg: 0.75,
  preco_sucata_prepintado_kg: 0.65,
  preco_sucata_mista_kg: 0.6,
});

const PARAM_NUMERIC_KEYS = Object.keys(DEFAULT_GERENCIA_PARAMS).filter(
  (k) => typeof DEFAULT_GERENCIA_PARAMS[k] === "number"
);

const DATE_KEYS = new Set([
  "data",
  "data_entrada",
  "data_ultima_execucao",
  "data_proxima_prevista",
]);

const NUMERIC_SUFFIX_REGEX =
  /(_kg|_mm|_cm2|_pct|_r|_hora|_metro|_dias|_ciclos|_toneladas|_ton|_m)$/;

export function resetEntidadesIndisponiveisCache() {
  entidadesIndisponiveis.clear();
  memoryFallbackStore.clear();
}

export function toNumberSafe(val) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") {
    return undefined;
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : undefined;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    // Suporta formato pt-BR ("1.234,56" ou "7,20") e formato padrão ("7.20")
    const normalized =
      trimmed.includes(",") && trimmed.includes(".")
        ? trimmed.replace(/\./g, "").replace(",", ".")
        : trimmed.replace(",", ".");
    const num = Number(normalized);
    return Number.isFinite(num) ? num : undefined;
  }
  return undefined;
}

function sanitizarPrioridadeNivel(obj) {
  if (!("prioridade_nivel" in obj)) return;
  const val = obj.prioridade_nivel;
  if (typeof val === "number" && Number.isFinite(val)) {
    obj.prioridade_nivel = Math.max(1, Math.min(5, Math.round(val)));
    return;
  }
  if (typeof val === "string") {
    const parsed = parseInt(val, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 5) {
      obj.prioridade_nivel = parsed;
      return;
    }
    const up = val.toUpperCase().trim();
    if (up === "RETIRA_AGORA" || up.includes("RETIRA")) {
      obj.prioridade_nivel = 1;
      return;
    }
    if (up === "ROTA" || up.includes("ROTA") || up === "PRIORIDADE" || up.includes("URGENTE")) {
      obj.prioridade_nivel = 2;
      return;
    }
  }
  delete obj.prioridade_nivel;
}

export function sanitizarPayloadGerencia(payload, numericKeys = []) {
  if (payload === null || payload === undefined || typeof payload !== "object") {
    return payload;
  }
  if (Array.isArray(payload)) {
    return payload.map((item) => sanitizarPayloadGerencia(item, numericKeys));
  }

  const numericKeySet = new Set(numericKeys);
  const out = {};

  for (const [key, rawVal] of Object.entries(payload)) {
    if (key === "prioridade_nivel") {
      out[key] = rawVal;
      continue;
    }

    if (DATE_KEYS.has(key)) {
      if (typeof rawVal === "string" && rawVal.trim()) {
        out[key] = rawVal.trim();
      }
      continue;
    }

    if (numericKeySet.has(key) || NUMERIC_SUFFIX_REGEX.test(key)) {
      const num = toNumberSafe(rawVal);
      if (num !== undefined) {
        out[key] = num;
      }
      continue;
    }

    if (rawVal !== undefined && rawVal !== null) {
      if (typeof rawVal === "object") {
        out[key] = sanitizarPayloadGerencia(rawVal, numericKeys);
      } else {
        out[key] = rawVal;
      }
    }
  }

  sanitizarPrioridadeNivel(out);
  return out;
}

function getStorage() {
  try {
    if (typeof window !== "undefined" && window?.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Fallback para Map em memória
  }
  return null;
}

function lerLocal(chave, defaultVal) {
  const fullKey = `${STORAGE_PREFIX}${chave}`;
  const storage = getStorage();
  if (storage) {
    try {
      const raw = storage.getItem(fullKey);
      if (raw !== null) {
        return JSON.parse(raw);
      }
    } catch {
      // ignora JSON inválido no localStorage
    }
  } else if (memoryFallbackStore.has(fullKey)) {
    return structuredClone(memoryFallbackStore.get(fullKey));
  }
  return defaultVal;
}

function gravarLocal(chave, valor) {
  const fullKey = `${STORAGE_PREFIX}${chave}`;
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(fullKey, JSON.stringify(valor));
      return;
    } catch {
      // cai no fallback em memória caso quota esteja cheia
    }
  }
  memoryFallbackStore.set(fullKey, structuredClone(valor));
}

function isEntidadeIndisponivelErro(err) {
  if (!err) return false;
  const status = err.status ?? err.statusCode ?? err?.response?.status;
  if (status === 404) return true;
  const msg = String(err.message || err.detail || "");
  return /not found|404|does not exist|unprovisioned|unknown entity/i.test(msg);
}

function getEntityHandler(entityName) {
  if (entidadesIndisponiveis.has(entityName)) return null;
  const handler = base44?.entities?.[entityName];
  if (!handler || typeof handler !== "object") return null;
  return handler;
}

async function sincronizarCategoriaBg(subPath, data) {
  try {
    const catHandler = base44?.entities?.Categoria;
    if (!catHandler) return;
    const path = `${CATEGORIA_PATH_PREFIX}:${subPath}`;
    const lista = await catHandler.filter({ path });
    const payloadStr = JSON.stringify(data);
    if (Array.isArray(lista) && lista.length > 0 && lista[0]?.id) {
      await catHandler.update(lista[0].id, {
        nome: payloadStr,
        path,
        ativa: false,
      });
    } else {
      await catHandler.create({
        nome: payloadStr,
        path,
        icone: "Factory",
        cor: "#0f766e",
        ordem: 9998,
        ativa: false,
      });
    }
  } catch {
    // Categoria.jsonc restringe escrita a admin/super_admin (403 para gestor); fallback local já garantiu persistência
  }
}

async function carregarCategoriaFallback(subPath) {
  try {
    const catHandler = base44?.entities?.Categoria;
    if (!catHandler) return null;
    const path = `${CATEGORIA_PATH_PREFIX}:${subPath}`;
    const lista = await catHandler.filter({ path });
    if (Array.isArray(lista) && lista.length > 0 && lista[0]?.nome) {
      return JSON.parse(lista[0].nome);
    }
  } catch {
    // tolera erro de leitura remota
  }
  return null;
}

function normalizarUnidadeNome(u) {
  return String(u || "Matriz AJL")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function filterByUnidade(items, unidade) {
  const list = Array.isArray(items) ? items : [];
  if (!unidade || normalizarUnidadeNome(unidade) === "todas") {
    return list;
  }
  const alvo = normalizarUnidadeNome(unidade);
  return list.filter((item) => {
    const u = item?.unidade ? normalizarUnidadeNome(item.unidade) : "matriz ajl";
    return u === alvo;
  });
}

function hojeISO() {
  return new Date().toISOString().slice(0, 10);
}

function adicionarDiasISO(dataBaseISO, dias) {
  const base = dataBaseISO ? new Date(`${dataBaseISO}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return undefined;
  base.setUTCDate(base.getUTCDate() + Math.max(0, Math.round(dias)));
  return base.toISOString().slice(0, 10);
}

function gerarIdLocal(prefixo = "loc") {
  return `${prefixo}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function listarEntidadeResiliente(entityName, localKey, sortOrder = "-created_date", limit = 500) {
  const handler = getEntityHandler(entityName);
  if (handler) {
    try {
      const rows = await handler.list(sortOrder, limit);
      const list = Array.isArray(rows) ? rows : [];
      return { data: list, source: "base44" };
    } catch (err) {
      if (isEntidadeIndisponivelErro(err)) {
        entidadesIndisponiveis.add(entityName);
      }
      let local = lerLocal(localKey, null);
      if (!Array.isArray(local)) {
        const remoteCat = await carregarCategoriaFallback(localKey);
        local = Array.isArray(remoteCat) ? remoteCat : [];
        if (local.length > 0) gravarLocal(localKey, local);
      }
      return { data: local, source: "fallback", error: err?.message || String(err) };
    }
  }

  let local = lerLocal(localKey, null);
  if (!Array.isArray(local)) {
    const remoteCat = await carregarCategoriaFallback(localKey);
    local = Array.isArray(remoteCat) ? remoteCat : [];
    if (local.length > 0) gravarLocal(localKey, local);
  }
  return { data: local, source: "fallback" };
}

async function criarEntidadeResiliente(entityName, localKey, payload, numericKeys = []) {
  const sanitized = sanitizarPayloadGerencia(payload, numericKeys);
  const handler = getEntityHandler(entityName);
  if (handler) {
    try {
      const created = await handler.create(sanitized);
      return { data: created, source: "base44" };
    } catch (err) {
      if (isEntidadeIndisponivelErro(err)) {
        entidadesIndisponiveis.add(entityName);
      }
      const list = lerLocal(localKey, []);
      const safeList = Array.isArray(list) ? list : [];
      const novo = {
        id: sanitized.id || gerarIdLocal(entityName.toLowerCase()),
        ...sanitized,
        created_date: new Date().toISOString(),
        updated_date: new Date().toISOString(),
      };
      const updatedList = [novo, ...safeList];
      gravarLocal(localKey, updatedList);
      void sincronizarCategoriaBg(localKey, updatedList);
      return { data: novo, source: "fallback", error: err?.message || String(err) };
    }
  }

  const list = lerLocal(localKey, []);
  const safeList = Array.isArray(list) ? list : [];
  const novo = {
    id: sanitized.id || gerarIdLocal(entityName.toLowerCase()),
    ...sanitized,
    created_date: new Date().toISOString(),
    updated_date: new Date().toISOString(),
  };
  const updatedList = [novo, ...safeList];
  gravarLocal(localKey, updatedList);
  void sincronizarCategoriaBg(localKey, updatedList);
  return { data: novo, source: "fallback" };
}

async function atualizarEntidadeResiliente(entityName, localKey, id, patch, numericKeys = []) {
  const sanitized = sanitizarPayloadGerencia(patch, numericKeys);
  const handler = getEntityHandler(entityName);
  if (handler && !String(id).startsWith(`${entityName.toLowerCase()}_`)) {
    try {
      const updated = await handler.update(id, sanitized);
      return { data: updated, source: "base44" };
    } catch (err) {
      if (isEntidadeIndisponivelErro(err)) {
        entidadesIndisponiveis.add(entityName);
      }
      const list = lerLocal(localKey, []);
      const safeList = Array.isArray(list) ? list : [];
      const idx = safeList.findIndex((item) => item?.id === id);
      const updatedItem = {
        ...(idx >= 0 ? safeList[idx] : { id }),
        ...sanitized,
        updated_date: new Date().toISOString(),
      };
      if (idx >= 0) {
        safeList[idx] = updatedItem;
      } else {
        safeList.unshift(updatedItem);
      }
      gravarLocal(localKey, safeList);
      void sincronizarCategoriaBg(localKey, safeList);
      return { data: updatedItem, source: "fallback", error: err?.message || String(err) };
    }
  }

  const list = lerLocal(localKey, []);
  const safeList = Array.isArray(list) ? list : [];
  const idx = safeList.findIndex((item) => item?.id === id);
  const updatedItem = {
    ...(idx >= 0 ? safeList[idx] : { id }),
    ...sanitized,
    updated_date: new Date().toISOString(),
  };
  if (idx >= 0) {
    safeList[idx] = updatedItem;
  } else {
    safeList.unshift(updatedItem);
  }
  gravarLocal(localKey, safeList);
  void sincronizarCategoriaBg(localKey, safeList);
  return { data: updatedItem, source: "fallback" };
}

async function buscarPorIdResiliente(entityName, localKey, id) {
  const handler = getEntityHandler(entityName);
  if (handler && !String(id).startsWith(`${entityName.toLowerCase()}_`)) {
    try {
      if (typeof handler.get === "function") {
        const item = await handler.get(id);
        if (item) return { data: item, source: "base44" };
      }
      const list = await handler.list("-created_date", 500);
      const found = Array.isArray(list) ? list.find((r) => r?.id === id) : null;
      if (found) return { data: found, source: "base44" };
    } catch (err) {
      if (isEntidadeIndisponivelErro(err)) {
        entidadesIndisponiveis.add(entityName);
      }
    }
  }
  const local = lerLocal(localKey, []);
  const foundLocal = Array.isArray(local) ? local.find((r) => r?.id === id) : null;
  return { data: foundLocal || null, source: "fallback" };
}

// ============================================================================
// 1. PARÂMETROS GERENCIAIS (ParametroGerenciaTelha)
// ============================================================================

export async function carregarParametrosGerencia(unidade = "Matriz AJL") {
  const un = unidade || "Matriz AJL";
  const localKey = `parametros_${un}`;
  const handler = getEntityHandler("ParametroGerenciaTelha");

  if (handler) {
    try {
      const rows = await handler.filter({ unidade: un });
      const record = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      const merged = { ...DEFAULT_GERENCIA_PARAMS, unidade: un, ...(record || {}) };
      gravarLocal(localKey, merged);
      return { data: merged, source: "base44" };
    } catch (err) {
      if (isEntidadeIndisponivelErro(err)) {
        entidadesIndisponiveis.add("ParametroGerenciaTelha");
      }
      let local = lerLocal(localKey, null);
      if (!local) {
        local = await carregarCategoriaFallback(localKey);
      }
      return {
        data: { ...DEFAULT_GERENCIA_PARAMS, unidade: un, ...(local || {}) },
        source: "fallback",
        error: err?.message || String(err),
      };
    }
  }

  let local = lerLocal(localKey, null);
  if (!local) {
    local = await carregarCategoriaFallback(localKey);
  }
  return {
    data: { ...DEFAULT_GERENCIA_PARAMS, unidade: un, ...(local || {}) },
    source: "fallback",
  };
}

export async function salvarParametrosGerencia(unidade = "Matriz AJL", params = {}) {
  const un = unidade || "Matriz AJL";
  if (!params || typeof params !== "object") {
    throw new Error("Parâmetros gerenciais inválidos");
  }

  for (const key of PARAM_NUMERIC_KEYS) {
    if (key in params && params[key] !== undefined && params[key] !== null && params[key] !== "") {
      const val = toNumberSafe(params[key]);
      if (val === undefined || val < 0) {
        throw new Error(`Parâmetro numérico inválido ou negativo em '${key}'`);
      }
    }
  }

  const localKey = `parametros_${un}`;
  const atual = lerLocal(localKey, {}) || {};
  const payload = sanitizarPayloadGerencia(
    {
      ...DEFAULT_GERENCIA_PARAMS,
      ...atual,
      ...params,
      unidade: un,
      atualizado_em: new Date().toISOString(),
    },
    PARAM_NUMERIC_KEYS
  );

  // Remove chaves internas do objeto remoto antes de enviar
  const { id: _id, created_date: _cd, updated_date: _ud, ...remotePayload } = payload;

  const handler = getEntityHandler("ParametroGerenciaTelha");
  if (handler) {
    try {
      const existing = await handler.filter({ unidade: un });
      let saved;
      if (Array.isArray(existing) && existing.length > 0 && existing[0]?.id) {
        saved = await handler.update(existing[0].id, remotePayload);
      } else {
        saved = await handler.create(remotePayload);
      }
      const merged = { ...DEFAULT_GERENCIA_PARAMS, ...payload, ...(saved || {}) };
      gravarLocal(localKey, merged);
      return { data: merged, source: "base44" };
    } catch (err) {
      if (isEntidadeIndisponivelErro(err)) {
        entidadesIndisponiveis.add("ParametroGerenciaTelha");
      }
      const merged = { ...DEFAULT_GERENCIA_PARAMS, ...payload };
      gravarLocal(localKey, merged);
      void sincronizarCategoriaBg(localKey, merged);
      return { data: merged, source: "fallback", error: err?.message || String(err) };
    }
  }

  const merged = { ...DEFAULT_GERENCIA_PARAMS, ...payload };
  gravarLocal(localKey, merged);
  void sincronizarCategoriaBg(localKey, merged);
  return { data: merged, source: "fallback" };
}

// ============================================================================
// 2. REFUGO DE TELHAS (RefugoTelha)
// ============================================================================

export async function listarRefugosTelha(unidade = "todas") {
  const res = await listarEntidadeResiliente("RefugoTelha", "refugos_telha", "-created_date", 500);
  return {
    ...res,
    data: filterByUnidade(res.data, unidade),
  };
}

export async function registrarRefugoTelha(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de refugo inválido");
  }
  const pesoRefugo = toNumberSafe(payload.peso_refugo_kg);
  if (pesoRefugo === undefined || pesoRefugo <= 0) {
    throw new Error("peso_refugo_kg deve ser maior que zero");
  }

  const espessura = toNumberSafe(payload.espessura_mm) ?? DEFAULT_GERENCIA_PARAMS.espessura_padrao_mm;
  const largura = toNumberSafe(payload.largura_mm) ?? DEFAULT_GERENCIA_PARAMS.largura_padrao_mm;
  const pesoPorMetro = espessura * 7.85 * (largura / 1000);
  const metrosEquivalentes =
    toNumberSafe(payload.metros_equivalentes) ??
    (pesoPorMetro > 0 ? Math.round((pesoRefugo / pesoPorMetro) * 100) / 100 : 0);
  const custoKgAco =
    toNumberSafe(payload.custo_kg_aco) ??
    Math.round(DEFAULT_GERENCIA_PARAMS.aco_gl_kg * (1 + DEFAULT_GERENCIA_PARAMS.ipi_aco_pct / 100) * 10000) / 10000;
  const prejuizoBruto =
    toNumberSafe(payload.prejuizo_bruto_r) ?? Math.round(pesoRefugo * custoKgAco * 100) / 100;

  const registro = {
    unidade: payload.unidade || "Matriz AJL",
    data: payload.data || hojeISO(),
    maquina: payload.maquina || "",
    pedido_id: payload.pedido_id || "",
    numero_pedido: payload.numero_pedido || "",
    bobina_id: payload.bobina_id || "",
    bobina_codigo: payload.bobina_codigo || "",
    qualidade: payload.qualidade || "",
    espessura_mm: espessura,
    largura_mm: largura,
    tipo_refugo: payload.tipo_refugo || "ponta_bobina",
    peso_refugo_kg: pesoRefugo,
    metros_equivalentes: metrosEquivalentes,
    peso_bobina_referencia_kg: toNumberSafe(payload.peso_bobina_referencia_kg),
    custo_kg_aco: custoKgAco,
    prejuizo_bruto_r: prejuizoBruto,
    cacamba_id: payload.cacamba_id || "",
    motivo: payload.motivo || "",
    operador: payload.operador || "",
    observacoes: payload.observacoes || "",
  };

  const res = await criarEntidadeResiliente("RefugoTelha", "refugos_telha", registro, [
    "espessura_mm",
    "largura_mm",
    "peso_refugo_kg",
    "metros_equivalentes",
    "peso_bobina_referencia_kg",
    "custo_kg_aco",
    "prejuizo_bruto_r",
  ]);

  if (payload.cacamba_id) {
    try {
      await registrarDepositoCacamba(
        payload.cacamba_id,
        pesoRefugo,
        payload.observacoes || `Refugo Telhas (${registro.tipo_refugo})`,
        {
          unidade: registro.unidade,
          fabrica: "telhas",
          tipo_movimentacao: "deposito_sucata",
          origem_referencia: registro.numero_pedido || registro.bobina_codigo || "",
          motivo: registro.motivo,
          responsavel: registro.operador,
        }
      );
    } catch {
      // Não falha o apontamento de refugo caso a caçamba vinculada não exista
    }
  }

  return res;
}

// ============================================================================
// 3. CAÇAMBAS & SUCATA (CacambaSucata + MovimentacaoSucata)
// ============================================================================

export async function listarCacambas(unidade = "todas") {
  const res = await listarEntidadeResiliente("CacambaSucata", "cacambas_sucata", "-created_date", 200);
  return {
    ...res,
    data: filterByUnidade(res.data, unidade),
  };
}

export async function salvarCacamba(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de caçamba inválido");
  }
  const capacidade = toNumberSafe(payload.capacidade_max_kg);
  if (capacidade === undefined || capacidade <= 0) {
    throw new Error("capacidade_max_kg deve ser maior que zero");
  }
  const codigo = String(payload.codigo || "").trim();
  const nome = String(payload.nome || codigo).trim();
  if (!codigo && !nome) {
    throw new Error("Informe o código ou nome da caçamba");
  }

  const dados = {
    unidade: payload.unidade || "Matriz AJL",
    codigo: codigo || nome,
    nome: nome || codigo,
    fabrica: payload.fabrica || "telhas",
    tipo_sucata: payload.tipo_sucata || "Galvalume/Galvanizado",
    capacidade_max_kg: capacidade,
    peso_estimado_kg: toNumberSafe(payload.peso_estimado_kg) ?? 0,
    preco_venda_kg: toNumberSafe(payload.preco_venda_kg) ?? 0.75,
    status: payload.status || "em_operacao",
    localizacao: payload.localizacao || "",
    solicitado_troca_por: payload.solicitado_troca_por,
    solicitado_troca_em: payload.solicitado_troca_em,
    ultima_retirada_em: payload.ultima_retirada_em,
    observacoes: payload.observacoes || "",
  };

  if (payload.id) {
    return atualizarEntidadeResiliente("CacambaSucata", "cacambas_sucata", payload.id, dados, [
      "capacidade_max_kg",
      "peso_estimado_kg",
      "preco_venda_kg",
    ]);
  }
  return criarEntidadeResiliente("CacambaSucata", "cacambas_sucata", dados, [
    "capacidade_max_kg",
    "peso_estimado_kg",
    "preco_venda_kg",
  ]);
}

export async function solicitarTrocaCacamba(cacambaId, dados = {}) {
  if (!cacambaId) {
    throw new Error("cacambaId é obrigatório");
  }

  const { data: cacamba } = await buscarPorIdResiliente("CacambaSucata", "cacambas_sucata", cacambaId);
  if (!cacamba) {
    throw new Error("Caçamba não encontrada");
  }
  if (cacamba.status === "troca_solicitada") {
    throw new Error("Já existe solicitação de troca pendente para esta caçamba");
  }

  const nowISO = new Date().toISOString();
  const solicitante = dados.solicitante || dados.solicitado_troca_por || "Gerência";

  const patchCacamba = {
    status: "troca_solicitada",
    solicitado_troca_por: solicitante,
    solicitado_troca_em: nowISO,
    ...(dados.observacoes ? { observacoes: dados.observacoes } : {}),
  };

  const resCacamba = await atualizarEntidadeResiliente(
    "CacambaSucata",
    "cacambas_sucata",
    cacambaId,
    patchCacamba
  );

  const movPayload = {
    unidade: cacamba.unidade || "Matriz AJL",
    data: hojeISO(),
    tipo_movimentacao: "solicitacao_troca",
    fabrica: cacamba.fabrica === "corte_dobra" ? "corte_dobra" : "telhas",
    cacamba_id: cacambaId,
    cacamba_codigo: cacamba.codigo || "",
    tipo_sucata: cacamba.tipo_sucata || "",
    peso_estimado_kg: toNumberSafe(cacamba.peso_estimado_kg) ?? 0,
    responsavel: solicitante,
    observacoes: dados.observacoes || "",
  };

  const resMov = await criarEntidadeResiliente(
    "MovimentacaoSucata",
    "movimentacoes_sucata",
    movPayload,
    ["peso_estimado_kg"]
  );

  const source = resCacamba.source === "base44" && resMov.source === "base44" ? "base44" : "fallback";
  return {
    data: { cacamba: resCacamba.data, movimentacao: resMov.data },
    source,
  };
}

export async function registrarDepositoCacamba(cacambaId, pesoKg, observacao = "", meta = {}) {
  if (!cacambaId) {
    throw new Error("cacambaId é obrigatório");
  }
  const peso = toNumberSafe(pesoKg);
  if (peso === undefined || peso <= 0) {
    throw new Error("pesoKg deve ser maior que zero");
  }

  const { data: cacamba } = await buscarPorIdResiliente("CacambaSucata", "cacambas_sucata", cacambaId);
  if (!cacamba) {
    throw new Error("Caçamba não encontrada");
  }

  const pesoAtual = toNumberSafe(cacamba.peso_estimado_kg) ?? 0;
  const novoPeso = Math.round((pesoAtual + peso) * 1000) / 1000;
  const statusMantido =
    cacamba.status === "troca_solicitada" || cacamba.status === "aguardando_pesagem"
      ? cacamba.status
      : "em_operacao";

  const resCacamba = await atualizarEntidadeResiliente(
    "CacambaSucata",
    "cacambas_sucata",
    cacambaId,
    {
      peso_estimado_kg: novoPeso,
      status: statusMantido,
    },
    ["peso_estimado_kg"]
  );

  const fabrica =
    meta.fabrica === "corte_dobra" || meta.fabrica === "telhas"
      ? meta.fabrica
      : cacamba.fabrica === "corte_dobra"
        ? "corte_dobra"
        : "telhas";

  const movPayload = {
    unidade: meta.unidade || cacamba.unidade || "Matriz AJL",
    data: meta.data || hojeISO(),
    tipo_movimentacao: meta.tipo_movimentacao || "deposito_sucata",
    fabrica,
    cacamba_id: cacambaId,
    cacamba_codigo: cacamba.codigo || "",
    tipo_sucata: cacamba.tipo_sucata || "",
    ordem_id: meta.ordem_id,
    motivo: meta.motivo,
    origem_referencia: meta.origem_referencia,
    peso_estimado_kg: peso,
    responsavel: meta.responsavel || "",
    observacoes: observacao || meta.observacoes || "",
  };

  const resMov = await criarEntidadeResiliente(
    "MovimentacaoSucata",
    "movimentacoes_sucata",
    movPayload,
    ["peso_estimado_kg"]
  );

  const source = resCacamba.source === "base44" && resMov.source === "base44" ? "base44" : "fallback";
  return {
    data: { cacamba: resCacamba.data, movimentacao: resMov.data },
    source,
  };
}

export async function listarMovimentacoesSucata(unidade = "todas") {
  const res = await listarEntidadeResiliente(
    "MovimentacaoSucata",
    "movimentacoes_sucata",
    "-created_date",
    500
  );
  return {
    ...res,
    data: filterByUnidade(res.data, unidade),
  };
}

export async function registrarTicketPesagem(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de ticket de pesagem inválido");
  }

  const pesoBruto = toNumberSafe(payload.peso_bruto_kg);
  const tara = toNumberSafe(payload.tara_kg);
  let pesoReal = toNumberSafe(payload.peso_real_kg);

  if (pesoBruto !== undefined || tara !== undefined) {
    if (pesoBruto === undefined || tara === undefined) {
      throw new Error("Informe peso_bruto_kg e tara_kg válidos");
    }
    if (tara < 0) {
      throw new Error("tara_kg não pode ser negativa");
    }
    if (pesoBruto <= tara) {
      throw new Error("peso_bruto_kg deve ser maior que tara_kg");
    }
    pesoReal = Math.round((pesoBruto - tara) * 1000) / 1000;
  } else if (pesoReal === undefined || pesoReal <= 0) {
    throw new Error("Informe peso_real_kg positivo ou peso_bruto_kg e tara_kg válidos");
  }

  const precoVendaKg = toNumberSafe(payload.preco_venda_kg) ?? 0;
  if (precoVendaKg < 0) {
    throw new Error("preco_venda_kg não pode ser negativo");
  }

  let cacamba = null;
  if (payload.cacamba_id) {
    const found = await buscarPorIdResiliente("CacambaSucata", "cacambas_sucata", payload.cacamba_id);
    cacamba = found.data;
  }

  const pesoEstimado =
    toNumberSafe(payload.peso_estimado_kg) ??
    (cacamba ? toNumberSafe(cacamba.peso_estimado_kg) : undefined) ??
    0;

  let divergenciaKg = 0;
  let divergenciaPct = 0;
  let statusConciliacao = "sem_estimativa";

  if (pesoEstimado > 0) {
    divergenciaKg = Math.round((pesoReal - pesoEstimado) * 1000) / 1000;
    divergenciaPct = Math.round(((pesoReal - pesoEstimado) / pesoEstimado) * 10000) / 100;
    statusConciliacao =
      Math.abs(divergenciaPct) > SCRAP_THRESHOLDS.BALANCA_TOLERANCIA_PCT
        ? "divergente"
        : "conciliado";
  }

  const receitaRecuperadaR = Math.round(pesoReal * precoVendaKg * 100) / 100;
  const fabrica =
    payload.fabrica === "corte_dobra" || payload.fabrica === "telhas"
      ? payload.fabrica
      : cacamba?.fabrica === "corte_dobra"
        ? "corte_dobra"
        : "telhas";

  const ticketPayload = {
    unidade: payload.unidade || cacamba?.unidade || "Matriz AJL",
    data: payload.data || hojeISO(),
    tipo_movimentacao: "ticket_pesagem",
    fabrica,
    cacamba_id: payload.cacamba_id || "",
    cacamba_codigo: payload.cacamba_codigo || cacamba?.codigo || "",
    tipo_sucata: payload.tipo_sucata || cacamba?.tipo_sucata || "",
    peso_estimado_kg: pesoEstimado,
    peso_bruto_kg: pesoBruto,
    tara_kg: tara,
    peso_real_kg: pesoReal,
    divergencia_kg: divergenciaKg,
    divergencia_pct: divergenciaPct,
    status_conciliacao: statusConciliacao,
    numero_ticket: payload.numero_ticket || "",
    comprador: payload.comprador || "",
    preco_venda_kg: precoVendaKg,
    receita_recuperada_r: receitaRecuperadaR,
    custo_materia_prima_kg: toNumberSafe(payload.custo_materia_prima_kg),
    justificativa_divergencia: payload.justificativa_divergencia || "",
    foto_ticket_url: payload.foto_ticket_url || "",
    responsavel: payload.responsavel || "",
    observacoes: payload.observacoes || "",
  };

  const resTicket = await criarEntidadeResiliente(
    "MovimentacaoSucata",
    "movimentacoes_sucata",
    ticketPayload,
    [
      "peso_estimado_kg",
      "peso_bruto_kg",
      "tara_kg",
      "peso_real_kg",
      "divergencia_kg",
      "divergencia_pct",
      "preco_venda_kg",
      "receita_recuperada_r",
      "custo_materia_prima_kg",
    ]
  );

  let cacambaAtualizada = null;
  let sourceCacamba = resTicket.source;
  if (payload.cacamba_id) {
    const resCac = await atualizarEntidadeResiliente(
      "CacambaSucata",
      "cacambas_sucata",
      payload.cacamba_id,
      {
        peso_estimado_kg: 0,
        status: "em_operacao",
        ultima_retirada_em: new Date().toISOString(),
        solicitado_troca_por: "",
        solicitado_troca_em: "",
      },
      ["peso_estimado_kg"]
    );
    cacambaAtualizada = resCac.data;
    sourceCacamba = resCac.source;
  }

  const source = resTicket.source === "base44" && sourceCacamba === "base44" ? "base44" : "fallback";
  return {
    data: { ticket: resTicket.data, cacambaAtualizada },
    source,
  };
}

// ============================================================================
// 4. MANUTENÇÃO & FERRAMENTAS (ManutencaoFerramenta)
// ============================================================================

export async function listarManutencoes(unidade = "todas") {
  const res = await listarEntidadeResiliente(
    "ManutencaoFerramenta",
    "manutencoes_ferramenta",
    "-created_date",
    300
  );
  return {
    ...res,
    data: filterByUnidade(res.data, unidade),
  };
}

export async function salvarManutencao(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de manutenção inválido");
  }
  const ferramenta = String(payload.ferramenta || payload.nome || "").trim();
  const maquina = String(payload.maquina || payload.equipamento || "Geral").trim();
  if (!ferramenta) {
    throw new Error("Nome da ferramenta/componente é obrigatório");
  }

  const intervaloDias = toNumberSafe(payload.intervalo_dias);
  const intervaloUso = toNumberSafe(payload.intervalo_uso);
  if (!(intervaloDias > 0) && !(intervaloUso > 0)) {
    throw new Error("Informe intervalo_dias ou intervalo_uso maior que zero");
  }

  const dataUltima = payload.data_ultima_execucao || payload.ultima_execucao_data;
  const dataProxima =
    payload.data_proxima_prevista ||
    payload.proxima_execucao_data ||
    (dataUltima && intervaloDias > 0 ? adicionarDiasISO(dataUltima, intervaloDias) : undefined);

  const dados = {
    unidade: payload.unidade || "Matriz AJL",
    fabrica: payload.fabrica || "corte_dobra",
    maquina,
    ferramenta,
    tipo: payload.tipo || "afiacao_navalha",
    criterio_controle: payload.criterio_controle || "hibrido",
    unidade_uso: payload.unidade_uso || "toneladas",
    intervalo_dias: intervaloDias ?? 30,
    intervalo_uso: intervaloUso ?? 0,
    uso_ultima_execucao: toNumberSafe(payload.uso_ultima_execucao) ?? 0,
    uso_atual: toNumberSafe(payload.uso_atual) ?? 0,
    data_ultima_execucao: dataUltima,
    data_proxima_prevista: dataProxima,
    status: payload.status || "em_dia",
    fornecedor_afiacao: payload.fornecedor_afiacao || "",
    custo_ultima_r: toNumberSafe(payload.custo_ultima_r),
    responsavel: payload.responsavel || "",
    historico_json: payload.historico_json || "[]",
    observacoes: payload.observacoes || "",
  };

  if (payload.id) {
    return atualizarEntidadeResiliente(
      "ManutencaoFerramenta",
      "manutencoes_ferramenta",
      payload.id,
      dados,
      ["intervalo_dias", "intervalo_uso", "uso_ultima_execucao", "uso_atual", "custo_ultima_r"]
    );
  }
  return criarEntidadeResiliente("ManutencaoFerramenta", "manutencoes_ferramenta", dados, [
    "intervalo_dias",
    "intervalo_uso",
    "uso_ultima_execucao",
    "uso_atual",
    "custo_ultima_r",
  ]);
}

export async function registrarExecucaoManutencao(id, dados = {}) {
  if (!id) {
    throw new Error("id da manutenção é obrigatório");
  }
  const { data: atual } = await buscarPorIdResiliente(
    "ManutencaoFerramenta",
    "manutencoes_ferramenta",
    id
  );
  if (!atual) {
    throw new Error("Registro de manutenção não encontrado");
  }

  const dataExecucao = dados.data_ultima_execucao || dados.data_execucao || hojeISO();
  const usoAtual = toNumberSafe(dados.uso_atual) ?? toNumberSafe(atual.uso_atual) ?? 0;
  const intervaloDias = toNumberSafe(atual.intervalo_dias);
  const dataProxima =
    dados.data_proxima_prevista ||
    (intervaloDias && intervaloDias > 0 ? adicionarDiasISO(dataExecucao, intervaloDias) : undefined);

  let historico = [];
  try {
    const parsed = JSON.parse(atual.historico_json || "[]");
    if (Array.isArray(parsed)) historico = parsed;
  } catch {
    historico = [];
  }

  const custoExec = toNumberSafe(dados.custo_ultima_r ?? dados.custo_r);
  historico.unshift({
    data: dataExecucao,
    uso_atual: usoAtual,
    fornecedor_afiacao: dados.fornecedor_afiacao || atual.fornecedor_afiacao || "",
    custo_r: custoExec ?? 0,
    responsavel: dados.responsavel || atual.responsavel || "",
    observacoes: dados.observacoes || "",
  });

  const patch = {
    data_ultima_execucao: dataExecucao,
    data_proxima_prevista: dataProxima,
    uso_ultima_execucao: usoAtual,
    uso_atual: usoAtual,
    status: "em_dia",
    fornecedor_afiacao: dados.fornecedor_afiacao ?? atual.fornecedor_afiacao ?? "",
    custo_ultima_r: custoExec,
    responsavel: dados.responsavel || atual.responsavel || "",
    historico_json: JSON.stringify(historico.slice(0, 50)),
    observacoes: dados.observacoes ?? atual.observacoes ?? "",
  };

  return atualizarEntidadeResiliente("ManutencaoFerramenta", "manutencoes_ferramenta", id, patch, [
    "uso_ultima_execucao",
    "uso_atual",
    "custo_ultima_r",
  ]);
}

// ============================================================================
// 5. SEGREGAÇÃO CORTE & DOBRA (Pilar S: RetalhoCD vs MovimentacaoSucata)
// ============================================================================

export async function registrarSegregacaoCorteDobra(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de segregação inválido");
  }

  if (payload.destino === "retalho_aproveitavel") {
    const espessura = toNumberSafe(payload.espessura_mm);
    const comprimento = toNumberSafe(payload.comprimento_mm);
    const largura = toNumberSafe(payload.largura_mm);

    if (!(espessura > 0) || !(comprimento > 0) || !(largura > 0)) {
      throw new Error(
        "Para retalho aproveitável, informe espessura_mm, comprimento_mm e largura_mm maiores que zero"
      );
    }

    const areaCm2 = Math.round((comprimento * largura) / 100);
    const pesoEstimado =
      toNumberSafe(payload.peso_estimado_kg) ??
      Math.round(((espessura * largura * comprimento * 7.85) / 1e6) * 1000) / 1000;

    const retalhoPayload = {
      unidade: payload.unidade || "Matriz AJL",
      origem: payload.origem || "sobra_producao",
      ordem_id: payload.ordem_id || "",
      material: payload.material || "Aço carbono",
      espessura_mm: espessura,
      comprimento_mm: comprimento,
      largura_mm: largura,
      area_cm2: areaCm2,
      peso_estimado_kg: pesoEstimado,
      localizacao: payload.localizacao || "",
      status: "disponivel",
      data_entrada: payload.data_entrada || hojeISO(),
      observacoes: payload.observacoes || "",
    };

    const resRetalho = await criarEntidadeResiliente("RetalhoCD", "retalhos_cd", retalhoPayload, [
      "espessura_mm",
      "comprimento_mm",
      "largura_mm",
      "area_cm2",
      "peso_estimado_kg",
    ]);

    return {
      data: { tipo: "retalho", retalho: resRetalho.data },
      source: resRetalho.source,
      ...(resRetalho.error ? { error: resRetalho.error } : {}),
    };
  }

  if (payload.destino === "sucata_real") {
    const pesoKg = toNumberSafe(payload.peso_kg ?? payload.peso_estimado_kg);
    if (!(pesoKg > 0)) {
      throw new Error("Para sucata real, informe peso_kg maior que zero");
    }

    let cacamba = null;
    if (payload.cacamba_id) {
      const found = await buscarPorIdResiliente("CacambaSucata", "cacambas_sucata", payload.cacamba_id);
      cacamba = found.data;
    }

    const movPayload = {
      unidade: payload.unidade || cacamba?.unidade || "Matriz AJL",
      data: payload.data || hojeISO(),
      tipo_movimentacao: "descarte_cd",
      fabrica: "corte_dobra",
      cacamba_id: payload.cacamba_id || "",
      cacamba_codigo: cacamba?.codigo || payload.cacamba_codigo || "",
      tipo_sucata: payload.tipo_sucata || cacamba?.tipo_sucata || "Aço Carbono FF/FQ",
      ordem_id: payload.ordem_id || "",
      motivo: payload.motivo || "",
      origem_referencia: payload.origem_referencia || payload.ordem_id || "",
      peso_estimado_kg: pesoKg,
      responsavel: payload.responsavel || "",
      observacoes: payload.observacoes || "",
    };

    const resMov = await criarEntidadeResiliente(
      "MovimentacaoSucata",
      "movimentacoes_sucata",
      movPayload,
      ["peso_estimado_kg"]
    );

    let cacambaAtualizada = null;
    let sourceCacamba = resMov.source;
    if (cacamba) {
      const novoPeso =
        Math.round(((toNumberSafe(cacamba.peso_estimado_kg) ?? 0) + pesoKg) * 1000) / 1000;
      const resCac = await atualizarEntidadeResiliente(
        "CacambaSucata",
        "cacambas_sucata",
        payload.cacamba_id,
        { peso_estimado_kg: novoPeso },
        ["peso_estimado_kg"]
      );
      cacambaAtualizada = resCac.data;
      sourceCacamba = resCac.source;
    }

    const source = resMov.source === "base44" && sourceCacamba === "base44" ? "base44" : "fallback";
    return {
      data: { tipo: "sucata", movimentacao: resMov.data, cacamba: cacambaAtualizada },
      source,
      ...(resMov.error ? { error: resMov.error } : {}),
    };
  }

  throw new Error("destino deve ser 'retalho_aproveitavel' ou 'sucata_real'");
}
