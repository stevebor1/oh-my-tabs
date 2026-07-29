// Heuristic public-suffix handling: not a full PSL, but covers the common
// two-label ccTLD patterns (co.uk, com.au, ...) well enough for grouping tabs.
const MULTI_PART_TLDS = new Set([
  "co.uk", "org.uk", "gov.uk", "ac.uk", "me.uk", "ltd.uk", "net.uk", "sch.uk",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
  "co.kr", "or.kr", "go.kr",
  "co.in", "net.in", "org.in", "gov.in", "ac.in",
  "co.nz", "org.nz", "govt.nz", "ac.nz",
  "co.za", "org.za", "gov.za", "net.za",
  "co.il", "org.il", "gov.il", "ac.il",
  "com.au", "net.au", "org.au", "gov.au", "edu.au", "id.au",
  "com.br", "net.br", "org.br", "gov.br",
  "com.mx", "org.mx", "gob.mx",
  "com.tr", "org.tr", "gov.tr", "edu.tr",
  "com.sg", "edu.sg", "gov.sg",
  "com.hk", "org.hk", "gov.hk", "edu.hk",
  "com.tw", "org.tw", "gov.tw", "edu.tw",
  "com.cn", "org.cn", "gov.cn", "edu.cn", "net.cn",
  "com.ar", "org.ar", "gov.ar", "edu.ar",
  "co.id", "or.id", "go.id", "ac.id",
  "com.co", "org.co", "gov.co", "edu.co",
  "co.th", "or.th", "go.th", "ac.th",
  "com.vn", "org.vn", "gov.vn", "edu.vn",
  "com.ua", "org.ua", "gov.ua", "edu.ua",
  "com.pk", "org.pk", "gov.pk", "edu.pk",
  "com.ph", "org.ph", "gov.ph", "edu.ph",
  "com.my", "org.my", "gov.my", "edu.my",
  "com.eg", "org.eg", "gov.eg", "edu.eg",
  "com.sa", "org.sa", "gov.sa", "edu.sa",
  "com.pe", "org.pe", "gob.pe", "edu.pe",
  "com.ec", "org.ec", "gob.ec", "edu.ec",
  "com.uy", "org.uy", "gub.uy", "edu.uy",
  "com.bd", "org.bd", "gov.bd", "edu.bd",
  "com.ng", "org.ng", "gov.ng", "edu.ng",
  "co.ke", "or.ke", "go.ke", "ac.ke",
  "co.tz", "or.tz", "go.tz", "ac.tz",
  "github.io",
]);

function isIpAddress(hostname) {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.includes(":");
}

// Best-effort eTLD+1 ("registrable domain"). Falls back to the full hostname
// for localhost, IPs, and single/two-label hosts.
export function getRegistrableDomain(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || isIpAddress(host) || !host.includes(".")) return host;

  const labels = host.split(".");
  if (labels.length <= 2) return host;

  const lastTwo = labels.slice(-2).join(".");
  const lastThree = labels.slice(-3).join(".");
  if (MULTI_PART_TLDS.has(lastTwo) && labels.length >= 3) return lastThree;
  return lastTwo;
}

// Returns the string used as the tab-group key for a given URL's hostname.
export function getGroupKey(hostname, considerSubdomains) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (considerSubdomains) {
    return host.startsWith("www.") ? host.slice(4) : host;
  }
  return getRegistrableDomain(host);
}
