// =====================================================================
// 위험 점수 설정 (가중치는 모두 이 파일 한 곳에서 관리합니다)
// ---------------------------------------------------------------------
// - 이 파일은 브라우저(js/)와 Supabase Edge Function 양쪽에서 함께 씁니다.
// - 숫자를 바꾸면 화면의 점수 계산과 서버(관찰 메모 분석 후 재계산)가
//   같은 기준을 따릅니다. 바꾼 뒤에는 Edge Function 을 다시 배포하세요.
// - 점수는 AI 가 아니라 아래 규칙으로만 계산됩니다(설명 가능성).
// =====================================================================

export const RISK_CONFIG = {
  // 사용량 "기준값" = 최신 달 직전 N개월 평균
  baselineMonths: 3,

  // 전기 사용량 급감: (기준 - 최신) / 기준 이 클수록 높은 점수
  electricity: {
    label: "전기 사용량 급감",
    steps: [
      { minDrop: 0.5, points: 25 },
      { minDrop: 0.3, points: 15 },
      { minDrop: 0.15, points: 7 },
    ],
  },

  // 수도 사용량 급감
  water: {
    label: "수도 사용량 급감",
    steps: [
      { minDrop: 0.5, points: 20 },
      { minDrop: 0.3, points: 12 },
      { minDrop: 0.15, points: 5 },
    ],
  },

  // 공과금 체납: 항목별 체납 개월 수 합계 × perMonth, 2개 항목 이상이면 가산
  arrears: {
    label: "공과금 체납",
    perMonth: 4,
    multiItemBonus: 4,
    max: 20,
  },

  // 관찰 신호: 최근 windowDays 일 이내 관찰 메모의 심각도 점수 × 시간 감쇠
  observation: {
    label: "이웃 관찰 신호",
    windowDays: 30,
    severityPoints: { 1: 4, 2: 9, 3: 15 }, // 1=낮음 2=보통 3=높음
    decay: [
      { maxDays: 7, factor: 1.0 },
      { maxDays: 14, factor: 0.7 },
      { maxDays: 30, factor: 0.4 },
    ],
    max: 30,
  },

  // 연락 두절: 최근 windowDays 일 이내 '연락 안 됨' 신호가 있으면 가산
  noContact: {
    label: "연락 두절",
    windowDays: 14,
    points: 10,
  },

  // 고령 1인 가구 가산
  age: {
    label: "고령 1인 가구",
    minAge: 75,
    points: 5,
  },

  // 단계 기준 (위에서부터 먼저 맞는 단계)
  levels: [
    { key: "high", label: "고위험", min: 60 },
    { key: "caution", label: "주의", min: 35 },
    { key: "watch", label: "관찰", min: 15 },
    { key: "stable", label: "안정", min: 0 },
  ],
};

// 관찰 신호 종류 (빠른 체크 버튼 4개 + AI 가 찾아낼 수 있는 추가 신호)
export const SIGNAL_TYPES = {
  mail_piled: { label: "우유·택배 쌓임", defaultSeverity: 2 },
  not_seen: { label: "며칠째 안 보임", defaultSeverity: 2 },
  health: { label: "건강 이상 보임", defaultSeverity: 2 },
  no_contact: { label: "연락 안 됨", defaultSeverity: 2 },
  odor: { label: "이상한 냄새", defaultSeverity: 3 },
  hygiene: { label: "주거·위생 악화", defaultSeverity: 1 },
  mental: { label: "우울·무기력", defaultSeverity: 2 },
  financial: { label: "경제적 어려움", defaultSeverity: 1 },
  alcohol: { label: "잦은 음주", defaultSeverity: 1 },
  other: { label: "기타", defaultSeverity: 1 },
};

// 관찰자 화면의 빠른 체크 버튼
export const QUICK_CHECKS = ["mail_piled", "not_seen", "health", "no_contact"];
