// node print.js in1.html out1.pdf [in2.html out2.pdf ...]  — prints HTML to A4 PDF with headless Chromium
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const a = process.argv.slice(2); const b = await chromium.launch();
  for (let i = 0; i < a.length; i += 2) {
    const p = await b.newPage();
    await p.goto('file://' + path.resolve(a[i]), { waitUntil: 'load' });
    await p.pdf({ path: a[i + 1], format: 'A4', printBackground: true, displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#64748b">TrackerWave Sentinel v4 &middot; <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' } });
    await p.close(); console.log('wrote', a[i + 1]);
  }
  await b.close();
})();
