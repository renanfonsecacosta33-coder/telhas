import React, { useEffect, useState, useMemo, useCallback } from "react";
import { base44 } from "@/api/base44Client";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Scale,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  CheckSquare,
  Square,
  PackageCheck,
  Archive,
} from "lucide-react";
import { toast } from "sonner";

export default function AuditoriaBaixasBobinaModal({
  open,
  onOpenChange,
  setorInicial = "ambos", // "telhas" | "corte_dobra" | "ambos"
  unidade = "todas",
}) {
  const queryClient = useQueryClient();
  const [dias, setDias] = useState(15);
  const [setor, setSetor] = useState(setorInicial);
  const [carregando, setCarregando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [pendentes, setPendentes] = useState([]);
  const [resumo, setResumo] = useState(null);
  const [selecionados, setSelecionados] = useState(new Set());
  const [erro, setErro] = useState("");

  useEffect(() => {
    setSetor(setorInicial);
  }, [setorInicial]);

  const carregar = useCallback(async () => {
    if (!open) return;
    setCarregando(true);
    setErro("");
    try {
      const res = await base44.functions.invoke("auditarBaixasBobinas", {
        acao: "listar",
        dias,
        setor,
        unidade,
      });
      if (res?.data?.error) {
        setErro(res.data.error);
        setPendentes([]);
      } else {
        const lista = res?.data?.pendentes || [];
        setPendentes(lista);
        setResumo(res?.data?.resumo || null);
        // Por segurança, nada vem marcado automaticamente — gestor escolhe o que revisar
        setSelecionados(new Set());
      }
    } catch (err) {
      setErro(err?.response?.data?.error || err?.message || "Erro ao consultar auditoria de baixas.");
      setPendentes([]);
    } finally {
      setCarregando(false);
    }
  }, [open, dias, setor, unidade]);

  useEffect(() => {
    if (open) carregar();
  }, [open, carregar]);

  const chaveItem = (it) => `${it.entidade}:${it.id}`;

  const toggleItem = (it) => {
    const k = chaveItem(it);
    setSelecionados((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const selecionarComBobina = () => {
    const next = new Set();
    pendentes.forEach((it) => {
      if (it.tem_bobina && Number(it.kg_estimado_baixa) > 0) next.add(chaveItem(it));
    });
    setSelecionados(next);
  };

  const limparSelecao = () => setSelecionados(new Set());

  const itensSelecionados = useMemo(
    () => pendentes.filter((it) => selecionados.has(chaveItem(it))),
    [pendentes, selecionados]
  );

  const kgSelecionados = useMemo(
    () =>
      Math.round(
        itensSelecionados
          .filter((it) => it.tem_bobina)
          .reduce((acc, it) => acc + (Number(it.kg_estimado_baixa) || 0), 0) * 10
      ) / 10,
    [itensSelecionados]
  );

  const handleAplicar = async () => {
    const elegiveis = itensSelecionados.filter((it) => it.tem_bobina && Number(it.kg_estimado_baixa) > 0);
    if (elegiveis.length === 0) {
      toast.warning("Selecione ao menos uma OP com bobina vinculada para aplicar a baixa.");
      return;
    }
    if (
      !window.confirm(
        `Confirma descontar ${kgSelecionados.toLocaleString("pt-BR")} kg de estoque em ${elegiveis.length} OP(s) selecionada(s)?\n\nCada baixa é idempotente e registrada no AuditLog.`
      )
    ) {
      return;
    }
    setAplicando(true);
    try {
      const res = await base44.functions.invoke("auditarBaixasBobinas", {
        acao: "aplicar",
        itens: elegiveis.map((it) => ({ entidade: it.entidade, id: it.id })),
      });
      if (res?.data?.ok) {
        toast.success(
          `Baixa aplicada em ${res.data.aplicadas} OP(s): -${Number(res.data.kg_total_baixado || 0).toLocaleString("pt-BR")} kg descontados!`
        );
        queryClient.invalidateQueries({ queryKey: ["bobinas"] });
        queryClient.invalidateQueries({ queryKey: ["bobinas-cd-ativas"] });
        queryClient.invalidateQueries({ queryKey: ["slitters"] });
        queryClient.invalidateQueries({ queryKey: ["pre-baixa-bobinas-v2"] });
        await carregar();
      } else {
        toast.error(res?.data?.error || "Falha ao aplicar baixas.");
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || "Erro ao aplicar baixas.");
    } finally {
      setAplicando(false);
    }
  };

  const handleIgnorar = async () => {
    if (itensSelecionados.length === 0) {
      toast.warning("Selecione ao menos uma OP para marcar como já acertada no inventário.");
      return;
    }
    if (
      !window.confirm(
        `Marcar ${itensSelecionados.length} OP(s) como "Já acertado no inventário"?\n\nO peso atual das bobinas NÃO será alterado.`
      )
    ) {
      return;
    }
    setAplicando(true);
    try {
      const res = await base44.functions.invoke("auditarBaixasBobinas", {
        acao: "ignorar",
        itens: itensSelecionados.map((it) => ({ entidade: it.entidade, id: it.id })),
      });
      if (res?.data?.ok) {
        toast.success(`${res.data.ignoradas} OP(s) marcada(s) como já acertadas no inventário.`);
        await carregar();
      } else {
        toast.error(res?.data?.error || "Falha ao marcar OPs.");
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || "Erro ao atualizar OPs.");
    } finally {
      setAplicando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border bg-muted/40">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-lg font-bold">
                <Scale className="w-5 h-5 text-emerald-600" />
                Auditoria de Baixas Pendentes de Bobinas
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                OPs finalizadas recentemente sem baixa registrada no estoque. Revise e aplique somente o que ainda não foi acertado no inventário físico.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={setor}
                onChange={(e) => setSetor(e.target.value)}
                className="h-8 rounded-md border border-border bg-background px-2 text-xs font-semibold"
              >
                <option value="ambos">Ambas as Fábricas</option>
                <option value="telhas">Fábrica de Telhas</option>
                <option value="corte_dobra">Corte & Dobra</option>
              </select>
              <select
                value={dias}
                onChange={(e) => setDias(Number(e.target.value))}
                className="h-8 rounded-md border border-border bg-background px-2 text-xs font-semibold"
              >
                <option value={7}>Últimos 7 dias</option>
                <option value={15}>Últimos 15 dias</option>
                <option value={30}>Últimos 30 dias</option>
              </select>
              <Button size="sm" variant="outline" onClick={carregar} disabled={carregando} className="h-8 gap-1">
                <RefreshCw className={`w-3.5 h-3.5 ${carregando ? "animate-spin" : ""}`} />
                Atualizar
              </Button>
            </div>
          </div>

          {resumo && (
            <div className="grid grid-cols-3 gap-2 pt-2">
              <div className="rounded-lg border border-border bg-background px-3 py-2 text-xs">
                <span className="text-muted-foreground">OPs sem baixa ({resumo.dias}d)</span>
                <div className="text-base font-black">{resumo.total_ops}</div>
              </div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
                <span className="text-emerald-700 dark:text-emerald-300">Com bobina (prontas p/ revisar)</span>
                <div className="text-base font-black text-emerald-700 dark:text-emerald-300">
                  {resumo.com_bobina} ({Number(resumo.total_kg_estimado || 0).toLocaleString("pt-BR")} kg)
                </div>
              </div>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs">
                <span className="text-amber-700 dark:text-amber-300">Sem bobina vinculada</span>
                <div className="text-base font-black text-amber-700 dark:text-amber-300">{resumo.sem_bobina}</div>
              </div>
            </div>
          )}
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {carregando ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
              Auditando OPs finalizadas nas fábricas...
            </div>
          ) : erro ? (
            <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{erro}</span>
            </div>
          ) : pendentes.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500" />
              <p className="text-sm font-bold">Nenhuma baixa pendente neste período!</p>
              <p className="text-xs text-muted-foreground">
                Todas as OPs finalizadas nos últimos {dias} dias já estão com a baixa de bobina registrada ou conferida.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selecionarComBobina}
                    className="font-semibold text-emerald-600 hover:underline"
                  >
                    Selecionar todas com bobina
                  </button>
                  <span className="text-muted-foreground">|</span>
                  <button
                    type="button"
                    onClick={limparSelecao}
                    className="font-semibold text-muted-foreground hover:underline"
                  >
                    Limpar seleção
                  </button>
                </div>
                <span className="text-muted-foreground">
                  Selecionadas: <strong>{itensSelecionados.length}</strong> ({kgSelecionados.toLocaleString("pt-BR")} kg)
                </span>
              </div>

              <div className="border border-border rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5 w-8"></th>
                      <th className="p-2.5 text-left">Pedido / Cliente</th>
                      <th className="p-2.5 text-left">Fábrica / Máquina</th>
                      <th className="p-2.5 text-left">Bobina / Slitter</th>
                      <th className="p-2.5 text-right">KG Calculado</th>
                      <th className="p-2.5 text-center">Data Fim</th>
                      <th className="p-2.5 text-center">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pendentes.map((it) => {
                      const marcado = selecionados.has(chaveItem(it));
                      return (
                        <tr
                          key={chaveItem(it)}
                          onClick={() => toggleItem(it)}
                          className={`cursor-pointer hover:bg-muted/40 ${marcado ? "bg-emerald-500/5" : ""}`}
                        >
                          <td className="p-2.5 text-center">
                            {marcado ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600 mx-auto" />
                            ) : (
                              <Square className="w-4 h-4 text-muted-foreground mx-auto" />
                            )}
                          </td>
                          <td className="p-2.5">
                            <div className="font-bold">#{it.numero_pedido}</div>
                            <div className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                              {it.cliente || it.produto}
                            </div>
                          </td>
                          <td className="p-2.5">
                            <div className="font-semibold">{it.maquina}</div>
                            <div className="text-[10px] text-muted-foreground">
                              {it.setor === "telhas" ? "Telhas" : "Corte & Dobra"} · {it.unidade}
                            </div>
                          </td>
                          <td className="p-2.5 font-mono font-semibold">{it.bobina_label}</td>
                          <td className="p-2.5 text-right font-black">
                            {Number(it.kg_estimado_baixa || 0).toLocaleString("pt-BR")} kg
                          </td>
                          <td className="p-2.5 text-center font-mono">{it.data_finalizacao || "—"}</td>
                          <td className="p-2.5 text-center">
                            {it.tem_bobina ? (
                              <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 text-[10px]">
                                Pronta p/ baixar
                              </Badge>
                            ) : (
                              <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 text-[10px]">
                                Sem bobina
                              </Badge>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={aplicando || itensSelecionados.length === 0}
            onClick={handleIgnorar}
            className="gap-1.5"
          >
            <Archive className="w-4 h-4 text-amber-600" />
            Marcar como Já Acertado no Inventário ({itensSelecionados.length})
          </Button>

          <Button
            size="sm"
            disabled={aplicando || kgSelecionados <= 0}
            onClick={handleAplicar}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5"
          >
            {aplicando ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackageCheck className="w-4 h-4" />}
            Aplicar Baixa nas Selecionadas (-{kgSelecionados.toLocaleString("pt-BR")} kg)
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
