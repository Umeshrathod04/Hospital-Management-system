(function (root) {
  "use strict";

  var runtime = root.HMS_RUNTIME_CONFIG || {};

  var HMS_CONFIG = {
    hospitalName: "CareWell Hospital",
    portalName: "Patient Care Portal",
    /**
     * Automatically set to "api" via /runtime-config.js when served by Python Flask,
     * or defaults to "local" in standalone HTML/JS sample mode.
     */
    mode: runtime.mode || "local",
    apiBaseUrl: "/api",
    storageKeys: {
      users: "hms_users",
      patients: "hms_patients",
      session: "hms_session"
    }
  };

  root.HMS_CONFIG = HMS_CONFIG;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HMS_CONFIG;
  }
})(typeof window !== "undefined" ? window : globalThis);
