import { base44 } from "@/api/base44Client";

/**
 * Grava a atualização e CONFIRMA no servidor que ela realmente ficou salva.
 *
 * Por que existe: uma requisição de finalização pode ser perdida (Wi-Fi do galpão,
 * aba recarregada, servidor sob carga). A tela mostrava "finalizado" por causa da
 * atualização otimista, mas o banco continuava "pendente" — e ao atualizar o tablet
 * o pedido voltava para a fila da máquina.
 *
 * Aqui a gravação só termina quando a leitura de volta do servidor mostra o status
 * desejado. Se não mostrar, grava de novo. Se ainda assim não confirmar, lança erro
 * para a tela avisar o operador em vez de fingir que finalizou.
 */
export async function gravarComConfirmacao(entidade, id, dados, { tentativas = 4 } = {}) {
  const alvo = String(dados?.status || "").toLowerCase();
  let ultimoErro = null;

  for (let i = 0; i < tentativas; i++) {
    try {
      const salvo = await base44.entities[entidade].update(id, dados);
      if (!alvo) return salvo;

      const atual = await base44.entities[entidade].get(id).catch(() => null);
      if (atual && String(atual.status || "").toLowerCase() === alvo) return atual;

      ultimoErro = new Error(
        `O servidor não confirmou a gravação (status no banco: ${atual?.status || "desconhecido"}).`
      );
    } catch (err) {
      ultimoErro = err;
    }

    if (i < tentativas - 1) {
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }

  throw ultimoErro || new Error("Não foi possível confirmar a gravação no servidor.");
}