function projection([west, south, east, north], [width, height]) {
  return ([longitude, latitude]) => [
    (longitude - west) / (east - west) * width,
    (north - latitude) / (north - south) * height,
  ];
}

async function source(file) {
  const resource = await fetch(new URL(`./map-data/${file}`, import.meta.url));
  if (!resource.ok) throw new Error(`Could not load ${file}: ${resource.status}`);
  return resource.json();
}

export async function loadMinsk() {
  const [streets, land, footprints, buildings] = await Promise.all([
    source("streets.json"), source("land.json"), source("footprints.json"), source("houses.geojson"),
  ]);
  return {
    ...streets, ...land, footprints,
    houses: housesFromGeoJSON(buildings, projection(streets.bounds, streets.viewport)),
  };
}

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const oneOf = (values, random) => values[Math.floor(random() * values.length)];

const attitudes = [
  "Пересяду на общественный транспорт, если вечером интервалы станут короче.",
  "В районных вопросах доверяю соседям, с которыми знаком лично.",
  "Готов тратить больше времени на дорогу, если рядом с домом есть парк.",
  "О жизни района узнаю из домового чата, но обсуждаю её в основном офлайн.",
  "Скорее поддержу благоустройство двора, если жильцы смогут выбирать между конкретными вариантами.",
  "При выборе работы возможность гибкого графика для меня важнее близости офиса.",
  "Считаю, что городу нужны места, где можно встретиться без обязательной покупки.",
  "Покупаю у местных компаний, если цена и качество сопоставимы с сетями.",
  "На городские опросы отвечаю, когда понятно, кто увидит результаты и что с ними сделают.",
  "Предпочитаю решать бытовые вопросы онлайн, даже если можно сходить лично.",
  "Готов участвовать в жизни дома, если задача конкретная и занимает немного времени.",
  "Если общественный транспорт работает предсказуемо, машина мне нужна редко.",
];

const employedSectors = ["ИТ и связь", "Торговля", "Образование", "Здравоохранение", "Промышленность", "Городские услуги", "Финансы", "Культура"];
const businessSectors = ["Общепит", "Розничная торговля", "Услуги для бизнеса", "Ремонт и строительство", "Онлайн-торговля", "Творческие услуги"];
const educations = ["Среднее общее", "Среднее специальное", "Высшее"];

function makeProfiles(houseId, count, seed) {
  const random = randomSource(seed);
  return Array.from({ length: count }, (_, index) => {
    const ageGroup = oneOf([[18, 30], [25, 40], [32, 55], [47, 64], [60, 79]], random);
    const age = ageGroup[0] + Math.floor(random() * (ageGroup[1] - ageGroup[0] + 1));
    const gender = random() < 0.54 ? "Женский" : "Мужской";
    const retired = age >= 62 && random() < 0.74;
    const studying = age < 24 && random() < 0.49;
    const entrepreneur = !retired && !studying && age >= 22 && random() < 0.16;
    const sector = studying ? "Учёба" : retired ? "На пенсии" : oneOf(entrepreneur ? businessSectors : employedSectors, random);
    const education = oneOf(age < 22 ? educations.slice(0, 2) : educations, random);
    const band = studying ? [650, 1400] : retired ? [850, 1700] : entrepreneur ? [1800, 7200] : [1300, sector === "ИТ и связь" ? 6000 : 3600];
    const income = Math.round((band[0] + random() * (band[1] - band[0])) / 50) * 50;
    return {
      id: `${houseId}-${index + 1}`, number: index + 1, age, gender, education,
      sector, income, entrepreneur, attitude: oneOf(attitudes, random),
    };
  });
}

function stableSeed(id) {
  let seed = 5381;
  for (const char of id) seed = (Math.imul(seed, 33) ^ char.codePointAt(0)) >>> 0;
  return seed;
}

export function housesFromGeoJSON(collection, project) {
  const footprints = collection.features.filter(({ geometry }) => ["Polygon", "MultiPolygon"].includes(geometry?.type));
  return footprints.map(({ id: featureId, geometry, properties = {} }, index) => {
    const id = String(featureId ?? properties.id ?? `house-${index + 1}`);
    const rings = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    const polygons = rings.map(polygon => polygon.map(ring => ring.map(project)));
    const points = polygons.flat(2);
    const xs = points.map(point => point[0]);
    const ys = points.map(point => point[1]);
    const bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const seed = properties.seed ?? stableSeed(id);
    const levels = Number.isFinite(properties.levels) ? Math.min(20, properties.levels) : 4;
    const count = properties.count ?? (28 + (seed % 31) + levels);
    return {
      id,
      address: properties.address ?? `Дом ${index + 1}`,
      area: properties.area ?? properties.district ?? "",
      polygons,
      bounds,
      center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
      profiles: properties.profiles ?? makeProfiles(id, count, seed),
    };
  });
}

export const allResidents = {
  all: profile => true,
  youth: profile => profile.age >= 18 && profile.age <= 30,
  business: profile => profile.entrepreneur,
};

