const { SYSTEM } = require('../lib/prompt.js');

const ORIGENS = [/^https:\/\/(www\.)?sharkbike\.com\.br$/, /^https:\/\/[a-z0-9-]+\.lojavirtualnuvem\.com\.br$/, /^https:\/\/sggroupejv\.github\.io$/, /^https:\/\/[a-z0-9-]+\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/];
const MODEL = process.env.MODEL || 'claude-haiku-5-5';
const POR_HORA = Number(process.env.LIMITE_POR_HORA || 40);
const POR_DIA_GLOBAL = Number(process.env.LIMITE_DIA || 1500);
const hits = new Map();
let dia = { d: '', n: 0 };

function limite(ip) {
  const agora = Date.now();
  const hoje = new Date().toISOString().slice(0, 10);
  if (dia.d !== hoje) dia = { d: hoje, n: 0 };
  if (dia.n >= POR_DIA_GLOBAL) return true;
  const lista = (hits.get(ip) || []).filter((t) => agora - t < 3600000);
  if (lista.length >= POR_HORA) { hits.set(ip, lista); return true; }
  lista.push(agora); hits.set(ip, lista); dia.n++;
  return false;
}

module.exports = async (req, res) => {
  const origin = req.headers.origin || '';
  if (ORIGENS.some((r) => r.test(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-senha');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ erro: 'metodo' });

  const senha = process.env.TEST_PASSWORD;
  if (senha && req.headers['x-senha'] !== senha) return res.status(401).json({ erro: 'senha' });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ erro: 'sem_chave' });

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  if (limite(ip)) return res.status(429).json({ erro: 'limite' });

  let msgs = (req.body && req.body.messages) || [];
  if (!Array.isArray(msgs)) return res.status(400).json({ erro: 'formato' });
  msgs = msgs
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 600) }))
    .slice(-24);
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return res.status(400).json({ erro: 'formato' });

  const corpo = JSON.stringify({
    model: MODEL,
    max_tokens: 800,
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: msgs,
  });
  let ultimo = 'ia';
  for (let tent = 0; tent < 2; tent++) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: corpo,
      });
      const j = await r.json();
      if (!r.ok) {
        console.error('anthropic', r.status, JSON.stringify(j).slice(0, 300));
        ultimo = 'ia_' + r.status;
        if (r.status >= 500 || r.status === 429) { await new Promise((ok) => setTimeout(ok, 700)); continue; }
        break;
      }
      const texto = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      console.log('uso', JSON.stringify(j.usage || {}), 'stop', j.stop_reason);
      if (!texto) { console.error('vazio', j.stop_reason, JSON.stringify(j.content || []).slice(0, 200)); ultimo = 'vazio'; continue; }
      return res.status(200).json({ reply: texto });
    } catch (e) {
      console.error('falha', String(e).slice(0, 200));
      ultimo = 'falha';
    }
  }
  return res.status(502).json({ erro: ultimo });
};
