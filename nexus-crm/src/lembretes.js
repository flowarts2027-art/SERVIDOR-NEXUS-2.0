/* Lembrete automático de pagamento (02/12/2026).
   Para cada cliente da Cobrança, o CRM gera a cobrança Pix do mês e manda no WhatsApp:
   - "antes": X dias antes do vencimento;
   - "dia": no dia do vencimento;
   - "depois": Y dias depois, se ainda não pagou.
   Cada lembrete sai uma vez só por cobrança (tabela charge_reminders).
   Só manda das 8h às 20h (horário de Brasília), com o WhatsApp da conta conectado.
   Cobrança paga ou com "Já paguei" (aguardando confirmação) não recebe lembrete. */
import { waState, queueMessage } from './crm.js';

export const REMINDER_DEFAULTS = {
  before: 2,
  after: 1,
  msg_before: 'Olá {nome}! Passando para lembrar que sua mensalidade de {valor} vence em {vencimento}. Para pagar pelo Pix, acesse: {link}',
  msg_day: 'Olá {nome}! Sua mensalidade de {valor} vence hoje ({vencimento}). Para pagar pelo Pix, acesse: {link}',
  msg_after: 'Olá {nome}, ainda não identificamos o pagamento da mensalidade de {valor}, que venceu em {vencimento}. Se já pagou, desconsidere. Para pagar pelo Pix, acesse: {link}',
};
const LATE_WINDOW = 7; // se o lembrete "depois" não saiu no dia certo (WhatsApp desligado), tenta por mais 7 dias
const START_HOUR = 8, END_HOUR = 20;
export const DEFAULT_PUBLIC_URL = 'https://nexus-crm.diamantehinode2015.workers.dev';

const dayNum = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400_000;
const br = iso => iso.split('-').reverse().join('/');
function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function dueDate(month, day) {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, '0')}`;
}
export function nowSaoPaulo(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(x => [x.type, x.value]));
  return { today: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/* Qual lembrete vale hoje para um cliente? Olha o vencimento do mês passado, deste e do próximo.
   Não cobra mês com vencimento antes do dia em que o cliente foi cadastrado. */
export function reminderDue(today, dueDay, cfg, createdDay = '') {
  const month = today.slice(0, 7), t = dayNum(today);
  for (const m of [shiftMonth(month, -1), month, shiftMonth(month, 1)]) {
    const due = dueDate(m, dueDay), d = dayNum(due);
    if (createdDay && due < createdDay) continue;
    let stage = null;
    if (t < d) { if (cfg.before > 0 && t >= d - cfg.before) stage = 'antes'; }
    else if (t === d) stage = 'dia';
    else if (cfg.after > 0 && t >= d + cfg.after && t <= d + cfg.after + LATE_WINDOW) stage = 'depois';
    if (stage) return { month: m, due, stage };
  }
  return null;
}

export function reminderText(template, c, ch, link, currency) {
  const first = (c.name || '').trim().split(/\s+/)[0] || '';
  return String(template)
    .replace(/\{nome\}/gi, first)
    .replace(/\{valor\}/gi, currency(ch.amount))
    .replace(/\{vencimento\}/gi, br(ch.due_date))
    .replace(/\{link\}/gi, link)
    .replace(/\s+,/g, ',').trim();
}

export async function reminderCfg(env, acc) {
  const a = await env.DB.prepare('SELECT rem_enabled,rem_before,rem_after,rem_msg_before,rem_msg_day,rem_msg_after FROM accounts WHERE id=?').bind(acc).first();
  if (!a) return null;
  return {
    enabled: a.rem_enabled ? 1 : 0,
    before: a.rem_before ?? REMINDER_DEFAULTS.before,
    after: a.rem_after ?? REMINDER_DEFAULTS.after,
    msg_before: a.rem_msg_before || REMINDER_DEFAULTS.msg_before,
    msg_day: a.rem_msg_day || REMINDER_DEFAULTS.msg_day,
    msg_after: a.rem_msg_after || REMINDER_DEFAULTS.msg_after,
  };
}

/* Roda os lembretes de uma conta. helpers: { chargeFor(env, acc, client, month), currency } */
export async function remindersFor(env, acc, helpers, { manual = false, now = new Date() } = {}) {
  const cfg = await reminderCfg(env, acc);
  if (!cfg || (!cfg.enabled && !manual)) return { sent: 0, reason: 'desligado' };
  const { today, hour } = nowSaoPaulo(now);
  if (!manual && (hour < START_HOUR || hour >= END_HOUR)) return { sent: 0, reason: 'fora do horário (8h às 20h)' };
  if ((await waState(env, acc)).state !== 'online') return { sent: 0, reason: 'WhatsApp desconectado' };
  const base = String(env.PUBLIC_URL || DEFAULT_PUBLIC_URL).replace(/\/+$/, '');
  const list = await env.DB.prepare('SELECT * FROM clients WHERE account_id=? ORDER BY id').bind(acc).all();
  let sent = 0;
  for (const c of list.results) {
    const hit = reminderDue(today, c.due_day, cfg, String(c.created_at || '').slice(0, 10));
    if (!hit) continue;
    const ch = await helpers.chargeFor(env, acc, c, hit.month);
    if (!ch || ch.status !== 'pending') continue;
    const done = await env.DB.prepare('SELECT 1 FROM charge_reminders WHERE charge_id=? AND stage=?').bind(ch.id, hit.stage).first();
    if (done) continue;
    // "depois" só sai uma vez, mesmo que o "antes" ou o "dia" tenham falhado
    const lock = await env.DB.prepare('INSERT OR IGNORE INTO charge_reminders(charge_id,stage,sent_at) VALUES(?,?,?)').bind(ch.id, hit.stage, new Date().toISOString()).run();
    if (!lock.meta.changes) continue;
    const tpl = hit.stage === 'antes' ? cfg.msg_before : hit.stage === 'dia' ? cfg.msg_day : cfg.msg_after;
    await queueMessage(env, acc, c.whatsapp, reminderText(tpl, c, ch, `${base}/pagar/${ch.public_token}`, helpers.currency));
    sent++;
  }
  return { sent };
}

/* Agendador (a cada 30 min): todas as contas ativas com o lembrete ligado */
export async function runReminders(env, helpers, opts = {}) {
  const r = await env.DB.prepare('SELECT id FROM accounts WHERE active=1 AND rem_enabled=1').all();
  let sent = 0;
  for (const a of r.results) {
    try { sent += (await remindersFor(env, a.id, helpers, opts)).sent || 0; }
    catch (e) { console.error('lembrete conta', a.id, e.message); } // ex.: conta sem Pix configurado
  }
  return { sent };
}
