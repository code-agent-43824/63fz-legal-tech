# 63fz Legal Tech

Ридер и редакционная CMS для структурированной работы с Федеральным законом № 63-ФЗ «Об электронной
подписи»: сводный текст закона в редакциях, которые есть в источнике, разбитый на стабильные фрагменты (статья, часть,
пункт, абзац), история изменений между редакциями, понятные пояснения и именные комментарии
экспертов.

Текущее публичное размещение под `/63fz` тестовое; это не будущий постоянный домен.

Что сейчас работает и что нет — в [docs/STATUS.md](docs/STATUS.md).

## Принципы разработки

- Официальный текст закона хранится и показывается отдельно от пояснений, комментариев, спорных мест
  и предложенных редакций.
- Не выдумывать текст закона и экспертные комментарии.
- Защищать каждый эндпоинт записи.
- Не завязываться на текущий тестовый домен и не интегрироваться с основным сайтом, пока это не
  станет отдельной согласованной задачей.
- Никогда не зашивать базовый путь `/63fz` в код; использовать помощники из `src/lib/base-path.ts`.
- Не менять генерацию стабильных идентификаторов фрагментов, не прочитав
  [docs/STABLE-ID.md](docs/STABLE-ID.md).
- Push в `master` выкатывается в продакшен через CI после всех проверок, если в сообщении головного
  коммита нет `[skip deploy]`; эту метку ставят в коммиты только с документацией. Деплой переключает
  релизы атомарно, откатывается при проваленной проверке и отказывается выкатывать релиз с
  непримененными миграциями: миграции применяются вручную. Подробно — в
  [docs/OPERATIONS.md](docs/OPERATIONS.md).
- Безопасность не закрыта навсегда оттого, что текущий аудит чист: проверять
  `pnpm run security:audit`.
- Правила для кодинг-агентов — в [AGENTS.md](AGENTS.md) и [CLAUDE.md](CLAUDE.md).

## Локальные команды

Используются текущие релизы Node.js и pnpm, версии не закреплены. Единственное ограничение —
минимальная версия Node `>=26` в `package.json`, её проверяет `engineStrict` в
`pnpm-workspace.yaml`. GitHub Actions берёт самый новый Node, подходящий под это ограничение, и
последний pnpm.

Установка зависимостей:

```bash
pnpm install --frozen-lockfile
```

Проверки:

```bash
pnpm run prisma:generate
pnpm run prisma:validate
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run build
pnpm run security:audit
pnpm run db:ops:check
```

Интеграционные тесты с БД включаются явно и требуют одноразовой базы с применёнными миграциями.
Никогда не направляйте их на настоящую базу — тест пересоздаёт закон `63fz`:

```bash
docker compose up -d
docker exec 63fz-legal-tech-postgres-1 psql -U postgres -c 'CREATE DATABASE "63fz_legal_tech_integration";'
DATABASE_URL=postgresql://postgres:postgres@localhost:5439/63fz_legal_tech_integration pnpm exec prisma migrate deploy
INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5439/63fz_legal_tech_integration pnpm test
```

Импорт, мониторинг и экспорт:

```bash
pnpm law:import:63fz -- --dry-run
pnpm law:monitor:63fz
pnpm law:export:markdown
pnpm law:import:drafts -- --dry-run
```

`law:import:drafts` загружает подготовленные понятные пояснения как непубличные черновики с
происхождением `ai_assisted`. Публиковать он не умеет: статус и происхождение зашиты в код, а
опубликовать черновик может только ответственный эксперт через редакционный процесс в админке.

Утилиты Prisma:

```bash
pnpm run prisma:generate
pnpm run prisma:validate
pnpm run prisma:migrate
pnpm run prisma:seed
```

После изменения схемы, полученного из репозитория, `pnpm run typecheck` сначала запускает
`prisma generate` через `pretypecheck`. Явный `pnpm run prisma:generate` всё равно полезен перед
точечной работой с Prisma или при разборе проблем со сгенерированным клиентом.

## Маркер снимка ридера

`READER_SNAPSHOT_MARKER_FILE` необязателен. Если задан, он должен указывать внутрь `/tmp`,
`/var/tmp` или текущего временного каталога ОС. Недопустимые пути заменяются безопасным маркером по
умолчанию в `/tmp`.

## Документация

- [Назначение продукта](docs/PRODUCT-USE.md)
- [Дорожная карта](docs/ROADMAP.md)
- [План текущего этапа](docs/PLAN.md)
- [Состояние проекта](docs/STATUS.md)
- [Журнал работ](docs/WORKLOG.md)
- [Журнал знаний](docs/JOURNAL.md)
- [Хендофф](HANDOFF.md)
- [Эксплуатация](docs/OPERATIONS.md)
- [Контракт стабильных идентификаторов](docs/STABLE-ID.md)
