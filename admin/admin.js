import { surveyAdmin } from "./surveys.mjs";

const byId = (id) => document.getElementById(id);
const login = byId("login");
const workspace = byId("workspace");
const logout = byId("logout");
const form = byId("note-form");
const body = byId("note-body");
const search = byId("search");
const list = byId("note-list");
const status = byId("status");
const publish = byId("publish");
const publicLink = byId("open-note");
const navigation = byId("admin-nav");
const notesTab = byId("notes-tab");
const surveysTab = byId("surveys-tab");
const studies = surveyAdmin(request, show);
let activePanel = "notes";

let apiBase = "";
let session = "";
let notes = [];
let current = null;
let dirty = false;
let opening = 0;
let reauthenticationDraft = null;

function show(message, error = false) {
  status.textContent = message;
  status.dataset.error = String(error);
}

function lockEditor(keepDraft = false) {
  if (keepDraft && dirty && current) {
    reauthenticationDraft = { ...current, ...Object.fromEntries(new FormData(form)), body: body.innerHTML };
  } else if (!keepDraft) {
    reauthenticationDraft = null;
    activePanel = "notes";
  }
  opening += 1;
  session = "";
  current = null;
  dirty = false;
  notes = [];
  form.reset();
  body.replaceChildren();
  list.replaceChildren();
  search.value = "";
  studies.reset();
  navigation.hidden = true;
  login.hidden = false;
  workspace.hidden = true;
  logout.hidden = true;
}

async function request(path, payload, csv = false) {
  const token = session;
  const headers = { Accept: csv ? "text/csv" : "application/json" };
  if (session) headers.Authorization = `Bearer ${session}`;
  if (payload) headers["Content-Type"] = "application/json";
  const response = await fetch(new URL(path, apiBase), {
    method: payload ? "POST" : "GET",
    headers,
    body: payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
  });
  if (token && token !== session) throw new Error("Сеанс уже закрыт.");
  if (response.status === 401 && session) {
    lockEditor(true);
    throw new Error(reauthenticationDraft ? "Сеанс завершился. Войдите снова, чтобы продолжить редактирование." : "Сеанс завершился. Войдите снова.");
  }
  if (response.status === 404 && path === "/surveys") {
    throw new Error("Сервер опросов ещё не подключён.");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Запрос не удалось выполнить.");
  }
  return csv ? response.blob() : response.json();
}

function renderList() {
  const query = search.value.toLowerCase().trim();
  const filtered = notes.filter((note) => note.title.toLowerCase().includes(query));
  list.replaceChildren(...filtered.map((note) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.append(note.title);
    const date = document.createElement("time");
    date.dateTime = note.date;
    date.textContent = new Date(`${note.date}T12:00:00Z`).toLocaleDateString("ru-RU");
    button.append(date);
    if (note.path === current?.path) button.setAttribute("aria-current", "true");
    button.addEventListener("click", () => openNote(note.path));
    item.append(button);
    return item;
  }));
}

function renderEditor(note) {
  current = note;
  dirty = false;
  form.hidden = false;
  form.elements.title.value = note.title;
  form.elements.date.value = note.date;
  form.elements.slug.value = note.slug || "";
  form.elements.slug.readOnly = Boolean(note.path);
  form.elements.description.value = note.description;
  body.innerHTML = note.body;
  publish.textContent = note.path ? "Сохранить изменения" : "Опубликовать";
  publicLink.hidden = !note.path;
  if (note.path) publicLink.href = note.path;
  renderList();
}

function maySwitch() {
  return !dirty || window.confirm("Открыть другую заметку? Несохранённые изменения пропадут.");
}

async function openNote(path) {
  if (path === current?.path || !maySwitch()) return;
  const attempt = ++opening;
  show("Открываю заметку…");
  try {
    const note = await request(`/note?${new URLSearchParams({ path })}`);
    if (attempt !== opening) return;
    renderEditor(note);
    show("");
  } catch (error) {
    if (attempt === opening || !session) show(error.message, true);
  }
}

function newNote() {
  if (!maySwitch()) return;
  opening += 1;
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  renderEditor({ path: "", title: "", date: localDate.toISOString().slice(0, 10), description: "", body: "" });
  form.elements.title.focus();
  show("");
}

async function refreshNotes() {
  notes = await request("/notes");
  renderList();
}

