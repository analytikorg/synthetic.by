# synthetic.by

Исследовательские заметки о синтетических респондентах в социологии. Сайт публикуется на GitHub Pages из корня ветки main.

Новые заметки находятся в writing, архив в writing/index.html. При добавлении заметки обновите архив и sitemap.xml. Существующие адреса в posts сохранены. Даты в архиве относятся к обсуждению идеи или к указанному в заметке источнику.

Типографика: Inter и Newsreader распространяются по SIL Open Font License. См. inter-license.txt и newsreader-license.txt.

Публичные страницы загружают Google Analytics после согласия посетителя. Анкетный код передаёт события survey_view, survey_start, survey_submit и survey_submit_error без ответов и идентификатора анкеты участницы. Единственные параметры события описывают тип исследования и версию опросника. Для статистики и экспорта полевых ответов используется раздел «Исследования» в /admin/.

Карта респондентов находится в `research/map/`. Границы, базовая геометрия и адреса получены из [OpenStreetMap](https://www.openstreetmap.org/copyright), выгрузка [Geofabrik](https://download.geofabrik.de/europe/belarus.html). Картографические данные в `city-data/` распространяются по [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Один шаг координат на схеме соответствует приблизительно четырём метрам. На первом экране загружается только городская подложка. Слои домов и индекс адресов загружаются по запросу.

Демонстрационные счётчики вычисляются при сборке, а профили генерируются в браузере для выбранного дома. Перегенерация использует Python с пакетами `osmium` и `shapely` и Node.js. Файл прежней центральной выборки `map-data/houses.geojson` сохраняет приоритет для уже показанных адресов.

```sh
python tools/build-minsk-map.py belarus-latest.osm.pbf
node tools/index-minsk-map.mjs
```

Для публикации из `city-data/` нужны файлы `*.json.gz`. Промежуточные `*.json` используются при сборке.

Для карты используются Golos Text и IBM Plex Mono. Лицензии SIL Open Font License включены в `research/map/fonts/`.
