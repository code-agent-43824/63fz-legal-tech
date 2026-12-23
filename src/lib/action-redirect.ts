import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { withBasePath } from "@/lib/base-path";

/**
 * `redirect()` for server actions. Next adds the base path when the browser called the action with
 * fetch, but sends the path as it is when the form was posted without JavaScript or before
 * hydration. One spelling therefore always ended in a 404: `/63fz/63fz/admin` after every login
 * (found 2026-12-23).
 */
export async function redirectFromAction(path: string): Promise<never> {
  const requestHeaders = await headers();
  redirect(getActionRedirectPath(path, requestHeaders.has("next-action")));
}

export function getActionRedirectPath(path: string, isFetchAction: boolean) {
  return isFetchAction ? path : withBasePath(path);
}
