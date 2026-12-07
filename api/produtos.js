// Lista de produtos da Nuvemshop (somente leitura). O token fica na variável NUVEMSHOP_TOKEN da Vercel.
const LOJA = process.env.NUVEMSHOP_STORE_ID || '8388741';
const ORIGENS = [/^https:\/\/(www\.)?sharkbike\.com\.br$/, /^https:\/\/[a-z0-9-]+\.lojavirtualnuvem\.com\.br$/, /^https:\/\/sggroupejv\.github\.io$/, /^https:\/\/[a-z0-9-]+\.vercel\.app$/, /^http:\/\/localhost(:\d+)?$/];
let cache = { t: 0, dados: null };

function menor(variants, campo) {
  const v = (variants || []).map((x) => Number(x[campo])).filter((n) => n > 0);
  return v.length ? Math.min(...v) : null;
}

module.exports = async (req, res) => {
  const origin = req.headers.origin || '';
  if (ORIGENS.some((r) => r.test(origin))) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=3600');
  const token = process.env.NUVEMSHOP_TOKEN;
  if (!token) return res.status(200).json({ produtos: [], erro: 'sem_token' });
  if (cache.dados && Date.now() - cache.t < 600000) return res.status(200).json({ produtos: cache.dados });
  try {
    const r = await fetch(`https://api.nuvemshop.com.br/v1/${LOJA}/products?per_page=100&published=true&fields=id,name,handle,canonical_url,images,variants`, {
      headers: { Authentication: `bearer ${token}`, 'User-Agent': 'SharkGlobal (contato@sharkbike.com.br)' },
    });
    if (!r.ok) {
      console.error('nuvemshop', r.status, (await r.text()).slice(0, 200));
      return res.status(200).json({ produtos: [], erro: 'nuvemshop_' + r.status });
    }
    const lista = await r.json();
    const dados = lista.map((p) => {
      const nome = typeof p.name === 'object' ? (p.name.pt || Object.values(p.name)[0]) : p.name;
      const handle = typeof p.handle === 'object' ? (p.handle.pt || Object.values(p.handle)[0]) : p.handle;
      const preco = menor(p.variants, 'price');
      const promo = menor(p.variants, 'promotional_price');
      return {
        nome,
        handle,
        url: p.canonical_url || null,
        imagem: p.images && p.images[0] ? p.images[0].src : null,
        preco,
        promo: promo && preco && promo < preco ? promo : null,
      };
    });
    cache = { t: Date.now(), dados };
    return res.status(200).json({ produtos: dados });
  } catch (e) {
    console.error('falha_produtos', String(e).slice(0, 200));
    return res.status(200).json({ produtos: [], erro: 'falha' });
  }
};
