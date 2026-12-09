'use strict';
const join = (...p) => p.filter(Boolean).join('/').replace(/\/+/g, '/');
module.exports = { join, resolve: join, dirname: (p) => String(p).split('/').slice(0, -1).join('/') || '.', basename: (p) => String(p).split('/').pop(), sep: '/' };