async function switchTo(panel) {
  activePanel = panel;
  const isNotes = panel === "notes";
  notesTab.setAttribute("aria-pressed", String(isNotes));
  surveysTab.setAttribute("aria-pressed", String(!isNotes));
  workspace.hidden = !isNotes;
  if (!isNotes) {
    opening += 1;
    await studies.open();
    return;
  }
  studies.close();
  try {
    await refreshNotes();
    if (activePanel === "notes") show(notes.length ? "" : "Пока нет заметок.");
  } catch (error) {
    if (activePanel === "notes") show(error.message, true);
  }
}

notesTab.addEventListener("click", () => switchTo("notes"));
surveysTab.addEventListener("click", () => switchTo("surveys"));

login.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!apiBase) return;
  const button = login.querySelector("button");
  button.disabled = true;
  show("Проверяю вход…");
  try {
    const result = await request("/session", Object.fromEntries(new FormData(login)));
    session = result.token;
    login.hidden = true;
    navigation.hidden = false;
    logout.hidden = false;
    if (reauthenticationDraft) {
      renderEditor(reauthenticationDraft);
      reauthenticationDraft = null;
      dirty = true;
      await switchTo(activePanel);
      if (session && activePanel === "notes") show("Вернул несохранённый текст.");
    } else {
      form.hidden = true;
      await switchTo(activePanel);
    }
  } catch (error) {
    lockEditor(true);
    show(error.message, true);
  } finally {
    login.reset();
    button.disabled = false;
  }
});

logout.addEventListener("click", () => {
  if (!maySwitch()) return;
  lockEditor();
  show("Вы вышли из редактора.");
});
search.addEventListener("input", renderList);
byId("new-note").addEventListener("click", newNote);
form.addEventListener("input", () => { dirty = true; });

body.addEventListener("paste", (event) => {
  event.preventDefault();
  document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
});
body.addEventListener("drop", (event) => event.preventDefault());

const toolbar = form.querySelector(".toolbar");
toolbar.addEventListener("mousedown", (event) => {
  if (event.target.closest("button")) event.preventDefault();
});
toolbar.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  body.focus();
  if (button.dataset.format === "link") {
    if (window.getSelection().isCollapsed) {
      show("Сначала выделите текст ссылки.");
      return;
    }
    const address = window.prompt("Адрес ссылки");
    if (!address) return;
    try {
      const url = new URL(address, window.location.origin);
      if (!["http:", "https:", "mailto:"].includes(url.protocol)) throw new Error();
      document.execCommand("createLink", false, url.href);
    } catch {
      show("Укажите ссылку с http://, https:// или mailto:.", true);
      return;
    }
  } else {
    document.execCommand(button.dataset.format, false, button.dataset.value || null);
  }
  dirty = true;
  show("");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!current || !body.textContent.trim()) {
    show("Добавьте текст заметки.", true);
    return;
  }
  const payload = { ...Object.fromEntries(new FormData(form)), path: current.path, version: current.version, body: body.innerHTML };
  publish.disabled = true;
  byId("new-note").disabled = true;
  list.inert = true;
  form.inert = true;
  logout.disabled = true;
  show("Сохраняю и отправляю на публикацию…");
  try {
    const note = await request("/note", payload);
    renderEditor(note);
    show("Сохранено. GitHub Pages обновит сайт после сборки.");
    try {
      await refreshNotes();
    } catch (error) {
      if (!session) throw error;
      show("Сохранено. Список заметок обновится после нового входа.");
    }
  } catch (error) {
    show(error.message, true);
  } finally {
    publish.disabled = false;
    byId("new-note").disabled = false;
    list.inert = false;
    form.inert = false;
    logout.disabled = false;
  }
});

window.addEventListener("beforeunload", (event) => {
  if (dirty || reauthenticationDraft) event.preventDefault();
});

const loginButton = login.querySelector("button");
loginButton.disabled = true;
try {
  const response = await fetch("./config.json", { cache: "no-store" });
  if (!response.ok) throw new Error();
  const configuration = await response.json();
  const url = new URL(configuration.api);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".workers.dev")) throw new Error();
  apiBase = url.origin;
  loginButton.disabled = false;
} catch {
  show("Подключение редактора к серверу ещё не завершено.", true);
}
