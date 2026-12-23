import { DurableObject } from "cloudflare:workers";
import { InputError } from "./content.mjs";
import { applies, byAnswer, questions, survey } from "../research/surveys/women-entrepreneurs/schema.mjs";

const registry = new Map([[survey.id, { survey, questions, applies }]]);
const pageSize = 50;
const csvBatchSize = 200;

export function surveyStore(env, id) {
  if (!env.SURVEYS) throw new InputError("Хранилище опросов ещё не подключено.", 503);
  if (!registry.has(id)) throw new InputError("Такой анкеты нет.", 404);
  const { version } = registry.get(id).survey;
  return env.SURVEYS.get(env.SURVEYS.idFromName(`${id}:${version}`));
}

export async function listSurveys(env) {
  return Promise.all([...registry].map(async ([id, { survey }]) => ({
    id, title: survey.title, path: survey.path, version: survey.version,
    ...await surveyStore(env, id).state(),
  })));
}

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function answersFor(fields, values, allowMissing = false) {
  if (!record(values)) throw new InputError("Проверьте ответы.");
  const answer = {};
  for (const field of fields) {
    const value = values[field.id];
    if (allowMissing && (value === undefined || value === null)) {
      answer[field.id] = null;
    } else {
      if (typeof value !== "string" || byAnswer(field, value) === undefined) {
        throw new InputError("В анкете обнаружен недопустимый ответ.");
      }
      answer[field.id] = value;
    }
  }
  return answer;
}

export function submissionFor(id, submitted) {
  const definition = registry.get(id);
  const { consent, version, submissionId, screening, answers } = submitted;
  if (version !== definition.survey.version) {
    throw new InputError("Версия анкеты обновилась. Откройте страницу заново.", 409);
  }
  if (consent !== true || typeof submissionId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(submissionId)) {
    throw new InputError("Для отправки анкеты требуется согласие на участие.");
  }
  const screen = answersFor(definition.survey.screening, screening);
  if (!definition.applies(screen)) throw new InputError("Эта анкета предназначена для другой группы участниц.", 422);
  return { submissionId, answers: answersFor(definition.questions, answers, true) };
}

function csvRow(values) {
  return values.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",") + "\r\n";
}

function recordView(row) {
  return { id: row.id, submittedAt: row.submitted_at, answers: JSON.parse(row.answers) };
}

export class SurveyResponses extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), accepting INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS responses (id INTEGER PRIMARY KEY AUTOINCREMENT, retry_id TEXT NOT NULL UNIQUE, submitted_at TEXT NOT NULL, answers TEXT NOT NULL)");
  }

  status() {
    return { accepting: Boolean(this.sql.exec("SELECT accepting FROM settings WHERE id = 1").toArray()[0]?.accepting) };
  }

  state() {
    return {
      ...this.status(),
      total: this.sql.exec("SELECT count(*) AS total FROM responses").one().total,
    };
  }

  setAccepting(accepting) {
    this.sql.exec("INSERT INTO settings (id, accepting) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET accepting = excluded.accepting", Number(accepting));
    return this.state();
  }

  submit(submission) {
    const { submissionId, answers } = submission;
    if (this.sql.exec("SELECT 1 FROM responses WHERE retry_id = ?", submissionId).toArray().length) {
      return { accepted: true, repeat: true };
    }
    if (!this.status().accepting) return { accepted: false };
    this.sql.exec("INSERT INTO responses (retry_id, submitted_at, answers) VALUES (?, ?, ?)", submissionId, new Date().toISOString(), JSON.stringify(answers));
    return { accepted: true, repeat: false };
  }

  overview(before) {
    const rows = before === null
      ? this.sql.exec("SELECT id, submitted_at, answers FROM responses ORDER BY id DESC LIMIT ?", pageSize + 1).toArray()
      : this.sql.exec("SELECT id, submitted_at, answers FROM responses WHERE id < ? ORDER BY id DESC LIMIT ?", before, pageSize + 1).toArray();
    const records = rows.slice(0, pageSize).map(recordView);
    return { records, next: rows.length > pageSize ? records.at(-1).id : null };
  }

  stats(id) {
    const daily = this.sql.exec("SELECT substr(submitted_at, 1, 10) AS date, count(*) AS count FROM responses GROUP BY date ORDER BY date DESC LIMIT 30").toArray();
    const distributions = this.sql.exec("SELECT a.key AS question, a.value AS answer, count(*) AS count FROM responses r, json_each(r.answers) a GROUP BY a.key, a.value").toArray();
    return { ...this.state(), daily, distributions, questions: registry.get(id).questions };
  }

  exportCsv(id) {
    const { survey, questions } = registry.get(id);
    const encoder = new TextEncoder();
    const sql = this.sql;
    const { lastId } = sql.exec("SELECT coalesce(max(id), 0) AS lastId FROM responses").one();
    let after = 0;
    const stream = new ReadableStream({
      start(controller) {
        const headers = ["response_id", "submitted_at_utc", "survey_id", "survey_version", ...survey.screening.map(item => item.id), ...questions.map(item => item.id)];
        controller.enqueue(encoder.encode("\uFEFF" + csvRow(headers)));
      },
      pull(controller) {
        const rows = sql.exec("SELECT id, submitted_at, answers FROM responses WHERE id > ? AND id <= ? ORDER BY id LIMIT ?", after, lastId, csvBatchSize).toArray();
        if (!rows.length) {
          controller.close();
          return;
        }
        const data = rows.map(row => {
          const values = JSON.parse(row.answers);
          return csvRow([row.id, row.submitted_at, id, survey.version, ...survey.screening.map(() => "yes"), ...questions.map(item => values[item.id])]);
        }).join("");
        after = rows.at(-1).id;
        controller.enqueue(encoder.encode(data));
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${id}-v${survey.version}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
      },
    });
  }
}
