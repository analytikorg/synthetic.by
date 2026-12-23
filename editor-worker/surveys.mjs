import { InputError } from "./content.mjs";
import { applies, byAnswer, questions, survey } from "../research/surveys/women-entrepreneurs/schema.mjs";

const registry = new Map([[survey.id, { survey, questions, applies }]]);
const pageSize = 50;
const csvBatchSize = 200;

export function surveyStore(env, id) {
  if (!env.SURVEYS) throw new InputError("Хранилище опросов ещё не подключено.", 503);
  if (!registry.has(id)) throw new InputError("Такой анкеты нет.", 404);
  return new SurveyResponses(env.SURVEYS, registry.get(id).survey);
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

class SurveyResponses {
  constructor(db, survey) {
    this.db = db;
    this.survey = survey;
  }

  query(sql, ...params) {
    return this.db.prepare(sql).bind(this.survey.id, this.survey.version, ...params);
  }

  async status() {
    const row = await this.query("SELECT accepting FROM survey_settings WHERE survey_id = ? AND version = ?").first();
    return { accepting: Boolean(row?.accepting) };
  }

  stateQuery() {
    return this.query(`WITH target AS (SELECT ? AS survey_id, ? AS version)
      SELECT coalesce((SELECT accepting FROM survey_settings JOIN target USING (survey_id, version)), 0) AS accepting,
      (SELECT count(*) FROM survey_responses JOIN target USING (survey_id, version)) AS total`);
  }

  async state() {
    const row = await this.stateQuery().first();
    return { accepting: Boolean(row.accepting), total: row.total };
  }

  async setAccepting(accepting) {
    await this.query(`INSERT INTO survey_settings (survey_id, version, accepting) VALUES (?, ?, ?)
      ON CONFLICT(survey_id, version) DO UPDATE SET accepting = excluded.accepting`, Number(accepting)).run();
    return this.state();
  }

  async submit(submission) {
    const { submissionId, answers } = submission;
    const [insert, existing] = await this.db.batch([
      this.query(`WITH target AS (SELECT ? AS survey_id, ? AS version)
        INSERT INTO survey_responses (survey_id, version, retry_id, submitted_at, answers)
        SELECT survey_id, version, ?, ?, ? FROM target
        WHERE EXISTS (SELECT 1 FROM survey_settings JOIN target USING (survey_id, version) WHERE accepting = 1)
        ON CONFLICT(survey_id, version, retry_id) DO NOTHING RETURNING id`,
        submissionId, new Date().toISOString(), JSON.stringify(answers)),
      this.query("SELECT id FROM survey_responses WHERE survey_id = ? AND version = ? AND retry_id = ?", submissionId),
    ]);
    return { accepted: existing.results.length > 0, repeat: existing.results.length > insert.results.length };
  }

  async overview(before) {
    const { results: rows } = await this.query(`SELECT id, submitted_at, answers FROM survey_responses
      WHERE survey_id = ? AND version = ? ${before === null ? "" : "AND id < ?"}
      ORDER BY id DESC LIMIT ?`, ...(before === null ? [] : [before]), pageSize + 1).all();
    const records = rows.slice(0, pageSize).map(recordView);
    return { records, next: rows.length > pageSize ? records.at(-1).id : null };
  }

  async stats(id) {
    const [state, daily, distributions] = await this.db.batch([
      this.stateQuery(),
      this.query(`SELECT substr(submitted_at, 1, 10) AS date, count(*) AS count FROM survey_responses
        WHERE survey_id = ? AND version = ? GROUP BY date ORDER BY date DESC LIMIT 30`),
      this.query(`SELECT a.key AS question, a.value AS answer, count(*) AS count
        FROM survey_responses r, json_each(r.answers) a
        WHERE survey_id = ? AND version = ? GROUP BY a.key, a.value`),
    ]);
    const { accepting, total } = state.results[0];
    return { accepting: Boolean(accepting), total, daily: daily.results, distributions: distributions.results, questions: registry.get(id).questions };
  }

  async exportCsv(id) {
    const { survey, questions } = registry.get(id);
    const encoder = new TextEncoder();
    const { lastId } = await this.query(`SELECT coalesce(max(id), 0) AS lastId FROM survey_responses
      WHERE survey_id = ? AND version = ?`).first();
    const loadPage = (after) => this.query(`SELECT id, submitted_at, answers FROM survey_responses
      WHERE survey_id = ? AND version = ? AND id > ? AND id <= ? ORDER BY id LIMIT ?`, after, lastId, csvBatchSize).all();
    let after = 0;
    const stream = new ReadableStream({
      start(controller) {
        const headers = ["response_id", "submitted_at_utc", "survey_id", "survey_version", ...survey.screening.map(item => item.id), ...questions.map(item => item.id)];
        controller.enqueue(encoder.encode("\uFEFF" + csvRow(headers)));
      },
      async pull(controller) {
        const { results: rows } = await loadPage(after);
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
