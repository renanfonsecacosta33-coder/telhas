import React from "react";
import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { installDomShims } from "./setupE2E.js";

const DEFAULT_KNOWN_ENTITIES = [
  // V1 Production & Inventory (17)
  "Pedido",
  "PedidoOdoo",
  "OrdemMaquinaCD",
  "OrdemDesbobinadeira",
  "Bobina",
  "ChapaCD",
  "RetalhoCD",
  "Slitter",
  "Isopor",
  "UsoIsopor",
  "Cola",
  "UsosCola",
  "HoraExtra",
  "AlertaRegra",
  "Notificacao",
  "ModeloProduto",
  "Categoria",
  // V2 Gerencia (5)
  "ParametroGerenciaTelha",
  "RefugoTelha",
  "CacambaSucata",
  "MovimentacaoSucata",
  "ManutencaoFerramenta",
  // Shell / Aux
  "ConfiguracaoIA",
  "MensagemChat",
  "AuditLog",
  "Carga",
  "User",
  "ToleranciaEspessura",
  "DesenvolvimentoCD",
];

export const DEFAULT_MANAGER_USER = Object.freeze({
  id: "usr-ger-1",
  full_name: "Carlos Gerente",
  email: "gerencia@ajl.com.br",
  role: "admin",
  gerencia: true,
  setor: "ambos",
  unidade: "Matriz AJL",
  filiais_permitidas: ["Matriz AJL", "Pinhais", "Ivaiporã", "Ponta Grossa"],
});

function clone(value) {
  if (value === undefined) return undefined;
  return structuredClone(value);
}

function makeHttpError(message, status) {
  const err = new Error(message);
  err.status = status;
  err.response = { status, data: { message } };
  return err;
}

function sanitizePrioridadeNivel(payload, { rejectInvalid = false } = {}) {
  if (!payload || typeof payload !== "object") return payload;
  if (!("prioridade_nivel" in payload)) return payload;

  const val = payload.prioridade_nivel;
  if (typeof val === "number" && !Number.isNaN(val)) {
    payload.prioridade_nivel = Math.max(1, Math.min(5, Math.round(val)));
    return payload;
  }

  if (typeof val === "string") {
    const trimmed = val.trim();
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isNaN(parsed) && String(parsed) === trimmed && parsed >= 1 && parsed <= 5) {
      payload.prioridade_nivel = parsed;
      return payload;
    }

    const up = trimmed.toUpperCase();
    if (up === "RETIRA_AGORA" || up.includes("RETIRA")) {
      payload.prioridade_nivel = 1;
      return payload;
    }
    if (up === "ROTA" || up.includes("ROTA") || up === "PRIORIDADE" || up.includes("URGENTE")) {
      payload.prioridade_nivel = 2;
      return payload;
    }

    if (rejectInvalid) {
      throw makeHttpError(
        "Error in field prioridade_nivel: Input should be a valid number, unable to parse string as a number",
        422
      );
    }
    delete payload.prioridade_nivel;
    return payload;
  }

  if (rejectInvalid && val !== undefined && val !== null) {
    throw makeHttpError("Error in field prioridade_nivel: Input should be a valid number", 422);
  }
  delete payload.prioridade_nivel;
  return payload;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof RegExp) && !(value instanceof Date);
}

const FILTER_OPERATORS = new Set([
  "$eq",
  "$ne",
  "$in",
  "$nin",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$exists",
  "$regex",
  "$options",
  "$not",
]);

function matchesFieldCondition(actual, cond) {
  if (cond instanceof RegExp) {
    return actual != null && cond.test(String(actual));
  }
  if (Array.isArray(cond)) {
    if (Array.isArray(actual)) {
      return JSON.stringify(actual) === JSON.stringify(cond) || cond.includes(actual);
    }
    return cond.includes(actual);
  }
  if (isPlainObject(cond)) {
    const keys = Object.keys(cond);
    const hasOperators = keys.some((k) => FILTER_OPERATORS.has(k));
    if (!hasOperators) {
      return JSON.stringify(actual) === JSON.stringify(cond);
    }
    return keys.every((op) => {
      if (op === "$options") return true;
      const target = cond[op];
      switch (op) {
        case "$eq":
          return actual === target;
        case "$ne":
          return actual !== target;
        case "$in":
          return Array.isArray(target) && target.includes(actual);
        case "$nin":
          return Array.isArray(target) && !target.includes(actual);
        case "$gt":
          return actual != null && actual > target;
        case "$gte":
          return actual != null && actual >= target;
        case "$lt":
          return actual != null && actual < target;
        case "$lte":
          return actual != null && actual <= target;
        case "$exists":
          return Boolean(target) ? actual !== undefined : actual === undefined;
        case "$regex": {
          if (actual == null) return false;
          const re = target instanceof RegExp ? target : new RegExp(String(target), cond.$options || "");
          return re.test(String(actual));
        }
        case "$not":
          return !matchesFieldCondition(actual, target);
        default:
          return true;
      }
    });
  }
  return actual === cond;
}

