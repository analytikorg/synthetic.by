# Редактор synthetic.by

Публичный сайт остаётся на GitHub Pages. Редактор открывается по `/admin/`, а Cloudflare Worker проверяет вход и записывает изменения в репозиторий. Каждая публикация одним коммитом обновляет страницу и архив. Для новых заметок также обновляется `sitemap.xml`.

## Подключение

1. Создать бесплатный Worker с конфигурацией из `wrangler.jsonc`. Из этой директории выполнить `npm ci`, затем `npx wrangler login` и `npm run deploy`. Или подключить репозиторий в Cloudflare Workers Builds, указав `editor-worker` как каталог проекта.
2. В настройках Worker добавить секреты `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SESSION_SECRET` и `GITHUB_TOKEN`. При работе через терминал использовать `npx wrangler secret put ИМЯ`, чтобы вводить значение по приглашению. Для `SESSION_SECRET` нужен случайный секрет длиной не менее 32 символов. Токен GitHub должен иметь `Contents: Read and write` только для `analytikorg/synthetic.by`.
3. Создать в корне сайта `admin/config.json` с публичным URL Worker в формате `{"api":"https://synthetic-by-editor.example.workers.dev"}`. Опубликовать через ветку `main`. DNS для этой настройки не требуется.

Рабочий вход проверяется по `/admin/`. Секреты хранятся в Cloudflare и не входят в файлы сайта. Редактор изменяет записи в `writing` и существующие публикации в `posts`. Адрес опубликованной заметки сохраняется при редактировании.
