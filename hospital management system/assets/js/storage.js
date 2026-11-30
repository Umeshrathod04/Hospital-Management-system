(function (root) {
  "use strict";

  var memoryStore = {};
  var customDriver = null;

  function getKeys() {
    var cfg = root.HMS_CONFIG;
    if (cfg && cfg.storageKeys) {
      return cfg.storageKeys;
    }
    return {
      users: "hms_users",
      patients: "hms_patients",
      session: "hms_session"
    };
  }

  function getDriver() {
    if (customDriver) {
      return customDriver;
    }
    try {
      if (typeof root.localStorage !== "undefined" && root.localStorage) {
        var testKey = "__hms_storage_test__";
        root.localStorage.setItem(testKey, "1");
        root.localStorage.removeItem(testKey);
        return root.localStorage;
      }
    } catch (_err) {
      // Fallback to in-memory storage if localStorage is disabled.
    }
    return {
      getItem: function (key) {
        return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
      },
      setItem: function (key, value) {
        memoryStore[key] = String(value);
      },
      removeItem: function (key) {
        delete memoryStore[key];
      }
    };
  }

  function readJsonArray(key) {
    try {
      var raw = getDriver().getItem(key);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      return [];
    }
  }

  function writeJson(key, value) {
    getDriver().setItem(key, JSON.stringify(value));
  }

  function getUsers() {
    return readJsonArray(getKeys().users);
  }

  function saveUsers(users) {
    writeJson(getKeys().users, users);
  }

  function getPatients() {
    return readJsonArray(getKeys().patients);
  }

  function savePatients(patients) {
    writeJson(getKeys().patients, patients);
  }

  function findUserByEmail(email) {
    var target = String(email || "").trim().toLowerCase();
    if (!target) return null;
    var users = getUsers();
    for (var i = 0; i < users.length; i += 1) {
      if (String(users[i].Email || "").trim().toLowerCase() === target) {
        return users[i];
      }
    }
    return null;
  }

  function findPatientByEmail(email) {
    var target = String(email || "").trim().toLowerCase();
    if (!target) return null;
    var patients = getPatients();
    for (var i = 0; i < patients.length; i += 1) {
      if (String(patients[i].Email || "").trim().toLowerCase() === target) {
        return patients[i];
      }
    }
    return null;
  }

  function stripPlus(phone) {
    return String(phone || "").replace(/^\+/, "");
  }

  function findUsersByPhone(normalizedPhone) {
    var target = String(normalizedPhone || "").trim();
    if (!target) return [];
    var targetDigits = stripPlus(target);
    var users = getUsers();
    var matches = [];
    for (var i = 0; i < users.length; i += 1) {
      var candidate = String(users[i].Phone || "").trim();
      if (candidate === target || stripPlus(candidate) === targetDigits) {
        matches.push(users[i]);
      }
    }
    return matches;
  }

  function getPatientByUserId(userId) {
    var patients = getPatients();
    for (var i = 0; i < patients.length; i += 1) {
      if (patients[i].User_ID === userId) {
        return patients[i];
      }
    }
    return null;
  }

  function patientIdExists(patientId) {
    var patients = getPatients();
    for (var i = 0; i < patients.length; i += 1) {
      if (patients[i].Patient_ID === patientId) {
        return true;
      }
    }
    return false;
  }

  function generatePatientId() {
    var year = new Date().getFullYear();
    for (var attempt = 0; attempt < 25; attempt += 1) {
      var randomDigits;
      if (root.crypto && typeof root.crypto.getRandomValues === "function") {
        var buf = new Uint32Array(1);
        root.crypto.getRandomValues(buf);
        randomDigits = 100000 + (buf[0] % 900000);
      } else {
        randomDigits = 100000 + Math.floor(Math.random() * 900000);
      }
      var candidate = "PAT-" + year + "-" + randomDigits;
      if (!patientIdExists(candidate)) {
        return candidate;
      }
    }
    return "PAT-" + year + "-" + String(Date.now()).slice(-6);
  }

  function getNextUserId() {
    var users = getUsers();
    var maxId = 1000;
    for (var i = 0; i < users.length; i += 1) {
      var idNum = parseInt(users[i].User_ID, 10);
      if (!isNaN(idNum) && idNum > maxId) {
        maxId = idNum;
      }
    }
    return maxId + 1;
  }

  function sanitizeUserProfile(userRow, patientRow) {
    return {
      User_ID: userRow.User_ID,
      Patient_ID: patientRow ? patientRow.Patient_ID : null,
      Full_Name: userRow.Full_Name,
      Email: userRow.Email,
      Phone: userRow.Phone,
      Role: userRow.Role,
      Date_Of_Birth: patientRow ? patientRow.Date_Of_Birth : null,
      Gender: patientRow ? patientRow.Gender : null,
      Address: patientRow ? patientRow.Address : null,
      Created_At: userRow.Created_At
    };
  }

  function saveSession(profile) {
    writeJson(getKeys().session, {
      user: profile,
      loggedInAt: new Date().toISOString()
    });
  }

  function getSession() {
    try {
      var raw = getDriver().getItem(getKeys().session);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && parsed.user ? parsed : null;
    } catch (_err) {
      return null;
    }
  }

  function clearSession() {
    getDriver().removeItem(getKeys().session);
  }

  var HMSStorage = {
    getUsers: getUsers,
    saveUsers: saveUsers,
    getPatients: getPatients,
    savePatients: savePatients,
    findUserByEmail: findUserByEmail,
    findPatientByEmail: findPatientByEmail,
    findUsersByPhone: findUsersByPhone,
    getPatientByUserId: getPatientByUserId,
    patientIdExists: patientIdExists,
    generatePatientId: generatePatientId,
    getNextUserId: getNextUserId,
    sanitizeUserProfile: sanitizeUserProfile,
    saveSession: saveSession,
    getSession: getSession,
    clearSession: clearSession,
    _setDriver: function (driver) {
      customDriver = driver;
    }
  };

  root.HMSStorage = HMSStorage;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HMSStorage;
  }
})(typeof window !== "undefined" ? window : globalThis);
