import assert from "node:assert/strict";
import test from "node:test";
import { readNewPassword, readOptionalSourceLinks, readRequiredText } from "../src/lib/admin-validation";
import { hasChangeExplanationText } from "../src/lib/editorial-workflow";

function form(key: string, value: string) {
  const formData = new FormData();
  formData.set(key, value);
  return formData;
}
const readSources = (value: string) => readOptionalSourceLinks(form("sourceLinks", value), "sourceLinks");

// Found 2026-12-23: "www.consultant.ru/..." was accepted and then never shown to the reader.
test("a source line that the reader cannot show is refused", () => {
  for (const value of ["www.consultant.ru/document", "https://", "https://a.example/x\nсм. также закон"]) {
    assert.throws(() => readSources(value), /нет ссылки, которая начинается с https/, value);
  }
  assert.throws(() => readSources("http://a.example"), /только ссылки https/);

  assert.equal(readSources("  "), null);
  const value = "Закон N 1-ФЗ: https://a.example/x\r\n\r\nhttps://b.example/y, https://c.example/z";
  assert.equal(readSources(value), value);
});

// Found 2026-12-23: edge spaces were cut when the password was set but not at login.
test("a new password with spaces at the edges is refused, inner ones stay", () => {
  assert.throws(() => readNewPassword(form("password", " secret-password"), "password"), /уберите пробелы/);
  assert.throws(() => readNewPassword(form("password", "secret-password "), "password"), /уберите пробелы/);
  assert.throws(() => readNewPassword(form("password", ""), "password"), /заполните поле/);
  assert.equal(readNewPassword(form("password", "secret pass word"), "password"), "secret pass word");
});

test("a character that the database cannot store is explained", () => {
  assert.throws(() => readRequiredText(form("text", "a\u0000b"), "text"), /Текст: недопустимые символы/);
});

test("a change explanation needs at least one text", () => {
  const empty = { reason: null, purpose: " ", practicalMeaning: "" };
  assert.equal(hasChangeExplanationText(empty), false);
  assert.equal(hasChangeExplanationText({ ...empty, purpose: "Цель" }), true);
});
