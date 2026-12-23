export default {
  worker: { format: "es" },
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
};
