export const world = { width: 1040, height: 720 };
const extent = { west: 27.531, east: 27.598, north: 53.925, south: 53.887 };

function geographic([x, y]) {
  return [
    extent.west + x / world.width * (extent.east - extent.west),
    extent.north - y / world.height * (extent.north - extent.south),
  ];
}

export function project([longitude, latitude]) {
  return [
    (longitude - extent.west) / (extent.east - extent.west) * world.width,
    (extent.north - latitude) / (extent.north - extent.south) * world.height,
  ];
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

function footprint(x, y, width, height, angle) {
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([u, v]) => {
    const dx = u * width / 2;
    const dy = v * height / 2;
    return [x + cos * dx - sin * dy, y + sin * dx + cos * dy];
  });
}

const samples = [
  ["nemiga-6", "ул. Немига, 6", "Немига", 276, 263, 37, 24, 13, 30],
  ["nemiga-10", "ул. Немига, 10", "Немига", 215, 307, 30, 25, 12, 21],
  ["rakovskaya-20", "ул. Раковская, 20", "Раковское предместье", 144, 245, 34, 26, -23, 18],
  ["revolutsionnaya-9", "ул. Революционная, 9", "Верхний город", 343, 332, 36, 22, -24, 34],
  ["internatsionalnaya-13", "ул. Интернациональная, 13", "Верхний город", 438, 341, 31, 25, -24, 26],
  ["gertsena-4", "ул. Герцена, 4", "Верхний город", 477, 245, 28, 27, -16, 23],
  ["zybitskaya-6", "ул. Зыбицкая, 6", "Верхний город", 513, 195, 40, 23, -10, 31],
  ["lenina-5", "ул. Ленина, 5", "Октябрьская площадь", 526, 304, 31, 27, -22, 29],
  ["marks-21", "ул. Карла Маркса, 21", "Центр", 451, 458, 38, 23, -29, 33],
  ["nezalezhnosti-12", "просп. Независимости, 12", "Центр", 366, 476, 34, 27, -30, 35],
  ["volodarskogo-15", "ул. Володарского, 15", "Центр", 298, 425, 30, 23, -28, 20],
  ["kirova-1", "ул. Кирова, 1", "Привокзальный район", 236, 558, 39, 27, -33, 25],
  ["kupaly-9", "ул. Янки Купалы, 9", "У Свислочи", 667, 260, 29, 25, -17, 24],
  ["nezalezhnosti-39", "просп. Независимости, 39", "Площадь Победы", 753, 230, 36, 25, -24, 32],
  ["rumyantseva-7", "ул. Румянцева, 7", "Площадь Победы", 836, 264, 31, 24, -23, 19],
  ["oktyabrskaya-19", "ул. Октябрьская, 19", "Октябрьская", 675, 584, 43, 26, 13, 17],
];

// Standard WGS84 GeoJSON. A replacement Polygon or MultiPolygon feature needs
// an id, an address and profiles (or a count and seed for generated profiles).
export const buildings = {
  type: "FeatureCollection",
  features: samples.map(([id, address, district, x, y, width, height, angle, count], index) => ({
    type: "Feature",
    id,
    geometry: { type: "Polygon", coordinates: [footprint(x, y, width, height, angle).map(geographic)] },
    properties: { address, district, count, seed: 973 + index * 257 },
  })),
};

export function housesFromGeoJSON(collection, projection = project) {
  const footprints = collection.features.filter(({ geometry }) => ["Polygon", "MultiPolygon"].includes(geometry?.type));
  return footprints.map(({ id: featureId, geometry, properties = {} }, index) => {
    const id = String(featureId ?? properties.id ?? `house-${index + 1}`);
    const rings = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    const polygons = rings.map(polygon => polygon.map(ring => ring.map(projection)));
    const points = polygons.flat(2);
    const xs = points.map(point => point[0]);
    const ys = points.map(point => point[1]);
    return {
      id,
      address: properties.address ?? `Дом ${index + 1}`,
      district: properties.district ?? "",
      polygons,
      center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2],
      profiles: properties.profiles ?? makeProfiles(id, properties.count ?? 24, properties.seed ?? index + 1),
    };
  });
}

