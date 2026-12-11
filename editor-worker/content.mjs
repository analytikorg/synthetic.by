import { load } from "cheerio/slim";
import sanitizeHtml from "sanitize-html";

export const SITE_URL = "https://synthetic.by";
export const ARCHIVE_PATH = "writing/index.html";
export const NOTE_TEMPLATE = "writing/what-counts-as-a-match.html";

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const writingPath = /^\/writing\/([a-z0-9-]+)\.html$/;
const legacyPath = /^\/posts\/([a-z0-9-]+)\/$/;
const dateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "UTC" });
const cyrillic = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя";
const latin = ["a", "b", "v", "g", "d", "e", "yo", "zh", "z", "i", "y", "k", "l", "m", "n", "o", "p", "r", "s", "t", "u", "f", "kh", "ts", "ch", "sh", "shch", "", "y", "", "e", "yu", "ya"];

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function fileForPath(path) {
  const writing = writingPath.exec(path);
  if (writing && writing[1] !== "index" && slugPattern.test(writing[1])) return path.slice(1);
  const legacy = legacyPath.exec(path);
  if (legacy && slugPattern.test(legacy[1])) return `${path.slice(1)}index.html`;
  throw new InputError("Такой заметки нет.", 404);
}

export function cleanBody(body) {
  return sanitizeHtml(body, {
    allowedTags: ["p", "div", "br", "h2", "h3", "ul", "ol", "li", "strong", "em", "a", "blockquote", "pre", "code", "hr", "b", "i", "span"],
    allowedAttributes: { a: ["href", "title"], ol: ["start"], li: ["value"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    transformTags: { div: "p", b: "strong", i: "em" },
  }).trim();
}

function makeSlug(title) {
  return title.toLowerCase().replace(/[а-яё]/g, (letter) => latin[cyrillic.indexOf(letter)])
    .normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 90).replace(/-+$/g, "");
}

export function noteInput(input) {
  const { path = "", version, body } = input;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const date = typeof input.date === "string" ? input.date : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const slugInput = typeof input.slug === "string" ? input.slug.trim() : "";
  if (!title || title.length > 180) throw new InputError("Заголовок должен содержать от 1 до 180 символов.");
  const stamp = new Date(`${date}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(stamp.getTime()) || stamp.toISOString().slice(0, 10) !== date || date.slice(0, 4) < "1900") {
    throw new InputError("Укажите корректную дату.");
  }
  if (description.length > 300) throw new InputError("Описание должно содержать до 300 символов.");
  if (typeof body !== "string") throw new InputError("Добавьте текст заметки.");
  const clean = cleanBody(body);
  const text = load(clean, {}, false).root().text().trim();
  if (!text) throw new InputError("Добавьте текст заметки.");
  if (typeof path !== "string") throw new InputError("Неверный адрес заметки.");
  const slug = path ? (writingPath.exec(path) || legacyPath.exec(path))?.[1] : slugInput || makeSlug(title);
  if (!slug || slug.length > 90 || !slugPattern.test(slug) || slug === "index") {
    throw new InputError("Для адреса используйте латинские буквы, цифры и дефисы.");
  }
  const publicPath = path || `/writing/${slug}.html`;
  return { path: publicPath, file: fileForPath(publicPath), version, slug, title, date, description: description || text.replace(/\s+/g, " ").slice(0, 190), body: clean };
}

export function readArchive(html) {
  const $ = load(html);
  return $(".archive-list li a").toArray().flatMap((element) => {
    const link = $(element);
    const path = link.attr("href");
    const date = link.find("time").attr("datetime");
    const title = link.find(".entry-title").text();
    try { fileForPath(path); } catch { return []; }
    return date && title ? [{ path, date, title }] : [];
  });
}

export function readNote(html, path, version) {
  const $ = load(html);
  return {
    path,
    version,
    slug: (writingPath.exec(path) || legacyPath.exec(path))[1],
    title: $("main h1").first().text(),
    description: $('meta[name="description"]').attr("content") || "",
    date: $("main time").first().attr("datetime"),
    body: cleanBody($("article.prose").first().html() || ""),
  };
}

export function writeNote(html, note) {
  const $ = load(html);
  const article = $("article.prose").first();
  if (!article.length) throw new InputError("Формат страницы отличается от шаблона заметки.", 409);
  $("title").text(`${note.title} · synthetic.by`);
  $("main h1").first().text(note.title);
  $("main time").first().attr("datetime", note.date)
    .text(dateFormat.format(new Date(`${note.date}T12:00:00Z`)).replace(/\s*г\.$/, ""));
  $('meta[name="description"], meta[property="og:description"]').attr("content", note.description);
  $('meta[property="og:title"]').attr("content", `${note.title} · synthetic.by`);
  $('meta[property="og:type"]').attr("content", "article");
  $('meta[property="og:url"]').attr("content", SITE_URL + note.path);
  $('link[rel="canonical"]').attr("href", SITE_URL + note.path);
  article.html(note.body);
  return $.html();
}

export function writeArchive(html, note) {
  const $ = load(html);
  const archive = $(".archive-years");
  if (archive.length !== 1) throw new InputError("Не найдено оглавление архива.", 409);
  const existing = archive.find("a").filter((_, element) => $(element).attr("href") === note.path).first();
  if (existing.length && existing.find("time").attr("datetime") === note.date) {
    existing.find(".entry-title").text(note.title);
    return $.html();
  }

  const oldSection = existing.closest("section.archive");
  existing.closest("li").remove();
  if (oldSection.length && !oldSection.find("li").length) oldSection.remove();
  const year = note.date.slice(0, 4);
  let section = archive.find(`section[aria-labelledby="year-${year}"]`);
  if (!section.length) {
    section = $(`<section class="archive" aria-labelledby="year-${year}"><h2 class="year" id="year-${year}">${year}</h2><ul class="archive-list" role="list"></ul></section>`);
    const next = archive.children("section").filter((_, element) => $(element).find("h2").text() < year).first();
    if (next.length) next.before(section);
    else archive.append(section);
  }
  const item = $('<li><a><span class="entry-title"></span><time></time></a></li>');
  item.find("a").attr("href", note.path);
  item.find(".entry-title").text(note.title);
  item.find("time").attr("datetime", note.date).text(note.date.slice(5).replace("-", "/"));
  const targetList = section.find(".archive-list");
  const next = targetList.children("li").filter((_, element) => $(element).find("time").attr("datetime") < note.date).first();
  if (next.length) next.before(item);
  else targetList.append(item);
  return $.html();
}

export function writeSitemap(xml, path) {
  const url = `${SITE_URL}${path}`;
  if (xml.includes(`<loc>${url}</loc>`)) return xml;
  if (!xml.includes("</urlset>")) throw new InputError("Формат карты сайта изменился.", 409);
  return xml.replace("</urlset>", `  <url>\n    <loc>${url}</loc>\n  </url>\n</urlset>`);
}
