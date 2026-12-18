import { redirect } from "next/navigation";
import { AuthFormClient } from "@/components/AuthFormClient";
import { Navbar } from "@/components/Navbar";
import { sanitizeInternalNextPath } from "@/lib/domain/validation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";

interface AuthPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function AuthPage({ searchParams }: AuthPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const safeNext = sanitizeInternalNextPath(rawNext);
  const supabaseReady = isSupabaseConfigured();

  if (supabaseReady) {
    const supabase = await createServerSupabaseClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        redirect(safeNext);
      }
    }
  }

  return (
    <div className="min-h-screen bg-[#fcfaf6]">
      <Navbar nickname={null} isAuthenticated={false} />
      <AuthFormClient nextPath={safeNext} supabaseReady={supabaseReady} />
    </div>
  );
}
