(function (root) {
  "use strict";

  function getDeps() {
    var config = root.HMS_CONFIG;
    var validation = root.HMSValidation;
    var storage = root.HMSStorage;
    var crypto = root.HMSCrypto;

    if (typeof require === "function") {
      config = config || require("./config.js");
      validation = validation || require("./validation.js");
      storage = storage || require("./storage.js");
      crypto = crypto || require("./crypto.js");
    }

    return {
      config: config,
      validation: validation,
      storage: storage,
      crypto: crypto
    };
  }

  function isApiMode() {
    var cfg = getDeps().config;
    return Boolean(cfg && cfg.mode === "api");
  }

  async function apiRequest(path, options) {
    var cfg = getDeps().config;
    var baseUrl = (cfg && cfg.apiBaseUrl) || "/api";
    var opts = Object.assign(
      {
        headers: { "Content-Type": "application/json" },
        credentials: "include"
      },
      options || {}
    );

    try {
      var response = await fetch(baseUrl + path, opts);
      var json = await response.json().catch(function () {
        return { ok: false, message: "Unexpected server response." };
      });
      return Object.assign({ status: response.status }, json);
    } catch (_err) {
      return {
        ok: false,
        status: 0,
        message: "Unable to connect to the hospital server. Please verify the backend is running."
      };
    }
  }

  async function getNextPatientId() {
    var deps = getDeps();
    if (isApiMode()) {
      var res = await apiRequest("/auth/next-patient-id", { method: "GET" });
      if (res && res.ok && res.patientId) {
        return res.patientId;
      }
    }
    return deps.storage.generatePatientId();
  }

  function isEmailRegisteredLocal(email) {
    var deps = getDeps();
    var normalized = deps.validation.normalizeEmail(email);
    if (!normalized) return false;
    return Boolean(
      deps.storage.findUserByEmail(normalized) ||
      (deps.storage.findPatientByEmail && deps.storage.findPatientByEmail(normalized))
    );
  }

  async function registerPatient(payload) {
    var deps = getDeps();
    var validationResult = deps.validation.validateRegistration(payload);

    if (!validationResult.isValid) {
      return {
        ok: false,
        status: 400,
        message: "Please review and fix the highlighted form fields.",
        fieldErrors: validationResult.errors
      };
    }

    if (isApiMode()) {
      return apiRequest("/auth/register", {
        method: "POST",
        body: JSON.stringify(payload)
      });
    }

    var cleaned = validationResult.cleaned;
    if (
      deps.storage.findUserByEmail(cleaned.email) ||
      (deps.storage.findPatientByEmail && deps.storage.findPatientByEmail(cleaned.email))
    ) {
      return {
        ok: false,
        status: 409,
        message: "An account with this email address is already registered.",
        fieldErrors: {
          email: "This email address is already registered. Please sign in or use another email."
        }
      };
    }

    var patientId = cleaned.patientId;
    if (!/^PAT-\d{4}-\d{6}$/.test(patientId) || deps.storage.patientIdExists(patientId)) {
      patientId = deps.storage.generatePatientId();
    }

    var userId = deps.storage.getNextUserId();
    var createdAt = new Date().toISOString();
    var passwordHash = await deps.crypto.hashPassword(cleaned.password);

    // Users table record (matches SQL Users schema; Password_Hash only, never plain text)
    var userRecord = {
      User_ID: userId,
      Full_Name: cleaned.fullName,
      Email: cleaned.email,
      Phone: cleaned.mobile,
      Password_Hash: passwordHash,
      Role: "patient",
      Created_At: createdAt
    };

    // Patients table record (linked via User_ID and shared with Patient Management)
    var patientRecord = {
      Patient_ID: patientId,
      User_ID: userId,
      Full_Name: cleaned.fullName,
      Date_Of_Birth: cleaned.dateOfBirth,
      Gender: cleaned.gender,
      Email: cleaned.email,
      Phone: cleaned.mobile,
      Address: cleaned.address,
      Created_At: createdAt
    };

    var users = deps.storage.getUsers();
    users.push(userRecord);
    deps.storage.saveUsers(users);

    var patients = deps.storage.getPatients();
    patients.push(patientRecord);
    deps.storage.savePatients(patients);

    var profile = deps.storage.sanitizeUserProfile(userRecord, patientRecord);
    return {
      ok: true,
      status: 201,
      message: "Registration successful! Your Patient ID is " + patientId + ".",
      data: profile
    };
  }

  async function login(payload) {
    var deps = getDeps();
    var validationResult = deps.validation.validateLogin(payload);

    if (!validationResult.isValid) {
      return {
        ok: false,
        status: 400,
        message: "Please enter a valid email or mobile number and password.",
        fieldErrors: validationResult.errors
      };
    }

    if (isApiMode()) {
      return apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          identifier: validationResult.cleaned.identifier,
          password: validationResult.cleaned.password
        })
      });
    }

    var cleaned = validationResult.cleaned;
    var candidates = [];

    if (cleaned.isEmail) {
      var userByEmail = deps.storage.findUserByEmail(cleaned.normalizedEmail);
      if (userByEmail) {
        candidates.push(userByEmail);
      }
    } else {
      candidates = deps.storage.findUsersByPhone(cleaned.normalizedPhone);
    }

    var matchedUser = null;
    for (var i = 0; i < candidates.length; i += 1) {
      var validPassword = await deps.crypto.verifyPassword(
        cleaned.password,
        candidates[i].Password_Hash
      );
      if (validPassword) {
        matchedUser = candidates[i];
        break;
      }
    }

    if (!matchedUser) {
      return {
        ok: false,
        status: 401,
        message: "Invalid email/mobile number or password. Please check your credentials."
      };
    }

    var patientRow = deps.storage.getPatientByUserId(matchedUser.User_ID);
    var profile = deps.storage.sanitizeUserProfile(matchedUser, patientRow);
    deps.storage.saveSession(profile);

    return {
      ok: true,
      status: 200,
      message: "Welcome back, " + profile.Full_Name + "! Accessing your patient portal...",
      data: profile
    };
  }

  async function requestPasswordReset(email) {
    var deps = getDeps();
    var check = deps.validation.validateForgotPassword(email);

    if (!check.isValid) {
      return {
        ok: false,
        status: 400,
        message: "Please enter a valid email address.",
        fieldErrors: check.errors
      };
    }

    if (isApiMode()) {
      return apiRequest("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: check.cleanedEmail })
      });
    }

    var exists = Boolean(deps.storage.findUserByEmail(check.cleanedEmail));
    return {
      ok: true,
      status: 200,
      demoAccountFound: exists,
      message:
        "If an account exists for " +
        check.cleanedEmail +
        ", password reset instructions have been prepared. (Local JS sample mode: connect Flask /api/auth/forgot-password to send reset emails.)"
    };
  }

  async function getCurrentUser() {
    var deps = getDeps();
    if (isApiMode()) {
      var res = await apiRequest("/auth/me", { method: "GET" });
      return res && res.ok ? res.data : null;
    }
    var session = deps.storage.getSession();
    return session ? session.user : null;
  }

  async function logout() {
    var deps = getDeps();
    if (isApiMode()) {
      await apiRequest("/auth/logout", { method: "POST" });
    }
    deps.storage.clearSession();
    return { ok: true };
  }

  var HMSAuthService = {
    getNextPatientId: getNextPatientId,
    isEmailRegisteredLocal: isEmailRegisteredLocal,
    registerPatient: registerPatient,
    login: login,
    requestPasswordReset: requestPasswordReset,
    getCurrentUser: getCurrentUser,
    logout: logout
  };

  root.HMSAuthService = HMSAuthService;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HMSAuthService;
  }
})(typeof window !== "undefined" ? window : globalThis);
