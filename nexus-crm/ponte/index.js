/* Ponte do WhatsApp do Nexus CRM (21/11/2026).
   Fica ligada no PC: mostra o QR Code no CRM, leva as mensagens recebidas
   para o CRM e envia as mensagens que saem do CRM. */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const pino = require('pino');
const {
  default: makeWASocket, useMultiFileAuthState, DisconnectReason,
  fetchLatestBaileysVersion, Browsers, downloadMediaMessage
} = require('@whiskeysockets/baileys');
const MAX_MEDIA = 1_900_000; // mesmo limite do CRM

// No servidor (servidor.js) cada conta roda com a própria pasta e a própria chave.
const DIR = process.env.PONTE_DIR || __dirname;
const ENV_KEY = (process.env.BRIDGE_KEY || '').toLowerCase();
try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
const CONFIG = path.join(DIR, 'config.json');
const AUTH = path.join(DIR, 'sessao-whatsapp');
const CRM = (process.env.CRM_URL || 'https://nexus-crm.diamantehinode2015.workers.dev').replace(/\/$/, '');
const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), '-', ...a);

let key = '';
let sock = null;
let state = 'connecting';
let qr = '';
const CONTACTS = path.join(DIR, 'contatos.json');
const sentByMe = new Set();
/* Agenda de contatos: nomes e a ligação entre o número escondido (@lid) e o telefone */
let book = { names: {}, lid: {} };
try { book = JSON.parse(fs.readFileSync(CONTACTS, 'utf8')); } catch {}
let bookDirty = false;
function learn(list) {
  for (const c of list || []) {
    if (!c?.id) continue;
    const name = c.name || c.verifiedName || c.notify || '';
    if (name) { book.names[c.id] = name; if (c.lid) book.names[c.lid] = name; }
    const pn = c.phoneNumber || c.jid || (c.id.endsWith('@s.whatsapp.net') ? c.id : '');
    const lid = c.lid || (c.id.endsWith('@lid') ? c.id : '');
    if (pn && pn.endsWith('@s.whatsapp.net') && lid) book.lid[lid] = pn;
    bookDirty = true;
  }
}
setInterval(() => { if (bookDirty) { bookDirty = false; try { fs.writeFileSync(CONTACTS, JSON.stringify(book)); } catch {} } }, 15000);   // ids que a própria ponte enviou (não repetir no CRM)
let sending = false;

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(r => rl.question(q, a => { rl.close(); r(a.trim()); }));
}

async function loadKey() {
  if (ENV_KEY) { key = ENV_KEY; return; }
  try { key = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).key || ''; } catch {}
  while (!/^[a-f0-9]{40}$/.test(key)) {
    console.log('\nAbra o CRM, vá na aba WhatsApp e clique em "Copiar chave".');
    key = (await ask('Cole aqui a chave da ponte e aperte Enter: ')).toLowerCase();
    if (!/^[a-f0-9]{40}$/.test(key)) console.log('Essa chave não parece certa. Tente de novo.');
  }
  fs.writeFileSync(CONFIG, JSON.stringify({ key }, null, 2));
}

async function crm(p, method = 'GET', body) {
  const r = await fetch(CRM + p, {
    method,
    headers: { 'content-type': 'application/json', 'x-bridge-key': key },
    body: body ? JSON.stringify(body) : undefined
  });
  if (r.status === 401) {
    if (ENV_KEY) { console.log('Conta desativada ou apagada no CRM. Parando esta conta.'); process.exit(3); }
    console.log('\nA chave da ponte foi recusada pelo CRM. Apagando e pedindo de novo...');
    try { fs.unlinkSync(CONFIG); } catch {}
    process.exit(1);
  }
  if (!r.ok) throw new Error('CRM respondeu ' + r.status);
  return r.json();
}

async function report() {
  const phone = String(sock?.user?.id || '').split(':')[0].split('@')[0];
  try {
    const r = await crm('/api/bridge/status', 'POST', { state, qr, phone });
    if (r?.logout) await logoutNow();
  } catch (e) { log('Sem conexão com o CRM:', e.message); }
}

