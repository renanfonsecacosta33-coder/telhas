import React, { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Loader2,
  AlertTriangle,
  ShieldAlert,
  Factory,
  Layers,
  Scale,
  Clock,
  DollarSign,
  TrendingUp,
  Package,
  CheckCircle2,
} from "lucide-react";
import { LOGO_AJL_PUBLIC_PATH } from "@/lib/logoAjlZpl";
import { formatarDataHoraBrasilia } from "@/lib/auditoriaHistoricoPcpHelper";

function brl(valor) {
  const n = Number(valor) || 0;
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function numBr(valor, casas = 2) {
  const n = Number(valor) || 0;
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas,
  });
}

function formatarTempoSegundos(seg) {
  const s = Number(seg) || 0;
  if (s <= 0) return "Estimativa fabril";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = Math.round(s % 60);
  if (h > 0) return `${h}h ${m}min`;
  if (m > 0) return `${m}min ${r}s`;
  return `${r}s`;
}

export default function EtiquetaCustoQR() {
  const { pedido: pedidoParam } = useParams();
  const [searchParams] = useSearchParams();
  const itemParam = searchParams.get("item") || "";
  const volParam = searchParams.get("vol") || "";
  const ofParam = searchParams.get("of") || "";

  const numeroPedido = decodeURIComponent(String(pedidoParam || "")).replace(/^#+/, "").toUpperCase();

  const [verificandoConfig, setVerificandoConfig] = useState(true);
  const [configurada, setConfigurada] = useState(true);
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const [dados, setDados] = useState(null);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const res = await base44.functions.invoke("getPedidoCustoQR", {
          acao: "verificar_configuracao",
        });
        if (ativo && res?.data) {
          setConfigurada(Boolean(res.data.configurada));
        }
      } catch {
        // Se falhar o pre-check, deixa tentar o submit normal
      } finally {
        if (ativo) setVerificandoConfig(false);
      }
    })();
    return () => {
      ativo = false;
    };
  }, []);

  const handleConsultar = async (e) => {
    e?.preventDefault();
    if (!senha.trim()) {
      setErro("Digite a senha gerencial para continuar.");
      return;
    }
    setCarregando(true);
    setErro("");
    try {
      const res = await base44.functions.invoke("getPedidoCustoQR", {
        acao: "consultar",
        pedido: numeroPedido,
        item: itemParam,
        vol: volParam,
        of: ofParam,
        senha: senha.trim(),
      });
      if (res?.data?.error) {
        setErro(res.data.error);
        if (res.data.codigo === "SENHA_NAO_CONFIGURADA") {
          setConfigurada(false);
        }
      } else if (res?.data?.pedido) {
        setDados(res.data);
        setSenha("");
      } else {
        setErro("Não foi possível carregar os dados de custo.");
      }
    } catch (err) {
      const msg =
        err?.response?.data?.error ||
        err?.data?.error ||
        err?.message ||
        "Senha incorreta ou erro ao consultar custos.";
      setErro(msg);
      if (err?.response?.status === 423 || err?.response?.data?.codigo === "SENHA_NAO_CONFIGURADA") {
        setConfigurada(false);
      }
    } finally {
      setCarregando(false);
    }
  };

  const handleBloquear = () => {
    setDados(null);
    setSenha("");
    setErro("");
  };

  // Estado bloqueado — tela de senha gerencial
  if (!dados) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
          <div className="bg-white px-6 py-5 flex flex-col items-center border-b-4 border-slate-950">
            <img
              src={LOGO_AJL_PUBLIC_PATH}
              alt="AJL Ferro e Aço"
              className="h-12 w-auto object-contain"
            />
            <span className="text-[11px] font-black uppercase tracking-widest text-slate-700 mt-1.5">
              Rastreabilidade & Custos de Produção
            </span>
          </div>

          <div className="p-6 space-y-5">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6 text-emerald-400" />
              </div>
              <h1 className="text-lg font-black text-white">
                Acesso Restrito — Pedido #{numeroPedido || "—"}
              </h1>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                {itemParam && (
                  <Badge variant="outline" className="border-slate-700 text-slate-300 text-xs">
                    Item {itemParam}
                  </Badge>
                )}
                {volParam && (
                  <Badge variant="outline" className="border-slate-700 text-slate-300 text-xs">
                    Vol {volParam}
                  </Badge>
                )}
                {ofParam && (
                  <Badge variant="outline" className="border-slate-700 text-slate-300 font-mono text-xs">
                    {ofParam}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-400 pt-1">
                Informe a senha gerencial para visualizar a composição completa de custos de produção deste pedido.
              </p>
            </div>

            {verificandoConfig ? (
              <div className="flex items-center justify-center py-6 gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                Verificando proteção de acesso...
              </div>
            ) : !configurada ? (
              <div className="rounded-xl bg-amber-950/50 border border-amber-600/50 p-4 text-amber-200 text-xs space-y-2">
                <div className="flex items-center gap-2 font-bold text-amber-300">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  Senha ainda não cadastrada
                </div>
                <p className="leading-relaxed">
                  Por segurança, a visualização de custos via QR Code permanece bloqueada até que um{" "}
                  <strong>Administrador ou Gestor</strong> cadastre a primeira senha em{" "}
                  <strong>Configurações → Regras de Produção</strong>.
                </p>
              </div>
            ) : (
              <form onSubmit={handleConsultar} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Senha Gerencial de Custos
                  </label>
                  <div className="relative">
                    <Input
                      type={mostrarSenha ? "text" : "password"}
                      value={senha}
                      onChange={(e) => {
                        setSenha(e.target.value);
                        if (erro) setErro("");
                      }}
                      placeholder="Digite a senha..."
                      autoFocus
                      autoComplete="off"
                      className="bg-slate-950 border-slate-700 text-white pr-10 h-11 text-base"
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarSenha((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                      tabIndex={-1}
                    >
                      {mostrarSenha ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {erro && (
                  <div className="rounded-lg bg-red-950/60 border border-red-700/60 px-3 py-2 text-xs text-red-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{erro}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={carregando || !senha.trim()}
                  className="w-full h-11 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm gap-2"
                >
                  {carregando ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )}
                  {carregando ? "Validando e apurando custos..." : "Desbloquear Custos de Produção"}
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Estado desbloqueado — Visão Completa de Custos de Produção
  const { pedido, resumoFinanceiro: res, itens = [], itemDestaqueIndex = 0, consultadoEm } = dados;
  const itemDestaque = itens[itemDestaqueIndex] || itens[0] || null;
  const totalBasePct = Math.max(res?.custoTotal || 0, 0.01);
  const pctAco = Math.round(((res?.custoAco || 0) / totalBasePct) * 100);
  const pctEps = Math.round(((res?.custoEps || 0) / totalBasePct) * 100);
  const pctCola = Math.round(((res?.custoCola || 0) / totalBasePct) * 100);
  const pctOp = Math.max(0, 100 - pctAco - pctEps - pctCola);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      {/* Header fixo */}
      <div className="bg-slate-900 border-b border-slate-800 sticky top-0 z-20">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-white rounded-lg px-2 py-1 shrink-0">
              <img src={LOGO_AJL_PUBLIC_PATH} alt="AJL" className="h-6 w-auto object-contain" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-black text-white truncate">
                  Custos · Pedido #{pedido?.numero_pedido}
                </h1>
                <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40 text-[10px]">
                  Desbloqueado
                </Badge>
              </div>
              <p className="text-xs text-slate-400 truncate">
                {pedido?.cliente_nome} · {pedido?.unidade}
                {pedido?.vendedor_nome ? ` · Vend: ${pedido.vendedor_nome}` : ""}
              </p>
            </div>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={handleBloquear}
            className="border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-200 gap-1.5 shrink-0"
          >
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            Bloquear
          </Button>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-5 space-y-5">
        {/* KPIs Consolidados do Pedido Inteiro */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
              Custo Total Pedido
            </div>
            <div className="text-xl font-black text-white mt-1">{brl(res?.custoTotal)}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {itens.length} {itens.length === 1 ? "item/OP" : "itens/OPs"}
            </div>
          </div>

          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Scale className="w-3.5 h-3.5 text-sky-400" />
              Aço Consumido
            </div>
            <div className="text-xl font-black text-white mt-1">{numBr(res?.kgAco, 1)} kg</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {res?.metros > 0 ? `${numBr(res.metros, 1)} m lineares` : "Corte & Dobra / Peças"}
            </div>
          </div>

          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Custo / Kg
            </div>
            <div className="text-xl font-black text-white mt-1">{brl(res?.custoPorKg)}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {res?.custoPorMetro > 0 ? `${brl(res.custoPorMetro)} / m` : "Inclui IPI e operac."}
            </div>
          </div>

          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              Tempo Produção
            </div>
            <div className="text-xl font-black text-white mt-1">
              {formatarTempoSegundos(res?.tempoSegundos)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Operac.: {brl(res?.custoOperacional)}
            </div>
          </div>
        </div>

        {/* Fechamento Comercial (Venda / Lucro / Margem) quando disponível */}
        {res?.precoVenda > 0 && (
          <div className="rounded-2xl bg-gradient-to-br from-emerald-950/60 to-slate-900 border border-emerald-700/50 p-4">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-emerald-300 mb-3">
              <TrendingUp className="w-4 h-4" />
              Fechamento Comercial do Pedido (Odoo × Fábrica)
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <div className="text-[11px] text-slate-400">Valor de Venda</div>
                <div className="text-lg font-black text-white">{brl(res.precoVenda)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Lucro Bruto Est.</div>
                <div
                  className={`text-lg font-black ${
                    (res.lucroBruto || 0) >= 0 ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {brl(res.lucroBruto)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Margem Bruta</div>
                <div
                  className={`text-lg font-black ${
                    (res.margemBrutaPct || 0) >= 20
                      ? "text-emerald-400"
                      : (res.margemBrutaPct || 0) >= 10
                        ? "text-amber-400"
                        : "text-red-400"
                  }`}
                >
                  {numBr(res.margemBrutaPct, 1)}%
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Composição de Custos Consolidada */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-400" />
              Composição de Custos do Pedido Inteiro
            </h2>
            <span className="text-[11px] text-slate-400">IPI Aço: {numBr(res?.aliquotaIpi, 2)}%</span>
          </div>

          <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-800">
            {pctAco > 0 && <div style={{ width: `${pctAco}%` }} className="bg-sky-500" title="Aço" />}
            {pctEps > 0 && <div style={{ width: `${pctEps}%` }} className="bg-amber-400" title="EPS" />}
            {pctCola > 0 && <div style={{ width: `${pctCola}%` }} className="bg-purple-500" title="Cola PU" />}
            {pctOp > 0 && <div style={{ width: `${pctOp}%` }} className="bg-emerald-500" title="Operacional" />}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="flex items-center gap-1.5 text-slate-400">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                Aço + IPI ({pctAco}%)
              </div>
              <div className="text-sm font-black text-white mt-1">{brl(res?.custoAco)}</div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="flex items-center gap-1.5 text-slate-400">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                EPS / Isopor ({pctEps}%)
              </div>
              <div className="text-sm font-black text-white mt-1">{brl(res?.custoEps)}</div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="flex items-center gap-1.5 text-slate-400">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                Cola PU ({pctCola}%)
              </div>
              <div className="text-sm font-black text-white mt-1">{brl(res?.custoCola)}</div>
            </div>
            <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5">
              <div className="flex items-center gap-1.5 text-slate-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                Operacional ({pctOp}%)
              </div>
              <div className="text-sm font-black text-white mt-1">{brl(res?.custoOperacional)}</div>
            </div>
          </div>
        </div>

        {/* Destaque do Produto desta Etiqueta */}
        {itemDestaque && (
          <div className="rounded-2xl bg-slate-900 border-2 border-emerald-500/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-emerald-400" />
                <h2 className="text-xs font-black uppercase tracking-wider text-emerald-300">
                  Produto desta Etiqueta
                  {pedido?.item_consultado ? ` · Item ${pedido.item_consultado}` : ""}
                  {pedido?.vol_consultado ? ` · Vol ${pedido.vol_consultado}` : ""}
                </h2>
              </div>
              <Badge className="bg-emerald-600 text-white font-black">
                {brl(itemDestaque.custoTotal)}
              </Badge>
            </div>

            <div>
              <p className="text-base font-black text-white">{itemDestaque.produto}</p>
              {itemDestaque.descricao && (
                <p className="text-xs text-slate-400 mt-0.5">{itemDestaque.descricao}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-slate-300">
                <span className="px-2 py-0.5 rounded bg-slate-800">
                  Máquina: <strong>{itemDestaque.maquina}</strong>
                </span>
                {itemDestaque.operador && (
                  <span className="px-2 py-0.5 rounded bg-slate-800">
                    Operador: <strong>{itemDestaque.operador}</strong>
                  </span>
                )}
                {itemDestaque.bobinaCodigo && (
                  <span className="px-2 py-0.5 rounded bg-sky-950 border border-sky-700/60 text-sky-300">
                    Bobina: <strong>{itemDestaque.bobinaCodigo}</strong>
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-slate-800">
                  Origem aço: <strong>{itemDestaque.origemCustoAco}</strong>
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-slate-950 border border-slate-800 divide-y divide-slate-800 text-xs">
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-slate-400">
                  Aço ({numBr(itemDestaque.kgAco, 1)} kg × {brl(itemDestaque.custoKgBase)} + {numBr(itemDestaque.aliquotaIpi, 2)}% IPI = {brl(itemDestaque.custoKgAco)}/kg)
                </span>
                <span className="font-bold text-white">{brl(itemDestaque.custoAco)}</span>
              </div>
              {itemDestaque.custoEps > 0 && (
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="text-slate-400">EPS / Isopor ({numBr(itemDestaque.metros, 1)} m)</span>
                  <span className="font-bold text-white">{brl(itemDestaque.custoEps)}</span>
                </div>
              )}
              {itemDestaque.custoCola > 0 && (
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="text-slate-400">Cola PU Bi-componente ({numBr(itemDestaque.metros, 1)} m)</span>
                  <span className="font-bold text-white">{brl(itemDestaque.custoCola)}</span>
                </div>
              )}
              <div className="px-3 py-2 flex items-center justify-between">
                <span className="text-slate-400">
                  Operacional / Máquina ({formatarTempoSegundos(itemDestaque.tempoSegundos)})
                </span>
                <span className="font-bold text-white">{brl(itemDestaque.custoOperacional)}</span>
              </div>
              <div className="px-3 py-2.5 flex items-center justify-between bg-emerald-950/30">
                <span className="font-black text-emerald-300">
                  Total do Item ({itemDestaque.custoPorMetro > 0 ? `${brl(itemDestaque.custoPorMetro)}/m · ` : ""}{brl(itemDestaque.custoPorKg)}/kg)
                </span>
                <span className="font-black text-emerald-300 text-sm">{brl(itemDestaque.custoTotal)}</span>
              </div>
            </div>
          </div>
        )}

        {/* Todos os Itens / OPs do Pedido */}
        {itens.length > 1 && (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Factory className="w-4 h-4 text-sky-400" />
              Todos os Produtos / OPs deste Pedido ({itens.length})
            </h2>
            <div className="space-y-2">
              {itens.map((it, idx) => (
                <div
                  key={it.id || idx}
                  className={`rounded-xl border p-3 text-xs ${
                    idx === itemDestaqueIndex
                      ? "border-emerald-500/50 bg-emerald-950/15"
                      : "border-slate-800 bg-slate-950/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-white flex items-center gap-1.5">
                        {idx === itemDestaqueIndex && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span>{it.produto}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {it.setor} · {it.maquina} · {numBr(it.kgAco, 1)} kg
                        {it.metros > 0 ? ` · ${numBr(it.metros, 1)} m` : ""}
                        {it.bobinaCodigo ? ` · Bobina ${it.bobinaCodigo}` : ""}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-black text-white">{brl(it.custoTotal)}</div>
                      <div className="text-[10px] text-slate-400">
                        Aço {brl(it.custoAco)} · Op {brl(it.custoOperacional)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="text-center text-[11px] text-slate-500">
          Consulta auditada em {formatarDataHoraBrasilia(consultadoEm, "agora")} (Horário de Brasília) · AJL Ferro e Aço
        </p>
      </div>
    </div>
  );
}
