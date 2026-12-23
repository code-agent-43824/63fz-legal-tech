/** `?q=a&q=b` arrives as an array; the first value counts. Reading it as a string used to end in a 500. */
export function takeFirstSearchParams(
  params: Record<string, string | string[] | undefined>,
): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(params).map(([name, value]) => [name, Array.isArray(value) ? value[0] : value]),
  );
}
