// Envio de mensagens no direct do Instagram (28/10/2026, pedido do Rodrigo).
// Ideia trazida do ChatbotX (MIT, github.com/ChatbotXIO/ChatbotX, integrations/instagram):
// com login pelo Instagram (graph.instagram.com), o direct sai por "me/messages",
// usando o token da própria conta. Assim não depende do id guardado no login, que
// pode ser diferente do id que a Meta usa no aviso (webhook) — causa provável do
// "comentou QUERO e não recebeu nada no direct".
// O caminho antigo ("{id da conta}/messages") continua como reserva.
// Só tenta a reserva quando a Meta RESPONDE com erro: em falha de rede ou tempo
// esgotado a mensagem pode ter saído, então não repete (evita direct duplicado).

const GRAPH = "https://graph.instagram.com/";

async function post(request, token, path, body) {
  let response;
  try {
    response = await request(GRAPH + path, {
      method: "POST",
      headers: { authorization: "Bearer " + token, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000)
    });
  } catch (cause) {
    const error = new Error(String(cause?.message || cause || "instagram_network").slice(0, 200));
    error.network = true;
    throw error;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const meta = payload?.error || {};
    // 02/12/2026: guarda também o código e o subcódigo da Meta, para saber a causa real.
    const codes = [meta.code, meta.error_subcode].filter(v => v !== undefined && v !== null && v !== "").join("/");
    const error = new Error((String(meta.message || "instagram_" + response.status) + (codes ? " (#" + codes + ")" : "")).slice(0, 200));
    error.status = response.status;
    error.code = meta.code;
    error.subcode = meta.error_subcode;
    throw error;
  }
  return payload;
}

export function messagePaths(igUserId = "") {
  const id = String(igUserId || "").trim();
  return id && id !== "me" ? ["me/messages", encodeURIComponent(id) + "/messages"] : ["me/messages"];
}

// recipient: { comment_id } (resposta privada a um comentário) ou { id } (pessoa no direct).
// 02/12/2026: quando os dois caminhos falham, o erro mostra os DOIS motivos.
// Antes só aparecia o do caminho de reserva, que escondia o erro verdadeiro do me/messages.
export async function sendInstagramMessage({ request = fetch, token, igUserId = "", recipient, message }) {
  const failures = [];
  let lastError = null;
  for (const path of messagePaths(igUserId)) {
    try {
      return await post(request, token, path, { recipient, message });
    } catch (error) {
      lastError = error;
      failures.push({ path: path.startsWith("me/") ? "me" : "conta", error });
      if (error.network) break;
    }
  }
  if (failures.length > 1 && new Set(failures.map(f => f.error.message)).size > 1) {
    const combined = new Error(failures.map(f => f.path + ": " + f.error.message).join(" | ").slice(0, 300));
    combined.status = failures[0].error.status;
    combined.code = failures[0].error.code;
    combined.subcode = failures[0].error.subcode;
    combined.attempts = failures.map(f => ({ path: f.path, message: f.error.message, code: f.error.code, subcode: f.error.subcode }));
    throw combined;
  }
  throw lastError || new Error("instagram_send_failed");
}
