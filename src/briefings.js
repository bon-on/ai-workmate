import { ENGLISH_STUDY_MARKER, ENGLISH_STUDY_PROMPT } from "./english-study.js";

const MORNING_MARKER = "[AI_WORKMATE_MORNING_BRIEF_V1]";
const EVENING_MARKER = "[AI_WORKMATE_EVENING_BRIEF_V1]";
const WEEKLY_MARKER = "[AI_WORKMATE_WEEKLY_REVIEW_V1]";
const AI_TREND_MARKER = "[AI_WORKMATE_AI_TREND_BRIEF_V1]";
const DAILY_DISCOVERY_MARKER = "[AI_WORKMATE_DAILY_DISCOVERY_V1]";

export async function ensurePersonalBriefingSchedules({ schedules, config, now = new Date() }) {
  const chatId = config.defaultTelegramTargetChatId || config.allowedChatIds?.[0];
  const userId = config.allowedUserIds?.[0] || "system";
  if (!config.personalBriefingsEnabled) {
    // Off means no personal briefing is sent: remove existing ones in every chat (the target chat
    // may have changed since they were created) instead of leaving them scheduled.
    const markers = [MORNING_MARKER, EVENING_MARKER, WEEKLY_MARKER, AI_TREND_MARKER, DAILY_DISCOVERY_MARKER, ENGLISH_STUDY_MARKER];
    for (const row of schedules.list().filter((entry) => markers.some((marker) => entry.prompt.includes(marker)))) {
      await schedules.remove({ chatId: row.chatId, id: row.id });
    }
    return [];
  }
  if (!chatId) return [];
  // English study is a personal schedule too: its own switch turns it off, and off removes it.
  if (!config.englishStudyEnabled) {
    for (const disabled of schedules.list(chatId).filter((row) => row.prompt.includes(ENGLISH_STUDY_MARKER))) {
      await schedules.remove({ chatId, id: disabled.id });
    }
  }
  for (const obsolete of schedules.list(chatId).filter((row) => row.prompt.includes(DAILY_DISCOVERY_MARKER))) {
    await schedules.remove({ chatId, id: obsolete.id });
  }
  const definitions = [
    { marker: MORNING_MARKER, enabled: config.morningBriefEnabled !== false, hour: config.morningBriefHour, minute: config.morningBriefMinute, prompt: buildMorningBriefPrompt(config.personalLocation) },
    { marker: EVENING_MARKER, enabled: config.eveningBriefEnabled !== false, hour: config.eveningBriefHour, minute: config.eveningBriefMinute, prompt: buildEveningBriefPrompt(config.personalLocation) },
    { marker: WEEKLY_MARKER, enabled: config.weeklyReviewEnabled !== false, hour: config.weeklyReviewHour, minute: config.weeklyReviewMinute, weekday: 0, prompt: buildWeeklyReviewPrompt(config.personalLocation) },
    { marker: AI_TREND_MARKER, enabled: config.aiTrendBriefEnabled !== false, hour: config.aiTrendBriefHour, minute: config.aiTrendBriefMinute, prompt: buildAiTrendBriefPrompt() },
  ];
  if (config.englishStudyEnabled) {
    definitions.push({ marker: ENGLISH_STUDY_MARKER, enabled: true, hour: config.englishStudyHour, minute: config.englishStudyMinute, prompt: ENGLISH_STUDY_PROMPT });
  }
  // A briefing switched off on its own is removed from every chat, like the global switch.
  for (const definition of definitions.filter((row) => !row.enabled)) {
    for (const row of schedules.list().filter((entry) => entry.prompt.includes(definition.marker))) {
      await schedules.remove({ chatId: row.chatId, id: row.id });
    }
  }
  const created = [];
  for (const definition of definitions.filter((row) => row.enabled)) {
    const existing = schedules.list(chatId).find((row) => row.prompt.includes(definition.marker));
    if (existing) {
      if (existing.prompt !== definition.prompt && schedules.updatePrompt) {
        await schedules.updatePrompt(existing.id, definition.prompt);
      }
      const scheduled = new Date(existing.nextRunAt);
      if ((scheduled.getHours() !== definition.hour || scheduled.getMinutes() !== definition.minute) && schedules.reschedule) {
        await schedules.reschedule(existing.id, nextLocalTime(now, definition.hour, definition.minute, definition.weekday));
      }
      continue;
    }
    const nextRunAt = nextLocalTime(now, definition.hour, definition.minute, definition.weekday);
    created.push(await schedules.add({
      chatId,
      userId,
      workspaceAlias: config.workspaces.defaultAlias,
      prompt: definition.prompt,
      nextRunAt,
      intervalMs: definition.weekday === undefined ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000,
      weekdaysOnly: false,
    }));
  }
  return created;
}

