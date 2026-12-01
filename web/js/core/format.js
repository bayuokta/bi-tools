// Number and size formatting (English).


export function decimalText(text) {
  return String(text);
}

export function fmtInt(value) {
  return Number(value).toLocaleString("en-US");
}

export function sizeText(bytes) {
  var value = Number(bytes || 0);
  if (!value) return "";
  if (value >= 1048576) return decimalText((value / 1048576).toFixed(1)) + " MB";
  if (value >= 1024) return Math.round(value / 1024) + " KB";
  return value + " B";
}

export function fileMeta(entry) {
  if (!entry || !entry.exists) return "Not created";
  var parts = [];
  if (entry.modified) parts.push(entry.modified);
  if (entry.size) parts.push(sizeText(entry.size));
  return parts.join(" \u00b7 ") || "Ready";
}

var ISO_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

// Timestamp ber-offset (UTC) ditampilkan dalam waktu lokal browser; timestamp
// tanpa offset (naive) dibiarkan apa adanya agar tidak bergeser.
export function localDateTime(value) {
  var text = String(value == null ? "" : value).trim();
  if (!text) return "";
  if (!ISO_OFFSET.test(text)) {
    if (/^\d{4}-\d{2}-\d{2}[T ]/.test(text)) {
      return text.replace("T", " ").slice(0, 16);
    }
    return text;
  }
  var date = new Date(text);
  if (isNaN(date.getTime())) return text;
  var pad = function (part) { return String(part).padStart(2, "0"); };
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
}
