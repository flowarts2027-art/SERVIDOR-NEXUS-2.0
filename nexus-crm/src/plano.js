/* Plano das contas do CRM (04/12/2026): vencimento, aviso de dias e renovação sozinha
   pelo Pix do Mercado Pago. A conta master nunca vence. Conta sem data de vencimento
   também não vence (para não travar ninguém que já usa o CRM).
   O segredo MP_ACCESS_TOKEN (token de produção do Mercado Pago) fica na Cloudflare. */

export const PLAN_WARN_DAYS = 7;     // aviso aparece faltando 7 dias ou menos
export const PLAN_DEFAULT_DAYS = 30; // cada pagamento dá mais 30 dias
const MP = 'https://api.mercadopago.com';
const PIX_MINUTES = 30;              // QR Code vale 30 minutos

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const error = (message, status = 400) => json({ error: message }, status);

export function spToday(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const dayNum = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
export function addDays(d, n) { return new Date((dayNum(d) + n) * 86400000).toISOString().slice(0, 10); }
export const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(dayNum(v)) && addDays(v, 0) === v;

/* Situação do plano de uma conta */
export function planInfo(a, today = spToday()) {
  if (!a || a.is_master || !a.plan_until) return { has_plan: false, until: a?.plan_until || '', price: a?.plan_price || 0, days_left: null, expired: false, warn: false };
  const days = dayNum(a.plan_until) - dayNum(today);
  return { has_plan: true, until: a.plan_until, price: a.plan_price || 0, days_left: days, expired: days < 0, warn: days <= PLAN_WARN_DAYS };
}

async function mp(env, path, init = {}) {
  const r = await fetch(MP + path, { ...init, headers: { Authorization: 'Bearer ' + env.MP_ACCESS_TOKEN, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const x = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Mercado Pago respondeu ' + r.status + (x.message ? ': ' + x.message : ''));
  return x;
}

/* Soma os dias do plano uma única vez por pagamento aprovado */
export async function applyPayment(env, row, today = spToday()) {
  const done = await env.DB.prepare("UPDATE plan_payments SET status='approved',applied=1,paid_at=CURRENT_TIMESTAMP WHERE id=? AND applied=0").bind(row.id).run();
  if (!done.meta?.changes) return false;
  const a = await env.DB.prepare('SELECT plan_until,plan_days FROM accounts WHERE id=?').bind(row.account_id).first();
  const base = a?.plan_until && a.plan_until >= today ? a.plan_until : today;
  await env.DB.prepare('UPDATE accounts SET plan_until=? WHERE id=?').bind(addDays(base, a?.plan_days || PLAN_DEFAULT_DAYS), row.account_id).run();
  return true;
}

/* Confere no Mercado Pago (nunca confia no aviso que chegou) e aplica se aprovado */
export async function checkPayment(env, row) {
  if (!row || row.applied || !env.MP_ACCESS_TOKEN) return row?.applied ? 'approved' : row?.status;
  const p = await mp(env, '/v1/payments/' + encodeURIComponent(row.mp_id));
  const okRef = p.external_reference === 'crm-plano-' + row.id;
  const okValue = Math.round(Number(p.transaction_amount) * 100) >= row.amount;
  if (p.status === 'approved' && okRef && okValue) { await applyPayment(env, row); return 'approved'; }
  // Aprovado mas com valor ou referência errada: não libera e fica para o master conferir
  const status = p.status === 'approved' ? 'conferir' : p.status;
  if (status && status !== row.status) await env.DB.prepare('UPDATE plan_payments SET status=? WHERE id=? AND applied=0').bind(status, row.id).run();
  return status;
}

/* Rotas da própria conta: ver o plano, gerar o Pix e acompanhar */
export async function planApi(req, env, url, me) {
  const p = url.pathname, m = req.method;
  if (!p.startsWith('/api/plan')) return null;
  const a = await env.DB.prepare('SELECT id,is_master,plan_until,plan_price,plan_days FROM accounts WHERE id=?').bind(me.id).first();
  if (p === '/api/plan' && m === 'GET') return json({ ...planInfo(a), can_pay: !!env.MP_ACCESS_TOKEN && (a.plan_price || 0) > 0 });
  if (p === '/api/plan/pix' && m === 'POST') {
    if (a.is_master || !a.plan_until) return error('Esta conta não tem mensalidade.');
    if (!env.MP_ACCESS_TOKEN || !(a.plan_price > 0)) return error('A renovação pelo Pix ainda não está ligada. Fale com o suporte.', 503);
    // Reaproveita o Pix ainda válido, para não criar vários
    const open = await env.DB.prepare("SELECT * FROM plan_payments WHERE account_id=? AND applied=0 AND status='pending' AND amount=? AND expires_at>? ORDER BY id DESC LIMIT 1")
      .bind(a.id, a.plan_price, new Date(Date.now() + 2 * 60000).toISOString()).first();
    if (open) return json(publicPix(open));
    const expires = new Date(Date.now() + PIX_MINUTES * 60000).toISOString();
    const r = await env.DB.prepare("INSERT INTO plan_payments(account_id,amount,status,expires_at) VALUES(?,?,'creating',?)").bind(a.id, a.plan_price, expires).run();
    const id = r.meta.last_row_id;
    try {
      const pay = await mp(env, '/v1/payments', {
        method: 'POST',
        headers: { 'X-Idempotency-Key': 'crm-plano-' + id },
        body: JSON.stringify({
          transaction_amount: a.plan_price / 100,
          description: 'Nexus CRM - renovação de ' + (a.plan_days || PLAN_DEFAULT_DAYS) + ' dias',
          payment_method_id: 'pix',
          payer: { email: `conta${a.id}@clientes.flowarts.com.br` },
          external_reference: 'crm-plano-' + id,
          notification_url: url.origin + '/api/mp/webhook',
          date_of_expiration: expires.replace('Z', '+00:00')
        })
      });
      const t = pay.point_of_interaction?.transaction_data || {};
      await env.DB.prepare('UPDATE plan_payments SET mp_id=?,status=?,qr_code=?,qr_base64=? WHERE id=?').bind(String(pay.id), pay.status || 'pending', t.qr_code || '', t.qr_code_base64 || '', id).run();
    } catch (e) {
      await env.DB.prepare("UPDATE plan_payments SET status='error' WHERE id=?").bind(id).run();
      console.error('mp pix', e.message);
      return error('Não foi possível gerar o Pix agora. Tente de novo em alguns minutos.', 502);
    }
    return json(publicPix(await env.DB.prepare('SELECT * FROM plan_payments WHERE id=?').bind(id).first()));
  }
  const pm = p.match(/^\/api\/plan\/pix\/(\d+)$/);
  if (pm && m === 'GET') {
    const row = await env.DB.prepare('SELECT * FROM plan_payments WHERE id=? AND account_id=?').bind(Number(pm[1]), a.id).first();
    if (!row) return error('Pagamento não encontrado.', 404);
    let status = row.applied ? 'approved' : row.status;
    if (!row.applied && row.mp_id) { try { status = await checkPayment(env, row); } catch (e) { console.error('mp check', e.message); } }
    const now = await env.DB.prepare('SELECT id,is_master,plan_until,plan_price FROM accounts WHERE id=?').bind(a.id).first();
    return json({ status, plan: planInfo(now) });
  }
  return error('Rota não encontrada.', 404);
}
const publicPix = r => ({ id: r.id, status: r.status, amount: r.amount, qr_code: r.qr_code, qr_base64: r.qr_base64, expires_at: r.expires_at });

/* Aviso do Mercado Pago (sem login). Só usa o id: o status é sempre conferido na API. */
export async function mpWebhook(req, env, url) {
  let id = url.searchParams.get('data.id') || url.searchParams.get('id') || '';
  try { const x = await req.json(); id = String(x?.data?.id || id); } catch {}
  if (/^\d{1,20}$/.test(id)) {
    const row = await env.DB.prepare('SELECT * FROM plan_payments WHERE mp_id=?').bind(id).first();
    if (row) { try { await checkPayment(env, row); } catch (e) { console.error('mp webhook', e.message); } }
  }
  return json({ ok: true });
}

/* Cron: confere os Pix das últimas 24 h que ficaram sem resposta (se o aviso falhar) */
export async function runPlanChecks(env) {
  if (!env.MP_ACCESS_TOKEN) return;
  const r = await env.DB.prepare("SELECT * FROM plan_payments WHERE applied=0 AND mp_id!='' AND status IN ('pending','in_process') AND created_at>datetime('now','-1 day') LIMIT 20").all();
  for (const row of r.results) { try { await checkPayment(env, row); } catch (e) { console.error('mp cron', e.message); } }
}
