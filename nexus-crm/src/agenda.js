/* Agenda (04/12/2026): horários com dia e hora, ligados ao contato do WhatsApp.
   - Avisa quando o horário bate com outro já marcado.
   - Lembrete automático no WhatsApp X horas antes (das 7h às 22h de Brasília, com o WhatsApp conectado).
   - Se o cliente responder "sim" depois do lembrete, o horário fica "confirmado". */
import { waState, queueMessage, leadByPhone, fullPhone } from './crm.js';

export const STATUS = ['marcado', 'confirmado', 'feito', 'faltou', 'cancelado'];
export const AGENDA_DEFAULTS = { enabled: 0, hours: 24, message: 'Olá {nome}! Lembrete do seu horário {servico}no dia {data} às {hora}. Para confirmar, responda SIM.' };
const START_HOUR = 7, END_HOUR = 22;

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const fail = (message, status = 400, extra = {}) => json({ error: message, ...extra }, status);
const clean = (v, n = 255) => String(v ?? '').trim().slice(0, n);
const iso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };
const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').trim();

export function brParts(when) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(when)).map(x => [x.type, x.value]));
  return { data: `${p.day}/${p.month}`, hora: `${p.hour}:${p.minute}`, hour: Number(p.hour) };
}
export function fillAgenda(text, a) {
  const { data, hora } = brParts(a.starts_at);
  const first = String(a.name || '').trim().split(/\s+/)[0] || '';
  return String(text).replace(/\{nome\}/gi, first).replace(/\{data\}/gi, data).replace(/\{hora\}/gi, hora)
    .replace(/\{servico\}/gi, a.title ? '(' + a.title + ') ' : '').replace(/\s+([,!?.])/g, '$1').replace(/ {2,}/g, ' ');
}
export async function agendaCfg(env, acc) {
  const r = await env.DB.prepare('SELECT enabled,hours,message FROM appt_cfg WHERE account_id=?').bind(acc).first();
  return { ...AGENDA_DEFAULTS, ...(r || {}), message: r?.message || AGENDA_DEFAULTS.message };
}
async function conflicts(env, acc, start, minutes, skipId = 0) {
  const s = Date.parse(start), e = s + minutes * 60_000;
  const r = await env.DB.prepare(`SELECT id,name,starts_at,minutes FROM appointments WHERE account_id=? AND status IN ('marcado','confirmado')
    AND id<>? AND starts_at < ? AND starts_at > ?`).bind(acc, skipId, new Date(e).toISOString(), new Date(s - 24 * 3600_000).toISOString()).all();
  return r.results.filter(a => Date.parse(a.starts_at) + a.minutes * 60_000 > s);
}

