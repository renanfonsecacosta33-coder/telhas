import React from "react";
import BuscaPcpInput from "@/components/pcp/BuscaPcpInput";
import {
  Search,
  ChevronDown,
  Globe,
  Zap,
  Clock,
  AlertTriangle,
  Factory,
  CheckCircle2,
  Layers,
  Truck,
  Flame,
  Calendar
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from "@/components/ui/dropdown-menu";

/* ─────────────────────────────────────────────────────────────
   PAINEL LATERAL DE FILTROS DA CENTRAL PCP (rail fixa escura)
   Filiais · Busca · Prazos & SLA · Status & Indicadores · Prioridade · Setor · Vendedor · Estoque MP
   Totalmente otimizado: alto contraste com letras brancas no azul quando ativo!
   ───────────────────────────────────────────────────────────── */

function Sec({ label, icon: Icon, children, badge }) {
  return (
    <div className="py-3.5 border-t border-slate-800 flex flex-col gap-1.5 first:border-t-0 first:pt-0">
      {label && (
        <div className="flex items-center justify-between text-[11px] tracking-[0.08em] uppercase text-slate-400 font-bold mb-0.5 px-1">
          <span className="flex items-center gap-1.5">
            {Icon && <Icon className="w-3.5 h-3.5 text-blue-400" />}
            {label}
          </span>
          {badge && (
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 font-bold border border-slate-700">
              {badge}
            </span>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

function Opt({ on, onClick, title, children, badge, badgeColor, icon: Icon, highlight }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`group flex justify-between items-center w-full px-2.5 py-2 rounded-lg text-left cursor-pointer border transition-all duration-150
        focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-400
        ${
          on
            ? "bg-blue-600 border-blue-400 text-white font-bold shadow-md shadow-blue-900/30"
            : highlight
            ? "border-amber-500/30 bg-amber-500/10 text-amber-200 font-medium hover:bg-slate-800 hover:text-white hover:border-slate-700"
            : "border-transparent text-slate-300 font-medium hover:bg-slate-800 hover:text-white hover:border-slate-700"
        }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {Icon && (
          <Icon
            className={`w-3.5 h-3.5 shrink-0 ${
              on ? "text-white" : highlight ? "text-amber-400" : "text-slate-400 group-hover:text-white"
            }`}
          />
        )}
        <span className={`truncate text-[12.5px] ${on ? "text-white font-bold" : ""}`}>{children}</span>
      </div>
      {badge !== undefined && (
        <span
          className={`tabular-nums text-xs px-2 py-0.5 rounded font-black shrink-0 transition-colors ${
            on
              ? "bg-blue-800 text-white border border-blue-300/40"
              : badgeColor || "bg-slate-800 text-slate-300 border border-slate-700/60"
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

export default function PainelFiltrosPCP({
  // Filiais
  temAcessoGlobalCentrais,
  statsLoja,
  filiaisPcpExibidas,
  lojaSelecionada,
  onMudarLoja,
  // Mês de chegada no PCP
  filtroMes,
  setFiltroMes,
  opcoesMes,
  // Indicadores
  stats,
  // Busca
  busca,
  setBusca,
  onLimparBusca,
  tiposBusca,
  tipoBusca,
  setTipoBusca,
  modelosRapidos,
  onSelecionarModeloRapido,
  // Status (unificado com indicadores)
  filtros,
  filtro,
  setFiltro,
  // Prioridade / Logística
  filtroPrioridade,
  setFiltroPrioridade,
  statsPrioridade,
  // Setor
  filtroSetor,
  setFiltroSetor,
  countsSetor
}) {
  const tipoBuscaAtual = tiposBusca.find((t) => t.id === tipoBusca) || tiposBusca[0];
  const IconeTipoBusca = tipoBuscaAtual.icon;

  return (
    <aside className="w-full lg:fixed lg:top-[57px] lg:bottom-0 lg:left-0 lg:z-20 lg:w-60 shrink-0 bg-slate-900 text-slate-300 px-3.5 py-4 lg:overflow-y-auto flex flex-col text-[13px] font-medium no-scrollbar select-none">
      
      {/* 1. FILIAIS (dropdown) */}
      <Sec label="Filiais" icon={Globe}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center justify-between gap-2 w-full px-2.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-[12.5px] font-bold hover:bg-slate-700 hover:border-slate-600 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-400"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span className="truncate">
                  {lojaSelecionada === "todas"
                    ? "Todas as Centrais"
                    : filiaisPcpExibidas.find((f) => f.id === lojaSelecionada)?.label || lojaSelecionada}
                </span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <span className="tabular-nums text-xs px-2 py-0.5 rounded font-black bg-blue-600 text-white">
                  {lojaSelecionada === "todas" ? statsLoja.todas : statsLoja[lojaSelecionada] || 0}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 p-1 bg-slate-900 border-slate-800 text-white">
            {temAcessoGlobalCentrais && (
              <DropdownMenuItem
                onClick={() => onMudarLoja("todas")}
                className={`flex items-center justify-between cursor-pointer text-xs rounded-md py-1.5 px-2 font-medium ${
                  lojaSelecionada === "todas" ? "bg-blue-600 text-white font-bold" : "text-slate-200 hover:bg-slate-800"
                }`}
              >
                <span>Todas as Centrais</span>
                <span className="text-[10px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-slate-800">
                  {statsLoja.todas}
                </span>
              </DropdownMenuItem>
            )}
            {filiaisPcpExibidas.map((f) => (
              <DropdownMenuItem
                key={f.id}
                onClick={() => onMudarLoja(f.id)}
                className={`flex items-center justify-between cursor-pointer text-xs rounded-md py-1.5 px-2 font-medium ${
                  lojaSelecionada === f.id ? "bg-blue-600 text-white font-bold" : "text-slate-200 hover:bg-slate-800"
                }`}
              >
                <span className="truncate">{f.label}</span>
                <span className="text-[10px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-slate-800">
                  {statsLoja[f.id] || 0}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </Sec>

      {/* 1.1 MÊS DE CHEGADA NO PCP */}
      <Sec label="Mês de Chegada no PCP" icon={Calendar}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center justify-between gap-2 w-full px-2.5 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-[12.5px] font-bold hover:bg-slate-700 hover:border-slate-600 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-400"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span className="truncate">
                  {(opcoesMes || []).find((m) => m.id === filtroMes)?.label || "Todos os meses"}
                </span>
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 p-1 max-h-72 overflow-y-auto bg-slate-900 border-slate-800 text-white">
            {(opcoesMes || []).map((m) => (
              <DropdownMenuItem
                key={m.id}
                onClick={() => setFiltroMes(m.id)}
                className={`flex items-center justify-between cursor-pointer text-xs rounded-md py-1.5 px-2 font-medium ${
                  filtroMes === m.id ? "bg-blue-600 text-white font-bold" : "text-slate-200 hover:bg-slate-800"
                }`}
              >
                <span className="truncate">{m.label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </Sec>

      {/* 2. BUSCA */}
      <Sec label="Busca de Pedidos" icon={Search}>
        <div className="flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500 transition-colors">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <BuscaPcpInput value={busca} onChange={setBusca} onClear={onLimparBusca} placeholder={tipoBuscaAtual.placeholder} />
        </div>

        {/* Seletor do tipo de busca */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Alternar tipo de busca"
              className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[11.5px] text-slate-400 hover:bg-slate-800 hover:text-white transition-colors w-full justify-between border border-slate-800 hover:border-slate-700"
            >
              <span className="flex items-center gap-1.5">
                <IconeTipoBusca className="w-3.5 h-3.5 text-blue-400" />
                {tipoBuscaAtual.label}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-500" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 p-1 bg-slate-900 border-slate-800 text-white">
            <div className="px-2 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
              Filtrar Busca Por
            </div>
            {tiposBusca.map((t) => {
              const ItemIcon = t.icon;
              const isSelected = tipoBusca === t.id;
              return (
                <DropdownMenuItem
                  key={t.id}
                  onClick={() => setTipoBusca(t.id)}
                  className={`flex items-center gap-2 cursor-pointer text-xs rounded-md py-1.5 px-2 font-medium ${
                    isSelected
                      ? "bg-blue-600 text-white font-bold"
                      : "text-slate-200 hover:bg-slate-800"
                  }`}
                >
                  <ItemIcon className={`w-3.5 h-3.5 ${isSelected ? "text-white" : "text-blue-400"}`} />
                  <span className="flex-1">{t.label}</span>
                  {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Modelos rápidos */}
        {tipoBusca === "modelo" && (
          <div className="flex items-center gap-1.5 flex-wrap pt-1">
            {modelosRapidos.map((mod) => {
              const ativo = busca.toLowerCase().trim() === mod.toLowerCase().trim();
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => onSelecionarModeloRapido(mod)}
                  className={`px-2 py-0.5 rounded text-[11px] font-bold transition-colors ${
                    ativo
                      ? "bg-blue-600 text-white"
                      : "bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 hover:text-white"
                  }`}
                >
                  {mod}
                </button>
              );
            })}
          </div>
        )}
      </Sec>

      {/* 3. STATUS & INDICADORES DA FILA (FUSÃO INTERATIVA SEM REPETIÇÃO) */}
      <Sec label="Status & Fila PCP" icon={Layers}>
        <Opt
          on={filtro === "pendente_distribuicao"}
          onClick={() => setFiltro("pendente_distribuicao")}
          icon={AlertTriangle}
          badge={stats.pendentes}
          badgeColor={stats.pendentes > 0 ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" : undefined}
          title="Pedidos ainda não distribuídos — aguardando roteamento do PCP"
        >
          Não Distribuído
        </Opt>

        <Opt
          on={filtro === "distribuido"}
          onClick={() => setFiltro("distribuido")}
          icon={Factory}
          badge={stats.distribuidos}
          badgeColor="bg-indigo-500/20 text-indigo-300 border border-indigo-500/40"
          title="Já distribuídos e na máquina, aguardando o início da produção"
        >
          Distribuídos (na máquina)
        </Opt>

        <Opt
          on={filtro === "producao_iniciada"}
          onClick={() => setFiltro("producao_iniciada")}
          icon={Zap}
          badge={stats.iniciadas}
          badgeColor={stats.iniciadas > 0 ? "bg-blue-500 text-white font-black" : undefined}
          title="Produção já iniciada — inclui pedidos que avançaram para outras etapas"
        >
          Produção Iniciada
        </Opt>

        <Opt
          on={filtro === "concluido"}
          onClick={() => setFiltro("concluido")}
          icon={CheckCircle2}
          badge={stats.concluidos}
          badgeColor="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
          title="Pedidos já 100% fabricados e finalizados"
        >
          Concluídos
        </Opt>

        <Opt
          on={filtro === "todos"}
          onClick={() => setFiltro("todos")}
          icon={Layers}
          badge={stats.total}
          title="Histórico geral completo de todos os pedidos"
        >
          Todos
        </Opt>
      </Sec>

      {/* 5. PRIORIDADE & LOGÍSTICA */}
      <Sec label="Prioridade & Logística" icon={Truck}>
        <Opt
          on={filtroPrioridade === "todos"}
          onClick={() => setFiltroPrioridade("todos")}
          badge={statsPrioridade?.total || 0}
        >
          Todas as Prioridades
        </Opt>

        <Opt
          on={filtroPrioridade === "retira_agora"}
          onClick={() => setFiltroPrioridade("retira_agora")}
          icon={Flame}
          badge={statsPrioridade?.retira || 0}
          badgeColor="bg-red-500/20 text-red-300 border border-red-500/40"
          title="Cliente aguardando na fábrica para retirar agora"
        >
          ⚡🚨 Retira Balcão
        </Opt>

        <Opt
          on={filtroPrioridade === "rota"}
          onClick={() => setFiltroPrioridade("rota")}
          icon={Truck}
          badge={statsPrioridade?.rota || 0}
          badgeColor="bg-blue-500/20 text-blue-300 border border-blue-500/40"
          title="Carga programada para caminhão de rota"
        >
          🚚 Carga de Rota
        </Opt>

        <Opt
          on={filtroPrioridade === "alta"}
          onClick={() => setFiltroPrioridade("alta")}
          icon={AlertTriangle}
          badge={statsPrioridade?.alta || 0}
          badgeColor="bg-amber-500/20 text-amber-300 border border-amber-500/40"
          title="Prioridade Alta autorizada pelo gestor (P1 ou P2)"
        >
          🔥 Prioridade Alta (P1/P2)
        </Opt>
      </Sec>

      {/* 6. SETOR INDUSTRIAL */}
      <Sec label="Setor Industrial" icon={Factory}>
        <Opt
          on={filtroSetor === "todos"}
          onClick={() => setFiltroSetor("todos")}
          badge={countsSetor.total}
        >
          Todos os Setores
        </Opt>

        <Opt
          on={filtroSetor === "telhas"}
          onClick={() => setFiltroSetor("telhas")}
          badge={countsSetor.telhas}
          title="Fábrica de Telhas (Trapezoidal, Ondulada, etc.)"
        >
          🏭 Telhas
        </Opt>

        <Opt
          on={filtroSetor === "corte_dobra"}
          onClick={() => setFiltroSetor("corte_dobra")}
          badge={countsSetor.cd}
          title="Corte & Dobra (Desbobinador, Guilhotina, Dobradeira)"
        >
          ✂️ Corte & Dobra
        </Opt>

        <Opt
          on={filtroSetor === "frisadas"}
          onClick={() => setFiltroSetor("frisadas")}
          badge={countsSetor.frisadas || 0}
          title="Chapas Frisadas"
        >
          🌀 Frisadas
        </Opt>

        <Opt
          on={filtroSetor === "ambos"}
          onClick={() => setFiltroSetor("ambos")}
          badge={countsSetor.ambos}
          title="Pedidos mistos com itens em ambos os barracões"
        >
          🔄 Mistos (Telha + C&D)
        </Opt>
      </Sec>

    </aside>
  );
}