function matchesFilter(record, query = {}) {
  if (!query || typeof query !== "object") return true;
  return Object.entries(query).every(([key, expected]) => {
    if (key === "$or" && Array.isArray(expected)) {
      return expected.some((subQuery) => matchesFilter(record, subQuery));
    }
    if (key === "$and" && Array.isArray(expected)) {
      return expected.every((subQuery) => matchesFilter(record, subQuery));
    }
    if (key === "$not" && isPlainObject(expected)) {
      return !matchesFilter(record, expected);
    }
    const actual = record?.[key];
    return matchesFieldCondition(actual, expected);
  });
}

function sortRecords(records, sortSpec) {
  if (!sortSpec) return records;

  let comparators = [];
  if (typeof sortSpec === "string") {
    const desc = sortSpec.startsWith("-");
    const field = desc ? sortSpec.slice(1) : sortSpec;
    if (field) comparators.push({ field, desc });
  } else if (isPlainObject(sortSpec)) {
    comparators = Object.entries(sortSpec).map(([field, dir]) => ({
      field,
      desc: dir === -1 || dir === "desc" || dir === "DESC",
    }));
  }

  if (comparators.length === 0) return records;

  return [...records].sort((a, b) => {
    for (const { field, desc } of comparators) {
      const va = a?.[field];
      const vb = b?.[field];
      if (va == null && vb == null) continue;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va < vb) return desc ? 1 : -1;
      if (va > vb) return desc ? -1 : 1;
    }
    return 0;
  });
}

function projectRecordFields(record, fields) {
  if (!Array.isArray(fields) || fields.length === 0) return record;
  const projected = {};
  if ("id" in record) projected.id = record.id;
  for (const field of fields) {
    if (field in record) {
      projected[field] = record[field];
    }
  }
  return projected;
}

function applyUpdatePatch(existing, rawPatch, { strictPydantic = false } = {}) {
  const patch = clone(rawPatch || {});
  const hasUpdateOps =
    isPlainObject(patch) &&
    ("$set" in patch || "$unset" in patch || "$inc" in patch);

  if (!hasUpdateOps) {
    const sanitized = sanitizePrioridadeNivel(patch, { rejectInvalid: strictPydantic });
    return {
      ...existing,
      ...sanitized,
      id: existing.id,
      updated_date: new Date().toISOString(),
    };
  }

  const next = clone(existing);
  if (isPlainObject(patch.$set)) {
    const sanitizedSet = sanitizePrioridadeNivel(clone(patch.$set), {
      rejectInvalid: strictPydantic,
    });
    Object.assign(next, sanitizedSet);
  }
  if (isPlainObject(patch.$unset)) {
    for (const key of Object.keys(patch.$unset)) {
      if (key !== "id") delete next[key];
    }
  }
  if (isPlainObject(patch.$inc)) {
    for (const [key, delta] of Object.entries(patch.$inc)) {
      const currentNum = Number(next[key]) || 0;
      next[key] = currentNum + Number(delta || 0);
    }
  }
  next.id = existing.id;
  next.updated_date = new Date().toISOString();
  return next;
}

