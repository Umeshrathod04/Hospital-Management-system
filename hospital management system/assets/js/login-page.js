(function (root) {
  "use strict";

  document.addEventListener("DOMContentLoaded", function () {
    var UI = root.HMSUI;
    var Auth = root.HMSAuthService;

    UI.initMobileNav();
    UI.initPasswordToggles();

    var form = document.getElementById("loginForm");
    if (!form) return;

    var alertBanner = document.getElementById("loginAlert");
    var submitBtn = document.getElementById("loginSubmitBtn");
    var identifierInput = document.getElementById("loginIdentifier");
    var passwordInput = document.getElementById("loginPassword");

    var forgotLink = document.getElementById("forgotPasswordLink");
    var forgotModal = document.getElementById("forgotPasswordModal");
    var forgotForm = document.getElementById("forgotPasswordForm");
    var forgotEmailInput = document.getElementById("forgotEmail");
    var forgotAlert = document.getElementById("forgotAlert");
    var forgotSubmitBtn = document.getElementById("forgotSubmitBtn");
    var closeForgotBtns = document.querySelectorAll("[data-close-forgot-modal]");

    var inputs = [identifierInput, passwordInput];
    for (var i = 0; i < inputs.length; i += 1) {
      if (inputs[i]) {
        (function (el) {
          el.addEventListener("input", function () {
            if (el.getAttribute("aria-invalid") === "true") {
              UI.setFieldError(form, el.name, "");
            }
          });
        })(inputs[i]);
      }
    }

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      UI.clearAlert(alertBanner);
      UI.clearFieldErrors(form);

      var payload = {
        identifier: identifierInput ? identifierInput.value : "",
        password: passwordInput ? passwordInput.value : ""
      };

      UI.setButtonLoading(submitBtn, true, "Signing In...", "Sign In to Patient Portal");

      try {
        var result = await Auth.login(payload);

        if (!result.ok) {
          if (result.fieldErrors) {
            UI.applyFieldErrors(form, result.fieldErrors);
          }
          UI.showAlert(
            alertBanner,
            "error",
            result.message || "Invalid email/mobile number or password."
          );
          return;
        }

        UI.showAlert(
          alertBanner,
          "success",
          result.message || "Login successful! Redirecting to your patient portal..."
        );

        setTimeout(function () {
          root.location.href = "dashboard.html";
        }, 850);
      } finally {
        UI.setButtonLoading(submitBtn, false, "Signing In...", "Sign In to Patient Portal");
      }
    });

    function openForgotModal() {
      if (!forgotModal) return;
      UI.clearAlert(forgotAlert);
      if (forgotForm) {
        UI.clearFieldErrors(forgotForm);
        if (forgotEmailInput && identifierInput && identifierInput.value.indexOf("@") !== -1) {
          forgotEmailInput.value = identifierInput.value.trim();
        }
      }
      forgotModal.hidden = false;
      document.body.classList.add("modal-open");
      if (forgotEmailInput) {
        forgotEmailInput.focus();
      }
    }

    function closeForgotModal() {
      if (!forgotModal) return;
      forgotModal.hidden = true;
      document.body.classList.remove("modal-open");
      if (forgotLink) {
        forgotLink.focus();
      }
    }

    if (forgotLink) {
      forgotLink.addEventListener("click", function (event) {
        event.preventDefault();
        openForgotModal();
      });
    }

    for (var j = 0; j < closeForgotBtns.length; j += 1) {
      closeForgotBtns[j].addEventListener("click", closeForgotModal);
    }

    if (forgotModal) {
      forgotModal.addEventListener("click", function (event) {
        if (event.target === forgotModal) {
          closeForgotModal();
        }
      });
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && forgotModal && !forgotModal.hidden) {
        closeForgotModal();
      }
    });

    if (forgotForm) {
      forgotForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        UI.clearAlert(forgotAlert);
        UI.clearFieldErrors(forgotForm);

        UI.setButtonLoading(forgotSubmitBtn, true, "Sending...", "Send Reset Link");
        try {
          var emailVal = forgotEmailInput ? forgotEmailInput.value : "";
          var res = await Auth.requestPasswordReset(emailVal);
          if (!res.ok) {
            if (res.fieldErrors) {
              UI.applyFieldErrors(forgotForm, res.fieldErrors);
            }
            UI.showAlert(forgotAlert, "error", res.message || "Enter a valid email address.");
            return;
          }
          UI.showAlert(forgotAlert, "success", res.message);
        } finally {
          UI.setButtonLoading(forgotSubmitBtn, false, "Sending...", "Send Reset Link");
        }
      });
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
