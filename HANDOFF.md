# Хендофф

На 2026-12-25. Работает релиз `fa43d74`. Одно поручение агенту с ключами — ниже. К 2027-03-01 нужна смена
редакции по [docs/OPERATIONS.md](docs/OPERATIONS.md), «Новая редакция закона», когда в источнике появится
сводный текст. Очередь — в [docs/PLAN.md](docs/PLAN.md).

## Загрузить три черновика статьи 13 — для агента с ключами

Поручение подготовлено по просьбе владельца 2026-12-25; выполнять, когда он его передаст. Скрипт добавляет
три строки в `PlainExplanation` со статусом `draft` и происхождением `ai_assisted`. Текст закона он не трогает
и опубликовать ничего не может. По админке продакшена на 2026-12-25 таких материалов нет.

Зависимости не ставить: хватает модулей работающего релиза. Способ проверен на копии базы.

1. Сделать `pg_dump` в custom-формате, записать путь, размер и SHA-256, проверить `pg_restore --list`.
2. Записать результат запроса. Ожидается `0` в первом столбце; если там не `0`, остановиться и сообщить.

   ```sql
   SELECT (SELECT count(*) FROM "PlainExplanation" WHERE origin = 'ai_assisted'),
          (SELECT count(*) FROM "PlainExplanation"),
          (SELECT "currentVersionId" FROM "Law" WHERE slug = '63fz');
   ```

3. В рабочей копии репозитория на хосте выполнить `git fetch origin master`, затем оттуда же:

   ```bash
   SERVICE=/home/openclaw/services/63fz-legal-tech
   WORK="$(mktemp -d)"
   git archive origin/master scripts/import-editorial-drafts.ts src/lib/law-scope.ts content/editorial-drafts | tar -x -C "$WORK"
   ln -s "$(readlink -f "$SERVICE/current")/node_modules" "$WORK/node_modules"
   cd "$WORK"
   /home/openclaw/runtime/node/bin/node --env-file="$SERVICE/.env.production" scripts/import-editorial-drafts.ts
   ```

   Это пробный прогон. В нём должно быть ровно `Planned: 3 create(s), 0 skip(s).` — для
   `63fz.article_13.part_1.point_1`, `63fz.article_13.part_1.point_1_2` и `63fz.article_13.part_6`. При любом
   другом выводе остановиться и прислать его.
4. Та же команда с `--write` в конце. Ожидается `Created 3 ai-assisted draft(s) with status "draft".`
5. Повторить запрос из шага 2: первый столбец `3`, второй вырос на 3, третий прежний. И этот даёт `3`:

   ```sql
   SELECT count(*) FROM "PlainExplanation"
   WHERE origin = 'ai_assisted' AND status = 'draft' AND "authorId" IS NULL;
   ```

6. Удалить только каталог `$WORK` (в нём ссылка на модули релиза, сами модули не трогать). Перезапуск сервиса и
   сброс кеша не нужны: читатели черновиков не видят.
7. Записать отчёт в `docs/WORKLOG.md`, отметить пункт в `docs/PLAN.md`, убрать этот раздел и запушить с
   пометкой пропуска деплоя. Черновики не публиковать и не править: это работа эксперта.
