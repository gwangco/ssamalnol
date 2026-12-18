import { HomeDashboard, type DashboardTripItem } from "@/components/HomeDashboard";
import { Navbar } from "@/components/Navbar";
import { cleanText } from "@/lib/domain/validation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { MemberRole, TripStatus } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const supabaseReady = isSupabaseConfigured();
  let isAuthenticated = false;
  let userNickname: string | null = null;
  let trips: DashboardTripItem[] = [];

  if (supabaseReady) {
    const supabase = await createServerSupabaseClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        isAuthenticated = true;

        const { data: profile } = await supabase
          .from("profiles")
          .select("nickname")
          .eq("id", user.id)
          .maybeSingle();

        userNickname =
          profile?.nickname ??
          (typeof user.user_metadata?.nickname === "string"
            ? cleanText(user.user_metadata.nickname).slice(0, 20) || null
            : null) ??
          (cleanText(user.email?.split("@")[0]).slice(0, 20) || "여행자");

        const { data: memberRows } = await supabase
          .from("trip_members")
          .select(
            "role, trip:trips(id, title, destination, start_date, end_date, status, is_public_shared, created_at)"
          )
          .eq("user_id", user.id);

        if (memberRows && memberRows.length > 0) {
          const tripIds = memberRows
            .map((r) => {
              const t = Array.isArray(r.trip) ? r.trip[0] : r.trip;
              return t?.id as string | undefined;
            })
            .filter((id): id is string => Boolean(id));

          const inviteMap = new Map<string, string>();
          if (tripIds.length > 0) {
            const { data: invites } = await supabase
              .from("trip_invites")
              .select("trip_id, invite_code")
              .in("trip_id", tripIds);

            for (const inv of invites ?? []) {
              inviteMap.set(inv.trip_id, inv.invite_code);
            }
          }

          trips = memberRows
            .map((row) => {
              const t = Array.isArray(row.trip) ? row.trip[0] : row.trip;
              if (!t) return null;
              return {
                id: t.id as string,
                title: t.title as string,
                destination: t.destination as string,
                start_date: t.start_date as string,
                end_date: t.end_date as string,
                status: t.status as TripStatus,
                is_public_shared: Boolean(t.is_public_shared),
                role: row.role as MemberRole,
                invite_code: inviteMap.get(t.id) ?? null,
                created_at: t.created_at as string,
              };
            })
            .filter((item): item is DashboardTripItem & { created_at: string } => item !== null)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .map(({ created_at: _unused, ...rest }) => rest);
        }
      }
    }
  }

  return (
    <div className="min-h-screen bg-[#fcfaf6]">
      <Navbar nickname={userNickname} isAuthenticated={isAuthenticated} />
      <HomeDashboard
        supabaseReady={supabaseReady}
        isAuthenticated={isAuthenticated}
        userNickname={userNickname}
        trips={trips}
      />
    </div>
  );
}
