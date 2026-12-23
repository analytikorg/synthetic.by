import {
  ARCHIVE_PATH, NOTE_TEMPLATE, InputError, fileForPath, noteInput,
  readArchive, readNote, writeArchive, writeNote, writeSitemap,
} from "./content.mjs";
import { listSurveys, submissionFor, surveyStore } from "./surveys.mjs";
export { SurveyResponses } from "./surveys.mjs";

const repository = "analytikorg/synthetic.by";
const branch = "main";
const githubRoot = `https://api.github.com/repos/${repository}`;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const sessionLength = 30 * 60;

const now = () => Math.floor(Date.now() / 1000);

function encode(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decode(text) {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (character) => character.charCodeAt(0));
}

async function keyFor(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function sessionFor(env) {
  const key = await keyFor(env.SESSION_SECRET);
  const expires = String(now() + sessionLength);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`session:${expires}`));
  return `${expires}.${encode(signature)}`;
}

async function authorized(request, env) {
  const match = /^Bearer (\d{10})\.([A-Za-z0-9_-]{43})$/.exec(request.headers.get("Authorization") || "");
  if (!match || Number(match[1]) <= now() || Number(match[1]) > now() + sessionLength) return false;
  const key = await keyFor(env.SESSION_SECRET);
  return crypto.subtle.verify("HMAC", key, decode(match[2]), encoder.encode(`session:${match[1]}`));
}

async function readJson(request, maxBytes) {
  if (!request.headers.get("Content-Type")?.startsWith("application/json") || !request.body) {
    throw new InputError("Некорректный запрос.");
  }
  const reader = request.body.getReader();
  const runningDecoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new InputError("Размер запроса слишком большой.", 413);
    }
    text += runningDecoder.decode(value, { stream: true });
  }
  try {
    const data = JSON.parse(text + runningDecoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw new InputError("Некорректный запрос.");
  }
}

async function login(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const rate = await env.LOGIN_RATE.limit({ key: `login:${ip}` });
  if (!rate.success) throw new InputError("Слишком много попыток. Попробуйте через минуту.", 429);
  const { email, password } = await readJson(request, 3000);
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (typeof password !== "string") throw new InputError("Неверная почта или пароль.", 401);
  const key = await keyFor(env.SESSION_SECRET);
  const stored = JSON.stringify([env.ADMIN_EMAIL.toLowerCase(), env.ADMIN_PASSWORD]);
  const expected = await crypto.subtle.sign("HMAC", key, encoder.encode(`password:${stored}`));
  const given = JSON.stringify([normalized, password]);
  const valid = await crypto.subtle.verify("HMAC", key, expected, encoder.encode(`password:${given}`));
  if (!valid) throw new InputError("Неверная почта или пароль.", 401);
  return { token: await sessionFor(env) };
}

class GitHubError extends Error {
  constructor(status) {
    super(`GitHub returned ${status}`);
    this.status = status;
  }
}