export const allResidents = {
  all: profile => true,
  youth: profile => profile.age >= 18 && profile.age <= 30,
  business: profile => profile.entrepreneur,
};

export const river = [
  [-80, 12], [100, 91], [193, 108], [274, 150], [347, 195], [406, 198],
  [465, 153], [545, 150], [602, 184], [606, 233], [590, 295], [620, 344],
  [694, 361], [758, 398], [774, 453], [721, 499], [713, 553], [810, 611],
  [965, 651], [1120, 732],
];

export const parks = [
  [[103, 55], [220, 54], [290, 109], [241, 130], [148, 87]],
  [[596, 150], [653, 133], [705, 180], [667, 224], [629, 241], [617, 183]],
  [[700, 327], [785, 298], [861, 336], [890, 399], [849, 472], [785, 448], [775, 391]],
  [[783, 523], [847, 472], [917, 510], [928, 593], [835, 591]],
  [[39, 429], [103, 391], [161, 423], [131, 486], [57, 494]],
];

export const mainRoads = [
  [[-85, 713], [124, 598], [263, 518], [387, 436], [501, 383], [614, 337], [760, 262], [903, 192], [1110, 95]],
  [[-74, 238], [102, 274], [216, 293], [340, 305], [456, 281], [577, 268], [707, 239]],
  [[-40, 64], [111, 133], [251, 196], [354, 243], [435, 272]],
  [[172, 788], [256, 657], [309, 588], [377, 533], [488, 479], [598, 437], [692, 408]],
  [[432, 746], [505, 647], [592, 594], [688, 607], [815, 648], [951, 686], [1115, 751]],
  [[660, -41], [669, 87], [692, 154], [743, 197], [844, 305], [958, 436], [1100, 521]],
];

function gridLines(angle, origin, step, count, radius) {
  const [ox, oy] = origin;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return Array.from({ length: count }, (_, i) => {
    const offset = (i - (count - 1) / 2) * step;
    return [[ox - cos * radius - sin * offset, oy - sin * radius + cos * offset],
      [ox + cos * radius - sin * offset, oy + sin * radius + cos * offset]];
  });
}

export const smallRoads = [
  ...gridLines(-0.49, [439, 414], 76, 8, 395),
  ...gridLines(1.09, [446, 363], 95, 10, 335),
  ...gridLines(0.52, [846, 181], 74, 4, 240),
  ...gridLines(2.07, [807, 186], 100, 5, 205),
];

export const landmarks = [
  ["Немига", 185, 347], ["Верхний город", 389, 212], ["Площадь Победы", 823, 183],
  ["Парк Горького", 833, 384], ["Свислочь", 355, 174],
  ["Привокзальная площадь", 229, 609], ["Октябрьская", 643, 630],
  ["просп. Независимости", 434, 413],
];

function distanceToLine(x, y, points) {
  let minimum = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    minimum = Math.min(minimum, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return minimum;
}

function inside(x, y, polygon) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[i], [bx, by] = polygon[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) result = !result;
  }
  return result;
}

const fabricRandom = randomSource(367);
export const contextBuildings = [];
for (let row = -1; row < 20; row++) {
  for (let col = -1; col < 28; col++) {
    const x = col * 41 + row % 2 * 18 + fabricRandom() * 18;
    const y = row * 40 + fabricRandom() * 21;
    if (fabricRandom() < 0.19 || x > 1055 || y > 743 || distanceToLine(x, y, river) < 28) continue;
    if (mainRoads.some(road => distanceToLine(x, y, road) < 17) || smallRoads.some(road => distanceToLine(x, y, road) < 9)) continue;
    if (parks.some(park => inside(x, y, park)) || samples.some(([, , , sx, sy]) => Math.hypot(x - sx, y - sy) < 35)) continue;
    contextBuildings.push(footprint(x, y, 13 + fabricRandom() * 19, 9 + fabricRandom() * 16, x > 700 ? -24 : -29));
  }
}
