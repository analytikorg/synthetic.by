import { allResidents, loadAddressIndex, loadDistrict, loadMinsk, profilesFor } from "./data.mjs?v=5";
import { cityMap } from "./city-map.mjs?v=5";

const byId = id => document.getElementById(id);
const number = new Intl.NumberFormat("ru-BY");
const compact = matchMedia("(max-width: 850px)");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const normalize = value => value.toLocaleLowerCase("ru").replaceAll("ё", "е").replace(/[^\p{L}\p{N}\s]/gu, " ").trim();

function node(tag, value = "") {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

function plural(count, choices) {
  const last = count % 10, lastTwo = count % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return choices[2];
  return last === 1 ? choices[0] : last >= 2 && last <= 4 ? choices[1] : choices[2];
}

const fmt = value => number.format(value);
const peopleLabel = value => `${fmt(value)} ${plural(value, ["респондент", "респондента", "респондентов"])}`;
const homesLabel = value => `${fmt(value)} ${plural(value, ["дом", "дома", "домов"])}`;

async function run() {
  const city = await loadMinsk();
  const districts = new Map(city.districts.map(region => [region.id, region]));
  const districtScale = Math.max(...city.districts.map(region => region.counts.all));
  const workspace = byId("atlas-content");
  const stage = byId("map-stage");
  const panel = byId("side-panel");
  const listSection = byId("house-index");
  const detail = byId("house-detail");
  const list = byId("house-list");
  const search = byId("house-search");
  const status = byId("map-status");
  const popover = byId("profile");
  const reset = byId("reset-map");
  const zoomIn = byId("zoom-in");
  const zoomOut = byId("zoom-out");
  const steps = [byId("step-city"), byId("step-houses"), byId("step-points")];
  const filters = [...document.querySelectorAll("[data-filter]")];
  const territoryControl = byId("territories");
  const remoteMap = byId("remote-map");
  let district = null;
  let part = null;
  let tile = null;
  let house = null;
  let profiles = [];
  let selected = null;
  let filter = "all";
  let transition = 0;
  let listVersion = 0;

  const mode = () => house ? "points" : district ? "houses" : "city";
  function openNearMap() {
    if (!compact.matches) return;
    const rect = stage.getBoundingClientRect();
    if (rect.top < -40 || rect.top > innerHeight - 140) {
      stage.scrollIntoView({ block: "start", behavior: reduced.matches ? "instant" : "smooth" });
    }
  }

  const map = cityMap({
    canvas: byId("city-map"), markerLayer: byId("map-houses"), tooltip: byId("map-tooltip"),
    popover, ruler: document.querySelector(".map-ruler"), meter: city.metersPerUnit,
    onView(view) {
      zoomIn.disabled = !view.zoomIn;
      zoomOut.disabled = mode() === "city" && !view.zoomOut && !view.panned;
      zoomOut.dataset.local = String(view.zoomOut || view.panned);
      reset.disabled = mode() === "city" && !view.zoomOut && !view.panned;
    },
    onRegion(model, keyboard) { openDistrict(model.id, "main", null, keyboard); },
    onHouse(model, keyboard) { openHouse(model.id, keyboard); },
    onPoint: openProfile,
  });

  function hideProfile(restore = false) {
    const previous = selected;
    selected = null;
    popover.hidden = true;
    map.selectPoint(null);
    if (restore && previous) map.pointButton(previous.id)?.focus({ preventScroll: true });
  }

  function openProfile(profile, keyboard) {
    selected = profile;
    byId("profile-title").textContent = `Респондент № ${profile.number}`;
    const fields = [
      ["Пол", profile.gender], ["Возраст", fmt(profile.age)],
      ["Образование", profile.education], ["Доход в месяц", `${fmt(profile.income)} BYN`],
      ["Сфера", profile.sector],
    ];
    if (profile.entrepreneur) fields.push(["Занятость", "Предпринимательство"]);
    byId("profile-fields").replaceChildren(...fields.flatMap(([label, value]) => [node("dt", label), node("dd", value)]));
    byId("profile-attitude").textContent = `«${profile.attitude}»`;
    popover.hidden = false;
    map.selectPoint(profile.id);
    if (keyboard) byId("profile-title").focus({ preventScroll: true });
  }

  function leaveHouse() {
    house = null;
    profiles = [];
    hideProfile();
  }

  function openCity(focus = false) {
    transition++;
    status.hidden = true;
    leaveHouse();
    district = part = tile = null;
    search.value = "";
    render();
    if (focus) byId("index-title").focus({ preventScroll: true });
    openNearMap();
  }

  async function openDistrict(id, partId = "main", houseId = null, keyboard = false) {
    const nextDistrict = districts.get(id);
    const nextPart = nextDistrict?.parts.find(item => item.id === partId);
    if (!nextPart) return;
    const version = ++transition;
    status.textContent = `Загружаем ${nextPart.title || nextDistrict.title.toLocaleLowerCase("ru")}…`;
    status.hidden = false;
    try {
      const loaded = await loadDistrict(id, partId);
      if (version !== transition) return;
      leaveHouse();
      district = nextDistrict;
      part = nextPart;
      tile = loaded;
      search.value = "";
      status.hidden = true;
      if (houseId) {
        openHouse(houseId, keyboard);
      } else {
        render();
        if (keyboard) byId("index-title").focus({ preventScroll: true });
        openNearMap();
      }
    } catch (error) {
      if (version !== transition) return;
      status.textContent = "Не удалось загрузить район. Выберите его ещё раз.";
      console.error(error);
    }
  }

  function openHouse(id, keyboard = false) {
    const found = tile?.houses.find(candidate => candidate.id === id);
    if (!found) return;
    hideProfile();
    house = found;
    profiles = profilesFor(house);
    render();
    openNearMap();
    if (keyboard) stage.focus({ preventScroll: true });
  }

  function backToHouses(focus = false) {
    if (!district) return;
    transition++;
    status.hidden = true;
    leaveHouse();
    render();
    if (focus) byId("index-title").focus({ preventScroll: true });
    openNearMap();
  }

  function option(label, caption, choose, more = "") {
    const row = node("li");
    const button = node("button");
    button.type = "button";
    const text = node("span", label);
    if (more) {
      const note = node("small", more);
      note.className = "list-caption";
      text.append(note);
    }
    const count = node("span", caption);
    count.className = "house-list-count";
    button.append(text, count);
    button.addEventListener("click", event => choose(event.detail === 0));
    row.append(button);
    return row;
  }

  function showDistricts() {
    const rows = city.districts.map(region => option(
      region.title, fmt(region.counts[filter]), keyboard => openDistrict(region.id, "main", null, keyboard),
      homesLabel(region.houses),
    ));
    const separate = districts.get("oktyabrsky")?.parts.find(item => item.id === "remote");
    if (separate) rows.push(option(
      separate.title, fmt(separate.counts[filter]), keyboard => openDistrict("oktyabrsky", "remote", null, keyboard),
      "Отдельная территория Октябрьского района",
    ));
    list.replaceChildren(...rows);
    byId("house-empty").hidden = true;
  }

  async function renderList() {
    if (house) return;
    const version = ++listVersion;
    const words = normalize(search.value).split(/\s+/).filter(Boolean);
    byId("house-empty").hidden = true;
    if (!district && !words.length) {
      showDistricts();
      return;
    }
    try {
      const data = district
        ? [...tile.houses].sort((a, b) => a.address.localeCompare(b.address, "ru", { numeric: true }))
        : await loadAddressIndex();
      if (version !== listVersion || house) return;
      const results = words.length ? data.filter(home => {
        const address = normalize(home.address);
        return words.every(word => address.includes(word));
      }) : data;
      list.replaceChildren(...results.slice(0, 125).map(home => option(
        home.address, `n = ${fmt(home.counts[filter])}`,
        keyboard => district ? openHouse(home.id, keyboard) : openDistrict(home.district, home.part, home.id, keyboard),
        district ? "" : districts.get(home.district)?.title,
      )));
      byId("house-empty").textContent = "По этому запросу нет домов.";
      byId("house-empty").hidden = results.length !== 0;
    } catch (error) {
      if (version !== listVersion) return;
      list.replaceChildren();
      byId("house-empty").textContent = "Не удалось загрузить адреса. Повторите поиск.";
      byId("house-empty").hidden = false;
      console.error(error);
    }
  }

  function showPanel(visible) {
    listSection.hidden = Boolean(house);
    detail.hidden = !house;
    if (!house) {
      byId("index-title").textContent = district ? district.title : "Районы Минска";
      byId("index-subtitle").textContent = part?.title || "";
      byId("index-subtitle").hidden = !part?.title;
      territoryControl.hidden = !district || district.parts.length < 2;
      territoryControl.replaceChildren(...(district?.parts ?? []).map(item => {
        const button = node("button", item.title || "Городская часть");
        button.type = "button";
        button.setAttribute("aria-pressed", String(item.id === part.id));
        button.addEventListener("click", event => {
          if (item.id !== part.id) openDistrict(district.id, item.id, null, event.detail === 0);
        });
        return button;
      }));
      search.placeholder = district ? "Найти адрес в районе" : "Найти адрес в Минске";
      search.setAttribute("aria-label", search.placeholder);
      renderList();
      return;
    }
    byId("house-title").textContent = house.address;
    byId("house-district").textContent = district.title;
    byId("house-count").textContent = `${fmt(visible.length)} из ${fmt(profiles.length)}`;
    byId("house-age").textContent = visible.length ? fmt(Math.round(visible.reduce((sum, p) => sum + p.age, 0) / visible.length)) : "—";
    const women = visible.length ? Math.round(100 * visible.filter(p => p.gender === "Женский").length / visible.length) : 0;
    byId("house-gender").textContent = visible.length ? `${women}% / ${100 - women}%` : "—";
    byId("people-empty").hidden = visible.length !== 0;
    byId("profile-hint").hidden = visible.length === 0;
  }

  function render(refit = true) {
    const layer = mode();
    const visible = profiles.filter(allResidents[filter]);
    if (selected && !visible.some(person => person.id === selected.id)) hideProfile();
    const maximum = layer === "city" ? districtScale : city.maxHouseCount;
    const count = house ? visible.length : part ? part.counts[filter] : city.counts[filter];
    const totals = house ? peopleLabel(count)
      : `${peopleLabel(count)} · ${homesLabel(part ? part.houses : city.houses)}${part ? "" : " · 9 районов"}`;
    byId("city-total").textContent = totals;
    byId("map-legend").hidden = layer === "points";
    byId("points-legend").hidden = layer !== "points";
    remoteMap.hidden = layer !== "city";
    byId("legend-title").textContent = layer === "city" ? "Респондентов в районе" : "Респондентов в доме";
    byId("legend-max").textContent = fmt(maximum);
    const currentStep = layer === "city" ? 0 : layer === "houses" ? 1 : 2;
    for (const [i, step] of steps.entries()) {
      if (i === currentStep) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
      step.disabled = i > currentStep;
    }
    for (const button of filters) button.setAttribute("aria-pressed", String(button.dataset.filter === filter));

    if (refit) panel.scrollTop = 0;
    showPanel(visible);
    const models = district
      ? house ? [] : tile.houses.map(home => ({ ...home, title: home.address, count: home.counts[filter] }))
      : city.districts.map(item => {
        const primary = item.parts.find(candidate => candidate.id === "main");
        return { ...primary, id: item.id, title: item.title, short: item.title.replace(" район", ""), count: item.counts[filter] };
      });
    const bounds = house
      ? [house.center[0] - 78, house.center[1] - 65, house.center[0] + 78, house.center[1] + 65]
      : part ? part.bounds : city.bounds;
    map.setScene({
      mode: layer, data: tile || city, bounds, region: part, maximum, models,
      house: house && { ...house, count }, profiles: visible, selectedPoint: selected?.id,
    }, refit);
  }

  for (const button of filters) button.addEventListener("click", () => { filter = button.dataset.filter; render(false); });
  search.addEventListener("input", renderList);
  zoomIn.addEventListener("click", () => map.zoomBy(1.45));
  zoomOut.addEventListener("click", () => {
    if (zoomOut.dataset.local === "true") map.zoomBy(1 / 1.45);
    else if (house) backToHouses();
    else if (district) openCity();
    else map.zoomBy(1 / 1.45);
  });
  reset.addEventListener("click", () => openCity());
  remoteMap.addEventListener("click", event => openDistrict("oktyabrsky", "remote", null, event.detail === 0));
  steps[0].addEventListener("click", () => openCity());
  steps[1].addEventListener("click", () => { if (house) backToHouses(); });
  byId("back-houses").addEventListener("click", () => backToHouses(true));
  byId("close-profile").addEventListener("click", () => hideProfile(true));
  workspace.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.target === search) return;
    if (selected) hideProfile(true);
    else if (house) backToHouses(true);
    else if (district) openCity(true);
  });

  workspace.hidden = false;
  byId("atlas-loading").hidden = true;
  render();
}

run().catch(error => {
  byId("atlas-loading").hidden = true;
  byId("atlas-error").hidden = false;
  console.error(error);
});
