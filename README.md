# synthetic.by

Исследовательские заметки о синтетических респондентах в социологии. Сайт публикуется на GitHub Pages из корня ветки main.

Новые заметки находятся в writing, архив в writing/index.html. При добавлении заметки обновите архив и sitemap.xml. Существующие адреса в posts сохранены. Даты в архиве относятся к обсуждению идеи или к указанному в заметке источнику.

Типографика: Inter и Newsreader распространяются по SIL Open Font License. См. inter-license.txt и newsreader-license.txt.

Публичные страницы загружают Google Analytics после согласия посетителя. Анкетный код передаёт события survey_view, survey_start, survey_submit и survey_submit_error без ответов и идентификатора анкеты участницы. Единственные параметры события описывают тип исследования и версию опросника. Для статистики и экспорта полевых ответов используется раздел «Исследования» в /admin/.

Карта респондентов находится в `research/map/`. Базовая геометрия, улицы и адреса в `map-data/` происходят из [OpenStreetMap](https://www.openstreetmap.org/copyright) и распространяются по [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Файлы подготовлены из выгрузки OSM API для центра Минска (27.534–27.594° в. д., 53.890–53.920° с. ш.). Координаты фоновых слоёв приведены к системе карты, границы и размер которой заданы в `streets.json`. Клиент загружает данные с synthetic.by.

Дома выборки в `map-data/houses.geojson` можно заменить на GeoJSON FeatureCollection в WGS84 (Polygon или MultiPolygon). Укажите `properties.address`, при наличии `area` и массив `profiles`. Демонстрационные профили генерируются отдельно на клиенте на основе `count` и `seed` либо их значений по умолчанию. При смене охвата обновите все фоновые слои и границы.

Для карты используются Golos Text и IBM Plex Mono. Лицензии SIL Open Font License включены в `research/map/fonts/`.