export function buildMorningBriefPrompt(location = "서울") {
  return `${MORNING_MARKER}
역할: 사용자가 아침에 1분 안에 오늘의 행동을 결정하도록 돕는 개인 비서입니다.
성공 기준: 오늘 일정과 날씨를 놓치지 않고, 최근 브리핑과 겹치지 않는 구체적인 행동만 남깁니다.

아래 출력 형식을 그대로 따르세요. Markdown 제목 기호(#), 표, 서론, 맺음말은 사용하지 마세요. 전체는 1,300자 이내로 제한하세요.

☀️ 모닝 브리핑 · M월 D일 요일

🌦 날씨
• 하늘: 현재 위치 '${location}'의 날씨 상태(맑음·흐림 등)
• 현재: N°C (체감 N°C)
• 최고/최저: N°C / N°C
• 강수 확률: N%
• 우산, 복장, 폭염·한파 등 실제로 필요한 외출 조언 한 줄

📅 일정
• 오늘 Apple Calendar 일정을 시간순으로 최대 3개
• 충돌이나 준비물이 있을 때만 한 줄 추가. 일정이 없으면 '오늘 등록된 일정 없음' 한 줄만 표시

🎯 오늘의 초점
• 오늘 일정이나 개인 inbox를 근거로 가장 중요한 결과 하나와 10분 안에 시작할 첫 행동을 한 줄로 표시. 근거가 없으면 이 블록 전체를 생략

💡 오늘의 추천
• 오늘 실행할 가치가 큰 행동 1~2개만 각각 한 줄로 제안
• AI 활용, IT·개발, 맥미니 활용, 생산성, 건강, 가족·지인에게 연락하기, 취미, 현재 위치 '${location}'를 출발점으로 한 맛집·산책·나들이·행사 등 어떤 분야도 가능합니다.
• 매번 모든 분야를 채우지 말고 그날 가치 있는 것만 자유롭게 고르세요. 부담이 적은 추천과 새로운 시도를 적절히 섞으세요.
• 평일에는 집·회사에서 바로 하거나 평소 생활 동선 안에서 10~30분이면 가능한 행동을 우선하세요. 별도 이동이 필요한 공원·맛집·전시·근교 나들이는 가끔만 제안하고, 당일 실행보다 주말 후보가 적절하면 '주말 후보'로 표시하세요.
• 장소·행사·영업 여부처럼 변할 수 있는 추천은 웹에서 확인하고 짧은 링크를 붙이세요. 예약·구매·설치는 직접 실행하지 마세요.

최근 추천 이력에 있는 행동과 의미상 비슷한 제안은 표현만 바꿔 반복하지 마세요. 걷기·책 읽기·사진 정리·안부 연락 같은 일반 추천은 같은 종류를 7일에 한 번 이하로 제한하세요. 모닝과 전날 이브닝의 추천도 겹치지 않아야 합니다.

시스템·서비스 상태, n8n 상태, 디스크, 외장 SSD, Telegram 연결, 웹 감시, 일반 AI·개발 뉴스는 포함하지 마세요. 정오의 AI 트렌드 및 이브닝 브리핑과 같은 설명을 반복하지 말고, 모닝에는 실행 가능한 짧은 행동만 제시하세요. 확인되지 않은 내용은 추측하지 마세요. 외부 상태는 변경하지 마세요. 완성 후 형식, 길이, 중복, 근거를 스스로 점검하고 최종 브리핑만 출력하세요.`;
}

