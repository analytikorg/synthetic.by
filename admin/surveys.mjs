const byId = id => document.getElementById(id);
const panel = byId("surveys");
const picker = byId("surveys-picker");
const details = byId("survey-details");
const responses = byId("survey-responses");
const more = byId("survey-more");
const refresh = byId("survey-refresh");
const toggle = byId("survey-toggle");
const download = byId("survey-download");
const preview = byId("survey-preview");
const publicLink = byId("survey-public");
const percent = new Intl.NumberFormat("ru", { style: "percent", maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat("ru", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Minsk" });

const element = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};

export function surveyAdmin(request, show) {
  let studies = [];
  let active;
  let next;
  let fields = [];
  let operation = 0;

  function reset() {
    operation += 1;
    studies = [];
    active = null;
    next = null;
    fields = [];
    byId("surveys-picker-label").hidden = true;
    picker.replaceChildren();
    byId("survey-stats").replaceChildren();
    byId("survey-daily").replaceChildren();
    responses.replaceChildren();
    details.hidden = true;
    picker.hidden = true;
    panel.hidden = true;
    toggle.disabled = false;
    download.disabled = false;
    refresh.disabled = false;
    more.disabled = false;
  }

  function showState(stats) {
    Object.assign(active, { accepting: stats.accepting, total: stats.total });
    byId("survey-summary").textContent = `${stats.accepting ? "Приём открыт" : "Приём закрыт"} · Получено анкет: ${stats.total}`;
    toggle.textContent = stats.accepting ? "Закрыть приём" : "Открыть приём";
    publicLink.hidden = !stats.accepting;
    const daily = byId("survey-daily");
    daily.replaceChildren(...stats.daily.map(day => element("li", `${day.date} · ${day.count}`)));
    byId("survey-daily-section").hidden = !stats.daily.length;
    fields = stats.questions;
    const distribution = byId("survey-stats");
    const counts = new Map(stats.distributions.map(row => [JSON.stringify([row.question, row.answer]), row.count]));
    distribution.replaceChildren(...fields.map(field => {
      const item = document.createElement("details");
      const list = document.createElement("ul");
      for (const [value, label] of [...field.options, [null, "Пропущено"]]) {
        const count = counts.get(JSON.stringify([field.id, value])) || 0;
        list.append(element("li", `${label} · ${count} (${stats.total ? percent.format(count / stats.total) : "—"})`));
      }
      item.append(element("summary", field.label), list);
      return item;
    }));
  }

  function renderResponses(data, append = false) {
    if (!append) responses.replaceChildren();
    for (const submission of data.records) {
      const row = document.createElement("details");
      const list = document.createElement("dl");
      for (const item of fields) {
        const label = item.options.find(([value]) => value === submission.answers[item.id])?.[1] ?? "Пропущено";
        list.append(element("dt", item.label), element("dd", label));
      }
      row.append(element("summary", `Анкета №${submission.id} · ${dateTime.format(new Date(submission.submittedAt))}`), list);
      responses.append(row);
    }
    if (!append && !data.records.length) responses.append(element("p", "Пока нет полученных анкет."));
    next = data.next;
    more.hidden = next === null;
  }

  function endpoint(section, study = active) {
    return `/surveys/${study.id}/${section}`;
  }

  async function loadStudy() {
    active = studies.find(study => study.id === picker.value);
    details.hidden = true;
    if (!active) return;
    const current = ++operation;
    const error = byId("survey-error");
    error.textContent = "";
    show("Загружаю статистику…");
    try {
      const [stats, data] = await Promise.all([request(endpoint("stats")), request(endpoint("responses"))]);
      if (current !== operation) return;
      byId("survey-title").textContent = active.title;
      byId("survey-version").textContent = `Версия ${active.version}`;
      preview.href = `${active.path}?preview=1`;
      publicLink.href = active.path;
      showState(stats);
      renderResponses(data);
      details.hidden = false;
      show("");
    } catch (failure) {
      if (current !== operation) return;
      error.textContent = failure.message;
      show("");
    }
  }

  async function open() {
    panel.hidden = false;
    if (studies.length) {
      await loadStudy();
      return;
    }
    const current = ++operation;
    const error = byId("survey-error");
    error.textContent = "";
    show("Загружаю исследования…");
    try {
      const items = await request("/surveys");
      if (current !== operation) return;
      studies = items;
      picker.replaceChildren(...studies.map(study => new Option(study.title, study.id)));
      picker.hidden = studies.length === 0;
      byId("surveys-picker-label").hidden = picker.hidden;
      if (studies.length) await loadStudy();
      else show("Анкет пока нет.");
    } catch (failure) {
      if (current !== operation) return;
      error.textContent = failure.message;
      show("");
    }
  }

  function close() {
    operation += 1;
    panel.hidden = true;
  }

  function run(button, task) {
    return async () => {
      if (!active || button.disabled) return;
      const current = operation;
      button.disabled = true;
      show("");
      try {
        await task(current);
      } catch (error) {
        if (current === operation) show(error.message, true);
      } finally {
        button.disabled = false;
      }
    };
  }

  picker.addEventListener("change", loadStudy);
  refresh.addEventListener("click", loadStudy);
  more.addEventListener("click", run(more, async current => {
    const data = await request(endpoint(`responses?before=${next}`));
    if (current === operation) renderResponses(data, true);
  }));
  toggle.addEventListener("click", run(toggle, async current => {
    await request(endpoint("status"), { accepting: !active.accepting });
    if (current === operation) await loadStudy();
  }));
  download.addEventListener("click", run(download, async current => {
    const study = active;
    const blob = await request(endpoint("csv", study), undefined, true);
    if (current !== operation) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${study.id}-v${study.version}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }));

  return { open, close, reset };
}
