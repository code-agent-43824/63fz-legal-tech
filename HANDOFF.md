# Хендофф

На 2026-12-13. В работе — только операторский переимпорт редакций без редакционных примечаний
Контура. `master` — `7a0aa99`, CI зелёный; production — `d691a2c` (сверка — в
[docs/STATUS.md](docs/STATUS.md)). Другой незавершённой работы в дереве нет; очередь задач — в
[docs/PLAN.md](docs/PLAN.md).

## Переимпорт 20 редакций без примечаний источника

Парсер исправлен в `d0e06d5` (`scripts/import-63fz.ts`): абзацы `p.dt-n` Контура больше не попадают
в текст закона. По сверке 2026-12-12 в базе продакшена — 83 фрагмента под 10 stableId в 20 редакциях
(все, кроме 2011 года). Read-only проверка 2026-12-13 подтвердила, что примечания всё ещё есть в
текущей редакции, включая `63fz.article_17_2.part_1.paragraph_1` и
`63fz.article_16.part_3.paragraph_1`. Убрать их может только переимпорт на хосте, из рабочей копии
репозитория, обновлённой до коммита с исправлением парсера (или новее). Агент без ключей сервера
этого сделать не может. Следующий шаг — пробный прогон всех 20 редакций по пункту 1; до проверки
отчётов запись не запускать.

1. Пробный прогон всех 20 редакций, отчёты — в отдельные каталоги:

```bash
while read -r version_id document_id revision_date effective_date; do
  pnpm law:import:63fz -- --dry-run \
    --source-url "https://normativ.kontur.ru/document?moduleId=1&documentId=${document_id}" \
    --revision-date "$revision_date" --effective-date "$effective_date" \
    --version-id "$version_id" --import-dir ".import/reimport-2026-12/$version_id"
done <<'LIST'
63fz-current-2025-07-31 504436 2025-07-31 2026-03-01
63fz-revision-2025-04-21 501137 2025-04-21 2025-09-01
63fz-revision-2024-12-28-effective-2025-01-08 485991 2024-12-28 2025-01-08
63fz-revision-2023-08-04-effective-2024-08-05 474287 2023-08-04 2024-08-05
63fz-revision-2023-08-04-effective-2023-09-01 455153 2023-08-04 2023-09-01
63fz-revision-2023-08-04-effective-2023-08-15 453947 2023-08-04 2023-08-15
63fz-revision-2023-08-04-effective-2023-08-04 453719 2023-08-04 2023-08-04
63fz-revision-2022-12-28-effective-2023-01-01 440176 2022-12-28 2023-01-01
63fz-revision-2022-12-19-effective-2022-12-19 438473 2022-12-19 2022-12-19
63fz-revision-2022-07-14-effective-2022-07-14 428106 2022-07-14 2022-07-14
63fz-revision-2021-07-02-effective-2022-03-01 416095 2021-07-02 2022-03-01
63fz-revision-2021-07-02-effective-2022-01-01 412367 2021-07-02 2022-01-01
63fz-revision-2021-06-11-effective-2021-07-01 395393 2021-06-11 2021-07-01
63fz-revision-2021-02-24-effective-2021-02-24 384716 2021-02-24 2021-02-24
63fz-revision-2020-06-08-effective-2021-01-01 380683 2020-06-08 2021-01-01
63fz-revision-2020-06-08-effective-2020-07-01 364684 2020-06-08 2020-07-01
63fz-revision-2020-06-08-effective-2020-06-19 363988 2020-06-08 2020-06-19
63fz-revision-2016-06-23-effective-2017-12-31 282848 2016-06-23 2017-12-31
63fz-revision-2015-12-30-effective-2016-07-08 266664 2015-12-30 2016-07-08
63fz-revision-2014-06-28-effective-2015-07-01 181656 2014-06-28 2015-07-01
LIST
```

2. Сверить каждый отчёт с его строкой таблицы — по `--version-id` и `documentId` в `Source URL`,
   не по порядковому номеру: предупреждений нет; `Source editorial notes left out of the law text`,
   `Fragment count` и `Normalized law text SHA-256` совпадают. Таблица посчитана исправленным
   парсером по источникам, скачанным 2026-12-12 (документ 412367 перекачан 2026-12-13 — текст тот
   же). `Source HTML SHA-256` меняется при
   каждой загрузке (служебные метки страницы) и для сверки не годится. Другая сумма текста значит,
   что Контур изменил текст редакции: остановиться и сообщить владельцу.

