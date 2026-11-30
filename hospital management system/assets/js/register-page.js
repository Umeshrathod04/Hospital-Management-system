(function (root) {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    var UI = root.HMSUI;
    var Validation = root.HMSValidation;
    var Auth = root.HMSAuthService;

    UI.initMobileNav();
    UI.initPasswordToggles();

    var form = document.getElementById("registerForm");
    if (!form) return;

    var alertBanner = document.getElementById("registerAlert");
    var successCard = document.getElementById("registrationSuccessCard");
    var submitBtn = document.getElementById("registerSubmitBtn");
    var patientIdInput = document.getElementById("patientId");
    var regenerateBtn = document.getElementById("regeneratePatientIdBtn");
    var registerAnotherBtn = document.getElementById("registerAnotherBtn");

    var dobInput = document.getElementById("dateOfBirth");
    var emailInput = document.getElementById("email");
    var mobileInput = document.getElementById("mobile");
    var passwordInput = document.getElementById("password");
    var confirmPasswordInput = document.getElementById("confirmPassword");

    var strengthMeter = document.getElementById("passwordStrengthMeter");
    var strengthFill = document.getElementById("passwordStrengthFill");
    var strengthLabel = document.getElementById("passwordStrengthLabel");

    var ruleLen = document.getElementById("ruleLen");
    var ruleUpper = document.getElementById("ruleUpper");
    var ruleLower = document.getElementById("ruleLower");
    var ruleDigit = document.getElementById("ruleDigit");

    if (dobInput) {
      dobInput.setAttribute("max", Validation.formatLocalIsoDate(new Date()));
    }

    async function assignPatientId() {
      if (!patientIdInput) return;
      patientIdInput.value = await Auth.getNextPatientId();
    }

    assignPatientId();

    if (regenerateBtn) {
      regenerateBtn.addEventListener("click", function () {
        assignPatientId();
      });
    }

    function updatePasswordUI() {
      if (!passwordInput) return;
      var value = passwordInput.value || "";
      var checks = Validation.getPasswordChecks(value);

      if (ruleLen) ruleLen.classList.toggle("is-met", checks.minLength);
      if (ruleUpper) ruleUpper.classList.toggle("is-met", checks.hasUpper);
      if (ruleLower) ruleLower.classList.toggle("is-met", checks.hasLower);
      if (ruleDigit) ruleDigit.classList.toggle("is-met", checks.hasDigit);

      if (strengthMeter && strengthFill && strengthLabel) {
        if (!value) {
          strengthMeter.setAttribute("data-strength", "0");
          strengthFill.style.width = "0%";
          strengthLabel.textContent = "Not entered";
        } else {
          strengthMeter.setAttribute("data-strength", String(checks.score));
          strengthFill.style.width = (checks.score * 25) + "%";
          strengthLabel.textContent = checks.label;
        }
      }

      if (confirmPasswordInput && confirmPasswordInput.value) {
        if (confirmPasswordInput.value !== value) {
          UI.setFieldError(form, "confirmPassword", "Password and confirm password do not match.");
        } else {
          UI.setFieldError(form, "confirmPassword", "");
        }
      }
    }

    if (passwordInput) {
      passwordInput.addEventListener("input", function () {
        updatePasswordUI();
        if (passwordInput.getAttribute("aria-invalid") === "true") {
          var checks = Validation.getPasswordChecks(passwordInput.value);
          if (checks.requiredMet) {
            UI.setFieldError(form, "password", "");
          }
        }
      });
    }

    if (confirmPasswordInput) {
      confirmPasswordInput.addEventListener("input", function () {
        if (!confirmPasswordInput.value) {
          UI.setFieldError(form, "confirmPassword", "");
          return;
        }
        if (passwordInput && confirmPasswordInput.value !== passwordInput.value) {
          UI.setFieldError(form, "confirmPassword", "Password and confirm password do not match.");
        } else {
          UI.setFieldError(form, "confirmPassword", "");
        }
      });
    }

    if (emailInput) {
      emailInput.addEventListener("blur", function () {
        var val = emailInput.value.trim();
        if (!val) return;
        if (!Validation.isValidEmail(val)) {
          UI.setFieldError(form, "email", "Enter a valid email address (e.g. patient@example.com).");
          return;
        }
        if (Auth.isEmailRegisteredLocal(val)) {
          UI.setFieldError(
            form,
            "email",
            "This email address is already registered. Please sign in or use another email."
          );
          return;
        }
        UI.setFieldError(form, "email", "");
      });
    }

    if (mobileInput) {
      mobileInput.addEventListener("blur", function () {
        var val = mobileInput.value.trim();
        if (!val) return;
        if (!Validation.isValidPhone(val)) {
          UI.setFieldError(form, "mobile", "Enter a valid 10 to 15 digit mobile number.");
        } else {
          UI.setFieldError(form, "mobile", "");
        }
      });
    }

    var clearableFields = form.querySelectorAll("input, select, textarea");
    for (var i = 0; i < clearableFields.length; i += 1) {
      (function (el) {
        el.addEventListener("input", function () {
          if (el.name && el.name !== "confirmPassword" && el.getAttribute("aria-invalid") === "true") {
            UI.setFieldError(form, el.name, "");
          }
        });
        el.addEventListener("change", function () {
          if (el.name && el.getAttribute("aria-invalid") === "true") {
            UI.setFieldError(form, el.name, "");
          }
        });
      })(clearableFields[i]);
    }

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      UI.clearAlert(alertBanner);
      UI.clearFieldErrors(form);

      var formData = new FormData(form);
      var payload = {
        patientId: formData.get("patientId"),
        fullName: formData.get("fullName"),
        dateOfBirth: formData.get("dateOfBirth"),
        gender: formData.get("gender"),
        email: formData.get("email"),
        mobile: formData.get("mobile"),
        address: formData.get("address"),
        password: formData.get("password"),
        confirmPassword: formData.get("confirmPassword")
      };

      UI.setButtonLoading(submitBtn, true, "Creating Patient Account...", "Create Patient Account");

      try {
        var result = await Auth.registerPatient(payload);

        if (!result.ok) {
          if (result.fieldErrors) {
            UI.applyFieldErrors(form, result.fieldErrors);
          }
          UI.showAlert(
            alertBanner,
            "error",
            result.message || "Unable to complete registration. Please check the form."
          );
          return;
        }

        var profile = result.data || {};
        UI.showAlert(
          alertBanner,
          "success",
          result.message || "Patient account created successfully!",
          "Your credentials are stored securely with cryptographic hashing (never plain text)."
        );

        if (successCard) {
          var pidOut = document.getElementById("confirmedPatientId");
          var uidOut = document.getElementById("confirmedUserId");
          var nameOut = document.getElementById("confirmedFullName");
          var emailOut = document.getElementById("confirmedEmail");

          if (pidOut) pidOut.textContent = profile.Patient_ID || payload.patientId;
          if (uidOut) uidOut.textContent = profile.User_ID ? "#" + profile.User_ID : "Assigned";
          if (nameOut) nameOut.textContent = profile.Full_Name || "";
          if (emailOut) emailOut.textContent = profile.Email || "";

          form.hidden = true;
          successCard.hidden = false;
        }
      } finally {
        UI.setButtonLoading(submitBtn, false, "Creating Patient Account...", "Create Patient Account");
      }
    });

    if (registerAnotherBtn) {
      registerAnotherBtn.addEventListener("click", async function () {
        form.reset();
        UI.clearAlert(alertBanner);
        UI.clearFieldErrors(form);
        updatePasswordUI();
        await assignPatientId();
        if (successCard) successCard.hidden = true;
        form.hidden = false;
      });
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