/* Botão "Desconectar" do CRM (04/12/2026): sai do WhatsApp, apaga a sessão e gera um QR Code novo */
let loggingOut = false;
async function logoutNow() {
  if (loggingOut) return;
  loggingOut = true;
  log('Pedido de desconectar recebido do CRM.');
  const old = sock; sock = null;
  state = 'connecting'; qr = '';
  try { if (old) { old.ev.removeAllListeners('connection.update'); await old.logout(); } } catch {}
  try { old?.end?.(undefined); } catch {}
  fs.rmSync(AUTH, { recursive: true, force: true });
  book = { names: {}, lid: {} }; bookDirty = false;
  try { fs.rmSync(CONTACTS, { force: true }); } catch {}
  loggingOut = false;
  setTimeout(connect, 2000);
}

/* Telefone do contato. Contas novas do WhatsApp usam "@lid"; aí usamos o número real quando vier. */
function contact(k) {
  let jid = k.remoteJid || '';
  if (jid.endsWith('@lid')) {
    const pn = k.remoteJidAlt || k.senderPn || book.lid[jid];
    if (pn) { book.lid[jid] = pn; bookDirty = true; jid = pn; }
  }
  const phone = jid.split('@')[0].split(':')[0];
  return { jid, phone };
}

function textOf(m) {
  const x = m.message || {};
  const inner = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x;
  if (inner.conversation) return inner.conversation;
  if (inner.extendedTextMessage?.text) return inner.extendedTextMessage.text;
  if (inner.imageMessage) return '📷 Foto' + (inner.imageMessage.caption ? ': ' + inner.imageMessage.caption : '');
  if (inner.videoMessage) return '🎬 Vídeo' + (inner.videoMessage.caption ? ': ' + inner.videoMessage.caption : '');
  if (inner.audioMessage) return '🎤 Áudio';
  if (inner.documentMessage) return '📄 Documento: ' + (inner.documentMessage.fileName || '');
  if (inner.stickerMessage) return '🙂 Figurinha';
  if (inner.locationMessage) return '📍 Localização';
  if (inner.contactMessage) return '👤 Contato: ' + (inner.contactMessage.displayName || '');
  const poll = inner.pollCreationMessage || inner.pollCreationMessageV2 || inner.pollCreationMessageV3;
  if (poll) return '📊 Enquete: ' + (poll.name || '') + '\n' + (poll.options || []).map(o => '◻️ ' + o.optionName).join('\n');
  if (inner.eventMessage) return '📅 Evento: ' + (inner.eventMessage.name || '');
  if (inner.buttonsResponseMessage?.selectedDisplayText) return inner.buttonsResponseMessage.selectedDisplayText;
  if (inner.listResponseMessage?.title) return inner.listResponseMessage.title;
  return '';
}

/* Nomes dos grupos (04/12/2026) */
const groups = new Map();
async function loadGroups() {
  try {
    const all = await sock.groupFetchAllParticipating();
    for (const g of Object.values(all || {})) if (g?.id) groups.set(g.id, g.subject || '');
    log('Grupos encontrados:', groups.size);
    const list = [...groups].map(([jid, name]) => ({ jid, name }));
    for (let i = 0; i < list.length; i += 200) await crm('/api/bridge/groups', 'POST', { groups: list.slice(i, i + 200) });
  } catch (e) { log('Não consegui ler os grupos:', e.message); }
}
function onGroupsUpdate(list) { for (const g of list || []) if (g?.id && g.subject) groups.set(g.id, g.subject); }

