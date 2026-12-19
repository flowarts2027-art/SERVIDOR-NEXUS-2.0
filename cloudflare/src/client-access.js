// Mensagem pronta do botão "Copiar acesso" (06/11/2026). Texto pedido pelo Rodrigo, para colar no WhatsApp.
const PANEL_URL = "https://painel.flowarts.com.br/";

export function accessMessage({ name, username, password }) {
  return [
    `Olá, ${name}! Seu painel do Nexus está pronto.`,
    `🔗 Painel: ${PANEL_URL}`,
    `👤 Usuário: ${username}`,
    `🔑 Senha: ${password}`,
    '📲 Entre no painel e toque em "Conectar Instagram". No celular, ele abre a conta que já está logada: é só tocar em Permitir.'
  ].join("\n");
}
