# In-browser demo (work in progress)

Browser shims (`fs`, `path`, `crypto`, `events`, `child_process`) that let the backend
engine and simulator run inside a static page, so the dashboard can be shared as a single
link without a server. Still to do: `entry.js` (runtime + fetch/WebSocket interceptors) and
the esbuild bundling script.