function pack(m, history) {
  const jid = m.key?.remoteJid || '';
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return null;
  if (m.key.fromMe && sentByMe.has(m.key.id)) return null;
  let body = textOf(m);
  if (!body) return null;
  // Grupo (04/12/2026): vira uma conversa com o nome do grupo; cada mensagem mostra quem escreveu
  if (jid.endsWith('@g.us')) {
    if (!m.key.fromMe) body = (m.pushName || 'Participante') + ': ' + body;
    return { wa_id: m.key.id, phone: jid.split('@')[0], jid, name: groups.get(jid) || '', body, from_me: !!m.key.fromMe, history: !!history,
      ts: Number(m.messageTimestamp?.low ?? m.messageTimestamp) || Math.floor(Date.now() / 1000) };
  }
  const c = contact(m.key);
  return {
    wa_id: m.key.id, phone: c.phone, jid: c.jid, name: m.key.fromMe ? '' : (m.pushName || ''),
    body, from_me: !!m.key.fromMe, history: !!history,
    ts: Number(m.messageTimestamp?.low ?? m.messageTimestamp) || Math.floor(Date.now() / 1000)
  };
}

async function sendBatches(list, label) {
  for (let i = 0; i < list.length; i += 50) {
    try { await crm('/api/bridge/inbound', 'POST', { messages: list.slice(i, i + 50) }); }
    catch (e) { log('Erro ao levar mensagens ao CRM:', e.message); }
  }
  if (list.length) log(list.length, label);
}

/* Conversas antigas (últimos 30 dias), que o WhatsApp manda logo depois de conectar */
async function onHistory({ messages, contacts }) {
  learn(contacts);
  const limit = Date.now() / 1000 - 30 * 86400;
  const out = (messages || []).map(m => pack(m, true)).filter(x => x && x.ts >= limit);
  await sendBatches(out, 'mensagem(ns) antiga(s) levada(s) ao CRM');
}

async function onMessages({ messages, type }) {
  if (type === 'append') return onHistory({ messages });
  if (type !== 'notify') return;
  const out = [], withMedia = [], stories = [];
  for (const m of messages) {
    if (m.key?.remoteJid === 'status@broadcast') { if (!m.key.fromMe) stories.push(m); continue; }
    const x = pack(m, false);
    if (x) { out.push(x); if (mediaInfo(m)) withMedia.push(m); }
  }
  await sendBatches(out, 'mensagem(ns) nova(s) levada(s) ao CRM');
  for (const m of withMedia) await uploadMedia(m);
  if (stories.length) await saveStories(stories);
}

/* Status dos contatos (04/12/2026) */
async function saveStories(list) {
  const items = [];
  for (const m of list) {
    let who = m.key.participantPn || m.key.participantAlt || m.key.participant || '';
    if (who.endsWith('@lid')) who = book.lid[who] || who;
    const phone = who.split('@')[0].split(':')[0];
    if (!/^\d{10,15}$/.test(phone)) continue;
    const info = mediaInfo(m);
    const body = textOf(m).replace(/^(📷 Foto|🎬 Vídeo)(: )?/, '');
    items.push({ wa_id: m.key.id, phone, name: m.pushName || '', body, kind: info ? (info.mime.startsWith('video') ? 'video' : 'image') : 'text',
      ts: Number(m.messageTimestamp?.low ?? m.messageTimestamp) || Math.floor(Date.now() / 1000), _m: info ? m : null });
  }
  if (!items.length) return;
  try { await crm('/api/bridge/status-posts', 'POST', { items: items.map(({ _m, ...x }) => x) }); } catch (e) { return log('Status:', e.message); }
  for (const it of items) {
    if (!it._m) continue;
    const info = mediaInfo(it._m);
    if (info.size && info.size > MAX_MEDIA) continue;
    try {
      const buf = await downloadMediaMessage(it._m, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage });
      if (buf?.length && buf.length <= MAX_MEDIA) await crm('/api/bridge/status-media', 'POST', { wa_id: it.wa_id, mime: info.mime, data: buf.toString('base64') });
    } catch (e) { log('Status (arquivo):', e.message); }
  }
  log(items.length, 'status de contato(s) levado(s) ao CRM');
}

