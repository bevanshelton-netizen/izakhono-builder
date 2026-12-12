// Vercel fallback entrypoint for the same Express application used by the owned runtime.
// The wrapper keeps the application under /api so Vercel recognises it as a function.
module.exports = require('../server');
