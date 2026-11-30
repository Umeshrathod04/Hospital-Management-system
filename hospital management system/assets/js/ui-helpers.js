(function (root) {
  "use strict";

  function showAlert(bannerEl, type, message, detailsText) {
    if (!bannerEl) return;
    bannerEl.className = "alert-banner alert-" + type;
    bannerEl.hidden = false;
    bannerEl.setAttribute("role", type === "error" ? "alert" : "status");

    var titleEl = bannerEl.querySelector("[data-alert-message]");
    var detailEl = bannerEl.querySelector("[data-alert-detail]");
    if (titleEl) {
      titleEl.textContent = message || "";
    } else {
      bannerEl.textContent = message || "";
    }
    if (detailEl) {
      if (detailsText) {
        detailEl.textContent = detailsText;
        detailEl.hidden = false;
      } else {
        detailEl.textContent = "";
        detailEl.hidden = true;
      }
    }
  }

  function clearAlert(bannerEl) {
    if (!bannerEl) return;
    bannerEl.hidden = true;
    bannerEl.className = "alert-banner";
    var titleEl = bannerEl.querySelector("[data-alert-message]");
    var detailEl = bannerEl.querySelector("[data-alert-detail]");
    if (titleEl) titleEl.textContent = "";
    if (detailEl) {
      detailEl.textContent = "";
      detailEl.hidden = true;
    }
  }

  function setFieldError(formEl, fieldName, message) {
    if (!formEl) return;
    var input = formEl.querySelector('[name="' + fieldName + '"]');
    var errorEl = formEl.querySelector('[data-error-for="' + fieldName + '"]');
    var groupEl = input ? input.closest(".form-group") : null;

    if (message) {
      if (groupEl) {
        groupEl.classList.add("has-error");
        groupEl.classList.remove("is-valid");
      }
      if (input) {
        input.setAttribute("aria-invalid", "true");
      }
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      }
    } else {
      if (groupEl) {
        groupEl.classList.remove("has-error");
      }
      if (input) {
        input.removeAttribute("aria-invalid");
      }
      if (errorEl) {
        errorEl.textContent = "";
        errorEl.hidden = true;
      }
    }
  }

  function applyFieldErrors(formEl, fieldErrors) {
    if (!formEl) return;
    clearFieldErrors(formEl);
    var keys = Object.keys(fieldErrors || {});
    for (var i = 0; i < keys.length; i += 1) {
      setFieldError(formEl, keys[i], fieldErrors[keys[i]]);
    }
    if (keys.length > 0) {
      var firstInvalid = formEl.querySelector('[name="' + keys[0] + '"]');
      if (firstInvalid && typeof firstInvalid.focus === "function") {
        firstInvalid.focus();
      }
    }
  }

  function clearFieldErrors(formEl) {
    if (!formEl) return;
    var groups = formEl.querySelectorAll(".form-group.has-error");
    for (var i = 0; i < groups.length; i += 1) {
      groups[i].classList.remove("has-error");
    }
    var invalids = formEl.querySelectorAll('[aria-invalid="true"]');
    for (var j = 0; j < invalids.length; j += 1) {
      invalids[j].removeAttribute("aria-invalid");
    }
    var errors = formEl.querySelectorAll("[data-error-for]");
    for (var k = 0; k < errors.length; k += 1) {
      errors[k].textContent = "";
      errors[k].hidden = true;
    }
  }

  function setButtonLoading(buttonEl, isLoading, loadingText, defaultText) {
    if (!buttonEl) return;
    var textEl = buttonEl.querySelector("[data-btn-label]");
    buttonEl.disabled = Boolean(isLoading);
    buttonEl.classList.toggle("is-loading", Boolean(isLoading));
    if (textEl) {
      textEl.textContent = isLoading ? loadingText : defaultText;
    } else {
      buttonEl.textContent = isLoading ? loadingText : defaultText;
    }
  }

  function initPasswordToggles() {
    var toggles = document.querySelectorAll("[data-toggle-password]");
    for (var i = 0; i < toggles.length; i += 1) {
      (function (btn) {
        btn.addEventListener("click", function () {
          var targetId = btn.getAttribute("data-toggle-password");
          var input = document.getElementById(targetId);
          if (!input) return;
          var showing = input.type === "text";
          input.type = showing ? "password" : "text";
          btn.setAttribute("aria-pressed", showing ? "false" : "true");
          btn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
          btn.classList.toggle("is-visible", !showing);
        });
      })(toggles[i]);
    }
  }

  function initMobileNav() {
    var navToggle = document.querySelector("[data-nav-toggle]");
    var navLinks = document.querySelector("[data-nav-menu]");
    if (!navToggle || !navLinks) return;

    navToggle.addEventListener("click", function () {
      var expanded = navToggle.getAttribute("aria-expanded") === "true";
      navToggle.setAttribute("aria-expanded", expanded ? "false" : "true");
      navLinks.classList.toggle("is-open", !expanded);
    });
  }

  root.HMSUI = {
    showAlert: showAlert,
    clearAlert: clearAlert,
    setFieldError: setFieldError,
    applyFieldErrors: applyFieldErrors,
    clearFieldErrors: clearFieldErrors,
    setButtonLoading: setButtonLoading,
    initPasswordToggles: initPasswordToggles,
    initMobileNav: initMobileNav
  };
})(typeof window !== "undefined" ? window : globalThis);
