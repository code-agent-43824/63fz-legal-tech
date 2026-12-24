-- Addresses of norms, corrected once by the owner's decision of 2026-12-24 (docs/STABLE-ID.md).
-- Subpoints were attached to the part instead of their point, two numbered norms were read as
-- unnumbered paragraphs, and two misprints of the source ("б)" for "6)") gave a wrong address.
-- Old links keep working through src/lib/renamed-norms.ts. No row is deleted. On a database without
-- the 63-FZ text every statement below matches nothing.

ALTER TABLE "LawFragment" ADD COLUMN "amendedBy" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- 1. The fragments: address, anchor, parent, type, number and title.
WITH renamed("old", "new", "parent", "type", "number", "suffix") AS (
  VALUES
    ('63fz.article_8.part_5.paragraph_1', '63fz.article_8.part_6', '63fz.article_8', 'part', '6.', ', часть 6'),
    ('63fz.article_8.part_5.point_ru1', '63fz.article_8.part_5.point_2_1.point_ru1', '63fz.article_8.part_5.point_2_1', 'point', 'а)', ', подпункт «а»'),
    ('63fz.article_8.part_5.point_ru2', '63fz.article_8.part_5.point_2_1.point_ru2', '63fz.article_8.part_5.point_2_1', 'point', 'б)', ', подпункт «б»'),
    ('63fz.article_8.part_5.point_ru3', '63fz.article_8.part_5.point_2_1.point_ru3', '63fz.article_8.part_5.point_2_1', 'point', 'в)', ', подпункт «в»'),
    ('63fz.article_8.part_5.point_ru4', '63fz.article_8.part_5.point_2_1.point_ru4', '63fz.article_8.part_5.point_2_1', 'point', 'г)', ', подпункт «г»'),
    ('63fz.article_13.part_2.point_ru2', '63fz.article_13.part_2.point_6', '63fz.article_13.part_2', 'point', '6)', ', пункт 6'),
    ('63fz.article_16.part_3.point_ru1', '63fz.article_16.part_3.point_1.point_ru1', '63fz.article_16.part_3.point_1', 'point', 'а)', ', подпункт «а»'),
    ('63fz.article_16.part_3.point_ru2', '63fz.article_16.part_3.point_1.point_ru2', '63fz.article_16.part_3.point_1', 'point', 'б)', ', подпункт «б»'),
    ('63fz.article_16.part_3_1.point_ru1', '63fz.article_16.part_3_1.point_2.point_ru1', '63fz.article_16.part_3_1.point_2', 'point', 'а)', ', подпункт «а»'),
    ('63fz.article_16.part_3_1.point_ru2', '63fz.article_16.part_3_1.point_2.point_ru2', '63fz.article_16.part_3_1.point_2', 'point', 'б)', ', подпункт «б»'),
    ('63fz.article_16.part_3_1.point_ru3', '63fz.article_16.part_3_1.point_2.point_ru3', '63fz.article_16.part_3_1.point_2', 'point', 'в)', ', подпункт «в»'),
    ('63fz.article_16.part_3_1.point_ru4', '63fz.article_16.part_3_1.point_2.point_ru4', '63fz.article_16.part_3_1.point_2', 'point', 'г)', ', подпункт «г»'),
    ('63fz.article_18.part_1.point_ru1', '63fz.article_18.part_1.point_1.point_ru1', '63fz.article_18.part_1.point_1', 'point', 'а)', ', подпункт «а»'),
    ('63fz.article_18.part_1.point_ru2', '63fz.article_18.part_1.point_1.point_ru2', '63fz.article_18.part_1.point_1', 'point', 'б)', ', подпункт «б»'),
    ('63fz.article_18.part_1.point_ru3', '63fz.article_18.part_1.point_1.point_ru3', '63fz.article_18.part_1.point_1', 'point', 'в)', ', подпункт «в»'),
    ('63fz.article_18.part_1.point_ru4', '63fz.article_18.part_1.point_1.point_ru4', '63fz.article_18.part_1.point_1', 'point', 'г)', ', подпункт «г»'),
    ('63fz.article_18.part_1.paragraph_1', '63fz.article_18.part_1.point_1.point_ru5', '63fz.article_18.part_1.point_1', 'point', 'д)', ', подпункт «д»'),
    ('63fz.article_18.part_2.point_ru2', '63fz.article_18.part_2.point_6', '63fz.article_18.part_2', 'point', '6)', ', пункт 6')
)
UPDATE "LawFragment" AS fragment
SET "stableId" = renamed."new",
    "anchor" = renamed."new",
    "parentId" = parent."id",
    "type" = renamed."type"::"FragmentType",
    "number" = renamed."number",
    "title" = parent."title" || renamed."suffix",
    "updatedAt" = CURRENT_TIMESTAMP
