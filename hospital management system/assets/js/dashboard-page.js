(function (root) {
  "use strict";

  document.addEventListener("DOMContentLoaded", async function () {
    var UI = root.HMSUI;
    var Auth = root.HMSAuthService;

    UI.initMobileNav();

    var authGuardCard = document.getElementById("portalAuthGuard");
    var portalContent = document.getElementById("portalContent");
    var logoutBtn = document.getElementById("logoutBtn");

    var user = await Auth.getCurrentUser();
    if (!user) {
      if (portalContent) portalContent.hidden = true;
      if (authGuardCard) authGuardCard.hidden = false;
      return;
    }

    if (authGuardCard) authGuardCard.hidden = true;
    if (portalContent) portalContent.hidden = false;

    function setText(id, value) {
      var el = document.getElementById(id);
      if (el) {
        el.textContent = value || "—";
      }
    }

    setText("portalGreetingName", user.Full_Name);
    setText("portalPatientId", user.Patient_ID);
    setText("portalUserId", user.User_ID ? "#" + user.User_ID : "—");
    setText("portalRole", user.Role ? String(user.Role).toUpperCase() : "PATIENT");
    setText("portalEmail", user.Email);
    setText("portalPhone", user.Phone);
    setText("portalDob", user.Date_Of_Birth);
    setText("portalGender", user.Gender);
    setText("portalAddress", user.Address);

    if (user.Created_At) {
      var dateParsed = new Date(user.Created_At);
      setText(
        "portalCreatedAt",
        isNaN(dateParsed.getTime()) ? user.Created_At : dateParsed.toLocaleString()
      );
    }

    if (logoutBtn) {
      logoutBtn.addEventListener("click", async function () {
        await Auth.logout();
        root.location.href = "login.html";
      });
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