async function github(env, path, method = "GET", payload) {
  const response = await fetch(githubRoot + path, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "synthetic-by-editor",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (!response.ok) throw new GitHubError(response.status);
  return response.json();
}

async function file(env, path, ref = branch, optional = false) {
  try {
    const response = await github(env, `/contents/${path}?ref=${encodeURIComponent(ref)}`);
    if (response.encoding !== "base64") throw new Error("Unsupported encoding from GitHub");
    return { sha: response.sha, text: decoder.decode(decode(response.content.replace(/\s/g, ""))) };
  } catch (error) {
    if (optional && error instanceof GitHubError && error.status === 404) return null;
    throw error;
  }
}

async function gitBlobSha(content) {
  const length = encoder.encode(content).byteLength;
  const bytes = encoder.encode(`blob ${length}\0${content}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function saveNote(env, request) {
  const input = await readJson(request, 150_000);
  const note = noteInput(input);
  const head = await github(env, `/git/ref/heads/${branch}`);
  const headSha = head.object.sha;
  const [base, archive, existing, template, sitemap] = await Promise.all([
    github(env, `/git/commits/${headSha}`),
    file(env, ARCHIVE_PATH, headSha),
    file(env, note.file, headSha, true),
    input.path ? null : file(env, NOTE_TEMPLATE, headSha),
    input.path ? null : file(env, "sitemap.xml", headSha),
  ]);
  if (!input.path && existing) throw new InputError("Адрес уже занят. Измените его в поле «Адрес».", 409);
  if (input.path && (!existing || existing.sha !== note.version)) {
    throw new InputError("Заметка изменилась в другой вкладке. Скопируйте ваш текст и откройте актуальную версию заново.", 409);
  }

  const noteHtml = writeNote((existing || template).text, note);
  const tree = [
    { path: note.file, content: noteHtml },
    { path: ARCHIVE_PATH, content: writeArchive(archive.text, note) },
  ];
  if (sitemap) tree.push({ path: "sitemap.xml", content: writeSitemap(sitemap.text, note.path) });
  const nextTree = await github(env, "/git/trees", "POST", {
    base_tree: base.tree.sha,
    tree: tree.map((entry) => ({ ...entry, mode: "100644", type: "blob" })),
  });
  const commit = await github(env, "/git/commits", "POST", {
    message: `${existing ? "Обновить" : "Опубликовать"} заметку: ${note.title.replace(/\s+/g, " ")}`,
    tree: nextTree.sha,
    parents: [headSha],
  });
  try {
    await github(env, `/git/refs/heads/${branch}`, "PATCH", { sha: commit.sha, force: false });
  } catch (error) {
    if (error instanceof GitHubError && [409, 422].includes(error.status)) {
      throw new InputError("На сайте только что изменились файлы. Повторите сохранение.", 409);
    }
    throw error;
  }
  return readNote(noteHtml, note.path, await gitBlobSha(noteHtml));
}

function response(data, status, origin) {
  const headers = {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
    Vary: "Origin",
  };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(data), { status, headers });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (!origin || origin !== env.SITE_ORIGIN) return response({ error: "Доступ к API закрыт." }, 403);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Max-Age": "600",
          Vary: "Origin",
        },
      });
    }
    if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD || !env.GITHUB_TOKEN || !env.LOGIN_RATE || (env.SESSION_SECRET || "").length < 32) {
      return response({ error: "Сервер редактора ещё не настроен." }, 503, origin);
    }
    try {
      const url = new URL(request.url);
      if (request.method === "POST" && url.pathname === "/session") {
        return response(await login(request, env), 200, origin);
      }
      const publicSurvey = /^\/survey\/([a-z0-9-]+)(\/submit)?$/.exec(url.pathname);
      if (publicSurvey) {
        const [, id, submit] = publicSurvey;
        if (request.method === "GET" && !submit) {
          return response(await surveyStore(env, id).status(), 200, origin);
        }
        if (request.method === "POST" && submit) {
          if (!env.SURVEY_RATE) throw new InputError("Приём ответов ещё не настроен.", 503);
          const ip = request.headers.get("CF-Connecting-IP") || "unknown";
          const rate = await env.SURVEY_RATE.limit({ key: `survey:${id}:${ip}` });
          if (!rate.success) throw new InputError("Слишком много попыток. Попробуйте через минуту.", 429);
          const store = surveyStore(env, id);
          const result = await store.submit(submissionFor(id, await readJson(request, 8_000)));
          if (!result.accepted) throw new InputError("Приём ответов закрыт.", 409);
          return response(result, 200, origin);
        }
      }
      if (!await authorized(request, env)) throw new InputError("Войдите в редактор.", 401);
      if (request.method === "GET" && url.pathname === "/surveys") {
        return response(await listSurveys(env), 200, origin);
      }
      const adminSurvey = /^\/surveys\/([a-z0-9-]+)\/(stats|responses|csv|status)$/.exec(url.pathname);
      if (adminSurvey) {
        const [, id, section] = adminSurvey;
        const store = surveyStore(env, id);
        if (request.method === "POST" && section === "status") {
          const { accepting } = await readJson(request, 1000);
          if (typeof accepting !== "boolean") throw new InputError("Укажите статус приёма.");
          return response(await store.setAccepting(accepting), 200, origin);
        }
        if (request.method === "GET" && section === "stats") {
          return response(await store.stats(id), 200, origin);
        }
        if (request.method === "GET" && section === "responses") {
          const value = url.searchParams.get("before");
          const before = value === null ? null : Number(value);
          if (before !== null && (!Number.isSafeInteger(before) || before < 1)) throw new InputError("Неверная страница.");
          return response(await store.overview(before), 200, origin);
        }
        if (request.method === "GET" && section === "csv") {
          const exported = await store.exportCsv(id);
          const headers = new Headers(exported.headers);
          headers.set("Access-Control-Allow-Origin", origin);
          headers.set("Vary", "Origin");
          return new Response(exported.body, { status: exported.status, headers });
        }
      }
      if (request.method === "GET" && url.pathname === "/notes") {
        return response(readArchive((await file(env, ARCHIVE_PATH)).text), 200, origin);
      }
      if (url.pathname === "/note" && request.method === "GET") {
        const path = url.searchParams.get("path") || "";
        const note = await file(env, fileForPath(path), branch, true);
        if (!note) throw new InputError("Такой заметки нет.", 404);
        return response(readNote(note.text, path, note.sha), 200, origin);
      }
      if (url.pathname === "/note" && request.method === "POST") {
        return response(await saveNote(env, request), 200, origin);
      }
      return response({ error: "Такой страницы нет." }, 404, origin);
    } catch (error) {
      if (error instanceof InputError) return response({ error: error.message }, error.status, origin);
      const message = error instanceof GitHubError && [401, 403, 404].includes(error.status)
        ? "Сервер редактора потерял доступ к GitHub. Проверьте ключ репозитория."
        : "Сервер не смог завершить операцию. Попробуйте ещё раз.";
      return response({ error: message }, 502, origin);
    }
  },
};
