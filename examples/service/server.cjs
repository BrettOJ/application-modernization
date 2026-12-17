'use strict';
const http = require('node:http');
const server = http.createServer((req,res) => {
  const ok = req.url === '/ready';
  res.writeHead(ok ? 200 : 404, {'Content-Type':'application/json'});
  res.end(JSON.stringify({ready:ok}));
});
server.listen(Number(process.env.PORT || 8080),'0.0.0.0');
process.on('SIGTERM',() => server.close());