export function buildEveningBriefPrompt(location = "서울") {
  return `${EVENING_MARKER}
역할: 사용자가 2분 안에 내일을 준비하고 새로운 선택지를 발견하도록 돕는 개인 비서입니다.
성공 기준: 기록이 없는 섹션은 줄이고, 내일 준비와 최근에 없던 추천을 우선합니다.

아래 출력 형식을 그대로 따르세요. Markdown 제목 기호(#), 표, 서론, 맺음말은 사용하지 마세요. 전체는 1,300자 이내로 제한하세요.

🌙 이브닝 브리핑 · M월 D일 요일

✅ 오늘 정리
• 완료한 일, 미완료 inbox, 새 아이디어 중 의미 있는 내용만 최대 3개. 아무 기록도 없으면 이 블록 전체를 생략

📈 Trading dry-run
• 이 시스템은 국내 주식 모의매매이며 손익 통화는 항상 원화(KRW)입니다.
• 변화가 있으면 당일 손익을 소수점 없이 반올림해 '당일 손익 -344원'처럼 표시하고 주문·포지션 변화를 한 줄로 요약하세요. '통화 단위 미제공'이라고 쓰지 마세요.
• 손익·주문·포지션 변화가 모두 0이면 '변화 없음'으로만 표시. 매매는 실행하지 마세요.

📅 내일 일정
• Apple Calendar 일정을 시간순으로 최대 3개
• 내일 날씨를 고려한 복장·우산, 충돌, 준비물, 출발 시간이 실제로 필요할 때만 한 줄 추가. 일정이 없으면 '내일 등록된 일정 없음' 한 줄만 표시

🧭 내일과 가까운 시일의 제안
• 서로 다른 분야에서 실행할 행동 2~3개. 미완료 일, 일정 준비, AI·IT·개발, 맥미니 활용, 생산성, 생활, 건강, 가족·지인, 취미, 책·영상·문화, 현재 위치 '${location}'를 출발점으로 한 맛집·산책·전시·축제·나들이 중 가치 있는 분야만 선택
• 실용적인 추천과 뜻밖의 발견을 섞되 매번 모든 분야를 억지로 채우지 않기
• 내일이 평일이면 집·회사 또는 평소 생활 동선 안에서 10~30분이면 가능한 행동을 우선하고, 멀리 이동하는 장소 추천은 가끔만 '주말 후보'로 분리
• 장소·행사·영업 여부·비용처럼 변할 수 있는 내용은 웹에서 확인하고 공식 출처 링크와 예상 시간·비용을 짧게 표시

💭 짧은 회고
• 최근 이브닝 브리핑 2건에 회고 질문이 없을 때만 구체적으로 답할 수 있는 질문 하나. 그 외에는 이 블록 생략

최근 추천 이력에 있는 행동과 의미상 비슷한 제안은 표현만 바꿔 반복하지 마세요. 걷기·책 읽기·사진 정리·안부 연락 같은 일반 추천은 같은 종류를 7일에 한 번 이하로 제한하세요. 당일 모닝 추천과도 겹치지 않아야 합니다. 주 2~3회는 일반적인 습관 조언 대신 구체적인 도구·콘텐츠·장소 중 하나를 발견 항목으로 제시하세요.

시스템·서비스 상태, n8n 상태, 디스크, SSD, Telegram 연결, 웹 감시와 일반 뉴스는 포함하지 마세요. 확인되지 않은 내용은 추측하지 마세요. 외부 상태는 변경하지 마세요. 완성 후 형식, 길이, 중복, 근거를 스스로 점검하고 최종 브리핑만 출력하세요.`;
}

