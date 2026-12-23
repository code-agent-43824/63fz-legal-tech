import localFont from "next/font/local";

// PT Serif and PT Sans, served with the site: no request goes to a font host. The files come from
// the @fontsource packages. Each face is split in two files, so each part names the characters it
// holds; without that the browser would look for Latin letters and digits in the Cyrillic file.
const serifCyrillic = localFont({
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }],
  src: [
    { path: "../../node_modules/@fontsource/pt-serif/files/pt-serif-cyrillic-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/pt-serif/files/pt-serif-cyrillic-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-serif-cyrillic",
});

const serifLatin = localFont({
  adjustFontFallback: "Times New Roman",
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+2000-206F, U+2212" }],
  src: [
    { path: "../../node_modules/@fontsource/pt-serif/files/pt-serif-latin-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/pt-serif/files/pt-serif-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-serif-latin",
});

const sansCyrillic = localFont({
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }],
  src: [
    { path: "../../node_modules/@fontsource/pt-sans/files/pt-sans-cyrillic-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/pt-sans/files/pt-sans-cyrillic-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-sans-cyrillic",
});

const sansLatin = localFont({
  adjustFontFallback: "Arial",
  declarations: [{ prop: "unicode-range", value: "U+0000-00FF, U+2000-206F, U+2212" }],
  src: [
    { path: "../../node_modules/@fontsource/pt-sans/files/pt-sans-latin-400-normal.woff2", weight: "400" },
    { path: "../../node_modules/@fontsource/pt-sans/files/pt-sans-latin-700-normal.woff2", weight: "700" },
  ],
  variable: "--font-sans-latin",
});

export const readerFontClass = [serifCyrillic, serifLatin, sansCyrillic, sansLatin]
  .map((font) => font.variable)
  .join(" ");
