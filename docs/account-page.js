import {
  getSession, getPreferences, updatePreferences, getDeliveries, getConsents,
  saveConsents, withdrawNotificationConsent, logout, deleteAccount
} from "./account-client.js";
import { preparePushNotifications, enablePushNotifications, disablePushNotifications } from "./push-client.js";

const content = document.querySelector("#content");
const status = document.querySelector("#status");

function setStatus(message, error = false) {
  status.textContent = message;
  status.classList.toggle("error", error);
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(text, action, secondary = false) {
  const node = element("button", secondary ? "secondary" : "", text);
  node.type = "button";
  node.addEventListener("click", async () => {
    node.disabled = true;
    try { await action(); }
    catch (error) { setStatus(error?.message || "요청을 처리하지 못했습니다.", true); }
    finally { node.disabled = false; }
  });
  return node;
}
function deliveryStatusLabel(value) {
  const labels = {
    sent: "전송 완료",
    pending: "전송 대기",
    sending: "전송 중",
    failed: "전송 실패",
    cancelled: "전송 취소",
    skipped: "전송 취소"
  };
  return labels[value] || "상태 확인 중";
}
function formatDeliveryDate(value) {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Seoul"
  }).format(date);
}
function panel(title, description) {
  const box = element("section", "panel");
  box.append(element("h2", "", title));
  if (description) box.append(element("p", "muted", description));
  return box;
}
function check(labelText, checked = false, required = false) {
  const label = element("label", "check");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.required = required;
  label.append(input, element("span", "", labelText));
  return { label, input };
}
function showLogin() {
  content.replaceChildren();
  const box = panel("카카오 계정으로 로그인", "로그인 후 약관 동의와 개인 알림 설정을 진행할 수 있습니다.");
  box.append(element("p", "muted", "카카오 로그인은 같은 사이트 테스트 환경이 구성된 뒤에만 동작합니다."));
  box.append(element("p", "muted", "카카오 로그인 과정에서 계정 식별 정보가 처리됩니다. 아래 문서는 검토용 초안이며 실제 가입을 열기 전 최종 검토가 필요합니다."));
  const termsLink = element("a", "", "이용약관 초안 보기");
  termsLink.href = "./TERMS_DRAFT.md";
  const privacyLink = element("a", "", "개인정보 처리방침 초안 보기");
  privacyLink.href = "./PRIVACY_DRAFT.md";
  box.append(termsLink, element("span", "muted", " · "), privacyLink);
  const link = element("a", "button", "카카오 로그인 시작");
  link.href = "/auth/kakao/start";
  box.append(link);
  content.append(box);
  setStatus("로그인되어 있지 않습니다.");
}
function showConsent(notificationRenewal = false) {
  content.replaceChildren();
  const box = panel(
    notificationRenewal ? "최신 동의 확인" : "서비스 이용 동의",
    notificationRenewal ? "최신 문서를 다시 확인하고 알림 수신 여부를 선택해 주세요." : "필수 문서를 확인하고 동의해야 계정 설정을 이용할 수 있습니다."
  );
  const terms = check("이용약관에 동의합니다. (필수)", false, true);
  const privacy = check("개인정보 처리방침에 동의합니다. (필수)", false, true);
  const notifications = check("신상품·추첨·대회·공식 이벤트 알림 수신에 동의합니다. (선택)", false, false);
  const termsLink = element("a", "", "이용약관 초안 보기");
  termsLink.href = "./TERMS_DRAFT.md";
  const privacyLink = element("a", "", "개인정보 처리방침 초안 보기");
  privacyLink.href = "./PRIVACY_DRAFT.md";
  box.append(terms.label, termsLink, privacy.label, privacyLink, notifications.label);
  box.append(button("동의 내용 저장", async () => {
    if (!terms.input.checked || !privacy.input.checked) {
      setStatus("필수 항목 두 가지를 확인하고 동의해 주세요.", true);
      return;
    }
    await saveConsents({
      acceptTerms: true,
      acceptPrivacy: true,
      acceptNotifications: notifications.input.checked
    });
    await loadAccount();
    setStatus("동의 내용을 저장했어요.");
  }));
  content.append(box);
  setStatus(notificationRenewal ? "최신 약관과 개인정보 처리방침을 확인한 뒤 선택 항목을 결정해 주세요." : "필수 동의가 아직 완료되지 않았습니다.");
}
function showAccount(preferences, deliveries, consents) {
  content.replaceChildren();
  const settings = panel("알림 설정", "받고 싶은 소식 종류를 선택하세요.");
  const all = check("전체 알림 받기", Boolean(preferences.notifications_enabled));
  const products = check("카드 신상품 소식", Boolean(preferences.product_enabled));
  const raffles = check("추첨·응모 소식", Boolean(preferences.raffle_enabled));
  const tournaments = check("카드 대회 소식", Boolean(preferences.tournament_enabled));
  const officialEvents = check("포켓몬 공식 이벤트 소식", Boolean(preferences.official_event_enabled));
  settings.append(all.label, products.label, raffles.label, tournaments.label, officialEvents.label);
  all.input.addEventListener("change", () => {
    if (!all.input.checked) {
      products.input.checked = false;
      raffles.input.checked = false;
      tournaments.input.checked = false;
      officialEvents.input.checked = false;
    }
  });
  settings.append(button("알림 설정 저장", async () => {
    await updatePreferences({
      notifications_enabled: all.input.checked,
      product_enabled: products.input.checked,
      raffle_enabled: raffles.input.checked,
      tournament_enabled: tournaments.input.checked,
      official_event_enabled: officialEvents.input.checked
    });
    await loadAccount();
    setStatus("알림 설정을 저장했어요.");
  }));
  const notificationConsent = consents.find(item => item.document_type === "notification");
  const push = panel("이 기기에서 브라우저 알림 받기", "브라우저 권한은 사용자가 직접 버튼을 누른 경우에만 요청됩니다.");
  if (!notificationConsent || notificationConsent.withdrawn_at) {
    push.append(element("p", "muted", "브라우저 알림을 받으려면 별도의 선택 동의가 필요합니다."));
  } else {
    push.append(element("p", "muted", "알림 동의가 최신 버전인지 다시 확인하려면 아래에서 동의를 갱신할 수 있습니다."));
  }
  const termsLink = element("a", "", "이용약관 확인");
  termsLink.href = "./TERMS_DRAFT.md";
  const privacyLink = element("a", "", "개인정보 처리방침 확인");
  privacyLink.href = "./PRIVACY_DRAFT.md";
  push.append(termsLink, element("span", "muted", " · "), privacyLink);
  push.append(button("알림 수신 동의 다시 확인", async () => {
    showConsent(true);
  }, true));
  const prepare = button("1단계 · 서버 동의 확인", async () => {
    await preparePushNotifications();
    enable.disabled = false;
    setStatus("확인 완료. 다음 버튼을 직접 눌러 브라우저 권한을 요청할 수 있어요.");
  });
  prepare.disabled = !notificationConsent || Boolean(notificationConsent.withdrawn_at) || !preferences.notifications_enabled;
  const enable = button("2단계 · 브라우저 알림 켜기", async () => {
    await enablePushNotifications();
    enable.disabled = true;
    setStatus("이 기기의 브라우저 알림을 켰어요.");
  });
  enable.disabled = true;
  push.append(prepare, enable, button("이 기기 알림 해제", async () => {
    await disablePushNotifications();
    enable.disabled = true;
    setStatus("이 기기의 브라우저 알림을 해제했어요.");
  }, true));
  const history = panel("최근 알림 기록", "이 계정에 연결된 최근 처리 기록입니다.");
  if (!deliveries.length) history.append(element("p", "empty", "아직 알림 기록이 없습니다."));
  else {
    const list = element("ul", "list");
    for (const item of deliveries.slice(0, 20)) {
      const row = element("li", "", item.title || "제목 없는 소식");
      const dateLabel = formatDeliveryDate(item.sent_at || item.created_at);
      const detail = [({ product: "신상품", raffle: "추첨·응모", tournament: "카드 대회", official_event: "공식 이벤트" }[item.category || item.kind] || "기타 소식"), deliveryStatusLabel(item.status), dateLabel].filter(Boolean).join(" · ");
      row.append(element("div", "muted", detail));
      list.append(row);
    }
    history.append(list);
  }
  const account = panel("계정", "로그아웃하면 이 브라우저의 준비된 알림 권한 확인도 초기화됩니다.");
  account.append(button("로그아웃", async () => {
    await logout();
    showLogin();
  }, true));
  account.append(button("회원 탈퇴", async () => {
    const confirmed = window.confirm("회원 탈퇴 시 이 계정의 설정과 알림 기록이 삭제됩니다. 계속할까요?");
    if (!confirmed) return;
    await disablePushNotifications();
    await deleteAccount();
    showLogin();
    setStatus("회원 탈퇴가 완료되었습니다.");
  }, true));
  account.append(button("알림 동의 철회", async () => {
    await withdrawNotificationConsent();
    let localCleanupFailed = false;
    try {
      await disablePushNotifications();
    } catch {
      localCleanupFailed = true;
    }
    await loadAccount();
    setStatus(localCleanupFailed
      ? "서버 알림 동의는 철회했지만 이 브라우저의 구독을 정리하지 못했습니다. 연결을 확인한 뒤 다시 해제해 주세요."
      : "알림 동의를 철회하고 이 브라우저의 구독도 해제했어요.");
  }, true));
  content.append(settings, push, history, account);
  setStatus("로그인되었습니다. 설정은 이 계정에만 적용됩니다.");
}
async function loadAccount() {
  content.replaceChildren();
  setStatus("계정 정보를 불러오고 있어요.");
  const session = await getSession();
  if (!session.authenticated) return showLogin();
  if (!session.required_consents_accepted) return showConsent();
  const [preferenceResult, deliveryResult, consentResult] = await Promise.all([
    getPreferences(), getDeliveries(20), getConsents()
  ]);
  showAccount(preferenceResult.preferences, deliveryResult.deliveries || [], consentResult.consents || []);
}
loadAccount().catch(error => setStatus(error?.message || "계정 정보를 불러오지 못했습니다.", true));
