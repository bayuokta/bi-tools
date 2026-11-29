// Helper UI kecil yang dipakai lintas modul: toast, chip status, dan path.

import { $ } from "./dom.js";

var toastTimer = 0;

export function toast(message) {
  var box = $("#toast");
  $("#toastText").textContent = message;
  box.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(function () {
    box.classList.remove("show");
  }, 2600);
}

export function setChip(element, tone, label) {
  if (!element) return;
  var map = {
    ok: "chip-ok",
    warn: "chip-warn",
    error: "chip-danger",
    idle: "chip-idle",
    info: "chip-info"
  };
  element.className = "chip " + (map[tone] || "chip-idle");
  element.innerHTML = '<span class="dot"></span>' + label;
}
