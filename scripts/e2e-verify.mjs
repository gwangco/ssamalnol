/**
 * 다중 사용자 실시간 동기화 · 권한 격리 · ON DELETE CASCADE · 배포 API 재현 검증 스크립트
 * 실행 방법: node scripts/e2e-verify.mjs (프로젝트 루트의 .env.local 사용, 비밀키 미출력)
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const envPath = path.resolve(process.cwd(), ".env.local");
if (!fs.existsSync(envPath)) {
  console.error(".env.local 파일이 필요합니다.");
  process.exit(1);
}

const envText = fs.readFileSync(envPath, "utf8");
const supabaseUrl = envText.match(/^NEXT_PUBLIC_SUPABASE_URL=(.*)$/m)?.[1]?.trim() ?? "";
const supabaseAnonKey =
  envText.match(/^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.*)$/m)?.[1]?.trim() ?? "";
const deployUrl = process.env.DEPLOY_URL?.trim() || "https://ssamalnol.vercel.app";

if (!supabaseUrl || !supabaseAnonKey) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY가 비어 있습니다.");
  process.exit(1);
}

function makeClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function signInOrUp(client, email, password, nickname) {
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (!signIn.error && signIn.data.user) {
    return signIn.data.user.id;
  }
  const signUp = await client.auth.signUp({
    email,
    password,
    options: { data: { nickname } },
  });
  if (signUp.error || !signUp.data.user) {
    throw new Error(`인증 실패 (${email}): ${signUp.error?.message}`);
  }
  if (!signUp.data.session) {
    const retryIn = await client.auth.signInWithPassword({ email, password });
    if (retryIn.error || !retryIn.data.user) {
      throw new Error(`재로그인 실패 (${email}): ${retryIn.error?.message}`);
    }
    return retryIn.data.user.id;
  }
  return signUp.data.user.id;
}

function waitForEvent(predicate, label, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Realtime 대기 타임아웃: ${label}`));
      }
    }, 100);
  });
}

async function subscribeTripChannel(client, channelName, tripId, onEvent) {
  let subscribed = false;
  let pgSubscribed = false;
  const ch = client
    .channel(channelName)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "trips", filter: `id=eq.${tripId}` },
      (p) => onEvent("trips", p.eventType, p.eventType === "DELETE" ? p.old : p.new)
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "places", filter: `trip_id=eq.${tripId}` },
      (p) => onEvent("places", p.eventType, p.eventType === "DELETE" ? p.old : p.new)
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "votes", filter: `trip_id=eq.${tripId}` },
      (p) => onEvent("votes", p.eventType, p.eventType === "DELETE" ? p.old : p.new)
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "trip_members", filter: `trip_id=eq.${tripId}` },
      (p) => onEvent("trip_members", p.eventType, p.eventType === "DELETE" ? p.old : p.new)
    )
    .on("system", {}, (s) => {
      if (s?.status === "ok" && s?.extension === "postgres_changes") {
        pgSubscribed = true;
      }
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") subscribed = true;
    });

  await waitForEvent(() => subscribed && pgSubscribed, `${channelName} pgSubscribed`);
  await new Promise((r) => setTimeout(r, 300));
  return ch;
}

const hostClient = makeClient();
const memberClient = makeClient();
const strangerClient = makeClient();
const anonClient = makeClient();

const hostUid = await signInOrUp(hostClient, "e2e_host_2405028@test.local", "TestPass123!", "방장광재");
const memberUid = await signInOrUp(memberClient, "e2e_member_2405028@test.local", "TestPass123!", "일행민수");
await signInOrUp(strangerClient, "e2e_stranger_2405028@test.local", "TestPass123!", "외부인");

const hostSession = await hostClient.auth.getSession();
const memberSession = await memberClient.auth.getSession();
if (hostSession.data.session?.access_token) {
  await hostClient.realtime.setAuth(hostSession.data.session.access_token);
}
if (memberSession.data.session?.access_token) {
  await memberClient.realtime.setAuth(memberSession.data.session.access_token);
}

const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const endDate = new Date(Date.now() + 86_400_000 * 3).toISOString().slice(0, 10);

const { data: createdData, error: createErr } = await hostClient.rpc("create_trip_with_host", {
  p_title: "종강 제주 실환경 E2E",
  p_destination: "제주",
  p_start_date: tomorrow,
  p_end_date: endDate,
  p_nickname: "방장광재",
});
if (createErr || !createdData?.[0]) {
  throw new Error(`방 생성 실패: ${createErr?.message}`);
}
const tripId = createdData[0].trip_id;
const inviteCode = createdData[0].invite_code;

const { data: joinData, error: joinErr } = await memberClient.rpc("join_trip_by_code", {
  p_invite_code: inviteCode,
  p_nickname: "일행민수",
});
if (joinErr || !joinData?.[0]) {
  throw new Error(`초대 코드 참여 실패: ${joinErr?.message}`);
}

const { data: memberRows } = await hostClient
  .from("trip_members")
  .select("nickname, role")
  .eq("trip_id", tripId);

const hostEvents = [];
const memberEvents = [];
const hostCh = await subscribeTripChannel(hostClient, `e2e-host-${tripId}`, tripId, (t, e, r) =>
  hostEvents.push({ table: t, eventType: e, row: r })
);
const memberCh = await subscribeTripChannel(memberClient, `e2e-member-${tripId}`, tripId, (t, e, r) =>
  memberEvents.push({ table: t, eventType: e, row: r })
);

const { data: placeWoojin, error: p1Err } = await memberClient
  .from("places")
  .insert({
    trip_id: tripId,
    created_by: memberUid,
    creator_nickname: "일행민수",
    name: "우진해장국",
    category: "food",
    memo: "아침 해장",
    estimated_cost: 12000,
    preferred_day: 1,
  })
  .select("*")
  .single();
if (p1Err || !placeWoojin) throw new Error(`일행 장소 제안 실패: ${p1Err?.message}`);
await waitForEvent(
  () => hostEvents.some((e) => e.table === "places" && e.eventType === "INSERT" && e.row.id === placeWoojin.id),
  "host places INSERT"
);

const { data: placeSungsan, error: p2Err } = await hostClient
  .from("places")
  .insert({
    trip_id: tripId,
    created_by: hostUid,
    creator_nickname: "방장광재",
    name: "성산일출봉",
    category: "sightseeing",
    memo: "일출 산책",
    estimated_cost: 5000,
    preferred_day: 2,
  })
  .select("*")
  .single();
if (p2Err || !placeSungsan) throw new Error(`방장 장소 제안 실패: ${p2Err?.message}`);
await waitForEvent(
  () => memberEvents.some((e) => e.table === "places" && e.eventType === "INSERT" && e.row.id === placeSungsan.id),
  "member places INSERT"
);

await memberClient.from("votes").insert({ trip_id: tripId, place_id: placeWoojin.id, user_id: memberUid, value: 1 });
await memberClient.from("votes").insert({ trip_id: tripId, place_id: placeSungsan.id, user_id: memberUid, value: -1 });
await waitForEvent(
  () => hostEvents.filter((e) => e.table === "votes" && e.eventType === "INSERT").length >= 2,
  "host votes INSERT"
);

await hostClient.rpc("transition_place_status", { p_place_id: placeWoojin.id, p_next_status: "voting", p_confirmed_day: null });
await hostClient.rpc("transition_place_status", { p_place_id: placeWoojin.id, p_next_status: "confirmed", p_confirmed_day: 1 });
await waitForEvent(
  () => memberEvents.some((e) => e.table === "places" && e.eventType === "UPDATE" && e.row.id === placeWoojin.id && e.row.status === "confirmed"),
  "member confirmed UPDATE"
);

await hostClient.rpc("update_trip_settings", { p_trip_id: tripId, p_status: "locked" });
await waitForEvent(
  () => memberEvents.some((e) => e.table === "trips" && e.eventType === "UPDATE" && e.row.status === "locked"),
  "member locked UPDATE"
);
const { error: lockedInsertErr } = await memberClient.from("places").insert({
  trip_id: tripId,
  created_by: memberUid,
  creator_nickname: "일행민수",
  name: "잠금중시도",
  category: "etc",
  memo: "",
  estimated_cost: 0,
  preferred_day: null,
});
await hostClient.rpc("update_trip_settings", { p_trip_id: tripId, p_status: "planning" });

const { data: anonTrip } = await anonClient.from("trips").select("id, title").eq("id", tripId).maybeSingle();
const { error: anonInviteErr } = await anonClient.from("trip_invites").select("invite_code").eq("trip_id", tripId);
const { error: anonInsertErr } = await anonClient.from("places").insert({
  trip_id: tripId,
  created_by: hostUid,
  creator_nickname: "해커",
  name: "무단장소",
  category: "etc",
  memo: "",
  estimated_cost: 0,
  preferred_day: null,
});
const { data: strangerInvite } = await strangerClient.from("trip_invites").select("invite_code").eq("trip_id", tripId);
const { error: strangerInsertErr } = await strangerClient.from("places").insert({
  trip_id: tripId,
  created_by: hostUid,
  creator_nickname: "외부인",
  name: "무단장소2",
  category: "etc",
  memo: "",
  estimated_cost: 0,
  preferred_day: null,
});

const aiUnauthRes = await fetch(`${deployUrl}/api/ai-itinerary`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ tripId }),
});
const weatherRes = await fetch(
  `${deployUrl}/api/weather?destination=${encodeURIComponent("제주")}&startDate=${tomorrow}&endDate=${endDate}`
);
const weatherJson = await weatherRes.json();

const { data: tempPlace } = await memberClient
  .from("places")
  .insert({
    trip_id: tripId,
    created_by: memberUid,
    creator_nickname: "일행민수",
    name: "임시카페",
    category: "cafe",
    memo: "",
    estimated_cost: 0,
    preferred_day: null,
  })
  .select("*")
  .single();

const { data: memberOwnDel } = await memberClient.from("places").delete().eq("id", tempPlace.id).select("id");
const { data: memberStealDel } = await memberClient.from("places").delete().eq("id", placeSungsan.id).select("id");
const { data: hostCascadeDel, error: hostCascadeDelErr } = await hostClient
  .from("places")
  .delete()
  .eq("id", placeSungsan.id)
  .select("id");

await waitForEvent(
  () => memberEvents.some((e) => e.table === "places" && e.eventType === "DELETE" && e.row.id === placeSungsan.id),
  "member cascade DELETE"
);

await hostClient.removeChannel(hostCh);
await memberClient.removeChannel(memberCh);
await hostClient.realtime.disconnect();
await memberClient.realtime.disconnect();

console.log(
  JSON.stringify(
    {
      tripId,
      memberCount: memberRows?.length ?? 0,
      memberRoles: memberRows,
      realtimeHostReceivedEvents: hostEvents.length,
      realtimeMemberReceivedEvents: memberEvents.length,
      lockedMemberInsertBlocked: Boolean(lockedInsertErr),
      anonTripReadable: Boolean(anonTrip?.id === tripId),
      anonInviteBlockedCode: anonInviteErr?.code ?? null,
      anonInsertBlocked: Boolean(anonInsertErr),
      strangerInviteRows: strangerInvite?.length ?? -1,
      strangerInsertBlocked: Boolean(strangerInsertErr),
      deployAiUnauthStatus: aiUnauthRes.status,
      deployWeatherStatus: weatherRes.status,
      deployWeatherOk: weatherJson.ok,
      deployWeatherLocation: weatherJson.resolvedLocation,
      memberOwnDeleteCount: memberOwnDel?.length ?? 0,
      memberStealDeleteCount: memberStealDel?.length ?? 0,
      hostCascadeDeleteCount: hostCascadeDel?.length ?? 0,
      hostCascadeDeleteErr: hostCascadeDelErr?.message ?? null,
    },
    null,
    2
  )
);
process.exit(0);