/* Meu status: publica o que foi criado no CRM para os contatos */
let postingStory = false;
async function postStories() {
  if (postingStory || state !== 'online' || !sock) return;
  postingStory = true;
  try {
    const { posts, recipients } = await crm('/api/bridge/status-out');
    for (const p of posts || []) {
      try {
        let content = { text: p.body || ' ' }, opts = { statusJidList: recipients, backgroundColor: p.bg || '#25d366', font: 1 };
        if (p.media_id) {
          const f = await crm('/api/bridge/media/' + p.media_id);
          const buf = Buffer.from(f.data, 'base64');
          content = f.kind === 'video' ? { video: buf, caption: p.body || undefined } : { image: buf, caption: p.body || undefined };
          opts = { statusJidList: recipients };
        }
        const res = await sock.sendMessage('status@broadcast', content, opts);
        await crm('/api/bridge/status-out/' + p.id, 'POST', { ok: true, wa_id: res?.key?.id });
        log('Status publicado para', recipients.length, 'contato(s)');
      } catch (e) {
        log('Falhou ao publicar status:', e.message);
        await crm('/api/bridge/status-out/' + p.id, 'POST', { ok: false }).catch(() => {});
      }
    }
  } catch (e) { log('Erro no status:', e.message); }
  finally { postingStory = false; }
}

/* Foto, áudio, vídeo, figurinha ou documento que chegou (04/12/2026): leva o arquivo ao CRM */
function mediaInfo(m) {
  const x = m.message || {};
  const inner = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message || x.documentWithCaptionMessage?.message || x;
  if (inner.contactMessage?.vcard) return { mime: 'text/vcard', name: inner.contactMessage.displayName || '', size: 0, vcard: inner.contactMessage.vcard };
  for (const k of ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage']) {
    const v = inner[k];
    if (v) return { mime: String(v.mimetype || (k === 'stickerMessage' ? 'image/webp' : 'application/octet-stream')).split(';')[0], name: v.fileName || '', size: Number(v.fileLength?.low ?? v.fileLength) || 0 };
  }
  return null;
}
async function uploadMedia(m) {
  const info = mediaInfo(m);
  if (!info || (info.size && info.size > MAX_MEDIA)) return;
  if (info.vcard) {   // contato recebido: guarda o cartão para o CRM mostrar o número
    try { await crm('/api/bridge/media', 'POST', { wa_id: m.key.id, mime: info.mime, name: info.name, data: Buffer.from(info.vcard).toString('base64') }); } catch (e) { log('Contato:', e.message); }
    return;
  }
  try {
    const buf = await downloadMediaMessage(m, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage });
    if (!buf?.length || buf.length > MAX_MEDIA) return;
    await crm('/api/bridge/media', 'POST', { wa_id: m.key.id, mime: info.mime, name: info.name, data: buf.toString('base64') });
  } catch (e) { log('Não consegui baixar o arquivo:', e.message); }
}

/* Áudio gravado no CRM (04/12/2026): o WhatsApp só toca como "áudio de voz" em OGG/Opus.
   O Chrome grava em WebM, então a ponte converte com o ffmpeg. Sem ffmpeg, vai como arquivo de áudio. */
