'use strict';
const no = () => { throw new Error('not available in the browser demo'); };
module.exports = { spawn: no, execFile: no, exec: no };