FROM renamed, "LawFragment" AS parent
WHERE fragment."stableId" = renamed."old"
  AND parent."lawVersionId" = fragment."lawVersionId"
  AND parent."stableId" = renamed."parent"
  -- A paragraph is renamed only where it is the numbered norm, not an unnumbered text.
  AND (renamed."old" NOT LIKE '%.paragraph\_1' OR fragment."text" LIKE renamed."number" || ' %');

-- 2. The two misprints: in the points and in the full text of their articles.
UPDATE "LawFragment"
SET "text" = '6)' || substr("text", 3), "updatedAt" = CURRENT_TIMESTAMP
WHERE ("stableId" = '63fz.article_13.part_2.point_6' AND "text" LIKE 'б) отказать заявителю в создании сертификата%')
   OR ("stableId" = '63fz.article_18.part_2.point_6' AND "text" LIKE 'б) номер свидетельства о постановке на учет%');

UPDATE "LawFragment"
SET "text" = replace(
      replace("text", E'\n\nб) отказать заявителю в создании сертификата', E'\n\n6) отказать заявителю в создании сертификата'),
      E'\n\nб) номер свидетельства о постановке на учет', E'\n\n6) номер свидетельства о постановке на учет'),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE ("stableId" = '63fz.article_13' AND "text" LIKE E'%\n\nб) отказать заявителю в создании сертификата%')
   OR ("stableId" = '63fz.article_18' AND "text" LIKE E'%\n\nб) номер свидетельства о постановке на учет%');

-- 3. What refers to an address by its string. An explanation whose new address is already taken for
-- the same pair of editions stays as it is: both described the misprint and are unpublished.
WITH renamed("old", "new") AS (
  VALUES
    ('63fz.article_8.part_5.paragraph_1', '63fz.article_8.part_6'),
    ('63fz.article_8.part_5.point_ru1', '63fz.article_8.part_5.point_2_1.point_ru1'),
    ('63fz.article_8.part_5.point_ru2', '63fz.article_8.part_5.point_2_1.point_ru2'),
    ('63fz.article_8.part_5.point_ru3', '63fz.article_8.part_5.point_2_1.point_ru3'),
    ('63fz.article_8.part_5.point_ru4', '63fz.article_8.part_5.point_2_1.point_ru4'),
    ('63fz.article_13.part_2.point_ru2', '63fz.article_13.part_2.point_6'),
    ('63fz.article_16.part_3.point_ru1', '63fz.article_16.part_3.point_1.point_ru1'),
    ('63fz.article_16.part_3.point_ru2', '63fz.article_16.part_3.point_1.point_ru2'),
    ('63fz.article_16.part_3_1.point_ru1', '63fz.article_16.part_3_1.point_2.point_ru1'),
    ('63fz.article_16.part_3_1.point_ru2', '63fz.article_16.part_3_1.point_2.point_ru2'),
    ('63fz.article_16.part_3_1.point_ru3', '63fz.article_16.part_3_1.point_2.point_ru3'),
    ('63fz.article_16.part_3_1.point_ru4', '63fz.article_16.part_3_1.point_2.point_ru4'),
    ('63fz.article_18.part_1.point_ru1', '63fz.article_18.part_1.point_1.point_ru1'),
    ('63fz.article_18.part_1.point_ru2', '63fz.article_18.part_1.point_1.point_ru2'),
    ('63fz.article_18.part_1.point_ru3', '63fz.article_18.part_1.point_1.point_ru3'),
    ('63fz.article_18.part_1.point_ru4', '63fz.article_18.part_1.point_1.point_ru4'),
    ('63fz.article_18.part_1.paragraph_1', '63fz.article_18.part_1.point_1.point_ru5'),
    ('63fz.article_18.part_2.point_ru2', '63fz.article_18.part_2.point_6')
)
UPDATE "FragmentChangeExplanation" AS explanation
SET "stableId" = renamed."new", "updatedAt" = CURRENT_TIMESTAMP
FROM renamed
WHERE explanation."stableId" = renamed."old"
  AND NOT EXISTS (
    SELECT 1 FROM "FragmentChangeExplanation" AS taken
    WHERE taken."stableId" = renamed."new"
      AND taken."fromVersionId" = explanation."fromVersionId"
      AND taken."toVersionId" = explanation."toVersionId"
  );