export function buildWeeklyReviewPrompt(location = "서울") {
  return `${WEEKLY_MARKER}
지난 7일을 돌아보고 다음 주를 선택하는 주간 리뷰를 한국어로 작성하세요. inbox, 완료 기록, 일정과 trading dry-run을 근거로 사용하세요.

웹 검색이나 외부 도구는 사용하지 마세요. 제공된 로컬 컨텍스트만 근거로 작성하고, 현재 운영 여부 확인이 필요한 특정 행사·매장·상품은 추천하지 마세요.

아래 출력 형식을 그대로 따르세요. Markdown 제목 기호(#), 표, 서론, 맺음말은 사용하지 마세요. 전체는 1,800자 이내로 제한하세요.

🗓 주간 리뷰 · M월 D일

🏁 이번 주
• 완료한 일, 기억할 일, 의미 있는 변화 최대 4개

🔁 보이는 패턴
• 반복해서 미룬 일, 관심과 시간 사용, 잘된 습관을 합쳐 최대 3개. 근거 없는 심리 해석은 하지 않기

🎯 다음 주 핵심
• 실제로 달성 가능한 목표 3개. 각 목표의 첫 행동을 함께 표시

💡 다음 주 추천
• AI·IT·맥미니 활용, 생활, 건강, 가족·지인, 취미, 현재 위치 '${location}'를 출발점으로 한 외출 중 서로 다른 분야에서 3~5개
• 평일 추천은 집·회사·생활 동선에서 10~30분 이내로 실행 가능한 것을 우선하고, 공원·맛집·전시·근교처럼 별도 이동이 필요한 제안은 주말 항목으로 구분
• 외출은 특정 행사나 영업 정보를 단정하지 않고 활동 종류와 후보 지역 수준으로만 제안하기

🧹 덜어낼 것
• 하지 않아도 되는 일이나 습관이 명확할 때만 최대 2개. 없으면 이 블록 생략

시스템·서비스 상태, n8n 상태, 디스크, SSD, Telegram 연결, 웹 감시, 장애 목록과 Trading 결과는 포함하지 마세요. 확인되지 않은 내용은 추측하지 마세요. 외부 상태는 변경하지 마세요.`;
}

export function buildAiTrendBriefPrompt() {
  return `${AI_TREND_MARKER}
개발자가 5분 안에 읽고 바로 써먹을 수 있는 AI 개발 레이더를 한국어로 작성하세요. 신규 모델·버전 출시 소식만 나열하지 말고, 지금 개발자들 사이에서 주목받는 AI 기술, 워크플로, 개발 방법을 중심에 두세요. 사용자는 Claude Code, Codex, Ollama, Node.js, Telegram 자동화와 항상 켜진 Mac mini로 개인 프로젝트를 만드는 개발자입니다. 이 환경에 적용할 수 있는 내용을 우선하되, 특정 회사나 제품에 치우치지 말고 같은 회사·제품 소식은 하루에 하나만 고르세요. 이미 보낸 항목 목록이 주어지면 그 사건, 같은 기법의 반복 소개, 같은 URL은 제외하세요.

웹에서 조사하세요. 검색은 서로 다른 주제로 최대 5회, 상세 페이지 열람은 최대 6개로 제한하세요.
• 릴리스는 최근 24시간을 우선하고 부족하면 최근 7일까지 봅니다. 공식 발표, 릴리스 노트, 공식 저장소로 확인하세요.
• 기술·워크플로는 최근 4주 안에 화제가 된 것을 고르세요. 예: 코딩 에이전트 운용법, 서브에이전트·멀티 에이전트 구성, MCP 서버와 도구 연결, 컨텍스트·프롬프트 설계, 평가(eval)와 관측, 로컬 LLM 활용, AI 코드 리뷰·테스트 자동화, RAG·메모리 설계, 비용 절감 기법. 엔지니어링 블로그, 공식 문서, GitHub 저장소, 발표 자료, 논문을 근거로 삼고, Hacker News 같은 커뮤니티 토론은 화제성 근거로만 쓰세요.
• 광고성 발표, 확인되지 않은 소문, 근거 없는 벤치마크 주장은 제외하세요.

아래 출력 형식을 그대로 따르세요. Markdown 제목 기호(#), 별표 강조, 표, 인라인 코드, [제목](주소) 형태의 Markdown 링크, 서론과 맺음말은 사용하지 마세요. 명령어나 설정은 평문으로 적으세요. 전체는 3,500자 이내로 제한하세요. 항목 제목에만 숫자 이모지(1️⃣, 2️⃣, 3️⃣ …)를 붙이고, 첫 항목부터 섹션을 넘어 1씩 이어서 매기세요. 아래 형식의 N️⃣은 그 자리 표시입니다. 항목 제목이 아닌 줄에는 숫자 이모지를 쓰지 마세요.

🤖 AI 트렌드
🧭 AI 개발 레이더 · M월 D일

🚀 릴리스·변경
N️⃣ 짧은 제목 · 발표일
• 변화: 무엇이 바뀌었는지 한 문장
• 영향: 내 개발 환경에 미치는 영향과 확인할 행동 한 문장
🔗 출처명: 원문 URL
(0~2개. 중요한 릴리스가 없으면 번호 없이 '• 오늘은 확인할 만한 릴리스 없음' 한 줄만 쓰세요.)

🔥 지금 뜨는 기술·워크플로
N️⃣ 기술·방법 이름 · 화제가 된 시기
• 핵심: 무엇이고 어떻게 동작하는지 1~2문장
• 왜 지금: 왜 주목받는지, 무엇을 해결하는지 한 문장
• 적용: 사용자의 환경에서 써먹는 구체적인 방법 한 문장
🔗 출처명: 원문 URL
(2개를 작성하세요.)

🛠 실전 개발 팁
N️⃣ 팁 제목
• 상황: 언제 쓰는지 한 문장
• 방법: 바로 따라 할 수 있는 단계 2~3개를 각각 '- '로 시작하는 줄로
🔗 출처명: 원문 URL
(1개. 위 기술·워크플로와 다른 주제로 고르세요.)

🧪 오늘의 15분 실험
• 위 내용 중 하나를 사용자 환경에서 시험하는 작은 실험과 완료 기준을 한 문장으로 제안

기사 게시일과 실제 사건 날짜가 다르면 실제 사건 날짜를 우선 표시하세요. URL은 원문 주소를 그대로 적고 링크 미리보기를 위한 긴 설명을 붙이지 마세요. 외부 상태를 변경하거나 가입·구매·설치하지 마세요.`;
}

