import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { allResidents, profilesFor } from "../research/map/data.mjs";

const output = new URL("../research/map/city-data/", import.meta.url);
const read = async file => JSON.parse(await readFile(new URL(file, output), "utf8"));
const write = (file, data) => writeFile(new URL(file + ".gz", output), gzipSync(JSON.stringify(data) + "\n", { level: 9 }));
const filters = Object.entries(allResidents);
const makeCounts = () => Object.fromEntries(filters.map(([id]) => [id, 0]));

const city = await read("city.json");
const addresses = [];
city.counts = makeCounts();
city.houses = 0;
city.maxHouseCount = 0;
for (const district of city.districts) {
  district.counts = makeCounts();
  district.houses = 0;
  for (const part of district.parts) {
    const path = `${district.id}-${part.id}.json`;
    const detail = await read(path);
    part.counts = makeCounts();
    part.houses = detail.houses.length;
    for (const house of detail.houses) {
      const profiles = profilesFor(house);
      house.counts = Object.fromEntries(filters.map(([id, test]) => [id, profiles.filter(test).length]));
      for (const [id] of filters) {
        part.counts[id] += house.counts[id];
        district.counts[id] += house.counts[id];
        city.counts[id] += house.counts[id];
      }
      city.maxHouseCount = Math.max(city.maxHouseCount, house.counts.all);
      addresses.push({ id: house.id, address: house.address, district: district.id, part: part.id, counts: house.counts });
    }
    await write(path, detail);
    district.houses += part.houses;
    city.houses += part.houses;
  }
}
addresses.sort((a, b) => a.address.localeCompare(b.address, "ru", { numeric: true }));
await write("city.json", city);
await write("addresses.json", addresses);
console.log({ houses: city.houses, counts: city.counts, districts: city.districts.map(({ title, houses }) => [title, houses]) });
