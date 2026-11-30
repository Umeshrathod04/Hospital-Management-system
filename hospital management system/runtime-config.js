/* Default standalone static/JS sample configuration.
   When served by Python Flask (backend/app.py), Flask overrides /runtime-config.js
   so the frontend automatically uses the MySQL + Flask API endpoints. */
window.HMS_RUNTIME_CONFIG = {
  mode: "local",
  useFlaskApi: false
};
