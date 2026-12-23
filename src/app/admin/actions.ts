"use server";

import { redirect } from "next/navigation";
import { clearAdminSession, getCurrentEditorialSession } from "@/lib/auth";
import { recordEditorialAudit } from "@/lib/editorial-audit";
import { withBasePath } from "@/lib/base-path";

export async function logoutAdmin() {
  const session = await getCurrentEditorialSession();
  if (session) {
    // This entry also revokes the session, see `isSessionRevoked`.
    await recordEditorialAudit({
      actor: session.actor,
      action: "session.logout",
      entityType: "session",
      entityId: session.sessionId,
    });
  }
  await clearAdminSession();
  redirect(withBasePath("/admin/login"));
}