WITH renamed("old", "new") AS (
  VALUES
    ('63fz.article_8.part_5.paragraph_1', '63fz.article_8.part_6'),
    ('63fz.article_8.part_5.point_ru1', '63fz.article_8.part_5.point_2_1.point_ru1'),
    ('63fz.article_8.part_5.point_ru2', '63fz.article_8.part_5.point_2_1.point_ru2'),
    ('63fz.article_8.part_5.point_ru3', '63fz.article_8.part_5.point_2_1.point_ru3'),
    ('63fz.article_8.part_5.point_ru4', '63fz.article_8.part_5.point_2_1.point_ru4'),
    ('63fz.article_13.part_2.point_ru2', '63fz.article_13.part_2.point_6'),
    ('63fz.article_16.part_3.point_ru1', '63fz.article_16.part_3.point_1.point_ru1'),
    ('63fz.article_16.part_3.point_ru2', '63fz.article_16.part_3.point_1.point_ru2'),
    ('63fz.article_16.part_3_1.point_ru1', '63fz.article_16.part_3_1.point_2.point_ru1'),
    ('63fz.article_16.part_3_1.point_ru2', '63fz.article_16.part_3_1.point_2.point_ru2'),
    ('63fz.article_16.part_3_1.point_ru3', '63fz.article_16.part_3_1.point_2.point_ru3'),
    ('63fz.article_16.part_3_1.point_ru4', '63fz.article_16.part_3_1.point_2.point_ru4'),
    ('63fz.article_18.part_1.point_ru1', '63fz.article_18.part_1.point_1.point_ru1'),
    ('63fz.article_18.part_1.point_ru2', '63fz.article_18.part_1.point_1.point_ru2'),
    ('63fz.article_18.part_1.point_ru3', '63fz.article_18.part_1.point_1.point_ru3'),
    ('63fz.article_18.part_1.point_ru4', '63fz.article_18.part_1.point_1.point_ru4'),
    ('63fz.article_18.part_1.paragraph_1', '63fz.article_18.part_1.point_1.point_ru5'),
    ('63fz.article_18.part_2.point_ru2', '63fz.article_18.part_2.point_6')
)
UPDATE "ChangeFeedback" AS feedback
SET "stableId" = renamed."new"
FROM renamed
WHERE feedback."stableId" = renamed."old"
  AND NOT EXISTS (
    SELECT 1 FROM "ChangeFeedback" AS taken
    WHERE taken."stableId" = renamed."new"
      AND taken."fromVersionId" = feedback."fromVersionId"
      AND taken."toVersionId" = feedback."toVersionId"
      AND taken."kind" = feedback."kind"
      AND taken."clientHash" = feedback."clientHash"
  );