export function createMockBase44Runtime(seed = {}, options = {}) {
  let seq = 0;
  const stores = new Map();
  const subscribers = new Map();
  const unavailableEntities = new Set(options.unavailableEntities || []);
  const transientErrors = new Map();
  const strictPydantic = Boolean(options.strictPydantic);

  for (const name of DEFAULT_KNOWN_ENTITIES) {
    stores.set(name, []);
    subscribers.set(name, new Set());
  }

  for (const [entityName, items] of Object.entries(seed || {})) {
    stores.set(entityName, Array.isArray(items) ? clone(items) : []);
    if (!subscribers.has(entityName)) {
      subscribers.set(entityName, new Set());
    }
  }

  let activeUser = options.user === undefined ? clone(DEFAULT_MANAGER_USER) : clone(options.user);
  let authError = options.authError || null;
  const functionCalls = [];
  const odooNotifications = [];
  const entityHandlers = new Map();

  function ensureStore(entityName) {
    if (!stores.has(entityName)) stores.set(entityName, []);
    if (!subscribers.has(entityName)) subscribers.set(entityName, new Set());
    return stores.get(entityName);
  }

  function consumeTransientError(entityName, method) {
    const key = `${entityName}.${method}`;
    if (transientErrors.has(key)) {
      const err = transientErrors.get(key);
      transientErrors.delete(key);
      throw err;
    }
  }

  function assertAvailable(entityName) {
    if (unavailableEntities.has(entityName)) {
      throw makeHttpError(`Entity ${entityName} not found (404)`, 404);
    }
  }

  function notifySubscribers(entityName, eventType, data) {
    const set = subscribers.get(entityName);
    if (!set) return;
    for (const cb of set) {
      try {
        cb({ type: eventType, entity: entityName, data: clone(data) });
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  function getEntityHandler(entityName) {
    if (entityHandlers.has(entityName)) return entityHandlers.get(entityName);

    const handler = {
      async list(sortSpec, limit) {
        consumeTransientError(entityName, "list");
        assertAvailable(entityName);
        const sorted = sortRecords(ensureStore(entityName), sortSpec);
        const sliced = typeof limit === "number" ? sorted.slice(0, limit) : sorted;
        return clone(sliced);
      },

      async filter(query = {}, sortOrOptions, limit) {
        consumeTransientError(entityName, "filter");
        assertAvailable(entityName);
        const filtered = ensureStore(entityName).filter((item) => matchesFilter(item, query));

        if (isPlainObject(sortOrOptions)) {
          const {
            sort,
            limit: optLimit,
            cursor,
            fields,
          } = sortOrOptions;
          const sorted = sortRecords(filtered, sort);
          const effectiveLimit = typeof optLimit === "number" ? optLimit : limit;
          const start = cursor ? Math.max(0, Number(cursor) || 0) : 0;
          const end =
            typeof effectiveLimit === "number" ? start + effectiveLimit : sorted.length;
          const sliced = sorted
            .slice(start, end)
            .map((item) => projectRecordFields(item, fields));
          const hasMore = end < sorted.length;
          return {
            items: clone(sliced),
            next_cursor: hasMore ? String(end) : null,
            has_more: hasMore,
          };
        }

        const sorted = sortRecords(filtered, sortOrOptions);
        const sliced = typeof limit === "number" ? sorted.slice(0, limit) : sorted;
        return clone(sliced);
      },

      async count(query = {}) {
        consumeTransientError(entityName, "count");
        assertAvailable(entityName);
        return ensureStore(entityName).filter((item) => matchesFilter(item, query)).length;
      },

      async get(id) {
        consumeTransientError(entityName, "get");
        assertAvailable(entityName);
        const found = ensureStore(entityName).find((item) => item.id === id);
        if (!found) throw makeHttpError(`${entityName} ${id} not found`, 404);
        return clone(found);
      },

      async create(data) {
        consumeTransientError(entityName, "create");
        assertAvailable(entityName);
        const payload = sanitizePrioridadeNivel(clone(data || {}), {
          rejectInvalid: strictPydantic,
        });
        const now = new Date().toISOString();
        const record = {
          ...payload,
          id: payload.id || `b44_${entityName.toLowerCase()}_${++seq}`,
          created_date: payload.created_date || now,
          updated_date: payload.updated_date || now,
        };
        ensureStore(entityName).push(record);
        notifySubscribers(entityName, "create", record);
        return clone(record);
      },

      async update(id, patch) {
        consumeTransientError(entityName, "update");
        assertAvailable(entityName);
        const list = ensureStore(entityName);
        const idx = list.findIndex((item) => item.id === id);
        if (idx === -1) throw makeHttpError(`${entityName} ${id} not found`, 404);
        const updated = applyUpdatePatch(list[idx], patch, { strictPydantic });
        list[idx] = updated;
        notifySubscribers(entityName, "update", updated);
        return clone(updated);
      },

      async updateMany(filterOrIds, patch) {
        consumeTransientError(entityName, "updateMany");
        assertAvailable(entityName);
        const list = ensureStore(entityName);
        const updatedList = [];
        for (let i = 0; i < list.length; i += 1) {
          const matches = Array.isArray(filterOrIds)
            ? filterOrIds.includes(list[i].id)
            : matchesFilter(list[i], filterOrIds);
          if (matches) {
            list[i] = applyUpdatePatch(list[i], patch, { strictPydantic });
            updatedList.push(clone(list[i]));
            notifySubscribers(entityName, "update", list[i]);
          }
        }
        return updatedList;
      },

      async delete(id) {
        consumeTransientError(entityName, "delete");
        assertAvailable(entityName);
        const list = ensureStore(entityName);
        const idx = list.findIndex((item) => item.id === id);
        if (idx === -1) throw makeHttpError(`${entityName} ${id} not found`, 404);
        const [removed] = list.splice(idx, 1);
        notifySubscribers(entityName, "delete", removed);
        return { success: true };
      },

      subscribe(callback) {
        if (!subscribers.has(entityName)) subscribers.set(entityName, new Set());
        const set = subscribers.get(entityName);
        set.add(callback);
        return () => set.delete(callback);
      },
    };

    entityHandlers.set(entityName, handler);
    return handler;
  }

  const entitiesProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined;
        return getEntityHandler(prop);
      },
    }
  );

  const auth = {
    async me() {
      if (!activeUser) throw makeHttpError("Not authenticated", 401);
      return clone(activeUser);
    },
    async updateMe(patch) {
      if (!activeUser) throw makeHttpError("Not authenticated", 401);
      activeUser = { ...activeUser, ...clone(patch || {}) };
      return clone(activeUser);
    },
    async logout() {
      activeUser = null;
      return { success: true };
    },
    redirectToLogin: vi.fn(),
  };

  const functions = {
    async invoke(name, payload) {
      const entry = { name, payload: clone(payload), timestamp: new Date().toISOString() };
      functionCalls.push(entry);
      if (name === "notificarStatusOdoo") {
        odooNotifications.push(entry);
        return {
          data: {
            ok: true,
            synced: true,
            numero_pedido: payload?.numero_pedido,
          },
        };
      }
      if (name === "ajlIaChat") {
        return {
          data: {
            texto: "Resposta mock AJL IA",
            tools_usadas: [],
          },
        };
      }
      return { data: { ok: true } };
    },
  };

  const integrations = {
    Core: {
      async UploadFile({ file }) {
        return { file_url: `https://mock.ajl.local/uploads/${file?.name || "anexo.png"}` };
      },
      async SendEmail() {
        return { ok: true };
      },
    },
  };

  const base44 = {
    entities: entitiesProxy,
    auth,
    functions,
    integrations,
  };

  return {
    base44,
    functionCalls,
    odooNotifications,
    setUser(nextUser) {
      activeUser = nextUser === null ? null : clone(nextUser);
    },
    getUser() {
      return clone(activeUser);
    },
    setAuthError(nextError) {
      authError = nextError;
    },
    getAuthContextValue() {
      return {
        user: clone(activeUser),
        isAuthenticated: Boolean(activeUser),
        isLoadingAuth: false,
        isLoadingPublicSettings: false,
        authError,
        appPublicSettings: { id: "ajl-test-app", public_settings: {} },
        authChecked: true,
        logout: () => auth.logout(),
        navigateToLogin: () => auth.redirectToLogin(),
        checkUserAuth: async () => clone(activeUser),
        checkAppState: async () => {},
      };
    },
    setEntityAvailable(name, available) {
      if (available) unavailableEntities.delete(name);
      else unavailableEntities.add(name);
    },
    simulateMissingEntity(name, missing = true) {
      if (missing) unavailableEntities.add(name);
      else unavailableEntities.delete(name);
    },
    setTransientErrorOnce(entity, method, error) {
      transientErrors.set(
        `${entity}.${method}`,
        error || makeHttpError(`Rate limit exceeded on ${entity}.${method}`, 429)
      );
    },
    getCollection(entityName) {
      return clone(ensureStore(entityName));
    },
    seedCollection(entityName, items) {
      stores.set(entityName, Array.isArray(items) ? clone(items) : []);
    },
  };
}

