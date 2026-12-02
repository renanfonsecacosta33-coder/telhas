import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

const CHAVE_QR_CUSTO = "qr_custo_etiqueta";
const ROLES_PERMITIDAS = new Set(["admin", "super_admin", "gestor", "diretoria"]);

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function gerarHashComSalt(senha: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const saltHex = toHex(saltBytes.buffer);
  const encoded = new TextEncoder().encode(`${saltHex}:${senha}`);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return `${saltHex}:${toHex(digest)}`;
}

function extrairRoleUsuario(user: any): string {
  return String(
    user?.role ||
      user?.cargo ||
      user?.perfil ||
      user?.tipo_usuario ||
      ""
  )
    .trim()
    .toLowerCase();
}

function extrairIdentificacaoUsuario(user: any): string {
  const nome = String(user?.full_name || user?.name || user?.nome || "").trim();
  const email = String(user?.email || "").trim();
  if (nome && email && nome.toLowerCase() !== email.toLowerCase()) {
    return `${nome} (${email})`;
  }
  return nome || email || "Admin";
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) {
      return Response.json({ error: "Não autenticado." }, { status: 401 });
    }

    const role = extrairRoleUsuario(user);
    if (!ROLES_PERMITIDAS.has(role)) {
      return Response.json(
        { error: "Apenas Admin ou Gestor pode gerenciar a senha do QR Code de Custos." },
        { status: 403 }
      );
    }

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const acao = String(body?.acao || "status").trim().toLowerCase();

    const existentes = await base44.asServiceRole.entities.ConfiguracaoSegurancaQR.filter(
      { chave: CHAVE_QR_CUSTO },
      "-updated_date",
      5
    ).catch(() => []);

    const atual = Array.isArray(existentes) && existentes.length > 0 ? existentes[0] : null;

    if (acao === "status") {
      return Response.json({
        configurada: Boolean(atual?.senha_hash),
        atualizado_por: atual?.atualizado_por || null,
        atualizado_em: atual?.atualizado_em || atual?.updated_date || null,
      });
    }

    if (acao === "definir") {
      const novaSenha = String(body?.senha || "").trim();
      if (novaSenha.length < 4) {
        return Response.json(
          { error: "A senha deve ter pelo menos 4 caracteres." },
          { status: 400 }
        );
      }
      if (novaSenha.length > 64) {
        return Response.json(
          { error: "A senha deve ter no máximo 64 caracteres." },
          { status: 400 }
        );
      }

      const senhaHash = await gerarHashComSalt(novaSenha);
      const atualizadoPor = extrairIdentificacaoUsuario(user);
      const atualizadoEm = new Date().toISOString();

      const payload = {
        chave: CHAVE_QR_CUSTO,
        senha_hash: senhaHash,
        atualizado_por: atualizadoPor,
        atualizado_em: atualizadoEm,
      };

      if (atual?.id) {
        await base44.asServiceRole.entities.ConfiguracaoSegurancaQR.update(atual.id, payload);
      } else {
        await base44.asServiceRole.entities.ConfiguracaoSegurancaQR.create(payload);
      }

      return Response.json({
        ok: true,
        configurada: true,
        atualizado_por: atualizadoPor,
        atualizado_em: atualizadoEm,
      });
    }

    return Response.json({ error: "Ação inválida." }, { status: 400 });
  } catch (error: any) {
    return Response.json(
      { error: error?.message || "Erro interno ao configurar senha do QR Code." },
      { status: 500 }
    );
  }
});
