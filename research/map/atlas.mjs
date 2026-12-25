import { allResidents, loadMinsk } from "./data.mjs?v=2";
import { cityMap } from "./city-map.mjs?v=4";

const byId = id => document.getElementById(id);
const number = new Intl.NumberFormat("ru-BY");
const compact = matchMedia("(max-width: 850px)");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

function node(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

function plural(count, choices) {
  const last = count % 10, lastTwo = count % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return choices[2];
  if (last === 1) return choices[0];
  return last >= 2 && last <= 4 ? choices[1] : choices[2];
}

async function run() {
  const data = await loadMinsk();
  const houses = data.houses;
  const housesById = new Map(houses.map(house => [house.id, house]));
  const houseList = byId("house-list");
  const panel = byId("side-panel");
  const detail = byId("house-detail");
  const houseIndex = byId("house-index");
  const reset = byId("reset-map");
  const zoomIn = byId("zoom-in");
  const zoomOut = byId("zoom-out");
  const search = byId("house-search");
  const people = byId("people");
  const profileCard = byId("profile");
  const profileHint = byId("profile-hint");
  const filters = [...document.querySelectorAll("[data-filter]")];
  let current = null;
  let pinned = null;
  let profilesByHouse;
  let counts;
  const maxCount = Math.max(0, ...houses.map(house => house.profiles.length));
  const sortedHouses = [...houses].sort((a, b) => a.address.localeCompare(b.address, "ru", { numeric: true }));
  const map = cityMap(byId("city-map"), byId("map-houses"), byId("map-tooltip"), data, maxCount, selectHouse, view => {
    zoomIn.disabled = !view.zoomIn;
    zoomOut.disabled = !view.zoomOut;
    reset.disabled = !current && !view.zoomOut;
  });

  byId("legend-max").textContent = number.format(maxCount);
  const listControls = new Map();
  for (const house of sortedHouses) {
    const row = node("li", "");
    const button = node("button", "");
    button.type = "button";
    button.setAttribute("aria-controls", "house-detail");
    const count = node("span", "");
    count.className = "house-list-count";
    button.append(node("span", house.address), count);
    button.addEventListener("click", () => selectHouse(house.id));
    row.append(button);
    houseList.append(row);
    listControls.set(house.id, { count, button, row });
  }

  const normalize = value => value.toLocaleLowerCase("ru").replaceAll("ё", "е").replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
  function filterAddresses() {
    const words = normalize(search.value).split(/\s+/).filter(Boolean);
    let visible = 0;
    for (const house of sortedHouses) {
      const match = words.every(word => normalize(house.address).includes(word));
      listControls.get(house.id).row.hidden = !match;
      if (match) visible++;
    }
    byId("house-empty").hidden = visible > 0;
  }

  function showProfile(profile) {
    profileCard.hidden = !profile;
    profileHint.hidden = Boolean(profile) || !people.childElementCount;
    if (!profile) return;
    byId("profile-title").textContent = `Респондент № ${profile.number}`;
    const fields = [
      ["Пол", profile.gender],
      ["Возраст", number.format(profile.age)],
      ["Образование", profile.education],
      ["Доход в месяц", `${number.format(profile.income)} BYN`],
      ["Сфера", profile.sector],
    ];
    if (profile.entrepreneur) fields.push(["Занятость", "Предпринимательство"]);
    byId("profile-fields").replaceChildren(...fields.flatMap(([label, value]) => [node("dt", label), node("dd", value)]));
    byId("profile-attitude").textContent = `«${profile.attitude}»`;
  }

  function renderHouse() {
    const house = housesById.get(current);
    detail.hidden = !house;
    houseIndex.hidden = Boolean(house);
    if (!house) return;
    const profiles = profilesByHouse.get(house.id);
    const n = profiles.length;
    const women = profiles.filter(profile => profile.gender === "Женский").length;
    const avgAge = n ? Math.round(profiles.reduce((sum, profile) => sum + profile.age, 0) / n) : null;
    const womenShare = n ? Math.round(women / n * 100) : null;
    byId("house-title").textContent = house.address;
    byId("house-district").textContent = house.area ? `Ориентир · ${house.area}` : "";
    byId("house-count").textContent = `${number.format(n)} из ${number.format(house.profiles.length)}`;
    byId("house-age").textContent = avgAge === null ? "—" : number.format(avgAge);
    byId("house-gender").textContent = womenShare === null ? "—" : `${womenShare}% / ${100 - womenShare}%`;
    byId("people-empty").hidden = Boolean(n);
    if (!profiles.some(profile => profile.id === pinned?.id)) pinned = null;
    const dots = profiles.map(profile => {
      const dot = node("button", "");
      dot.type = "button";
      dot.className = "profile-dot";
      dot.setAttribute("aria-label", `Респондент № ${profile.number}, возраст ${profile.age}`);
      dot.setAttribute("aria-controls", "profile");
      dot.setAttribute("aria-pressed", String(pinned?.id === profile.id));
      dot.addEventListener("pointerenter", event => {
        if (event.pointerType === "mouse") showProfile(profile);
      });
      dot.addEventListener("pointerleave", () => showProfile(pinned));
      dot.addEventListener("focus", () => showProfile(profile));
      dot.addEventListener("blur", () => showProfile(pinned));
      dot.addEventListener("click", () => {
        const previous = people.querySelector('[aria-pressed="true"]');
        previous?.setAttribute("aria-pressed", "false");
        pinned = profile;
        dot.setAttribute("aria-pressed", "true");
        showProfile(profile);
      });
      return dot;
    });
    people.replaceChildren(...dots);
    showProfile(pinned);
  }

  function selectHouse(id) {
    current = id;
    pinned = null;
    panel.scrollTop = 0;
    renderHouse();
    map.update(counts, current);
    map.focus(housesById.get(id));
    if (id) {
      byId("house-title").focus({ preventScroll: true });
      if (compact.matches) panel.scrollIntoView({ behavior: reduceMotion.matches ? "instant" : "smooth", block: "start" });
    }
  }

  function resetView() {
    const previous = current;
    selectHouse(null);
    listControls.get(previous)?.button.focus({ preventScroll: true });
  }

  function applyFilter(key) {
    profilesByHouse = new Map(houses.map(house => [house.id, house.profiles.filter(allResidents[key])]));
    counts = new Map([...profilesByHouse].map(([id, profiles]) => [id, profiles.length]));
    const n = [...counts.values()].reduce((sum, value) => sum + value, 0);
    const occupied = [...counts.values()].filter(Boolean).length;
    const peopleCount = `${number.format(n)} ${plural(n, ["респондент", "респондента", "респондентов"])}`;
    const houseCount = `${number.format(occupied)} ${plural(occupied, ["дом", "дома", "домов"])}`;
    byId("city-total").textContent = `${peopleCount} · ${houseCount}`;
    for (const button of filters) button.setAttribute("aria-pressed", String(button.dataset.filter === key));
    for (const [id, control] of listControls) control.count.textContent = `n = ${number.format(counts.get(id))}`;
    panel.scrollTop = 0;
    renderHouse();
    map.update(counts, current);
  }

  for (const button of filters) button.addEventListener("click", () => applyFilter(button.dataset.filter));
  search.addEventListener("input", filterAddresses);
  zoomIn.addEventListener("click", () => map.zoomBy(1.46));
  zoomOut.addEventListener("click", () => map.zoomBy(1 / 1.46));
  reset.addEventListener("click", resetView);
  byId("back-houses").addEventListener("click", resetView);
  byId("atlas-content").addEventListener("keydown", event => {
    if (event.key === "Escape" && current) resetView();
  });
  applyFilter("all");
  byId("atlas-content").hidden = false;
  byId("atlas-loading").hidden = true;
}

run().catch(error => {
  byId("atlas-loading").hidden = true;
  byId("atlas-error").hidden = false;
  console.error(error);
});
