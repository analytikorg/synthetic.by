const measurementId = "G-ERD014QK6C";
const consentKey = "synthetic-by:analytics";
const events = new Set(["survey_view", "survey_start", "survey_submit", "survey_submit_error"]);
const onPublicPage = !location.pathname.startsWith("/admin/") && !new URLSearchParams(location.search).has("preview");
const configured = onPublicPage && /^G-[A-Z0-9]{6,}$/.test(measurementId);
let consent = "";
let loaded = false;
let reloadWhenGranted = false;
const seen = new Map();

function save(value) {
  consent = value;
  try {
    localStorage.setItem(consentKey, value);
  } catch {
    // The preference still applies while this page is open.
  }
}

function gtag() {
  window.dataLayer.push(arguments);
}

function send(name, params) {
  gtag("event", name, params);
}

function start() {
  if (loaded) return;
  loaded = true;
  window.dataLayer = window.dataLayer || [];
  gtag("consent", "default", {
    ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied",
  });
  gtag("consent", "update", { analytics_storage: "granted" });
  gtag("set", "allow_google_signals", false);
  gtag("set", "allow_ad_personalization_signals", false);
  gtag("js", new Date());
  let referrer = "";
  try {
    const url = new URL(document.referrer);
    if (["https:", "http:"].includes(url.protocol)) referrer = url.origin;
  } catch {
    // Direct visits have no referrer.
  }
  gtag("config", measurementId, {
    page_location: location.origin + location.pathname,
    page_referrer: referrer,
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + measurementId;
  document.head.append(script);
  if (seen.has("survey_view")) send("survey_view", seen.get("survey_view"));
}

export function track(name, survey) {
  if (!configured || !events.has(name) || !/^[a-z0-9-]+$/.test(survey.id) || !Number.isInteger(survey.version)) return;
  if (name !== "survey_submit_error" && seen.has(name)) return;
  const params = { survey_id: survey.id, survey_version: String(survey.version) };
  seen.set(name, params);
  if (consent === "yes" && loaded && !reloadWhenGranted) send(name, params);
}

function eraseAnalyticsCookies() {
  for (const entry of document.cookie.split(";")) {
    const key = entry.split("=")[0].trim();
    if (key !== "_ga" && !key.startsWith("_ga_")) continue;
    document.cookie = `${key}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
    document.cookie = `${key}=; Max-Age=0; Path=/; Domain=${location.hostname}; Secure; SameSite=Lax`;
  }
}

if (configured) {
  try {
    consent = localStorage.getItem(consentKey) || "";
  } catch {
    consent = "";
  }
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/analytics.css";
  document.head.append(link);
  const control = document.createElement("button");
  control.type = "button";
  control.className = "analytics-settings";
  control.textContent = "Настройки аналитики";
  const banner = document.createElement("section");
  banner.className = "analytics-choice";
  banner.setAttribute("aria-label", "Google Analytics");
  const note = document.createElement("p");
  note.textContent = "Разрешить Google Analytics измерять посещения сайта и прохождение опроса? Ответы анкеты остаются на сервере исследования.";
  const accept = document.createElement("button");
  accept.type = "button";
  accept.textContent = "Разрешить";
  const decline = document.createElement("button");
  decline.type = "button";
  decline.textContent = "Отказаться";
  banner.append(note, accept, decline);

  function choose(value) {
    save(value);
    banner.hidden = true;
    control.hidden = false;
    control.focus();
    if (value === "yes") {
      if (!reloadWhenGranted) start();
    } else if (loaded) {
      window["ga-disable-" + measurementId] = true;
      reloadWhenGranted = true;
      eraseAnalyticsCookies();
    }
  }
  accept.addEventListener("click", () => choose("yes"));
  decline.addEventListener("click", () => choose("no"));
  control.addEventListener("click", () => {
    control.hidden = true;
    banner.hidden = false;
    accept.focus();
  });
  banner.hidden = Boolean(consent);
  control.hidden = !consent;
  document.body.append(banner, control);
  if (consent === "yes") start();
}