let activeRuntime = createMockBase44Runtime();

export function getMockRuntime() {
  return activeRuntime;
}

export function getRuntime() {
  return activeRuntime;
}

export async function resetMockBase44Runtime(seed = {}, options = {}) {
  if (typeof localStorage !== "undefined") localStorage.clear();
  if (typeof sessionStorage !== "undefined") sessionStorage.clear();
  if (typeof window !== "undefined") window.history.pushState({}, "", "/");
  try {
    const { queryClientInstance } = await import("@/lib/query-client");
    queryClientInstance?.clear();
  } catch {
    // Ignore if query-client unavailable
  }
  try {
    const gp = await import("@/lib/gerencia/gerenciaPersistence");
    gp.resetEntidadesIndisponiveisCache?.();
  } catch {
    // Ignore if gerenciaPersistence unavailable
  }
  activeRuntime = createMockBase44Runtime(seed, options);
  return activeRuntime;
}

export function createDelegatingBase44Proxy() {
  const entityCache = new Map();
  const entitiesProxy = new Proxy(
    {},
    {
      get(_target, entityName) {
        if (typeof entityName !== "string") return undefined;
        if (!entityCache.has(entityName)) {
          const handlerProxy = new Proxy(
            {},
            {
              get(_hTarget, method) {
                return (...args) => activeRuntime.base44.entities[entityName][method](...args);
              },
            }
          );
          entityCache.set(entityName, handlerProxy);
        }
        return entityCache.get(entityName);
      },
    }
  );

  const authProxy = new Proxy(
    {},
    {
      get(_target, method) {
        if (method === "redirectToLogin") {
          return (...args) => activeRuntime.base44.auth.redirectToLogin(...args);
        }
        return (...args) => activeRuntime.base44.auth[method](...args);
      },
    }
  );

  const functionsProxy = {
    invoke: (...args) => activeRuntime.base44.functions.invoke(...args),
  };

  const integrationsProxy = {
    Core: {
      UploadFile: (...args) => activeRuntime.base44.integrations.Core.UploadFile(...args),
      SendEmail: (...args) => activeRuntime.base44.integrations.Core.SendEmail(...args),
    },
  };

  return {
    entities: entitiesProxy,
    auth: authProxy,
    functions: functionsProxy,
    integrations: integrationsProxy,
  };
}