function toOgg(buf) {
  let bin = null;
  try { bin = require('ffmpeg-static'); } catch {}
  if (!bin) return Promise.resolve(null);
  return new Promise(resolve => {
    const { spawn } = require('child_process');
    const p = spawn(bin, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-ac', '1', '-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg', 'pipe:1']);
    const out = [];
    p.stdout.on('data', d => out.push(d));
    p.on('error', () => resolve(null));
    p.on('close', code => resolve(code === 0 && out.length ? Buffer.concat(out) : null));
    p.stdin.on('error', () => {});
    p.stdin.end(buf);
    setTimeout(() => { try { p.kill(); } catch {} }, 60000);
  });
}
async function audioContent(buf, mime) {
  if (/ogg/.test(mime)) return { audio: buf, mimetype: 'audio/ogg; codecs=opus', ptt: true };
  if (/webm/.test(mime)) {
    const ogg = await toOgg(buf);
    if (ogg) return { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true };
    log('Sem ffmpeg: o áudio vai como arquivo.');
  }
  return { audio: buf, mimetype: mime.split(';')[0] };
}

/* Tracinhos (04/12/2026): 2 = enviado, 3 = entregue, 4/5 = lido. Junta e manda ao CRM a cada 3 s. */
const ACK = { 2: 'sent', 3: 'delivered', 4: 'read', 5: 'read' };
let acks = new Map();
function onUpdates(list) {
  for (const u of list || []) {
    const st = ACK[u.update?.status];
    if (st && u.key?.fromMe && u.key.id) acks.set(u.key.id, st);
  }
}
async function flushAcks() {
  if (!acks.size) return;
  const items = [...acks].map(([wa_id, status]) => ({ wa_id, status }));
  acks = new Map();
  try { await crm('/api/bridge/acks', 'POST', { items }); } catch (e) { log('Erro ao levar os tracinhos ao CRM:', e.message); }
}

const wait = ms => new Promise(r => setTimeout(r, ms));

/* Envia o que está na fila do CRM, com intervalo para não parecer robô */
async function sendQueue() {
  if (sending || state !== 'online' || !sock) return;
  sending = true;
  try {
    const { messages } = await crm('/api/bridge/outbox');
    for (const m of messages) {
      try {
        let to = m.jid && (m.jid.endsWith('@s.whatsapp.net') || m.jid.endsWith('@lid') || m.jid.endsWith('@g.us')) ? m.jid : '';
        // Número escondido (@lid): troca pelo telefone real antes de enviar, senão a mensagem pode não chegar.
        if (to.endsWith('@lid')) {
          let pn = book.lid[to];
          try { pn = pn || await sock.signalRepository?.lidMapping?.getPNForLID?.(to); } catch {}
          if (pn) {
            const phone = String(pn).split('@')[0].split(':')[0];
            book.lid[to] = phone + '@s.whatsapp.net'; bookDirty = true;
            to = phone + '@s.whatsapp.net';
          } else if (/^55\d{10,11}$/.test(m.phone)) {
            to = '';
          }
        }
        if (!to) {
          const [r] = await sock.onWhatsApp(m.phone);
          if (!r?.exists) throw new Error('número sem WhatsApp');
          to = r.jid;
        }
        let content = { text: m.body };
        if (m.media_id) {
          const f = await crm('/api/bridge/media/' + m.media_id);
          const buf = Buffer.from(f.data, 'base64');
          const caption = m.caption || undefined;
          if (f.kind === 'image' && f.mime === 'image/webp' && f.name === 'figurinha.webp') content = { sticker: buf };
          else if (f.kind === 'image') content = { image: buf, caption, mimetype: f.mime };
          else if (f.kind === 'poll') {
            const poll = JSON.parse(buf.toString('utf8'));
            content = { poll: { name: String(poll.name).slice(0, 255), values: poll.options.slice(0, 12).map(String), selectableCount: poll.multiple ? 0 : 1 } };
          }
          else if (f.kind === 'video') content = { video: buf, caption, mimetype: f.mime };
          else if (f.kind === 'audio') content = await audioContent(buf, f.mime);
          else if (f.kind === 'contact') content = { contacts: { displayName: f.name || 'Contato', contacts: [{ vcard: buf.toString('utf8') }] } };
          else content = { document: buf, mimetype: f.mime, fileName: f.name || 'arquivo', caption };
        }
        const res = await sock.sendMessage(to, content);
        if (res?.key?.id) sentByMe.add(res.key.id);
        await crm('/api/bridge/outbox/' + m.id, 'POST', { ok: true, wa_id: res?.key?.id });
        log('Mensagem enviada para', m.phone);
      } catch (e) {
        log('Falhou para', m.phone, '-', e.message);
        await crm('/api/bridge/outbox/' + m.id, 'POST', { ok: false });
      }
      await wait(2000 + Math.random() * 3000);
    }
  } catch (e) {
    log('Erro na fila:', e.message);
  } finally { sending = false; }
}

/* Busca nome, foto e número real dos contatos que o CRM pediu */
let infoRunning = false;
async function fillInfo() {
  if (infoRunning || state !== 'online' || !sock) return;
  infoRunning = true;
  try {
    const { leads } = await crm('/api/bridge/pending-info');
    const items = [];
    for (const l of leads) {
      let jid = l.jid || (l.phone + '@s.whatsapp.net');
      let phone = '';
      if (jid.endsWith('@lid')) {
        let pn = book.lid[jid];
        try { pn = pn || await sock.signalRepository?.lidMapping?.getPNForLID?.(jid); } catch {}
        if (pn) { phone = String(pn).split('@')[0].split(':')[0]; jid = phone + '@s.whatsapp.net'; }
      }
      if (jid.endsWith('@g.us') && !groups.has(jid)) { try { groups.set(jid, (await sock.groupMetadata(jid)).subject || ''); } catch {} }
      const name = (jid.endsWith('@g.us') ? groups.get(jid) : '') || book.names[jid] || book.names[l.jid] || '';
      let avatar = '';
      try { avatar = await sock.profilePictureUrl(jid, 'image'); } catch {}
      items.push({ id: l.id, phone, name, avatar: avatar || '' });
      await wait(700);
    }
    if (items.length) { await crm('/api/bridge/info', 'POST', { items }); log('Fotos e nomes atualizados:', items.length); }
  } catch (e) { log('Erro ao buscar fotos/nomes:', e.message); }
  finally { infoRunning = false; }
}

let waVersion = null;
async function connect() {
  const { state: auth, saveCreds } = await useMultiFileAuthState(AUTH);
  // Velocidade (04/12/2026): pega a versão do WhatsApp Web uma vez só (antes ia no GitHub a cada reconexão)
  if (!waVersion) { try { ({ version: waVersion } = await fetchLatestBaileysVersion()); } catch {} }
  const version = waVersion;
  sock = makeWASocket({
    version, auth,
    logger: pino({ level: 'silent' }),
    browser: Browsers.windows('Nexus CRM'),
    markOnlineOnConnect: false,   // o celular continua recebendo notificação
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => true
  });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('messages.upsert', onMessages);
  sock.ev.on('messages.update', onUpdates);
  sock.ev.on('groups.update', onGroupsUpdate);
  sock.ev.on('groups.upsert', onGroupsUpdate);
  sock.ev.on('messaging-history.set', onHistory);
  sock.ev.on('contacts.upsert', learn);
  sock.ev.on('contacts.update', learn);
  sock.ev.on('connection.update', async u => {
    if (u.qr) {
      state = 'qr'; qr = u.qr;
      log('QR Code novo. Abra o CRM > WhatsApp e escaneie com o celular.');
      await report();
    }
    if (u.connection === 'open') {
      state = 'online'; qr = '';
      log('WhatsApp CONECTADO ✔  Pode minimizar esta janela, mas não feche.');
      await report();
      loadGroups();
      setTimeout(fillInfo, 15000);
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      state = 'connecting'; qr = '';
      await report();
      if (code === DisconnectReason.loggedOut) {
        log('O WhatsApp foi desconectado pelo celular. Gerando um QR Code novo...');
        fs.rmSync(AUTH, { recursive: true, force: true });
      } else {
        log('Conexão caiu (código ' + code + '). Reconectando...');
      }
      setTimeout(connect, 3000);
    }
  });
}

(async () => {
  console.log('==============================================');
  console.log('   NEXUS CRM - Ponte do WhatsApp');
  console.log('   Deixe esta janela aberta enquanto usa o CRM');
  console.log('==============================================');
  await loadKey();
  await report();
  await connect();
  setInterval(report, 10000);     // sinal de vida para o CRM (e pedido de desconectar)
  setInterval(sendQueue, 3000);   // envia o que sair do CRM
  setInterval(flushAcks, 3000);   // tracinhos de entregue e lido
  setInterval(postStories, 10000); // meu status
  setInterval(fillInfo, 120000);  // fotos e nomes dos contatos novos
})().catch(e => { console.error('Erro:', e); process.exit(1); });
