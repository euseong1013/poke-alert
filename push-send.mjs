import fs from "node:fs";
import path from "node:path";

const STATE = process.env.MONITOR_STATE || "data/state.json";
const API_ORIGIN = (process.env.PUSH_API_ORIGIN || "").replace(/\/+$/, "");
const SECRET = process.env.PUSH_DISPATCH_SECRET || "";

function clean(value, max) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function loadState() {
  if (!fs.existsSync(STATE)) return { pending: [] };
  const parsed = JSON.parse(fs.readFileSync(STATE, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      (parsed.pending !== undefined && !Array.isArray(parsed.pending))) {
    throw new Error("state.json 형식이 올바르지 않아 푸시 발송을 중단했어요.");
  }
  return { ...parsed, pending: parsed.pending || [] };
}

async function main() {
  if (!API_ORIGIN || SECRET.length < 32) {
    console.log("푸시 API 주소 또는 발송 Secret이 설정되지 않아 푸시 발송을 건너뜁니다.");
    return;
  }
  let origin;
  try {
    origin = new URL(API_ORIGIN);
    if (origin.protocol !== "https:" || origin.pathname !== "/" || origin.search || origin.hash) {
      throw new Error("invalid origin");
    }
  } catch {
    throw new Error("PUSH_API_ORIGIN은 경로 없는 HTTPS origin이어야 해요.");
  }

  const state = loadState();
  const pending = state.pending.filter(item =>
    item && typeof item === "object" &&
    ["new", "changed"].includes(item.type) &&
    ["product", "raffle", "tournament", "official_event"].includes(item.kind) &&
    typeof item.url === "string" && /^https?:\/\//.test(item.url) &&
    typeof item.title === "string" && item.title.trim()
  );

  let sent = 0, failed = 0;
  for (const item of pending) {
    const eventId = item.type + "|" + item.url + "|" + (item.to || "");
    const kind = item.kind;
    const labels = { product: "카드 신상품", raffle: "카드 추첨·응모", tournament: "포켓몬 카드 대회", official_event: "포켓몬 공식 이벤트" };
    const title = item.type === "changed" ? `${labels[kind]} 소식이 수정됐어요` : `${labels[kind]} 소식이 등록됐어요`;
    const date = clean(item.date || item.to || "", 40);
    const body = clean(item.title, 170) + (date ? " · " + date : "");
    try {
      const response = await fetch(origin.origin + "/api/push/dispatch", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + SECRET
        },
        body: JSON.stringify({
          eventId, kind, title, body, url: origin.origin + "/"
        }),
        signal: AbortSignal.timeout(20000)
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result || result.ok !== true) {
        failed++;
        console.warn("푸시 발송 요청 실패:", response.status, result?.error || "응답 오류");
      } else {
        sent++;
        console.log("푸시 발송 처리:", result.sent, "전송,", result.failed, "실패,", result.skipped, "중복 건너뜀");
      }
    } catch {
      failed++;
      console.warn("푸시 발송 서버에 연결하지 못했어요.");
    }
  }
  console.log("푸시 발송 요청 완료:", sent, "이벤트 처리,", failed, "요청 실패");
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
