// سيرفر بسيط: يعرض الصفحة ويرسل الطلبات إلى بوت تيليغرام (بدون أي مكتبات خارجية)
const http = require('http'), fs = require('fs'), path = require('path');
const { BOT_TOKEN, CHAT_ID, PORT = 3000 } = process.env;
const page = fs.readFileSync(path.join(__dirname, 'index.html'));

const esc = s => String(s ?? '').slice(0, 200).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const num = v => Math.max(0, Math.min(1e6, Number(v) || 0));

// حد بسيط: 5 طلبات لكل عنوان IP كل 10 دقائق
const hits = new Map();
function limited(ip) {
  const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 600000);
  a.push(now); hits.set(ip, a); return a.length > 5;
}

function readBody(req) {
  return new Promise((res, rej) => {
    let b = '';
    req.on('data', c => { b += c; if (b.length > 10000) { rej(new Error('big')); req.destroy(); } });
    req.on('end', () => res(b));
    req.on('error', rej);
  });
}

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8' });
  res.end(body);
}

async function order(req, res) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  if (limited(ip)) return send(res, 429, '{"error":"too many"}');
  let d;
  try { d = JSON.parse(await readBody(req)); } catch { return send(res, 400, '{"error":"bad json"}'); }

  const qty = Math.floor(num(d.qty));
  if (!d.name || !/^0[5-7]\d{8}$/.test(d.phone || '') || !d.wilaya_name || !d.commune ||
      !['M', 'L', 'XL', 'XXL'].includes(d.size) || qty < 1 || qty > 10)
    return send(res, 400, '{"error":"invalid"}');
  if (!BOT_TOKEN || !CHAT_ID) return send(res, 500, '{"error":"not configured"}');

  const price = num(d.price), del = num(d.delivery_price), total = price * qty + del;
  const text = [
    '🛒 <b>طلب جديد - Perfecto DZ</b>',
    `👤 الاسم: ${esc(d.name)}`,
    `📞 الهاتف: ${esc(d.phone)}`,
    `📍 الولاية: ${esc(d.wilaya_name)} (${esc(d.wilaya)})`,
    `🏘 البلدية: ${esc(d.commune)}`,
    `🚚 التوصيل: ${d.dtype === 'desk' ? 'للمكتب (Stop Desk)' : 'للمنزل'}`,
    `🎨 اللون: ${esc(d.color)}`,
    `📏 المقاس: ${esc(d.size)}`,
    `🔢 الكمية: ${qty}`,
    `💰 المنتج: ${price * qty} دج`,
    `🚛 سعر التوصيل: ${del} دج`,
    `✅ <b>المجموع: ${total} دج</b>`
  ].join('\n');

  try {
    const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CHAT_ID, text, parse_mode: 'HTML' }),
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) { console.error('Telegram error', r.status, await r.text()); return send(res, 502, '{"error":"telegram"}'); }
    send(res, 200, '{"ok":true}');
  } catch (e) {
    console.error('Telegram fetch failed', e.message);
    send(res, 502, '{"error":"telegram"}');
  }
}

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (req.method === 'POST' && url === '/order') return order(req, res);
  if (req.method === 'GET' && (url === '/' || url === '/index.html')) return send(res, 200, page, 'text/html');
  if (url === '/health') return send(res, 200, 'ok', 'text/plain');
  send(res, 404, 'Not found', 'text/plain');
}).listen(PORT, () => console.log('Listening on', PORT));
