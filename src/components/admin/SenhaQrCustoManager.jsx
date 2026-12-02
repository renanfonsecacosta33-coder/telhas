import React, { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Lock, ShieldCheck, Eye, EyeOff, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { formatarDataHoraBrasilia } from "@/lib/auditoriaHistoricoPcpHelper";

export default function SenhaQrCustoManager() {
  const [carregando, setCarregando] = useState(true);
  const [semPermissao, setSemPermissao] = useState(false);
  const [status, setStatus] = useState({
    configurada: false,
    atualizado_por: null,
    atualizado_em: null,
  });
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const carregarStatus = async () => {
    setCarregando(true);
    setSemPermissao(false);
    try {
      const res = await base44.functions.invoke("configurarSenhaQrCusto", { acao: "status" });
      if (res?.data) {
        setStatus({
          configurada: Boolean(res.data.configurada),
          atualizado_por: res.data.atualizado_por || null,
          atualizado_em: res.data.atualizado_em || null,
        });
      }
    } catch (err) {
      if (err?.response?.status === 403 || err?.response?.status === 401) {
        setSemPermissao(true);
      }
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregarStatus();
  }, []);

  const handleSalvar = async (e) => {
    e.preventDefault();
    if (novaSenha.trim().length < 4) {
      toast.error("A senha deve ter pelo menos 4 caracteres.");
      return;
    }
    if (novaSenha.trim() !== confirmarSenha.trim()) {
      toast.error("A confirmação da senha não confere.");
      return;
    }
    setSalvando(true);
    try {
      const res = await base44.functions.invoke("configurarSenhaQrCusto", {
        acao: "definir",
        senha: novaSenha.trim(),
      });
      if (res?.data?.ok) {
        setStatus({
          configurada: true,
          atualizado_por: res.data.atualizado_por,
          atualizado_em: res.data.atualizado_em,
        });
        setNovaSenha("");
        setConfirmarSenha("");
        toast.success("Senha do QR Code de Custos salva com segurança!");
      } else {
        toast.error(res?.data?.error || "Não foi possível salvar a senha.");
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.message || "Erro ao salvar senha.");
    } finally {
      setSalvando(false);
    }
  };

  if (semPermissao) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              Senha do QR Code de Custos (Etiquetas PCP)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Define a senha gerencial exigida no celular ao ler o QR Code das etiquetas de produtos finalizados para consultar os custos reais de produção.
            </p>
          </div>
        </div>

        {carregando ? (
          <Badge variant="outline" className="gap-1 text-xs">
            <Loader2 className="w-3 h-3 animate-spin" /> Verificando...
          </Badge>
        ) : status.configurada ? (
          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Ativa e Protegida
          </Badge>
        ) : (
          <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            Não Configurada (QR Bloqueado)
          </Badge>
        )}
      </div>

      {status.configurada && status.atualizado_por && (
        <div className="text-xs text-muted-foreground bg-muted/40 border border-border rounded-lg px-3 py-2">
          Última definição por <strong className="text-foreground">{status.atualizado_por}</strong> em{" "}
          <strong className="text-foreground">
            {formatarDataHoraBrasilia(status.atualizado_em, "data registrada")}
          </strong>
          . A senha é armazenada criptografada (hash SHA-256 + salt) e validada exclusivamente no servidor.
        </div>
      )}

      <form onSubmit={handleSalvar} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold">
            {status.configurada ? "Nova Senha Gerencial" : "Definir 1ª Senha Gerencial"}
          </Label>
          <div className="relative">
            <Input
              type={mostrar ? "text" : "password"}
              value={novaSenha}
              onChange={(e) => setNovaSenha(e.target.value)}
              placeholder="Mínimo 4 caracteres"
              autoComplete="new-password"
              className="pr-9"
            />
            <button
              type="button"
              onClick={() => setMostrar((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              tabIndex={-1}
            >
              {mostrar ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs font-semibold">Confirmar Senha</Label>
          <Input
            type={mostrar ? "text" : "password"}
            value={confirmarSenha}
            onChange={(e) => setConfirmarSenha(e.target.value)}
            placeholder="Repita a senha"
            autoComplete="new-password"
          />
        </div>

        <Button
          type="submit"
          disabled={salvando || novaSenha.trim().length < 4 || novaSenha !== confirmarSenha}
          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-2"
        >
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
          {status.configurada ? "Alterar Senha do QR" : "Salvar 1ª Senha do QR"}
        </Button>
      </form>
    </div>
  );
}
