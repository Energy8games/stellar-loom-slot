const { createServer } = require('vite');
(async () => {
  const s = await createServer({
    root: process.cwd(),
    server: { host: true, port: 4321 },
  });
  await s.listen();
  s.printUrls();
})();
