import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewChecklistFields } from "../src/app/admin/review-checklist-fields";
import type { EditorialActor } from "../src/lib/editorial-policy";
import {
  assertEditorialDraftOrigin,
  assertExpertContributionKind,
  canPublishEditorialReview,
  canSubmitEditorialReview,
  canUnpublishEditorialContribution,
  hashEditorialContent,
  readEditorialReviewChecklist,
} from "../src/lib/editorial-workflow";

const admin: EditorialActor = { kind: "env-admin", id: null, role: "admin", displayName: "Администратор", professionalTitle: null };
const expert: EditorialActor = { kind: "user", id: "expert-1", role: "expert", displayName: "Эксперт", professionalTitle: "Юрист" };
const otherExpert: EditorialActor = { kind: "user", id: "expert-2", role: "expert", displayName: "Другой", professionalTitle: null };
const completeChecklist = { factualAccuracy: true, sources: true, scope: true, version: true, responsibility: true };

test("only the responsible expert can submit and publish a reviewed contribution", () => {
  assert.equal(canSubmitEditorialReview(expert, "expert-1", "draft"), true);
  assert.equal(canSubmitEditorialReview(otherExpert, "expert-1", "draft"), false);
  assert.equal(canSubmitEditorialReview(admin, "expert-1", "draft"), false);
  assert.equal(canPublishEditorialReview(expert, "expert-1", "in_review", completeChecklist), true);
  assert.equal(canPublishEditorialReview(expert, "expert-1", "draft", completeChecklist), false);
  assert.equal(canPublishEditorialReview(expert, "expert-1", "in_review", { ...completeChecklist, sources: false }), false);
});

test("owner or administrator can unpublish, but publication state is required", () => {
  assert.equal(canUnpublishEditorialContribution(expert, "expert-1", "published"), true);
  assert.equal(canUnpublishEditorialContribution(otherExpert, "expert-1", "published"), false);
  assert.equal(canUnpublishEditorialContribution(admin, "expert-1", "published"), true);
  assert.equal(canUnpublishEditorialContribution(admin, "expert-1", "draft"), false);
});

test("review checklist requires five explicit confirmations", () => {
  const form = new FormData();
  for (const key of ["reviewFactualAccuracy", "reviewSources", "reviewScope", "reviewVersion", "reviewResponsibility"]) form.set(key, "yes");
  assert.deepEqual(readEditorialReviewChecklist(form), completeChecklist);
  form.delete("reviewVersion");
  assert.equal(readEditorialReviewChecklist(form).version, false);
});

// Found 2026-12-23: the forms named the checkboxes differently from the server, so nothing could be
// published through them, while the test above passed because it set the server's names itself.
test("the rendered checklist submits what the server reads", () => {
  const labels = { factualAccuracy: "a", sources: "b", scope: "c", version: "d", responsibility: "e" };
  const markup = renderToStaticMarkup(createElement(ReviewChecklistFields, { labels }));
  const inputs = [...markup.matchAll(/<input[^>]*>/g)].map(([input]) => ({
    name: input.match(/name="([^"]+)"/)?.[1] ?? "",
    value: input.match(/value="([^"]+)"/)?.[1] ?? "",
  }));
  assert.equal(inputs.length, 5);

  const form = new FormData();
  for (const { name, value } of inputs) form.set(name, value);
  assert.deepEqual(readEditorialReviewChecklist(form), completeChecklist);
});

test("both publication forms use the shared checklist", () => {
  for (const page of ["fragments/[id]/page.tsx", "changes/page.tsx"]) {
    const source = readFileSync(new URL(`../src/app/admin/${page}`, import.meta.url), "utf8");
    const form = source.match(/<ActionForm action=\{publishReviewed\w+\}[\s\S]*?<\/ActionForm>/)?.[0] ?? "";
    assert.match(form, /<ReviewChecklistFields /, page);
    assert.doesNotMatch(form, /type="checkbox"/, page);
  }
});

test("content hashes are deterministic and sensitive to reviewed fields", () => {
  const first = hashEditorialContent(["text", "source"]);
  assert.equal(first, hashEditorialContent(["text", "source"]));
  assert.notEqual(first, hashEditorialContent(["changed", "source"]));
});

test("origin and recommendation kind reject unsupported values", () => {
  assert.equal(assertEditorialDraftOrigin("ai_assisted"), "ai_assisted");
  assert.equal(assertExpertContributionKind("recommendation"), "recommendation");
  assert.throws(() => assertEditorialDraftOrigin("generated"));
  assert.throws(() => assertExpertContributionKind("advice"));
});