export async function agendaApi(req, env, url, acc, input) {
  const p = url.pathname, m = req.method;
  if (!p.startsWith('/api/agenda')) return null;

  if (p === '/api/agenda/config' && m === 'GET') return json({ ...(await agendaCfg(env, acc)), defaults: AGENDA_DEFAULTS });
  if (p === '/api/agenda/config' && m === 'PUT') {
    const x = await input(req), hours = Number(x.hours), message = clean(x.message, 1000);
    if (!Number.isInteger(hours) || hours < 1 || hours > 72) return fail('Horas antes: de 1 a 72.');
    if (!message) return fail('Escreva a mensagem do lembrete.');
    await env.DB.prepare(`INSERT INTO appt_cfg(account_id,enabled,hours,message) VALUES(?,?,?,?)
      ON CONFLICT(account_id) DO UPDATE SET enabled=excluded.enabled,hours=excluded.hours,message=excluded.message`).bind(acc, x.enabled ? 1 : 0, hours, message).run();
    return json({ ok: true });
  }

  if (p === '/api/agenda' && m === 'GET') {
    const from = iso(url.searchParams.get('from')) || new Date(Date.now() - 86400_000).toISOString();
    const to = iso(url.searchParams.get('to')) || new Date(Date.parse(from) + 15 * 86400_000).toISOString();
    const lead = Number(url.searchParams.get('lead_id')) || 0;
    const r = lead
      ? await env.DB.prepare('SELECT * FROM appointments WHERE account_id=? AND lead_id=? ORDER BY starts_at DESC LIMIT 20').bind(acc, lead).all()
      : await env.DB.prepare('SELECT * FROM appointments WHERE account_id=? AND starts_at>=? AND starts_at<? ORDER BY starts_at LIMIT 500').bind(acc, from, to).all();
    return json({ appointments: r.results });
  }

  if (p === '/api/agenda' && m === 'POST') {
    const x = await input(req);
    const starts = iso(x.starts_at), minutes = Math.round(Number(x.minutes) || 30);
    if (!starts) return fail('Escolha o dia e a hora.');
    if (minutes < 5 || minutes > 600) return fail('Duração: de 5 a 600 minutos.');
    let leadId = Number(x.lead_id) || null, name = clean(x.name, 150), phone = '';
    if (leadId) {
      const l = await env.DB.prepare('SELECT id,name,phone FROM leads WHERE id=? AND account_id=?').bind(leadId, acc).first();
      if (!l) return fail('Contato não encontrado.', 404);
      name = name || l.name || ''; phone = String(l.phone).startsWith('manual-') ? '' : l.phone;
    } else if (clean(x.phone)) {
      phone = fullPhone(x.phone);
      if (!/^\d{12,13}$/.test(phone)) return fail('Telefone inválido. Use DDD + número.');
      const l = await leadByPhone(env, acc, phone, '', name);
      leadId = l.id; name = name || l.name || '';
    }
    if (!name) return fail('Escreva o nome do cliente.');
    if (!x.force) {
      const c = await conflicts(env, acc, starts, minutes);
      if (c.length) return fail(`Já tem horário nesse período: ${c[0].name} às ${brParts(c[0].starts_at).hora}. Marcar mesmo assim?`, 409, { conflict: true });
    }
    const r = await env.DB.prepare('INSERT INTO appointments(account_id,lead_id,name,phone,title,notes,starts_at,minutes,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(acc, leadId, name, phone, clean(x.title, 150), clean(x.notes, 2000), starts, minutes, new Date().toISOString()).run();
    if (leadId) await env.DB.prepare("UPDATE leads SET stage='agendado' WHERE id=? AND stage IN ('novo','conversa')").bind(leadId).run();
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }

  const one = p.match(/^\/api\/agenda\/(\d+)$/);
  if (!one) return fail('Rota não encontrada.', 404);
  const a = await env.DB.prepare('SELECT * FROM appointments WHERE id=? AND account_id=?').bind(Number(one[1]), acc).first();
  if (!a) return fail('Horário não encontrado.', 404);
  if (m === 'DELETE') { await env.DB.prepare('DELETE FROM appointments WHERE id=?').bind(a.id).run(); return json({ ok: true }); }
  if (m === 'PUT') {
    const x = await input(req);
    const status = x.status !== undefined ? String(x.status) : a.status;
    if (!STATUS.includes(status)) return fail('Situação inválida.');
    const starts = x.starts_at !== undefined ? iso(x.starts_at) : a.starts_at;
    if (!starts) return fail('Escolha o dia e a hora.');
    const minutes = x.minutes !== undefined ? Math.round(Number(x.minutes) || 30) : a.minutes;
    const moved = starts !== a.starts_at;
    if (moved && !x.force && ['marcado', 'confirmado'].includes(status)) {
      const c = await conflicts(env, acc, starts, minutes, a.id);
      if (c.length) return fail(`Já tem horário nesse período: ${c[0].name} às ${brParts(c[0].starts_at).hora}. Marcar mesmo assim?`, 409, { conflict: true });
    }
    await env.DB.prepare('UPDATE appointments SET status=?,starts_at=?,minutes=?,title=?,notes=?,name=?,reminded=? WHERE id=?')
      .bind(moved ? 'marcado' : status, starts, minutes, x.title !== undefined ? clean(x.title, 150) : a.title, x.notes !== undefined ? clean(x.notes, 2000) : a.notes,
        x.name !== undefined ? (clean(x.name, 150) || a.name) : a.name, moved ? 0 : a.reminded, a.id).run();
    return json({ ok: true });
  }
  return fail('Rota não encontrada.', 404);
}

/* Cliente respondeu "sim" depois do lembrete: confirma o próximo horário dele */
export async function confirmByReply(env, acc, leadId, body) {
  if (!['sim', 's', 'confirmo', 'confirmado', 'sim confirmo', 'ok', 'confirmar'].includes(plain(body))) return false;
  const r = await env.DB.prepare(`UPDATE appointments SET status='confirmado' WHERE id=(SELECT id FROM appointments WHERE account_id=? AND lead_id=?
    AND status='marcado' AND reminded=1 AND starts_at>? ORDER BY starts_at LIMIT 1)`).bind(acc, leadId, new Date().toISOString()).run();
  return r.meta.changes > 0;
}

/* Lembretes da agenda (cron de 30 min) */
export async function agendaRemindersFor(env, acc, now = new Date()) {
  const cfg = await agendaCfg(env, acc);
  if (!cfg.enabled) return { sent: 0, reason: 'desligado' };
  const h = brParts(now).hour;
  if (h < START_HOUR || h >= END_HOUR) return { sent: 0, reason: 'fora do horário' };
  if ((await waState(env, acc)).state !== 'online') return { sent: 0, reason: 'WhatsApp desligado' };
  const r = await env.DB.prepare(`SELECT * FROM appointments WHERE account_id=? AND status IN ('marcado','confirmado') AND reminded=0
    AND phone<>'' AND starts_at>? AND starts_at<=? ORDER BY starts_at LIMIT 50`).bind(acc, now.toISOString(), new Date(now.getTime() + cfg.hours * 3600_000).toISOString()).all();
  let sent = 0;
  for (const a of r.results) {
    await queueMessage(env, acc, a.phone, fillAgenda(cfg.message, a));
    await env.DB.prepare('UPDATE appointments SET reminded=1 WHERE id=?').bind(a.id).run();
    sent++;
  }
  return { sent };
}
export async function runAgendaReminders(env) {
  const r = await env.DB.prepare('SELECT c.account_id FROM appt_cfg c JOIN accounts a ON a.id=c.account_id WHERE c.enabled=1 AND a.active=1').all();
  for (const x of r.results) {
    try { await agendaRemindersFor(env, x.account_id); } catch (e) { console.error('agenda', x.account_id, e); }
  }
}
