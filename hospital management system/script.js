/* ============================================================================
   CareWell Hospital Management System - DBMS Mini-Project (Frontend JS)
   ============================================================================
   - Patient Management reads directly from the real registration store
     (hms_patients + hms_users) created by register.html and + Add Patient.
   - No hardcoded sample records are injected for registered patients.
   - Structured around relational MySQL tables (Users, Patients, Doctors,
     Departments, Appointments, Bills, Payments) and Python Flask API routes.
   ============================================================================ */

(function (root) {
  "use strict";

  // --------------------------------------------------------------------------
  // 1. Python Flask + MySQL Integration Configuration
  // --------------------------------------------------------------------------
  var runtimeCfg = root.HMS_RUNTIME_CONFIG || {};
  var API_CONFIG = {
    useFlaskApi: Boolean(runtimeCfg.useFlaskApi),
    baseUrl: "/api",
    endpoints: {
      patient: "/patients",
      doctor: "/doctors",
      department: "/departments",
      appointment: "/appointments",
      bill: "/bills",
      payment: "/payments"
    }
  };

  var HMS_STATE_KEY = "hms_dbms_state_v2";
  var REGISTERED_USERS_KEY = "hms_users";
  var REGISTERED_PATIENTS_KEY = "hms_patients";
  var REGISTERED_SESSION_KEY = "hms_session";

  // --------------------------------------------------------------------------
  // 2. Non-Patient Reference Sample Data (Departments & Doctors Only)
  // --------------------------------------------------------------------------
  function getInitialNonPatientData() {
    return {
      departments: [
        {
          departmentId: "DEPT-01",
          name: "Cardiology",
          description: "Diagnosis and treatment of heart and vascular disorders."
        },
        {
          departmentId: "DEPT-02",
          name: "Neurology",
          description: "Comprehensive care for brain, spine, and nervous system conditions."
        },
        {
          departmentId: "DEPT-03",
          name: "Orthopedics",
          description: "Joint replacement, fracture care, and sports medicine."
        },
        {
          departmentId: "DEPT-04",
          name: "Pediatrics",
          description: "Medical care for infants, children, and adolescents."
        },
        {
          departmentId: "DEPT-05",
          name: "General Medicine",
          description: "Primary consultations, preventive health checks, and acute care."
        }
      ],
      doctors: [
        {
          doctorId: "DOC-201",
          name: "Dr. Meera Nair",
          specialization: "Interventional Cardiologist",
          department: "Cardiology"
        },
        {
          doctorId: "DOC-202",
          name: "Dr. Rohan Kulkarni",
          specialization: "Consultant Neurologist",
          department: "Neurology"
        },
        {
          doctorId: "DOC-203",
          name: "Dr. Priya Deshmukh",
          specialization: "Orthopedic Surgeon",
          department: "Orthopedics"
        },
        {
          doctorId: "DOC-204",
          name: "Dr. Arjun Verma",
          specialization: "Senior Pediatrician",
          department: "Pediatrics"
        },
        {
          doctorId: "DOC-205",
          name: "Dr. Sneha Iyer",
          specialization: "General Physician",
          department: "General Medicine"
        }
      ],
      appointments: [],
      bills: [],
      payments: []
    };
  }

  // --------------------------------------------------------------------------
  // 3. State Management, Storage & Patient Registration Sync
  // --------------------------------------------------------------------------
  var memoryStore = {};
  var customStorage = null;
  var state = null;
  var activeSection = "dashboard";
  var modalContext = null; // { entity, mode: "add" | "edit", recordId }
  var deleteContext = null; // { entity, recordId }

  function getStorageDriver() {
    if (customStorage) return customStorage;
    try {
      if (typeof root.localStorage !== "undefined" && root.localStorage) {
        var probe = "__hms_probe__";
        root.localStorage.setItem(probe, "1");
        root.localStorage.removeItem(probe);
        return root.localStorage;
      }
    } catch (_err) {
      // Fallback to in-memory store if localStorage is disabled.
    }
    return {
      getItem: function (key) {
        return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
      },
      setItem: function (key, val) {
        memoryStore[key] = String(val);
      },
      removeItem: function (key) {
        delete memoryStore[key];
      }
    };
  }

  function readJsonArray(key) {
    try {
      var raw = getStorageDriver().getItem(key);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      return [];
    }
  }

  function writeJson(key, value) {
    getStorageDriver().setItem(key, JSON.stringify(value));
  }

  function calculateAge(dobString) {
    var str = String(dobString || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return "";
    var parts = str.split("-");
    var year = parseInt(parts[0], 10);
    var month = parseInt(parts[1], 10);
    var day = parseInt(parts[2], 10);
    var dob = new Date(year, month - 1, day);
    if (
      dob.getFullYear() !== year ||
      dob.getMonth() !== month - 1 ||
      dob.getDate() !== day
    ) {
      return "";
    }
    var today = new Date();
    var age = today.getFullYear() - year;
    var mDiff = (today.getMonth() + 1) - month;
    if (mDiff < 0 || (mDiff === 0 && today.getDate() < day)) {
      age -= 1;
    }
    return age >= 0 ? age : "";
  }

  function formatRegistrationDate(isoString) {
    if (!isoString) return "—";
    var dt = new Date(isoString);
    if (isNaN(dt.getTime())) return String(isoString);
    return dt.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric"
    });
  }

  function formatRegistrationTooltip(isoString) {
    if (!isoString) return "";
    var dt = new Date(isoString);
    return isNaN(dt.getTime()) ? String(isoString) : dt.toLocaleString();
  }

  /**
   * Join registered patient profiles (hms_patients) with user credentials (hms_users).
   * Returns real registered / managed patient records without any hardcoded sample patients.
   */
  function syncPatientsFromStorage() {
    var rawPatients = readJsonArray(REGISTERED_PATIENTS_KEY);
    var rawUsers = readJsonArray(REGISTERED_USERS_KEY);
    var userById = {};

    for (var i = 0; i < rawUsers.length; i += 1) {
      if (rawUsers[i] && rawUsers[i].User_ID !== undefined) {
        userById[String(rawUsers[i].User_ID)] = rawUsers[i];
      }
    }

    var unified = rawPatients.map(function (pat) {
      var linkedUser =
        pat.User_ID !== undefined && pat.User_ID !== null
          ? userById[String(pat.User_ID)]
          : null;
      var dob = pat.Date_Of_Birth || "";
      var createdAt = pat.Created_At || (linkedUser ? linkedUser.Created_At : "");
      var fullName = linkedUser ? linkedUser.Full_Name : (pat.Full_Name || pat.Name || "");
      var email = linkedUser ? linkedUser.Email : (pat.Email || "");
      var phone = linkedUser ? linkedUser.Phone : (pat.Phone || "");

      return {
        patientId: pat.Patient_ID,
        userId: pat.User_ID !== undefined ? pat.User_ID : null,
        fullName: fullName,
        name: fullName,
        dateOfBirth: dob,
        age: calculateAge(dob),
        gender: pat.Gender || "",
        email: email,
        phone: phone,
        address: pat.Address || "",
        registrationDate: createdAt
      };
    });

    unified.sort(function (a, b) {
      var timeA = Date.parse(a.registrationDate || "") || 0;
      var timeB = Date.parse(b.registrationDate || "") || 0;
      return timeB - timeA;
    });

    return unified;
  }

  async function loadStateFromFlaskApi() {
    if (!API_CONFIG.useFlaskApi) {
      return state;
    }
    try {
      var response = await fetch(API_CONFIG.baseUrl + "/hms/state", {
        method: "GET",
        credentials: "include"
      });
      var json = await response.json();
      if (json && json.ok && json.data) {
        state = {
          departments: json.data.departments || [],
          doctors: json.data.doctors || [],
          patients: json.data.patients || [],
          appointments: json.data.appointments || [],
          bills: json.data.bills || [],
          payments: json.data.payments || []
        };
        renderAll();
      }
    } catch (_err) {
      showToast("Unable to sync with Flask MySQL API.", "danger");
    }
    return state;
  }

  async function saveRecordAsync(entity, mode, payload) {
    if (!API_CONFIG.useFlaskApi) {
      return saveRecord(entity, mode, payload);
    }
    var error = validateEntityPayload(entity, mode, payload);
    if (error) {
      return { ok: false, error: error };
    }
    var cfg = ENTITY_CONFIG[entity];
    var method = mode === "add" ? "POST" : "PUT";
    var recordId = mode === "edit" ? payload[cfg.idField] : null;
    try {
      var res = await syncWithFlaskApi(entity, method, payload, recordId);
      if (!res || !res.ok) {
        return { ok: false, error: (res && res.message) || "Failed to save record." };
      }
      await loadStateFromFlaskApi();
      return { ok: true, record: res.data };
    } catch (_err) {
      return { ok: false, error: "Network error communicating with Flask server." };
    }
  }

  async function deleteRecordAsync(entity, recordId) {
    if (!API_CONFIG.useFlaskApi) {
      return deleteRecord(entity, recordId);
    }
    try {
      var res = await syncWithFlaskApi(entity, "DELETE", null, recordId);
      if (!res || !res.ok) {
        return { ok: false, error: (res && res.message) || "Failed to delete record." };
      }
      await loadStateFromFlaskApi();
      return { ok: true };
    } catch (_err) {
      return { ok: false, error: "Network error communicating with Flask server." };
    }
  }

  async function resetDemoDataAsync() {
    if (!API_CONFIG.useFlaskApi) {
      return resetDemoData();
    }
    try {
      var response = await fetch(API_CONFIG.baseUrl + "/hms/reset", {
        method: "POST",
        credentials: "include"
      });
      var json = await response.json();
      if (json && json.ok) {
        await loadStateFromFlaskApi();
        showToast("Departments and doctors reset. Registered patients remain intact.", "success");
      } else {
        showToast((json && json.message) || "Unable to reset data.", "danger");
      }
    } catch (_err) {
      showToast("Network error communicating with Flask server.", "danger");
    }
    return state;
  }

  function loadState() {
    var base = getInitialNonPatientData();
    try {
      var raw = getStorageDriver().getItem(HMS_STATE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.departments) && Array.isArray(parsed.doctors)) {
          base = {
            departments: parsed.departments,
            doctors: parsed.doctors,
            appointments: Array.isArray(parsed.appointments) ? parsed.appointments : [],
            bills: Array.isArray(parsed.bills) ? parsed.bills : [],
            payments: Array.isArray(parsed.payments) ? parsed.payments : []
          };
        }
      }
    } catch (_err) {
      // Keep clean defaults if stored JSON is malformed.
    }

    state = Object.assign({}, base, {
      patients: syncPatientsFromStorage()
    });
    saveNonPatientState();
    return state;
  }

  function saveNonPatientState() {
    writeJson(HMS_STATE_KEY, {
      departments: state.departments,
      doctors: state.doctors,
      appointments: state.appointments,
      bills: state.bills,
      payments: state.payments
    });
  }

  function resetDemoData() {
    var base = getInitialNonPatientData();
    state = Object.assign({}, base, {
      patients: syncPatientsFromStorage()
    });
    saveNonPatientState();
    renderAll();
    showToast("Departments and doctors reset. Registered patients remain intact.", "success");
    return state;
  }

  /**
   * Optional Flask + MySQL REST helper for future backend integration.
   * When API_CONFIG.useFlaskApi is set to true, CRUD actions forward
   * requests to Python Flask routes (e.g., GET/POST/PUT/DELETE /api/patients).
   */
  async function syncWithFlaskApi(entity, method, payload, recordId) {
    if (!API_CONFIG.useFlaskApi) {
      return null;
    }
    var endpoint = API_CONFIG.baseUrl + API_CONFIG.endpoints[entity];
    if (recordId) {
      endpoint += "/" + encodeURIComponent(recordId);
    }
    var response = await fetch(endpoint, {
      method: method,
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: payload ? JSON.stringify(payload) : undefined
    });
    return response.json();
  }

  // --------------------------------------------------------------------------
  // 4. ID Generation, Normalization & Lookup Helpers
  // --------------------------------------------------------------------------
  var ENTITY_CONFIG = {
    patient: { collection: "patients", idField: "patientId", prefix: "PAT-", start: 1001, label: "Patient" },
    doctor: { collection: "doctors", idField: "doctorId", prefix: "DOC-", start: 201, label: "Doctor" },
    department: { collection: "departments", idField: "departmentId", prefix: "DEPT-", start: 1, pad: 2, label: "Department" },
    appointment: { collection: "appointments", idField: "appointmentId", prefix: "APT-", start: 3001, label: "Appointment" },
    bill: { collection: "bills", idField: "billId", prefix: "BILL-", start: 4001, label: "Bill" },
    payment: { collection: "payments", idField: "paymentId", prefix: "PAY-", start: 5001, label: "Payment" }
  };

  function generateNextPatientId() {
    var year = new Date().getFullYear();
    var existingIds = {};
    state.patients.forEach(function (p) {
      existingIds[p.patientId] = true;
    });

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
      if (!existingIds[candidate]) {
        return candidate;
      }
    }
    return "PAT-" + year + "-" + String(Date.now()).slice(-6);
  }

  function generateNextId(entity) {
    if (entity === "patient") {
      return generateNextPatientId();
    }

    var cfg = ENTITY_CONFIG[entity];
    var list = state[cfg.collection] || [];
    var maxNum = cfg.start - 1;

    for (var i = 0; i < list.length; i += 1) {
      var idVal = String(list[i][cfg.idField] || "");
      var match = idVal.match(/(\d+)$/);
      if (match) {
        var num = parseInt(match[1], 10);
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }

    var nextNum = maxNum + 1;
    var suffix = cfg.pad ? String(nextNum).padStart(cfg.pad, "0") : String(nextNum);
    return cfg.prefix + suffix;
  }

  function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
  }

  function normalizePhone(value) {
    var raw = String(value || "").trim();
    if (!/^\+?[\d\s().-]+$/.test(raw)) return "";
    var hasPlus = raw.charAt(0) === "+";
    var digits = raw.replace(/\D/g, "");
    return hasPlus ? "+" + digits : digits;
  }

  function isValidEmail(email) {
    if (!email || email.length > 255 || email.indexOf("..") !== -1) return false;
    return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(email);
  }

  function isValidDob(dobString) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dobString || "").trim())) return false;
    var parts = dobString.split("-");
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var d = parseInt(parts[2], 10);
    var parsed = new Date(y, m - 1, d);
    if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) {
      return false;
    }
    var today = new Date();
    var todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return parsed <= todayMid && y >= today.getFullYear() - 130;
  }

  function findPatientById(patientId) {
    return state.patients.find(function (p) { return p.patientId === patientId; }) || null;
  }

  function findDoctorById(doctorId) {
    return state.doctors.find(function (d) { return d.doctorId === doctorId; }) || null;
  }

  function findBillById(billId) {
    return state.bills.find(function (b) { return b.billId === billId; }) || null;
  }

  function formatCurrency(amount) {
    var num = Number(amount) || 0;
    return "$" + num.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function getTodayDateString() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function recalculateBillStatus(billId) {
    var bill = findBillById(billId);
    if (!bill) return;

    var totalPaid = state.payments
      .filter(function (pay) { return pay.billId === billId; })
      .reduce(function (sum, pay) { return sum + Number(pay.amount || 0); }, 0);

    if (totalPaid >= Number(bill.amount || 0)) {
      bill.paymentStatus = "Paid";
    } else if (totalPaid > 0) {
      bill.paymentStatus = "Partial";
    } else {
      bill.paymentStatus = "Pending";
    }
  }

  // --------------------------------------------------------------------------
  // 5. Validation & CRUD Operations
  // --------------------------------------------------------------------------
  function hasDuplicateEmail(email, currentPatientId, currentUserId) {
    var normalized = normalizeEmail(email);
    var patients = readJsonArray(REGISTERED_PATIENTS_KEY);
    var users = readJsonArray(REGISTERED_USERS_KEY);

    var patientConflict = patients.some(function (pat) {
      return (
        pat.Patient_ID !== currentPatientId &&
        normalizeEmail(pat.Email) === normalized
      );
    });
    if (patientConflict) return true;

    return users.some(function (user) {
      return (
        user.User_ID !== currentUserId &&
        normalizeEmail(user.Email) === normalized
      );
    });
  }

  function validateEntityPayload(entity, mode, data) {
    if (entity === "patient") {
      var fullName = String(data.fullName || "").trim().replace(/\s+/g, " ");
      if (!fullName || fullName.length < 2 || !/^[\p{L}][\p{L}\s'.-]{1,119}$/u.test(fullName)) {
        return "Enter a valid full name (at least 2 letters).";
      }
      if (!data.dateOfBirth || !isValidDob(data.dateOfBirth)) {
        return "Enter a valid date of birth (cannot be in the future).";
      }
      if (!data.gender) {
        return "Please select gender.";
      }
      var email = normalizeEmail(data.email);
      if (!isValidEmail(email)) {
        return "Enter a valid email address.";
      }
      var existingPatient = mode === "edit" ? findPatientById(data.patientId) : null;
      if (hasDuplicateEmail(email, data.patientId, existingPatient ? existingPatient.userId : null)) {
        return "Another patient account already uses this email address.";
      }
      var phone = normalizePhone(data.phone);
      var digits = phone.replace(/^\+/, "");
      if (!phone || !/^\d{10,15}$/.test(digits)) {
        return "Enter a valid 10 to 15 digit phone number.";
      }
      if (!data.address || String(data.address).trim().length < 5) {
        return "Please enter a complete residential address.";
      }
      return null;
    }

    if (entity === "doctor") {
      if (!data.name) return "Doctor name is required.";
      if (!data.specialization) return "Specialization is required.";
      if (!data.department) return "Please select a department.";
      return null;
    }

    if (entity === "department") {
      if (!data.name) return "Department name is required.";
      var duplicateDept = state.departments.some(function (dept) {
        return dept.name.toLowerCase() === data.name.toLowerCase() &&
          dept.departmentId !== data.departmentId;
      });
      if (duplicateDept) return "A department with this name already exists.";
      if (!data.description) return "Department description is required.";
      return null;
    }

    if (entity === "appointment") {
      if (!data.patientId) return "Please select a patient.";
      if (!data.doctorId) return "Please select a doctor.";
      if (!data.date) return "Appointment date is required.";
      if (!data.status) return "Please select an appointment status.";
      return null;
    }

    if (entity === "bill") {
      if (!data.patientId) return "Please select a patient.";
      if (isNaN(Number(data.amount)) || Number(data.amount) <= 0) {
        return "Bill amount must be greater than 0.";
      }
      if (!data.billDate) return "Bill date is required.";
      if (!data.paymentStatus) return "Please select payment status.";
      return null;
    }

    if (entity === "payment") {
      if (!data.billId) return "Please select a bill.";
      if (isNaN(Number(data.amount)) || Number(data.amount) <= 0) {
        return "Payment amount must be greater than 0.";
      }
      if (!data.paymentDate) return "Payment date is required.";
      return null;
    }

    return "Unknown record type.";
  }

  function savePatientRecord(mode, payload) {
    var fullName = String(payload.fullName || "").trim().replace(/\s+/g, " ");
    var email = normalizeEmail(payload.email);
    var phone = normalizePhone(payload.phone);
    var address = String(payload.address || "").trim();

    var rawPatients = readJsonArray(REGISTERED_PATIENTS_KEY);
    var rawUsers = readJsonArray(REGISTERED_USERS_KEY);

    if (mode === "add") {
      var patientId = payload.patientId || generateNextPatientId();
      var exists = rawPatients.some(function (p) { return p.Patient_ID === patientId; });
      if (exists) {
        patientId = generateNextPatientId();
      }
      var createdAt = new Date().toISOString();
      var newPatient = {
        Patient_ID: patientId,
        User_ID: null,
        Full_Name: fullName,
        Date_Of_Birth: payload.dateOfBirth,
        Gender: payload.gender,
        Email: email,
        Phone: phone,
        Address: address,
        Created_At: createdAt
      };
      rawPatients.push(newPatient);
      writeJson(REGISTERED_PATIENTS_KEY, rawPatients);
      state.patients = syncPatientsFromStorage();

      var created = findPatientById(patientId);
      syncWithFlaskApi("patient", "POST", created).catch(function () {});
      return { ok: true, record: created };
    }

    var idx = rawPatients.findIndex(function (p) {
      return p.Patient_ID === payload.patientId;
    });
    if (idx === -1) {
      return { ok: false, error: "Patient record not found." };
    }

    var target = rawPatients[idx];
    target.Full_Name = fullName;
    target.Date_Of_Birth = payload.dateOfBirth;
    target.Gender = payload.gender;
    target.Email = email;
    target.Phone = phone;
    target.Address = address;
    rawPatients[idx] = target;
    writeJson(REGISTERED_PATIENTS_KEY, rawPatients);

    if (target.User_ID !== undefined && target.User_ID !== null) {
      var userIdx = rawUsers.findIndex(function (u) {
        return u.User_ID === target.User_ID;
      });
      if (userIdx !== -1) {
        rawUsers[userIdx].Full_Name = fullName;
        rawUsers[userIdx].Email = email;
        rawUsers[userIdx].Phone = phone;
        writeJson(REGISTERED_USERS_KEY, rawUsers);
      }

      // Sync active patient portal session if currently logged in as this patient
      try {
        var rawSession = getStorageDriver().getItem(REGISTERED_SESSION_KEY);
        if (rawSession) {
          var parsedSession = JSON.parse(rawSession);
          if (parsedSession && parsedSession.user && parsedSession.user.Patient_ID === target.Patient_ID) {
            parsedSession.user.Full_Name = fullName;
            parsedSession.user.Email = email;
            parsedSession.user.Phone = phone;
            parsedSession.user.Date_Of_Birth = payload.dateOfBirth;
            parsedSession.user.Gender = payload.gender;
            parsedSession.user.Address = address;
            writeJson(REGISTERED_SESSION_KEY, parsedSession);
          }
        }
      } catch (_err) {
        // Ignore invalid session data.
      }
    }

    state.patients = syncPatientsFromStorage();
    var updated = findPatientById(payload.patientId);
    syncWithFlaskApi("patient", "PUT", updated, payload.patientId).catch(function () {});
    return { ok: true, record: updated };
  }

  function deletePatientRecord(patientId) {
    var rawPatients = readJsonArray(REGISTERED_PATIENTS_KEY);
    var idx = rawPatients.findIndex(function (p) {
      return p.Patient_ID === patientId;
    });
    if (idx === -1) {
      return { ok: false };
    }

    var removedPatient = rawPatients.splice(idx, 1)[0];
    writeJson(REGISTERED_PATIENTS_KEY, rawPatients);

    if (removedPatient.User_ID !== undefined && removedPatient.User_ID !== null) {
      var rawUsers = readJsonArray(REGISTERED_USERS_KEY);
      var filteredUsers = rawUsers.filter(function (u) {
        return !(u.User_ID === removedPatient.User_ID && u.Role === "patient");
      });
      writeJson(REGISTERED_USERS_KEY, filteredUsers);

      try {
        var rawSession = getStorageDriver().getItem(REGISTERED_SESSION_KEY);
        if (rawSession) {
          var parsedSession = JSON.parse(rawSession);
          if (parsedSession && parsedSession.user && parsedSession.user.Patient_ID === patientId) {
            getStorageDriver().removeItem(REGISTERED_SESSION_KEY);
          }
        }
      } catch (_err) {
        // Ignore invalid session data.
      }
    }

    // Cascade delete dependent Appointments, Bills, and Payments for this Patient_ID
    state.appointments = state.appointments.filter(function (apt) {
      return apt.patientId !== patientId;
    });
    var removedBillIds = {};
    state.bills = state.bills.filter(function (bill) {
      if (bill.patientId === patientId) {
        removedBillIds[bill.billId] = true;
        return false;
      }
      return true;
    });
    state.payments = state.payments.filter(function (pay) {
      return !removedBillIds[pay.billId];
    });
    saveNonPatientState();

    state.patients = syncPatientsFromStorage();
    syncWithFlaskApi("patient", "DELETE", null, patientId).catch(function () {});
    return { ok: true, removed: removedPatient };
  }

  function saveRecord(entity, mode, payload) {
    var error = validateEntityPayload(entity, mode, payload);
    if (error) {
      return { ok: false, error: error };
    }

    if (entity === "patient") {
      return savePatientRecord(mode, payload);
    }

    var cfg = ENTITY_CONFIG[entity];
    var list = state[cfg.collection];
    var normalized = Object.assign({}, payload);

    if (entity === "bill" || entity === "payment") normalized.amount = Number(payload.amount);

    if (mode === "add") {
      if (!normalized[cfg.idField]) {
        normalized[cfg.idField] = generateNextId(entity);
      }
      list.unshift(normalized);
      if (entity === "payment") {
        recalculateBillStatus(normalized.billId);
      }
      saveNonPatientState();
      syncWithFlaskApi(entity, "POST", normalized).catch(function () {});
      return { ok: true, record: normalized };
    }

    var index = list.findIndex(function (item) {
      return item[cfg.idField] === normalized[cfg.idField];
    });
    if (index === -1) {
      return { ok: false, error: cfg.label + " record not found." };
    }

    var previousBillId = entity === "payment" ? list[index].billId : null;
    list[index] = normalized;
    if (entity === "payment") {
      if (previousBillId && previousBillId !== normalized.billId) {
        recalculateBillStatus(previousBillId);
      }
      recalculateBillStatus(normalized.billId);
    }

    saveNonPatientState();
    syncWithFlaskApi(entity, "PUT", normalized, normalized[cfg.idField]).catch(function () {});
    return { ok: true, record: normalized };
  }

  function deleteRecord(entity, recordId) {
    if (entity === "patient") {
      return deletePatientRecord(recordId);
    }

    var cfg = ENTITY_CONFIG[entity];
    var list = state[cfg.collection];
    var index = list.findIndex(function (item) {
      return item[cfg.idField] === recordId;
    });
    if (index === -1) {
      return { ok: false };
    }

    var removed = list.splice(index, 1)[0];
    if (entity === "payment") {
      recalculateBillStatus(removed.billId);
    }

    saveNonPatientState();
    syncWithFlaskApi(entity, "DELETE", null, recordId).catch(function () {});
    return { ok: true, removed: removed };
  }

  // --------------------------------------------------------------------------
  // 6. DOM Rendering Helpers (Safe textContent, zero untrusted innerHTML)
  // --------------------------------------------------------------------------
  function createEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function createIdCell(idText, subText) {
    var td = document.createElement("td");
    td.appendChild(createEl("span", "id-pill", idText));
    if (subText) {
      td.appendChild(createEl("span", "sub-label", subText));
    }
    return td;
  }

  function createBadgeCell(label, variant) {
    var td = document.createElement("td");
    td.appendChild(createEl("span", "badge badge-" + variant, label));
    return td;
  }

  function createActionCell(entity, recordId) {
    var td = createEl("td", "col-actions");
    var group = createEl("div", "action-group");

    var editBtn = createEl("button", "btn-action btn-edit", "Edit");
    editBtn.type = "button";
    editBtn.setAttribute("data-edit-entity", entity);
    editBtn.setAttribute("data-record-id", recordId);

    var delBtn = createEl("button", "btn-action btn-delete", "Delete");
    delBtn.type = "button";
    delBtn.setAttribute("data-delete-entity", entity);
    delBtn.setAttribute("data-record-id", recordId);

    group.appendChild(editBtn);
    group.appendChild(delBtn);
    td.appendChild(group);
    return td;
  }

  function renderEmptyRow(tbody, colSpan, message) {
    var tr = document.createElement("tr");
    var td = createEl("td", "empty-cell", message);
    td.colSpan = colSpan;
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  function statusBadgeVariant(status) {
    if (status === "Completed" || status === "Paid") return "success";
    if (status === "Scheduled" || status === "Partial") return "blue";
    if (status === "Pending") return "warning";
    return "danger";
  }

  function appendPatientCells(tr, p) {
    tr.appendChild(createIdCell(p.patientId));
    tr.appendChild(createEl("td", "cell-nowrap", p.fullName || "—"));
    tr.appendChild(createEl("td", "cell-nowrap", p.dateOfBirth || "—"));
    tr.appendChild(createEl("td", "cell-nowrap", p.age !== "" ? p.age : "—"));
    tr.appendChild(createEl("td", "cell-nowrap", p.gender || "—"));
    tr.appendChild(createEl("td", "", p.email || "—"));
    tr.appendChild(createEl("td", "cell-nowrap", p.phone || "—"));
    tr.appendChild(createEl("td", "cell-address", p.address || "—"));

    var regDateTd = createEl("td", "cell-nowrap", formatRegistrationDate(p.registrationDate));
    var tooltip = formatRegistrationTooltip(p.registrationDate);
    if (tooltip) regDateTd.title = tooltip;
    tr.appendChild(regDateTd);
  }

  // --------------------------------------------------------------------------
  // 7. Page Renderers
  // --------------------------------------------------------------------------
  function renderDashboard() {
    var totalPatientsEl = document.getElementById("statTotalPatients");
    if (!totalPatientsEl) return;

    var totalDoctorsEl = document.getElementById("statTotalDoctors");
    var totalAppointmentsEl = document.getElementById("statTotalAppointments");
    var totalBillsEl = document.getElementById("statTotalBills");
    var deptHintEl = document.getElementById("statDepartmentsHint");
    var schedHintEl = document.getElementById("statScheduledHint");
    var revenueHintEl = document.getElementById("statRevenueHint");

    var totalBilled = state.bills.reduce(function (sum, b) { return sum + Number(b.amount || 0); }, 0);
    var totalCollected = state.payments.reduce(function (sum, p) { return sum + Number(p.amount || 0); }, 0);
    var scheduledCount = state.appointments.filter(function (a) { return a.status === "Scheduled"; }).length;
    var unpaidCount = state.bills.filter(function (b) { return b.paymentStatus !== "Paid"; }).length;

    totalPatientsEl.textContent = String(state.patients.length);
    totalDoctorsEl.textContent = String(state.doctors.length);
    totalAppointmentsEl.textContent = String(state.appointments.length);
    totalBillsEl.textContent = String(state.bills.length);

    if (deptHintEl) deptHintEl.textContent = state.departments.length + " active departments";
    if (schedHintEl) schedHintEl.textContent = scheduledCount + " currently scheduled";
    if (revenueHintEl) revenueHintEl.textContent = formatCurrency(totalBilled) + " total billed";

    var billedSummaryEl = document.getElementById("summaryBilledTotal");
    var collectedSummaryEl = document.getElementById("summaryCollectedTotal");
    var pendingSummaryEl = document.getElementById("summaryPendingCount");
    var deptSummaryEl = document.getElementById("summaryDeptCount");

    if (billedSummaryEl) billedSummaryEl.textContent = formatCurrency(totalBilled);
    if (collectedSummaryEl) collectedSummaryEl.textContent = formatCurrency(totalCollected);
    if (pendingSummaryEl) pendingSummaryEl.textContent = String(unpaidCount);
    if (deptSummaryEl) deptSummaryEl.textContent = String(state.departments.length);

    // Recent patient records (top 5 registered patients)
    var recentBody = document.getElementById("recentPatientsTableBody");
    if (recentBody) {
      recentBody.textContent = "";
      var recentPatients = state.patients.slice(0, 5);
      if (recentPatients.length === 0) {
        renderEmptyRow(
          recentBody,
          9,
          "No registered patients yet. Register via Patient Registration or click '+ Add Patient'."
        );
      } else {
        recentPatients.forEach(function (p) {
          var tr = document.createElement("tr");
          appendPatientCells(tr, p);
          recentBody.appendChild(tr);
        });
      }
    }

    // Upcoming & recent appointments snapshot (top 4)
    var dashAptBody = document.getElementById("dashboardAppointmentsBody");
    if (dashAptBody) {
      dashAptBody.textContent = "";
      var recentApts = state.appointments.slice(0, 4);
      if (recentApts.length === 0) {
        renderEmptyRow(dashAptBody, 5, "No appointments scheduled yet.");
      } else {
        recentApts.forEach(function (apt) {
          var patient = findPatientById(apt.patientId);
          var doctor = findDoctorById(apt.doctorId);
          var tr = document.createElement("tr");
          tr.appendChild(createIdCell(apt.appointmentId));
          tr.appendChild(createEl("td", "", patient ? patient.fullName : apt.patientId));
          tr.appendChild(createEl("td", "", doctor ? doctor.name : apt.doctorId));
          tr.appendChild(createEl("td", "", apt.date));
          tr.appendChild(createBadgeCell(apt.status, statusBadgeVariant(apt.status)));
          dashAptBody.appendChild(tr);
        });
      }
    }
  }

  function filterPatients(patients, queryText, genderFilter) {
    var query = String(queryText || "").trim().toLowerCase();
    var queryDigits = query.replace(/\D/g, "");
    var gender = genderFilter || "";

    return patients.filter(function (p) {
      var matchesGender = !gender || p.gender === gender;
      if (!matchesGender) return false;
      if (!query) return true;

      var haystack = (
        p.patientId + " " +
        p.fullName + " " +
        p.email + " " +
        p.phone
      ).toLowerCase();

      if (haystack.indexOf(query) !== -1) return true;
      if (queryDigits && String(p.phone || "").replace(/\D/g, "").indexOf(queryDigits) !== -1) {
        return true;
      }
      return false;
    });
  }

  function renderPatientsTable() {
    var tbody = document.getElementById("patientsTableBody");
    if (!tbody) return;
    tbody.textContent = "";

    var query = document.getElementById("patientSearch").value || "";
    var genderFilter = document.getElementById("patientGenderFilter").value || "";
    var filtered = filterPatients(state.patients, query, genderFilter);

    if (filtered.length === 0) {
      var emptyMsg =
        state.patients.length === 0
          ? "No registered patients yet. Use 'Register Patient' or '+ Add Patient' to register a patient."
          : "No registered patients match your search criteria.";
      renderEmptyRow(tbody, 10, emptyMsg);
      return;
    }

    filtered.forEach(function (p) {
      var tr = document.createElement("tr");
      appendPatientCells(tr, p);
      tr.appendChild(createActionCell("patient", p.patientId));
      tbody.appendChild(tr);
    });
  }

  function populateDoctorDeptFilter() {
    var select = document.getElementById("doctorDeptFilter");
    if (!select) return;
    var current = select.value;
    select.textContent = "";
    select.appendChild(createEl("option", "", "All Departments")).value = "";

    state.departments.forEach(function (dept) {
      var opt = createEl("option", "", dept.name);
      opt.value = dept.name;
      select.appendChild(opt);
    });
    select.value = current;
  }

  function renderDoctorsTable() {
    populateDoctorDeptFilter();
    var tbody = document.getElementById("doctorsTableBody");
    if (!tbody) return;
    tbody.textContent = "";

    var query = (document.getElementById("doctorSearch").value || "").trim().toLowerCase();
    var deptFilter = document.getElementById("doctorDeptFilter").value || "";

    var filtered = state.doctors.filter(function (d) {
      var matchesDept = !deptFilter || d.department === deptFilter;
      var haystack = (d.doctorId + " " + d.name + " " + d.specialization + " " + d.department).toLowerCase();
      var matchesQuery = !query || haystack.indexOf(query) !== -1;
      return matchesDept && matchesQuery;
    });

    if (filtered.length === 0) {
      renderEmptyRow(tbody, 5, "No matching doctor records found.");
      return;
    }

    filtered.forEach(function (d) {
      var tr = document.createElement("tr");
      tr.appendChild(createIdCell(d.doctorId));
      tr.appendChild(createEl("td", "", d.name));
      tr.appendChild(createEl("td", "", d.specialization));
      tr.appendChild(createBadgeCell(d.department, "blue"));
      tr.appendChild(createActionCell("doctor", d.doctorId));
      tbody.appendChild(tr);
    });
  }

  function renderDepartmentsTable() {
    var tbody = document.getElementById("departmentsTableBody");
    if (!tbody) return;
    tbody.textContent = "";

    var query = (document.getElementById("departmentSearch").value || "").trim().toLowerCase();

    var filtered = state.departments.filter(function (dept) {
      var haystack = (dept.departmentId + " " + dept.name + " " + dept.description).toLowerCase();
      return !query || haystack.indexOf(query) !== -1;
    });

    if (filtered.length === 0) {
      renderEmptyRow(tbody, 4, "No matching department records found.");
      return;
    }

    filtered.forEach(function (dept) {
      var tr = document.createElement("tr");
      tr.appendChild(createIdCell(dept.departmentId));
      tr.appendChild(createEl("td", "", dept.name));
      tr.appendChild(createEl("td", "", dept.description));
      tr.appendChild(createActionCell("department", dept.departmentId));
      tbody.appendChild(tr);
    });
  }

  function renderAppointmentsTable() {
    var tbody = document.getElementById("appointmentsTableBody");
    if (!tbody) return;
    tbody.textContent = "";

    var query = (document.getElementById("appointmentSearch").value || "").trim().toLowerCase();
    var statusFilter = document.getElementById("appointmentStatusFilter").value || "";

    var filtered = state.appointments.filter(function (apt) {
      var patient = findPatientById(apt.patientId);
      var doctor = findDoctorById(apt.doctorId);
      var matchesStatus = !statusFilter || apt.status === statusFilter;
      var haystack = (
        apt.appointmentId + " " +
        apt.patientId + " " + (patient ? patient.fullName : "") + " " +
        apt.doctorId + " " + (doctor ? doctor.name : "") + " " +
        apt.date + " " + apt.status
      ).toLowerCase();
      return matchesStatus && (!query || haystack.indexOf(query) !== -1);
    });

    if (filtered.length === 0) {
      renderEmptyRow(
        tbody,
        6,
        state.appointments.length === 0
          ? "No appointments scheduled yet. Click '+ Book Appointment' after registering a patient."
          : "No matching appointment records found."
      );
      return;
    }

    filtered.forEach(function (apt) {
      var patient = findPatientById(apt.patientId);
      var doctor = findDoctorById(apt.doctorId);
      var tr = document.createElement("tr");
      tr.appendChild(createIdCell(apt.appointmentId));
      tr.appendChild(createIdCell(apt.patientId, patient ? patient.fullName : "Removed patient"));
      tr.appendChild(createIdCell(apt.doctorId, doctor ? doctor.name : "Removed doctor"));
      tr.appendChild(createEl("td", "", apt.date));
      tr.appendChild(createBadgeCell(apt.status, statusBadgeVariant(apt.status)));
      tr.appendChild(createActionCell("appointment", apt.appointmentId));
      tbody.appendChild(tr);
    });
  }

  function renderBillingTable() {
    var tbody = document.getElementById("billingTableBody");
    if (!tbody) return;
    tbody.textContent = "";

    var query = (document.getElementById("billingSearch").value || "").trim().toLowerCase();
    var statusFilter = document.getElementById("billingStatusFilter").value || "";

    var filtered = state.bills.filter(function (bill) {
      var patient = findPatientById(bill.patientId);
      var matchesStatus = !statusFilter || bill.paymentStatus === statusFilter;
      var haystack = (
        bill.billId + " " +
        bill.patientId + " " + (patient ? patient.fullName : "") + " " +
        bill.billDate + " " + bill.paymentStatus
      ).toLowerCase();
      return matchesStatus && (!query || haystack.indexOf(query) !== -1);
    });

    if (filtered.length === 0) {
      renderEmptyRow(
        tbody,
        6,
        state.bills.length === 0
          ? "No bills generated yet. Click '+ Generate Bill' after registering a patient."
          : "No matching billing records found."
      );
      return;
    }

    filtered.forEach(function (bill) {
      var patient = findPatientById(bill.patientId);
      var tr = document.createElement("tr");
      tr.appendChild(createIdCell(bill.billId));
      tr.appendChild(createIdCell(bill.patientId, patient ? patient.fullName : "Removed patient"));
      tr.appendChild(createEl("td", "", formatCurrency(bill.amount)));
      tr.appendChild(createEl("td", "", bill.billDate));
      tr.appendChild(createBadgeCell(bill.paymentStatus, statusBadgeVariant(bill.paymentStatus)));
      tr.appendChild(createActionCell("bill", bill.billId));
      tbody.appendChild(tr);
    });
  }

  function populatePaymentBillFilter() {
    var select = document.getElementById("paymentBillFilter");
    if (!select) return;
    var current = select.value;
    select.textContent = "";
    select.appendChild(createEl("option", "", "All Bills")).value = "";

    state.bills.forEach(function (bill) {
      var patient = findPatientById(bill.patientId);
      var label = bill.billId + (patient ? " (" + patient.fullName + ")" : "");
      var opt = createEl("option", "", label);
      opt.value = bill.billId;
      select.appendChild(opt);
    });
    select.value = current;
  }

  function renderPaymentsTable() {
    populatePaymentBillFilter();
    var tbody = document.getElementById("paymentsTableBody");
    if (!tbody) return;
    tbody.textContent = "";

    var query = (document.getElementById("paymentSearch").value || "").trim().toLowerCase();
    var billFilter = document.getElementById("paymentBillFilter").value || "";

    var filtered = state.payments.filter(function (pay) {
      var bill = findBillById(pay.billId);
      var patient = bill ? findPatientById(bill.patientId) : null;
      var matchesBill = !billFilter || pay.billId === billFilter;
      var haystack = (
        pay.paymentId + " " +
        pay.billId + " " +
        (patient ? patient.fullName : "") + " " +
        pay.paymentDate
      ).toLowerCase();
      return matchesBill && (!query || haystack.indexOf(query) !== -1);
    });

    if (filtered.length === 0) {
      renderEmptyRow(
        tbody,
        5,
        state.payments.length === 0
          ? "No payments recorded yet."
          : "No matching payment records found."
      );
      return;
    }

    filtered.forEach(function (pay) {
      var bill = findBillById(pay.billId);
      var patient = bill ? findPatientById(bill.patientId) : null;
      var billSub = patient ? patient.fullName + " • " + formatCurrency(bill.amount) : "";
      var tr = document.createElement("tr");
      tr.appendChild(createIdCell(pay.paymentId));
      tr.appendChild(createIdCell(pay.billId, billSub));
      tr.appendChild(createEl("td", "", formatCurrency(pay.amount)));
      tr.appendChild(createEl("td", "", pay.paymentDate));
      tr.appendChild(createActionCell("payment", pay.paymentId));
      tbody.appendChild(tr);
    });
  }

  function renderAll() {
    renderDashboard();
    renderPatientsTable();
    renderDoctorsTable();
    renderDepartmentsTable();
    renderAppointmentsTable();
    renderBillingTable();
    renderPaymentsTable();
  }

  // --------------------------------------------------------------------------
  // 8. Navigation & Section Switching
  // --------------------------------------------------------------------------
  var SECTION_META = {
    dashboard: {
      title: "Dashboard",
      subtitle: "Hospital overview, live counts, and recent registered patient records"
    },
    patients: {
      title: "Patient Management",
      subtitle: "Connected to Patient Registration — search, edit, or manage patient records"
    },
    doctors: {
      title: "Doctor Management",
      subtitle: "Manage physicians, specializations, and department assignments"
    },
    departments: {
      title: "Department Management",
      subtitle: "Configure clinical departments and descriptions"
    },
    appointments: {
      title: "Appointment Management",
      subtitle: "Schedule patient visits and track consultation statuses"
    },
    billing: {
      title: "Billing Management",
      subtitle: "Generate patient bills and monitor payment statuses"
    },
    payments: {
      title: "Payment Management",
      subtitle: "Record payments and reconcile patient bills"
    }
  };

  function navigateTo(sectionName) {
    if (!SECTION_META[sectionName]) return;
    activeSection = sectionName;

    var sections = document.querySelectorAll(".page-section");
    for (var i = 0; i < sections.length; i += 1) {
      var isTarget = sections[i].id === "section-" + sectionName;
      sections[i].hidden = !isTarget;
      sections[i].classList.toggle("is-active", isTarget);
    }

    var navItems = document.querySelectorAll(".sidebar-nav [data-nav]");
    for (var j = 0; j < navItems.length; j += 1) {
      navItems[j].classList.toggle("is-active", navItems[j].getAttribute("data-nav") === sectionName);
    }

    var titleEl = document.getElementById("pageTitle");
    var subEl = document.getElementById("pageSubtitle");
    if (titleEl) titleEl.textContent = SECTION_META[sectionName].title;
    if (subEl) subEl.textContent = SECTION_META[sectionName].subtitle;

    closeMobileSidebar();
  }

  function openMobileSidebar() {
    var sidebar = document.getElementById("sidebar");
    var backdrop = document.getElementById("sidebarBackdrop");
    if (sidebar) sidebar.classList.add("is-open");
    if (backdrop) backdrop.hidden = false;
  }

  function closeMobileSidebar() {
    var sidebar = document.getElementById("sidebar");
    var backdrop = document.getElementById("sidebarBackdrop");
    if (sidebar) sidebar.classList.remove("is-open");
    if (backdrop) backdrop.hidden = true;
  }

  // --------------------------------------------------------------------------
  // 9. Modal Forms (Add / Edit) & Delete Confirmation Modal
  // --------------------------------------------------------------------------
  function getFormSchema(entity, existing) {
    var record = existing || {};
    if (entity === "patient") {
      var initialAge = record.dateOfBirth ? calculateAge(record.dateOfBirth) : "";
      return [
        { name: "patientId", label: "Patient ID", type: "text", readonly: true, value: record.patientId || generateNextPatientId() },
        { name: "registrationDate", label: "Registration Date", type: "text", readonly: true, value: record.registrationDate ? formatRegistrationDate(record.registrationDate) : "Auto-assigned on save" },
        { name: "fullName", label: "Full Name", type: "text", placeholder: "e.g. Ananya Patel", value: record.fullName || "", required: true, fullWidth: true },
        { name: "dateOfBirth", label: "Date of Birth", type: "date", max: getTodayDateString(), value: record.dateOfBirth || "", required: true },
        { name: "agePreview", label: "Age (Auto-Calculated)", type: "text", readonly: true, value: initialAge !== "" ? String(initialAge) : "Select Date of Birth" },
        { name: "gender", label: "Gender", type: "select", options: ["Female", "Male", "Non-binary", "Prefer not to say"], value: record.gender || "Female", required: true },
        { name: "email", label: "Email Address", type: "email", placeholder: "patient@example.com", value: record.email || "", required: true },
        { name: "phone", label: "Phone Number", type: "tel", placeholder: "e.g. +1 555 234 5678", value: record.phone || "", required: true, fullWidth: true },
        { name: "address", label: "Address", type: "textarea", placeholder: "Street, City, State, Postal Code", value: record.address || "", required: true, fullWidth: true }
      ];
    }

    if (entity === "doctor") {
      var deptOptions = state.departments.map(function (d) {
        return { value: d.name, label: d.name };
      });
      return [
        { name: "doctorId", label: "Doctor ID", type: "text", readonly: true, value: record.doctorId || generateNextId("doctor") },
        { name: "name", label: "Doctor Name", type: "text", placeholder: "e.g. Dr. Meera Nair", value: record.name || "", required: true },
        { name: "specialization", label: "Specialization", type: "text", placeholder: "e.g. Cardiologist", value: record.specialization || "", required: true },
        { name: "department", label: "Department", type: "select", options: deptOptions, value: record.department || (deptOptions[0] ? deptOptions[0].value : ""), required: true }
      ];
    }

    if (entity === "department") {
      return [
        { name: "departmentId", label: "Department ID", type: "text", readonly: true, value: record.departmentId || generateNextId("department") },
        { name: "name", label: "Department Name", type: "text", placeholder: "e.g. Dermatology", value: record.name || "", required: true },
        { name: "description", label: "Description", type: "textarea", placeholder: "Describe clinical scope and services...", value: record.description || "", required: true, fullWidth: true }
      ];
    }

    if (entity === "appointment") {
      var patientOptions = state.patients.map(function (p) {
        return { value: p.patientId, label: p.patientId + " - " + p.fullName };
      });
      var doctorOptions = state.doctors.map(function (d) {
        return { value: d.doctorId, label: d.doctorId + " - " + d.name + " (" + d.department + ")" };
      });
      return [
        { name: "appointmentId", label: "Appointment ID", type: "text", readonly: true, value: record.appointmentId || generateNextId("appointment") },
        { name: "date", label: "Appointment Date", type: "date", value: record.date || getTodayDateString(), required: true },
        { name: "patientId", label: "Patient", type: "select", options: patientOptions, value: record.patientId || (patientOptions[0] ? patientOptions[0].value : ""), required: true, fullWidth: true },
        { name: "doctorId", label: "Doctor", type: "select", options: doctorOptions, value: record.doctorId || (doctorOptions[0] ? doctorOptions[0].value : ""), required: true, fullWidth: true },
        { name: "status", label: "Status", type: "select", options: ["Scheduled", "Completed", "Cancelled"], value: record.status || "Scheduled", required: true, fullWidth: true }
      ];
    }

    if (entity === "bill") {
      var billPatientOptions = state.patients.map(function (p) {
        return { value: p.patientId, label: p.patientId + " - " + p.fullName };
      });
      return [
        { name: "billId", label: "Bill ID", type: "text", readonly: true, value: record.billId || generateNextId("bill") },
        { name: "billDate", label: "Bill Date", type: "date", value: record.billDate || getTodayDateString(), required: true },
        { name: "patientId", label: "Patient", type: "select", options: billPatientOptions, value: record.patientId || (billPatientOptions[0] ? billPatientOptions[0].value : ""), required: true, fullWidth: true },
        { name: "amount", label: "Bill Amount ($)", type: "number", step: "0.01", min: "1", placeholder: "e.g. 250.00", value: record.amount !== undefined ? record.amount : "", required: true },
        { name: "paymentStatus", label: "Payment Status", type: "select", options: ["Pending", "Partial", "Paid"], value: record.paymentStatus || "Pending", required: true }
      ];
    }

    if (entity === "payment") {
      var billOptions = state.bills.map(function (b) {
        var pat = findPatientById(b.patientId);
        return {
          value: b.billId,
          label: b.billId + " - " + (pat ? pat.fullName : b.patientId) + " (" + formatCurrency(b.amount) + " - " + b.paymentStatus + ")"
        };
      });
      return [
        { name: "paymentId", label: "Payment ID", type: "text", readonly: true, value: record.paymentId || generateNextId("payment") },
        { name: "paymentDate", label: "Payment Date", type: "date", value: record.paymentDate || getTodayDateString(), required: true },
        { name: "billId", label: "Bill ID", type: "select", options: billOptions, value: record.billId || (billOptions[0] ? billOptions[0].value : ""), required: true, fullWidth: true },
        { name: "amount", label: "Payment Amount ($)", type: "number", step: "0.01", min: "1", placeholder: "e.g. 250.00", value: record.amount !== undefined ? record.amount : "", required: true, fullWidth: true }
      ];
    }

    return [];
  }

  function openFormModal(entity, mode, recordId) {
    var cfg = ENTITY_CONFIG[entity];
    var existing = null;
    if (mode === "edit" && recordId) {
      existing = state[cfg.collection].find(function (item) {
        return item[cfg.idField] === recordId;
      });
      if (!existing) return;
    }

    modalContext = { entity: entity, mode: mode, recordId: recordId || null };

    var modal = document.getElementById("formModal");
    var titleEl = document.getElementById("formModalTitle");
    var fieldsContainer = document.getElementById("entityFormFields");
    var submitBtn = document.getElementById("entitySubmitBtn");
    var alertBox = document.getElementById("modalErrorAlert");

    if (alertBox) {
      alertBox.hidden = true;
      alertBox.textContent = "";
    }

    titleEl.textContent = (mode === "add" ? "Add " : "Edit ") + cfg.label;
    submitBtn.textContent = mode === "add" ? "Save " + cfg.label : "Update " + cfg.label;
    fieldsContainer.textContent = "";

    var schema = getFormSchema(entity, existing);
    schema.forEach(function (field) {
      var wrapper = createEl("div", "form-field" + (field.fullWidth ? " full-width" : ""));
      var label = createEl("label", "", field.label);
      label.setAttribute("for", "modalField_" + field.name);
      wrapper.appendChild(label);

      var control;
      if (field.type === "select") {
        control = document.createElement("select");
        if (!field.options || field.options.length === 0) {
          var emptyOpt = createEl("option", "", "No options available");
          emptyOpt.value = "";
          control.appendChild(emptyOpt);
        } else {
          field.options.forEach(function (opt) {
            var optVal = typeof opt === "object" ? opt.value : opt;
            var optLabel = typeof opt === "object" ? opt.label : opt;
            var optEl = createEl("option", "", optLabel);
            optEl.value = optVal;
            control.appendChild(optEl);
          });
        }
        control.value = field.value;
      } else if (field.type === "textarea") {
        control = document.createElement("textarea");
        control.value = field.value;
        if (field.placeholder) control.placeholder = field.placeholder;
      } else {
        control = document.createElement("input");
        control.type = field.type;
        control.value = field.value;
        if (field.placeholder) control.placeholder = field.placeholder;
        if (field.min !== undefined) control.min = String(field.min);
        if (field.max !== undefined) control.max = String(field.max);
        if (field.step !== undefined) control.step = String(field.step);
        if (field.readonly) control.readOnly = true;
      }

      control.id = "modalField_" + field.name;
      control.name = field.name;
      if (field.required) control.required = true;
      wrapper.appendChild(control);
      fieldsContainer.appendChild(wrapper);
    });

    // Live Age preview calculation when Date of Birth changes in Patient modal
    if (entity === "patient") {
      var dobEl = document.getElementById("modalField_dateOfBirth");
      var ageEl = document.getElementById("modalField_agePreview");
      if (dobEl && ageEl) {
        dobEl.addEventListener("input", function () {
          var computed = calculateAge(dobEl.value);
          ageEl.value = computed !== "" ? String(computed) : "Select Date of Birth";
        });
      }
    }

    modal.hidden = false;
    document.body.classList.add("modal-open");

    var firstEditable = fieldsContainer.querySelector("input:not([readonly]), select, textarea");
    if (firstEditable) firstEditable.focus();
  }

  function openDeleteModal(entity, recordId) {
    var cfg = ENTITY_CONFIG[entity];
    var record = state[cfg.collection].find(function (item) {
      return item[cfg.idField] === recordId;
    });
    if (!record) return;

    deleteContext = { entity: entity, recordId: recordId };
    var labelName = record.fullName || record.name;
    var displayName = labelName ? labelName + " (" + recordId + ")" : recordId;
    var msgEl = document.getElementById("deleteModalMessage");
    msgEl.textContent =
      "Are you sure you want to delete this " +
      cfg.label.toLowerCase() +
      " record: " +
      displayName +
      "? This action cannot be undone.";

    document.getElementById("deleteModal").hidden = false;
    document.body.classList.add("modal-open");
  }

  function closeModal(modalId) {
    var modal = document.getElementById(modalId);
    if (modal) modal.hidden = true;
    if (
      document.getElementById("formModal").hidden &&
      document.getElementById("deleteModal").hidden
    ) {
      document.body.classList.remove("modal-open");
    }
  }

  function showToast(message, variant) {
    var container = document.getElementById("toastContainer");
    if (!container) return;
    var toast = createEl("div", "toast toast-" + (variant || "success"), message);
    container.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 3000);
  }

  // --------------------------------------------------------------------------
  // 10. Event Binding & Initialization
  // --------------------------------------------------------------------------
  function bindEvents() {
    var todayChip = document.getElementById("todayDateChip");
    if (todayChip) {
      todayChip.textContent = new Date().toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric"
      });
    }

    document.addEventListener("click", function (event) {
      var navTarget = event.target.closest("[data-nav]");
      if (navTarget && !navTarget.classList.contains("nav-external")) {
        event.preventDefault();
        navigateTo(navTarget.getAttribute("data-nav"));
        return;
      }

      var addBtn = event.target.closest("[data-add-entity]");
      if (addBtn) {
        openFormModal(addBtn.getAttribute("data-add-entity"), "add");
        return;
      }

      var editBtn = event.target.closest("[data-edit-entity]");
      if (editBtn) {
        openFormModal(
          editBtn.getAttribute("data-edit-entity"),
          "edit",
          editBtn.getAttribute("data-record-id")
        );
        return;
      }

      var deleteBtn = event.target.closest("[data-delete-entity]");
      if (deleteBtn) {
        openDeleteModal(
          deleteBtn.getAttribute("data-delete-entity"),
          deleteBtn.getAttribute("data-record-id")
        );
        return;
      }

      var closeBtn = event.target.closest("[data-close-modal]");
      if (closeBtn) {
        closeModal(closeBtn.getAttribute("data-close-modal"));
      }
    });

    document.addEventListener("keydown", function (event) {
      if ((event.key === "Enter" || event.key === " ") && event.target.matches(".stat-card[data-nav]")) {
        event.preventDefault();
        navigateTo(event.target.getAttribute("data-nav"));
      }
      if (event.key === "Escape") {
        closeModal("formModal");
        closeModal("deleteModal");
        closeMobileSidebar();
      }
    });

    ["formModal", "deleteModal"].forEach(function (id) {
      var modal = document.getElementById(id);
      if (modal) {
        modal.addEventListener("click", function (event) {
          if (event.target === modal) closeModal(id);
        });
      }
    });

    var openBtn = document.getElementById("sidebarOpenBtn");
    var closeSidebarBtn = document.getElementById("sidebarCloseBtn");
    var backdrop = document.getElementById("sidebarBackdrop");
    if (openBtn) openBtn.addEventListener("click", openMobileSidebar);
    if (closeSidebarBtn) closeSidebarBtn.addEventListener("click", closeMobileSidebar);
    if (backdrop) backdrop.addEventListener("click", closeMobileSidebar);

    var quickAddBtn = document.getElementById("quickAddPatientBtn");
    if (quickAddBtn) {
      quickAddBtn.addEventListener("click", function () {
        openFormModal("patient", "add");
      });
    }

    var resetBtn = document.getElementById("resetDemoBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", resetDemoDataAsync);
    }

    var entityForm = document.getElementById("entityForm");
    if (entityForm) {
      entityForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        if (!modalContext) return;

        var formData = new FormData(entityForm);
        var payload = {};
        formData.forEach(function (value, key) {
          if (key === "agePreview" || key === "registrationDate") return;
          payload[key] = typeof value === "string" ? value.trim() : value;
        });

        var result = await saveRecordAsync(modalContext.entity, modalContext.mode, payload);
        var alertBox = document.getElementById("modalErrorAlert");

        if (!result.ok) {
          alertBox.textContent = result.error;
          alertBox.hidden = false;
          return;
        }

        var label = ENTITY_CONFIG[modalContext.entity].label;
        var verb = modalContext.mode === "add" ? "added" : "updated";
        closeModal("formModal");
        renderAll();
        showToast(label + " record " + verb + " successfully.", "success");
      });
    }

    var confirmDeleteBtn = document.getElementById("confirmDeleteBtn");
    if (confirmDeleteBtn) {
      confirmDeleteBtn.addEventListener("click", async function () {
        if (!deleteContext) return;
        var label = ENTITY_CONFIG[deleteContext.entity].label;
        var res = await deleteRecordAsync(deleteContext.entity, deleteContext.recordId);
        closeModal("deleteModal");
        if (res.ok) {
          renderAll();
          showToast(label + " record deleted.", "danger");
        } else {
          showToast(res.error || "Unable to delete record.", "danger");
        }
        deleteContext = null;
      });
    }

    var searchBindings = [
      ["patientSearch", "input", renderPatientsTable],
      ["patientGenderFilter", "change", renderPatientsTable],
      ["doctorSearch", "input", renderDoctorsTable],
      ["doctorDeptFilter", "change", renderDoctorsTable],
      ["departmentSearch", "input", renderDepartmentsTable],
      ["appointmentSearch", "input", renderAppointmentsTable],
      ["appointmentStatusFilter", "change", renderAppointmentsTable],
      ["billingSearch", "input", renderBillingTable],
      ["billingStatusFilter", "change", renderBillingTable],
      ["paymentSearch", "input", renderPaymentsTable],
      ["paymentBillFilter", "change", renderPaymentsTable]
    ];

    searchBindings.forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) el.addEventListener(pair[1], pair[2]);
    });

    // Automatically refresh Patient Management when registration occurs in another tab
    root.addEventListener("storage", function (event) {
      if (
        event.key === REGISTERED_PATIENTS_KEY ||
        event.key === REGISTERED_USERS_KEY ||
        event.key === HMS_STATE_KEY
      ) {
        loadState();
        renderAll();
      }
    });
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      var dbLabel = document.getElementById("dbStatusLabel");
      if (dbLabel && API_CONFIG.useFlaskApi) {
        dbLabel.textContent = "Connected: MySQL + Flask API";
      }
      loadState();
      bindEvents();
      renderAll();
      var initialHash = (root.location && root.location.hash ? root.location.hash.replace(/^#/, "") : "");
      navigateTo(SECTION_META[initialHash] ? initialHash : "dashboard");
      loadStateFromFlaskApi();
    });
  }

  var HMSApp = {
    API_CONFIG: API_CONFIG,
    calculateAge: calculateAge,
    filterPatients: filterPatients,
    loadState: loadState,
    getState: function () { return state; },
    generateNextId: generateNextId,
    saveRecord: saveRecord,
    deleteRecord: deleteRecord,
    resetDemoData: function () {
      state = Object.assign({}, getInitialNonPatientData(), {
        patients: syncPatientsFromStorage()
      });
      saveNonPatientState();
      return state;
    },
    _setStorage: function (driver) {
      customStorage = driver;
    }
  };

  root.HMSApp = HMSApp;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HMSApp;
  }
})(typeof window !== "undefined" ? window : globalThis);
