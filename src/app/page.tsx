import { getReaderData } from "@/lib/law-data";
import { buildReaderView, parseReaderQuery } from "@/lib/reader-view";
import { voidReaderEtagsOnFailure } from "@/lib/reader-http-cache";
import { LawReader } from "@/app/law-reader";
import { readerFontClass } from "@/app/reader-fonts";

export const dynamic = "force-dynamic";

type HomeProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function Home({ searchParams }: HomeProps) {
  const params = await searchParams;
  const version = typeof params.version === "string" ? params.version : undefined;

  // The full snapshot stays cached per version; the view is narrowed here so the browser only
  // receives the fragments it actually renders.
  const readerData = await voidReaderEtagsOnFailure(() => getReaderData(version));
  const view = buildReaderView(readerData, parseReaderQuery(params));

  return (
    <main className={`reader min-h-screen bg-white text-neutral-950 ${readerFontClass}`}>
      <LawReader view={view} />
    </main>
  );
}
