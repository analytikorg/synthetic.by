# synthetic.by

Исследовательские заметки о синтетических респондентах в социологии. Сайт публикуется на GitHub Pages из корня ветки main.

Новые заметки находятся в writing, архив в writing/index.html. При добавлении заметки обновите архив и sitemap.xml. Существующие адреса в posts сохранены. Даты в архиве относятся к обсуждению идеи или к указанному в заметке источнику.

Типографика: Inter и Newsreader распространяются по SIL Open Font License. См. inter-license.txt и newsreader-license.txt.

Публичные страницы загружают Google Analytics после согласия посетителя. Анкетный код передаёт события survey_view, survey_start, survey_submit и survey_submit_error без ответов и идентификатора анкеты участницы. Единственные параметры события описывают тип исследования и версию опросника. Для статистики и экспорта полевых ответов используется раздел «Исследования» в /admin/.

Карта респондентов находится в `research/map/`. В `data.mjs` замените `buildings` на GeoJSON FeatureCollection зданий в WGS84 (Polygon или MultiPolygon). Укажите `properties.address`, при наличии `district` и массив `profiles`. Для демонстрационных профилей достаточно задать `count` и `seed`. При смене охвата карты обновите `extent` и фоновые слои.
