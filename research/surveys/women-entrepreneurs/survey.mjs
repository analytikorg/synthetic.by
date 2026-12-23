import { applies, survey } from "./schema.mjs";
import { track } from "/analytics.mjs";

const byId = id => document.getElementById(id);
const form = byId("survey-form");
const intro = byId("intro");
const stepContainer = byId("survey-step");
const previous = byId("previous");
const next = byId("next");
const status = byId("survey-status");
const feedback = byId("survey-error");
const preview = new URLSearchParams(location.search).get("preview") === "1";

const pages = [
  { title: "Условия участия", questions: survey.screening, required: true },
  ...survey.sections,
];
const answers = {};
const screening = {};
let api;
let position = 0;
let submissionId;

function showStatus(message, focus = false) {
  status.textContent = message;
  status.hidden = !message;
  if (focus) {
    status.tabIndex = -1;
    status.focus();
  }
}

function appendQuestion(question, values, required) {
  const box = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = question.label;
  box.append(legend);
  for (const [value, text] of question.options) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "radio";
    input.name = question.id;
    input.value = value;
    input.checked = values[question.id] === value;
    input.required = required;
    label.append(input, document.createTextNode(text));
    box.append(label);
  }
  stepContainer.append(box);
}

function savePage() {
  const values = position === 0 ? screening : answers;
  const data = new FormData(form);
  for (const question of pages[position].questions) values[question.id] = data.get(question.id);
}

function showPage() {
  const { title, introduction, questions, required = false } = pages[position];
  const heading = document.createElement("h2");
  heading.id = "step-title";
  heading.tabIndex = -1;
  heading.textContent = title;
  const counter = document.createElement("p");
  counter.textContent = `Шаг ${position + 1} из ${pages.length}`;
  stepContainer.replaceChildren(heading, counter);
  if (introduction) {
    const detail = document.createElement("p");
    detail.textContent = introduction;
    stepContainer.append(detail);
  }
  for (const question of questions) appendQuestion(question, position === 0 ? screening : answers, required);
  previous.hidden = position === 0;
  next.textContent = position === pages.length - 1 ? (preview ? "Завершить предпросмотр" : "Отправить ответы") : "Дальше";
  feedback.textContent = "";
  heading.focus();
}

function finish(message) {
  form.hidden = true;
  stepContainer.replaceChildren();
  showStatus(message, true);
}

function event(name) {
  if (!preview) track(name, survey);
}

async function submit() {
  if (preview) {
    finish("Предпросмотр завершён. Ответы не записаны.");
    return;
  }
  submissionId ??= crypto.randomUUID();
  form.inert = true;
  next.disabled = true;
  feedback.textContent = "";
  showStatus("Отправляем ответы…");
  try {
    const response = await fetch(new URL(`/survey/${survey.id}/submit`, api), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ consent: true, submissionId, version: survey.version, screening, answers }),
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok || data.accepted !== true) throw new Error(data.error || "Ответы пока не удалось отправить.");
    event("survey_submit");
    finish("Спасибо. Ваши ответы записаны.");
  } catch (error) {
    event("survey_submit_error");
    showStatus("");
    feedback.textContent = error instanceof TypeError ? "Связь прервалась. Можно повторить отправку." : error.message;
  } finally {
    form.inert = false;
    next.disabled = false;
  }
}

byId("begin").addEventListener("click", () => {
  event("survey_start");
  intro.hidden = true;
  form.hidden = false;
  showPage();
});

previous.addEventListener("click", () => {
  savePage();
  position -= 1;
  showPage();
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  savePage();
  if (position === 0 && !applies(screening)) {
    finish("Спасибо за интерес к исследованию. Эта анкета предназначена для другой группы участниц.");
    return;
  }
  if (position === pages.length - 1) {
    await submit();
    return;
  }
  position += 1;
  showPage();
});

if (preview) {
  byId("preview-label").hidden = false;
  intro.hidden = false;
  showStatus("");
} else {
  try {
    const config = await fetch("/admin/config.json", { cache: "no-store" });
    if (!config.ok) throw new Error();
    api = new URL((await config.json()).api);
    if (api.protocol !== "https:" || !api.hostname.endsWith(".workers.dev")) throw new Error();
    const response = await fetch(new URL(`/survey/${survey.id}`, api), { cache: "no-store" });
    if (!response.ok) throw new Error();
    const { accepting } = await response.json();
    if (accepting) {
      intro.hidden = false;
      showStatus("");
      event("survey_view");
    } else {
      showStatus("Приём ответов закрыт.");
    }
  } catch {
    showStatus("Не удалось проверить доступность опроса. Попробуйте обновить страницу позже.");
  }
}