| `--version-id` | `documentId` | Примечания | Фрагменты | Сумма нормализованного текста |
| --- | --- | --- | --- | --- |
| `63fz-current-2025-07-31` | 504436 | 8 | 373 | `a5aa364a8c8ab4b1271cc85af3b4834a268d2ea9f579c9003c8b6e55d4efc3af` |
| `63fz-revision-2025-04-21` | 501137 | 8 | 373 | `e6f37697f1e098f72cc0801da07b000044a7a9df3fd3f231a095c79ab51138c6` |
| `63fz-revision-2024-12-28-effective-2025-01-08` | 485991 | 8 | 371 | `f6842005063817ca976c92f192171271d0360e47b147f4fc62c426e0447eac81` |
| `63fz-revision-2023-08-04-effective-2024-08-05` | 474287 | 8 | 371 | `a2f6999f3c3d80ec694757466827aaf5bba8a7c15172bd2ae8498865c04516d8` |
| `63fz-revision-2023-08-04-effective-2023-09-01` | 455153 | 8 | 369 | `50ce76ab5d27c34648dbf62cd53c64d3c20c65f53b01198612740b66e3ac6ffc` |
| `63fz-revision-2023-08-04-effective-2023-08-15` | 453947 | 8 | 364 | `a9a62490989b23c203514b6f94fa542cb75d21ad488da5c755cca207b9654c24` |
| `63fz-revision-2023-08-04-effective-2023-08-04` | 453719 | 7 | 360 | `95da8f76a226f7db3b815e8705c5b95cbbca5132f4dca68b161753b65e41722e` |
| `63fz-revision-2022-12-28-effective-2023-01-01` | 440176 | 2 | 358 | `a62b28ef28211ed64303308b0ee03fbe6f5764999f0999ea09e56282c7a68803` |
| `63fz-revision-2022-12-19-effective-2022-12-19` | 438473 | 2 | 358 | `2b5b5ce335b43f1af0f1314984f2f78870fe8732dfab735f6299a3146b3ea076` |
| `63fz-revision-2022-07-14-effective-2022-07-14` | 428106 | 2 | 358 | `1af6c5ea4dc3be8da4fb21d606adac9063f7f7bc078732ea403ae9baf6772456` |
| `63fz-revision-2021-07-02-effective-2022-03-01` | 416095 | 3 | 357 | `e8750221e131ca965155029b7bee30a3cb4baae458375091824457f46ecd0b8c` |
| `63fz-revision-2021-07-02-effective-2022-01-01` | 412367 | 9 | 357 | `b90e20cd3fe1cce7399489ad8f880bf8be18ab4ada88cbd1e912e209eaae775e` |
| `63fz-revision-2021-06-11-effective-2021-07-01` | 395393 | 2 | 324 | `68693ed78839267e23dfd36c9f7d18688df23591654475d05d2310149db30274` |
| `63fz-revision-2021-02-24-effective-2021-02-24` | 384716 | 2 | 324 | `acfe7f7cc605ca96800c56c974e6779e76d4ef28a5fb9d60de7121de945eac7d` |
| `63fz-revision-2020-06-08-effective-2021-01-01` | 380683 | 2 | 324 | `553e7fd3df7b939deb5ea4bb2a6840a969c4bf11a25791e189c9d74423a0bdf4` |
| `63fz-revision-2020-06-08-effective-2020-07-01` | 364684 | 3 | 269 | `dfdf910690864450d465bbc5176edd0924a116b579cdbf43566ba2d00c7ef774` |
| `63fz-revision-2020-06-08-effective-2020-06-19` | 363988 | 2 | 247 | `e585a9b42baf4ca094fea5026dea83bfb4a6f3599b2667b7b3cc4165c500fe05` |
| `63fz-revision-2016-06-23-effective-2017-12-31` | 282848 | 2 | 247 | `c87b36ede9a2b527653cae1d313f4f6db54b6c916670739a1ee6bbbae110d135` |
| `63fz-revision-2015-12-30-effective-2016-07-08` | 266664 | 2 | 244 | `3f34c825527dff76fb987a6fd35ddcc08a7c1c32a47926b3a5eb20ed2e4336ba` |
| `63fz-revision-2014-06-28-effective-2015-07-01` | 181656 | 2 | 213 | `80748228e7f22f87c8d6aae2c037b9f0a40bef527ef0f1d9213fd4509c128953` |

3. Запись — тот же цикл с `--write` вместо `--dry-run`. Без `--set-current`: текущая редакция
   остаётся текущей. Перед каждой записью импортёр делает `pg_dump` в `.import/63fz-current/backups/`.
4. Если импорт остановится с `Import stopped: removing these fragments … would delete or orphan
   editorial content`, к фрагменту-примечанию привязан редакционный материал или отзыв. Транзакция
   откатывается, база не меняется; что делать с материалом, решает владелец.
5. Проверка: в `https://mescheryakov.pro/63fz?mode=focus&node=63fz.article_17_2` нет абзацев
   «До 31.08.2023 …» и «До 31.08.2024 …», в
   `https://mescheryakov.pro/63fz?mode=focus&node=63fz.article_16` — абзаца «В случае,
   предусмотренном подпунктом "б" …». Параметр `mode=focus` обязателен: без него `node` не сужает
   ленту до выбранной статьи, и проверка может не найти оставшиеся примечания
   ([JOURNAL.md](docs/JOURNAL.md), 2026-12-13).

Остальное — в [docs/PLAN.md](docs/PLAN.md); итог сверки — в [docs/JOURNAL.md](docs/JOURNAL.md).
