(function (root) {
  "use strict";

  var EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
  var NAME_REGEX = /^[\p{L}][\p{L}\s'.-]{1,119}$/u;
  var PHONE_ALLOWED_REGEX = /^\+?[\d\s().-]+$/;
  var ALLOWED_GENDERS = ["Female", "Male", "Non-binary", "Prefer not to say"];

  function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
  }

  function normalizePhone(value) {
    var raw = String(value || "").trim();
    if (!raw || !PHONE_ALLOWED_REGEX.test(raw)) {
      return "";
    }
    var hasPlus = raw.charAt(0) === "+";
    var digits = raw.replace(/\D/g, "");
    return hasPlus ? "+" + digits : digits;
  }

  function isValidEmail(email) {
    var normalized = normalizeEmail(email);
    if (!normalized || normalized.length > 255 || normalized.indexOf("..") !== -1) {
      return false;
    }
    return EMAIL_REGEX.test(normalized);
  }

  function isValidPhone(phone) {
    var normalized = normalizePhone(phone);
    if (!normalized) {
      return false;
    }
    var digits = normalized.charAt(0) === "+" ? normalized.slice(1) : normalized;
    return /^\d{10,15}$/.test(digits);
  }

  function formatLocalIsoDate(dateObj) {
    var y = dateObj.getFullYear();
    var m = String(dateObj.getMonth() + 1).padStart(2, "0");
    var d = String(dateObj.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function isValidDateOfBirth(dobString) {
    var str = String(dobString || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return { valid: false, message: "Enter a valid date of birth." };
    }
    var parts = str.split("-");
    var year = parseInt(parts[0], 10);
    var month = parseInt(parts[1], 10);
    var day = parseInt(parts[2], 10);
    var parsed = new Date(year, month - 1, day);

    if (
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return { valid: false, message: "Enter a valid calendar date of birth." };
    }

    var today = new Date();
    var todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (parsed > todayMid) {
      return { valid: false, message: "Date of birth cannot be in the future." };
    }

    var earliestYear = today.getFullYear() - 130;
    if (year < earliestYear) {
      return { valid: false, message: "Please enter a realistic date of birth." };
    }

    return { valid: true, message: "" };
  }

  function getPasswordChecks(password) {
    var pwd = String(password || "");
    var minLength = pwd.length >= 8 && pwd.length <= 128;
    var hasUpper = /[A-Z]/.test(pwd);
    var hasLower = /[a-z]/.test(pwd);
    var hasDigit = /\d/.test(pwd);
    var hasSpecial = /[^A-Za-z0-9]/.test(pwd);

    var requiredMet = minLength && hasUpper && hasLower && hasDigit;
    var score = 0;
    if (pwd.length >= 8) score += 1;
    if (hasUpper && hasLower) score += 1;
    if (hasDigit) score += 1;
    if (hasSpecial || pwd.length >= 12) score += 1;

    var label = "Weak";
    if (pwd.length === 0) {
      label = "";
    } else if (score >= 4 && requiredMet) {
      label = "Strong";
    } else if (score >= 3 && requiredMet) {
      label = "Good";
    } else if (score >= 2) {
      label = "Fair";
    }

    return {
      minLength: minLength,
      hasUpper: hasUpper,
      hasLower: hasLower,
      hasDigit: hasDigit,
      hasSpecial: hasSpecial,
      requiredMet: requiredMet,
      score: score,
      label: label
    };
  }

  function validateRegistration(fields) {
    var errors = {};
    var input = fields || {};

    var patientId = String(input.patientId || "").trim();
    var fullName = String(input.fullName || "").trim().replace(/\s+/g, " ");
    var dateOfBirth = String(input.dateOfBirth || "").trim();
    var gender = String(input.gender || "").trim();
    var email = normalizeEmail(input.email);
    var mobileRaw = String(input.mobile || "").trim();
    var mobile = normalizePhone(mobileRaw);
    var address = String(input.address || "").trim();
    var password = String(input.password || "");
    var confirmPassword = String(input.confirmPassword || "");

    if (!patientId) {
      errors.patientId = "Patient ID is required.";
    }

    if (!fullName) {
      errors.fullName = "Full name is required.";
    } else if (fullName.length < 2 || !NAME_REGEX.test(fullName)) {
      errors.fullName = "Enter a valid full name (at least 2 letters, no numbers).";
    }

    if (!dateOfBirth) {
      errors.dateOfBirth = "Date of birth is required.";
    } else {
      var dobCheck = isValidDateOfBirth(dateOfBirth);
      if (!dobCheck.valid) {
        errors.dateOfBirth = dobCheck.message;
      }
    }

    if (!gender) {
      errors.gender = "Please select your gender.";
    } else if (ALLOWED_GENDERS.indexOf(gender) === -1) {
      errors.gender = "Please select a valid gender option.";
    }

    if (!email) {
      errors.email = "Email address is required.";
    } else if (!isValidEmail(email)) {
      errors.email = "Enter a valid email address (e.g. patient@example.com).";
    }

    if (!mobileRaw) {
      errors.mobile = "Mobile number is required.";
    } else if (!isValidPhone(mobileRaw)) {
      errors.mobile = "Enter a valid 10 to 15 digit mobile number.";
    }

    if (!address) {
      errors.address = "Residential address is required.";
    } else if (address.length < 5) {
      errors.address = "Please enter your complete residential address.";
    }

    var pwdChecks = getPasswordChecks(password);
    if (!password) {
      errors.password = "Password is required.";
    } else if (!pwdChecks.requiredMet) {
      errors.password =
        "Password must be 8-128 characters with at least 1 uppercase letter, 1 lowercase letter, and 1 number.";
    }

    if (!confirmPassword) {
      errors.confirmPassword = "Confirm password is required.";
    } else if (password !== confirmPassword) {
      errors.confirmPassword = "Password and confirm password do not match.";
    }

    return {
      isValid: Object.keys(errors).length === 0,
      errors: errors,
      cleaned: {
        patientId: patientId,
        fullName: fullName,
        dateOfBirth: dateOfBirth,
        gender: gender,
        email: email,
        mobile: mobile,
        address: address,
        password: password
      }
    };
  }

  function validateLogin(fields) {
    var errors = {};
    var input = fields || {};
    var identifierRaw = String(input.identifier || "").trim();
    var password = String(input.password || "");
    var isEmail = identifierRaw.indexOf("@") !== -1;
    var normalizedEmail = isEmail ? normalizeEmail(identifierRaw) : "";
    var normalizedPhone = !isEmail ? normalizePhone(identifierRaw) : "";

    if (!identifierRaw) {
      errors.identifier = "Email address or mobile number is required.";
    } else if (isEmail && !isValidEmail(normalizedEmail)) {
      errors.identifier = "Enter a valid email address.";
    } else if (!isEmail && !isValidPhone(identifierRaw)) {
      errors.identifier = "Enter a valid email address or 10 to 15 digit mobile number.";
    }

    if (!password) {
      errors.password = "Password is required.";
    }

    return {
      isValid: Object.keys(errors).length === 0,
      errors: errors,
      cleaned: {
        identifier: identifierRaw,
        isEmail: isEmail,
        normalizedEmail: normalizedEmail,
        normalizedPhone: normalizedPhone,
        password: password
      }
    };
  }

  function validateForgotPassword(emailValue) {
    var errors = {};
    var normalized = normalizeEmail(emailValue);
    if (!normalized) {
      errors.email = "Email address is required.";
    } else if (!isValidEmail(normalized)) {
      errors.email = "Enter a valid email address.";
    }
    return {
      isValid: Object.keys(errors).length === 0,
      errors: errors,
      cleanedEmail: normalized
    };
  }

  var HMSValidation = {
    ALLOWED_GENDERS: ALLOWED_GENDERS,
    normalizeEmail: normalizeEmail,
    normalizePhone: normalizePhone,
    isValidEmail: isValidEmail,
    isValidPhone: isValidPhone,
    isValidDateOfBirth: isValidDateOfBirth,
    formatLocalIsoDate: formatLocalIsoDate,
    getPasswordChecks: getPasswordChecks,
    validateRegistration: validateRegistration,
    validateLogin: validateLogin,
    validateForgotPassword: validateForgotPassword
  };

  root.HMSValidation = HMSValidation;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = HMSValidation;
  }
})(typeof window !== "undefined" ? window : globalThis);