export function createMockAuthContextModule() {
  return {
    AuthProvider: ({ children }) => React.createElement(React.Fragment, null, children),
    useAuth: () => activeRuntime.getAuthContextValue(),
  };
}

export function createMockSupabaseClient() {
  const channelStub = {
    on() {
      return channelStub;
    },
    subscribe() {
      return channelStub;
    },
    unsubscribe() {
      return Promise.resolve("ok");
    },
  };
  return {
    channel: () => channelStub,
    removeChannel: () => Promise.resolve("ok"),
    removeAllChannels: () => Promise.resolve([]),
  };
}

export function createMockSupabaseClientModule() {
  const client = createMockSupabaseClient();
  return {
    supabase: client,
    default: client,
  };
}

async function waitForAppSettled(route) {
  // Wait for lazy route Suspense fallback to resolve to actual page content
  await screen.findAllByRole("heading", undefined, { timeout: 5000 }).catch(async () => {
    await screen.findAllByText(/AJL|Telhas|Corte|SCRAP|Produção|Setor|Page Not Found/i, undefined, {
      timeout: 5000,
    });
  });
  return route;
}

export async function renderGerenciaApp({
  route = "/gerencia-producao",
  seed = {},
  user = DEFAULT_MANAGER_USER,
  unavailableEntities = [],
  strictPydantic = false,
  preserveStorage = false,
} = {}) {
  installDomShims();
  if (!preserveStorage) {
    await resetMockBase44Runtime(seed, { user, unavailableEntities, strictPydantic });
  } else {
    try {
      const { queryClientInstance } = await import("@/lib/query-client");
      queryClientInstance?.clear();
    } catch {
      // ignore
    }
  }
  window.history.pushState({}, "", route);
  const { default: App } = await import("@/App");
  const result = render(React.createElement(App));
  await waitForAppSettled(route);
  return {
    ...result,
    runtime: activeRuntime,
  };
}

export async function remountGerenciaApp(prevRender, route = "/gerencia-producao") {
  if (prevRender?.unmount) {
    prevRender.unmount();
  }
  try {
    const { queryClientInstance } = await import("@/lib/query-client");
    queryClientInstance?.clear();
  } catch {
    // ignore
  }
  window.history.pushState({}, "", route);
  const { default: App } = await import("@/App");
  const result = render(React.createElement(App));
  await waitForAppSettled(route);
  return {
    ...result,
    runtime: activeRuntime,
  };
}
