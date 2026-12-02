// Provedor de e-mail FALSO para testes locais (imita a API do Resend). Nada é enviado de verdade.
//   POST /emails  → 200 {id}   (ou 422 se o destinatário contiver "falha@")
//   GET  /ultimo  → último pedido recebido (para os testes conferirem anexo, assunto etc.)
import { createServer } from 'node:http';
let ultimo = null, total = 0;
createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/ultimo') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ultimo, total })); }
  if (req.method === 'POST' && req.url === '/emails') {
    let b = '';
    req.on('data', (c) => (b += c));
    req.on('end', () => {
      const corpo = JSON.parse(b);
      ultimo = { auth: req.headers.authorization, ...corpo, anexo_bytes: corpo.attachments?.[0] ? Buffer.from(corpo.attachments[0].content, 'base64').length : 0,
        anexo_inicio: corpo.attachments?.[0] ? Buffer.from(corpo.attachments[0].content, 'base64').subarray(0, 5).toString() : null };
      delete ultimo.attachments;
      total++;
      res.setHeader('content-type', 'application/json');
      if (corpo.to.some((t) => t.includes('falha@'))) { res.statusCode = 422; return res.end(JSON.stringify({ name: 'validation_error', message: 'Destinatário recusado (teste)' })); }
      res.end(JSON.stringify({ id: 'msg_teste_' + total }));
    });
    return;
  }
  res.statusCode = 404; res.end();
}).listen(8799, '127.0.0.1', () => console.log('mock e-mail em http://127.0.0.1:8799'));