export function buildDailyDiscoveryPrompt(location = "서울") {
  return `${DAILY_DISCOVERY_MARKER}
사용자에게 오늘 새롭게 추천할 것 3개를 한국어로 작성하세요. 사용자는 IT 개발자이며 현재 위치의 기준점은 '${location}'입니다. 추천 장소를 이 행정구역 안으로 한정하라는 뜻은 아니며, 이 위치에서의 이동 거리와 접근성을 판단하는 출발점으로만 사용하세요.
추천 범주는 개발 도구·작은 프로젝트·학습, 동네/근교의 장소·전시·축제·산책, 책·영상·문화, 건강·생활 아이디어 중 매일 다양하게 섞으세요.
실행일이 평일이면 집·회사에서 바로 하거나 평소 생활 동선 안에서 10~30분이면 가능한 추천을 우선하세요. 먼 공원, 별도 목적지의 맛집·전시, 근교 나들이처럼 이동이 필요한 추천은 매일 넣지 말고 가끔만 제시하며, 당일보다 주말이 적절하면 '주말 후보'로 명확히 표시하세요. 주말에는 이동 추천 비중을 늘려도 됩니다.
현재 운영 여부, 행사 날짜, 위치, 비용처럼 변할 수 있는 정보는 웹에서 확인하고 공식 출처 링크를 붙이세요. 방문 추천은 이동 거리나 예상 소요 시간을 함께 적으세요.
각 추천마다 '추천 이유 / 오늘 할 수 있는 가장 작은 행동 / 필요한 시간·비용'을 포함하고, 예약·구매·설치·외부 상태 변경은 직접 실행하지 마세요.
억지로 사용자의 기존 시스템과 연결하지 말고, 실용적인 것과 뜻밖의 발견을 함께 제시하세요.`;
}

function nextLocalTime(now, hour, minute, weekday) {
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (weekday === undefined) {
    if (next <= now) next.setDate(next.getDate() + 1);
    return next.toISOString();
  }
  let delta = (weekday - next.getDay() + 7) % 7;
  if (delta === 0 && next <= now) delta = 7;
  next.setDate(next.getDate() + delta);
  return next.toISOString();
}