-- 4. The laws that the source names beside each fragment in the 21 imported editions. The importer
-- fills this for new editions; here it is taken from the saved sources of the re-import of 2026-12-13.
WITH edition("number", "id") AS (
  VALUES
    (1, '63fz-revision-2011-04-06-effective-2011-04-08'),
    (2, '63fz-revision-2014-06-28-effective-2015-07-01'),
    (3, '63fz-revision-2015-12-30-effective-2016-07-08'),
    (4, '63fz-revision-2016-06-23-effective-2017-12-31'),
    (5, '63fz-revision-2020-06-08-effective-2020-06-19'),
    (6, '63fz-revision-2020-06-08-effective-2020-07-01'),
    (7, '63fz-revision-2020-06-08-effective-2021-01-01'),
    (8, '63fz-revision-2021-02-24-effective-2021-02-24'),
    (9, '63fz-revision-2021-06-11-effective-2021-07-01'),
    (10, '63fz-revision-2021-07-02-effective-2022-01-01'),
    (11, '63fz-revision-2021-07-02-effective-2022-03-01'),
    (12, '63fz-revision-2022-07-14-effective-2022-07-14'),
    (13, '63fz-revision-2022-12-19-effective-2022-12-19'),
    (14, '63fz-revision-2022-12-28-effective-2023-01-01'),
    (15, '63fz-revision-2023-08-04-effective-2023-08-04'),
    (16, '63fz-revision-2023-08-04-effective-2023-08-15'),
    (17, '63fz-revision-2023-08-04-effective-2023-09-01'),
    (18, '63fz-revision-2023-08-04-effective-2024-08-05'),
    (19, '63fz-revision-2024-12-28-effective-2025-01-08'),
    (20, '63fz-revision-2025-04-21'),
    (21, '63fz-current-2025-07-31')
),
note("stableId", "laws", "first", "last") AS (
  VALUES
    ('63fz.article_1.paragraph_1', '05.04.2013 N 60-ФЗ', 2, 21),
    ('63fz.article_14.part_3', '28.06.2014 N 184-ФЗ', 2, 10),
    ('63fz.article_16.part_3.point_4', '02.07.2013 N 185-ФЗ', 2, 21),
    ('63fz.article_16.part_4', '01.07.2011 N 169-ФЗ', 2, 2),
    ('63fz.article_17.part_2.point_3', '28.06.2014 N 184-ФЗ', 2, 21),
    ('63fz.article_18.part_5', '12.03.2014 N 33-ФЗ', 2, 6),
    ('63fz.article_18.part_5.paragraph_1', '12.03.2014 N 33-ФЗ', 2, 6),
    ('63fz.article_19.part_2', '02.07.2013 N 171-ФЗ', 2, 21),
    ('63fz.article_19.part_3', '02.07.2013 N 171-ФЗ', 2, 21),
    ('63fz.article_20.part_2', '10.07.2012 N 108-ФЗ', 2, 21),
    ('63fz.article_2.point_3', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_2.point_7', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_2.point_14', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_2.point_15', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_5.part_4.point_2', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_6.part_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_8.part_2.point_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_8.part_3.point_2', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_8.part_3.point_3', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_8.part_3.point_6', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_8.part_4.point_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_8.part_4.point_2', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_8.part_4.point_3', '30.12.2015 N 445-ФЗ', 3, 6),
    ('63fz.article_8.part_4.point_4', '30.12.2015 N 445-ФЗ', 3, 6),
    ('63fz.article_8.part_4.point_5', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_8.part_5.point_4', '30.12.2015 N 445-ФЗ', 3, 6),
    ('63fz.article_10.point_4', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_11.point_3', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_12.part_2.point_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_12.part_3.point_1', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_13.part_1.point_1', '30.12.2015 N 445-ФЗ', 3, 9),
    ('63fz.article_13.part_2.point_5', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_13.part_2.point_6', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_13.part_2_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_13.part_4', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_13.part_7', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_2.point_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_2.point_3', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_6_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_6_1.point_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_6_1.point_2', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_6_1.point_3', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_7', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_14.part_8', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_15.part_2_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_15.part_3', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_15.part_4.point_2', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_15.part_5', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_15.part_6', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_15.part_7', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_16.part_1', '30.12.2015 N 445-ФЗ', 3, 6),
    ('63fz.article_16.part_3.point_1', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_16.part_3.point_2', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_16.part_3.point_5', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_16.part_3_1', '30.12.2015 N 445-ФЗ', 3, 6),
    ('63fz.article_16.part_4', '01.07.2011 N 169-ФЗ, 30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_16.part_5', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_16.part_7', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_16.part_7_1', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_16.part_7_2', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_17.part_2.point_2', '30.12.2015 N 445-ФЗ', 3, 19),
    ('63fz.article_17.part_2.point_4', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_17.part_2.point_8', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_17.part_2_1', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_17.part_4', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_17.part_5', '30.12.2015 N 445-ФЗ', 3, 15),
    ('63fz.article_18.part_2', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_18.part_2.point_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2.point_2', '30.12.2015 N 445-ФЗ', 3, 4),
    ('63fz.article_18.part_2.point_3', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2.point_4', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2.point_5', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2.point_6', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2.point_7', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_18.part_2_1', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_18.part_2_2', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_18.part_2_2.point_1', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2_2.point_2', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2_2.point_3', '30.12.2015 N 445-ФЗ', 3, 21),
    ('63fz.article_18.part_2_3', '30.12.2015 N 445-ФЗ', 3, 5),
    ('63fz.article_6.part_3_1', '23.06.2016 N 220-ФЗ', 4, 21),
    ('63fz.article_6.part_4', '23.06.2016 N 220-ФЗ', 4, 21),
    ('63fz.article_8.part_5.point_1', '30.12.2015 N 445-ФЗ', 4, 21),
    ('63fz.article_12.part_1.point_3', '30.12.2015 N 445-ФЗ', 4, 21),
    ('63fz.article_13.part_1.point_1_1', '30.12.2015 N 445-ФЗ', 4, 21),
    ('63fz.article_16.part_3.point_3', '30.12.2015 N 445-ФЗ', 4, 5),
    ('63fz.article_18.part_2.point_2', '30.12.2015 N 445-ФЗ, 08.06.2020 N 181-ФЗ', 5, 21),
    ('63fz.article_2.point_3', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_2.point_8', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_2.point_11', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_2.point_14', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_2.point_16', '27.12.2019 N 476-ФЗ', 6, 19),
    ('63fz.article_6.part_2', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_7.part_1', '27.12.2019 N 476-ФЗ', 6, 14),
    ('63fz.article_7.part_3', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_8.part_4.point_2', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_10.part_1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_10.part_1.point_4', '30.12.2015 N 445-ФЗ', 6, 21),
    ('63fz.article_10.part_2', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_11.point_4', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_12.part_3.point_1', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_13.part_2.point_1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_13.part_4', '27.12.2019 N 476-ФЗ', 6, 14),
    ('63fz.article_15.part_1', '27.12.2019 N 476-ФЗ', 6, 7),
    ('63fz.article_15.part_1.point_3', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_15.part_6_1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_15.part_6_2', '27.12.2019 N 476-ФЗ', 6, 7),
    ('63fz.article_15.part_7', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_15.part_8', '27.12.2019 N 476-ФЗ', 6, 18),
    ('63fz.article_16.part_2', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_3.point_1', '27.12.2019 N 476-ФЗ', 6, 11),
    ('63fz.article_16.part_3.point_1_1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_3.point_2', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_3.point_3', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_3.point_6', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_3.point_7', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_4', '01.07.2011 N 169-ФЗ, 30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 20),
    ('63fz.article_16.part_5', '27.12.2019 N 476-ФЗ', 6, 20),
    ('63fz.article_16.part_5_3', '27.12.2019 N 476-ФЗ', 6, 20),
    ('63fz.article_16.part_6', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_7', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16.part_7_1_8', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_16_1', '27.12.2019 N 476-ФЗ', 6, 8),
    ('63fz.article_17.part_2.point_7', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_17.part_2_1', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_17.part_6', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_1.point_1', '27.12.2019 N 476-ФЗ', 6, 18),
    ('63fz.article_18.part_1.point_1.point_ru1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_1.point_1.point_ru2', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_1.point_1.point_ru3', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_1.point_3', '27.12.2019 N 476-ФЗ', 6, 18),
    ('63fz.article_18.part_1.point_4', '27.12.2019 N 476-ФЗ', 6, 18),
    ('63fz.article_18.part_1_1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_1_1.point_1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_1_1.point_2', '27.12.2019 N 476-ФЗ', 6, 13),
    ('63fz.article_18.part_1_1.point_3', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_2', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_2.point_7', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_2_1', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_2_2', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_2_3', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_3', '27.12.2019 N 476-ФЗ', 6, 19),
    ('63fz.article_18.part_3_1', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_18.part_4', '27.12.2019 N 476-ФЗ', 6, 21),
    ('63fz.article_2.point_8_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_2.point_17', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_2.point_18', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_2.point_19', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_2.point_3', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_3.point_1_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_3.point_5_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_3.point_5_2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_3.point_5_3', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_4.point_3', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_4.point_4', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_4.point_6', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_4.point_7', '27.12.2019 N 476-ФЗ', 7, 18),
    ('63fz.article_8.part_5.point_2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_5.point_2_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_5.point_2_1.point_ru1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_5.point_2_1.point_ru2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_5.point_2_1.point_ru3', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_5.point_2_1.point_ru4', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_8.part_5.point_4', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_13.part_2.point_7', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_15.part_2_2', '27.12.2019 N 476-ФЗ', 7, 7),
    ('63fz.article_15.part_2_2.point_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_15.part_2_2.point_2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_15.part_2_3', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_15.part_4.point_3', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_1', '30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3.point_4_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3_1.point_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3_1.point_2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3_1.point_2.point_ru1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3_1.point_2.point_ru2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3_1.point_2.point_ru3', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_3_1.point_2.point_ru4', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_4_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_16.part_5_1', '27.12.2019 N 476-ФЗ', 7, 20),
    ('63fz.article_16.part_5_2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_18.part_5', '12.03.2014 N 33-ФЗ, 27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_18_1', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_18_2', '27.12.2019 N 476-ФЗ', 7, 21),
    ('63fz.article_15.part_1', '27.12.2019 N 476-ФЗ, 24.02.2021 N 20-ФЗ', 8, 21),
    ('63fz.article_15.part_2_2', '27.12.2019 N 476-ФЗ, 24.02.2021 N 20-ФЗ', 8, 21),
    ('63fz.article_15.part_6_2', '27.12.2019 N 476-ФЗ, 24.02.2021 N 20-ФЗ', 8, 21),
    ('63fz.article_16_1', '11.06.2021 N 170-ФЗ', 9, 21),
    ('63fz.article_13.part_1.point_1', '27.12.2019 N 476-ФЗ', 10, 14),
    ('63fz.article_17_1', '27.12.2019 N 476-ФЗ', 10, 21),
    ('63fz.article_17_2', '27.12.2019 N 476-ФЗ', 10, 21),
    ('63fz.article_17_2.part_2', '02.07.2021 N 359-ФЗ', 10, 16),
    ('63fz.article_17_2.part_2.point_1', '02.07.2021 N 359-ФЗ', 10, 16),
    ('63fz.article_17_2.part_2.point_2', '02.07.2021 N 359-ФЗ', 10, 16),
    ('63fz.article_17_2.part_2.point_3', '02.07.2021 N 359-ФЗ', 10, 16),
    ('63fz.article_17_2.part_2.point_6', '02.07.2021 N 359-ФЗ', 10, 16),
    ('63fz.article_17_3', '27.12.2019 N 476-ФЗ', 10, 21),
    ('63fz.article_17_4', '27.12.2019 N 476-ФЗ', 10, 14),
    ('63fz.article_17_5', '27.12.2019 N 476-ФЗ', 10, 21),
    ('63fz.article_17_5.part_1', '02.07.2021 N 359-ФЗ', 10, 11),
    ('63fz.article_17_6', '27.12.2019 N 476-ФЗ', 10, 21),
    ('63fz.article_14.part_3', '28.06.2014 N 184-ФЗ, 27.12.2019 N 476-ФЗ', 11, 11),
    ('63fz.article_14.part_3', '14.07.2022 N 339-ФЗ', 12, 19),
    ('63fz.article_16.part_3.point_1', '27.12.2019 N 476-ФЗ, 14.07.2022 N 339-ФЗ', 12, 15),
    ('63fz.article_16.part_3_2', '14.07.2022 N 339-ФЗ', 12, 21),
    ('63fz.article_17_2.part_1.point_1', '14.07.2022 N 339-ФЗ', 12, 21),
    ('63fz.article_17_2.part_1.point_2', '14.07.2022 N 339-ФЗ', 12, 21),
    ('63fz.article_17_2.part_3.point_2', '14.07.2022 N 339-ФЗ', 12, 21),
    ('63fz.article_17_3.point_1', '14.07.2022 N 339-ФЗ', 12, 21),
    ('63fz.article_17_3.point_2', '14.07.2022 N 339-ФЗ', 12, 21),
    ('63fz.article_17_5.part_1', '14.07.2022 N 339-ФЗ', 12, 16),
    ('63fz.article_17_2.part_3.point_1', '19.12.2022 N 536-ФЗ', 13, 21),
    ('63fz.article_17_2.part_3.point_3', '19.12.2022 N 536-ФЗ', 13, 21),
    ('63fz.article_17_2.part_3.point_4', '19.12.2022 N 536-ФЗ', 13, 21),
    ('63fz.article_17_4.paragraph_1', '19.12.2022 N 536-ФЗ', 13, 14),
    ('63fz.article_18.part_1_1.point_2', '27.12.2019 N 476-ФЗ, 28.12.2022 N 569-ФЗ', 14, 21),
    ('63fz.article_7.part_1', '27.12.2019 N 476-ФЗ, 04.08.2023 N 457-ФЗ', 15, 21),
    ('63fz.article_7.part_4', '04.08.2023 N 457-ФЗ', 15, 21),
    ('63fz.article_13.part_1.point_1', '27.12.2019 N 476-ФЗ, 04.08.2023 N 457-ФЗ', 15, 18),
    ('63fz.article_13.part_1.point_1_2', '04.08.2023 N 457-ФЗ', 15, 21),
    ('63fz.article_13.part_4', '04.08.2023 N 457-ФЗ', 15, 21),
    ('63fz.article_17_4', '04.08.2023 N 457-ФЗ', 15, 21),
    ('63fz.article_10.part_1.point_5', '04.08.2023 N 457-ФЗ', 16, 21),
    ('63fz.article_15.part_9', '04.08.2023 N 457-ФЗ', 16, 21),
    ('63fz.article_16.part_3.point_1', '04.08.2023 N 457-ФЗ', 16, 21),
    ('63fz.article_16.part_3.point_1.point_ru1', '04.08.2023 N 457-ФЗ', 16, 21),
    ('63fz.article_16.part_3.point_1.point_ru2', '04.08.2023 N 457-ФЗ', 16, 21),
    ('63fz.article_17.part_5', '30.12.2015 N 445-ФЗ, 04.08.2023 N 457-ФЗ', 16, 21),
    ('63fz.article_17_2.part_1.point_2_1', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_1.point_2_2', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_1.point_5', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_2', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_2.point_1', '02.07.2021 N 359-ФЗ, 04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_2.point_2', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_2.point_3', '02.07.2021 N 359-ФЗ, 04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_2.point_5', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_2.part_2.point_6', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_17_5.part_1', '14.07.2022 N 339-ФЗ, 04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_18.part_1.point_1.point_ru4', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_18.part_2.point_8', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_18.part_2_2.point_4', '04.08.2023 N 457-ФЗ', 17, 21),
    ('63fz.article_11.point_2_1', '04.08.2023 N 457-ФЗ', 18, 21),
    ('63fz.article_17.part_2.point_9', '04.08.2023 N 457-ФЗ', 18, 21),
    ('63fz.article_8.part_4.point_7', '27.12.2019 N 476-ФЗ, 28.12.2024 N 521-ФЗ', 19, 21),
    ('63fz.article_13.part_1.point_1', '27.12.2019 N 476-ФЗ, 04.08.2023 N 457-ФЗ, 28.12.2024 N 521-ФЗ', 19, 21),
    ('63fz.article_15.part_8', '27.12.2019 N 476-ФЗ, 28.12.2024 N 521-ФЗ', 19, 21),
    ('63fz.article_18.part_1.point_1', '27.12.2019 N 476-ФЗ, 28.12.2024 N 521-ФЗ', 19, 21),
    ('63fz.article_18.part_1.point_3', '27.12.2019 N 476-ФЗ, 28.12.2024 N 521-ФЗ', 19, 19),
    ('63fz.article_18.part_1.point_4', '27.12.2019 N 476-ФЗ, 28.12.2024 N 521-ФЗ', 19, 21),
    ('63fz.article_2.point_16', '27.12.2019 N 476-ФЗ, 21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_8.part_6', '21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_14.part_2.point_2', '21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_14.part_3', '14.07.2022 N 339-ФЗ, 21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_15.part_1.point_2', '21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_17.part_2.point_2', '30.12.2015 N 445-ФЗ, 21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_18.part_1.point_1.point_ru5', '21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_18.part_1.point_3', '27.12.2019 N 476-ФЗ, 28.12.2024 N 521-ФЗ, 21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_18.part_3', '27.12.2019 N 476-ФЗ, 21.04.2025 N 94-ФЗ', 20, 21),
    ('63fz.article_16.part_4', '01.07.2011 N 169-ФЗ, 30.12.2015 N 445-ФЗ, 27.12.2019 N 476-ФЗ, 31.07.2025 N 304-ФЗ', 21, 21),
    ('63fz.article_16.part_5', '27.12.2019 N 476-ФЗ, 31.07.2025 N 304-ФЗ', 21, 21),
    ('63fz.article_16.part_5_1', '27.12.2019 N 476-ФЗ, 31.07.2025 N 304-ФЗ', 21, 21),
    ('63fz.article_16.part_5_3', '27.12.2019 N 476-ФЗ, 31.07.2025 N 304-ФЗ', 21, 21)
)
UPDATE "LawFragment" AS fragment
SET "amendedBy" = string_to_array(note."laws", ', '), "updatedAt" = CURRENT_TIMESTAMP
FROM note, edition
WHERE fragment."stableId" = note."stableId"
  AND fragment."lawVersionId" = edition."id"
  AND edition."number" BETWEEN note."first" AND note."last";

-- 5. The administration compares editions again only when they change.
UPDATE "LawVersion" SET "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" IN (SELECT "lawVersionId" FROM "LawFragment" WHERE "stableId" LIKE '63fz.%');

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "LawFragment"
    WHERE "stableId" ~ '^63fz\.article_[0-9_]+\.part_[0-9_]+\.point_ru[0-9]+$'
  ) THEN
    RAISE EXCEPTION 'A lettered subpoint is still attached to a part: the migration did not match this data.';
  END IF;
END
$$;
