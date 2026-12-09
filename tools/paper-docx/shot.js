const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ deviceScaleFactor: 2 });
 for (const [f, sel] of [['workflow', '.wrap'], ['arch', 'svg']]) {
  await p.goto('file://' + __dirname + '/' + f + '.html'); await p.waitForTimeout(200);
  await (await p.$(sel)).screenshot({ path: __dirname + '/figs/' + f + '.png' }); }
 await b.close(); })();
