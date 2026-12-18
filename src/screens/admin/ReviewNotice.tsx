import { Alert, Box, Link, Stack, type AlertColor } from "@mui/material";
import { Link as RouterLink } from "react-router";
import { useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { formatDateTime } from "../common/lists";
import { REVIEWS_PATH, requestTypeLabel, reviewClosed, type ReviewSummary } from "./reviews";

const SEVERITY: Record<NonNullable<ReviewSummary["status"]>, AlertColor> = {
  PENDING: "info",
  REJECTED: "warning",
  APPROVED: "success",
  CONFIRMED: "success",
};

/**
 * "폐기 반려됨 · 사유: … · 박승인 · 2026-12-01 15:04"처럼 상태와 누가·언제·왜를 한 줄로. 모르는 값은 뺀다. 요청자가 대상을
 * 지우거나 취소해 닫힌 요청(closed)은 반려가 아니므로 "요청 닫힘"으로 쓴다.
 */
function reviewNoticeText(r: ReviewSummary, closed: boolean): string {
  const confirm = r.kind === "CONFIRM";
  const parts: (string | undefined)[] = (() => {
    switch (r.status) {
      case "PENDING":
        return [
          confirm ? "사후 확인 대기" : "승인 대기",
          r.reviewer?.name && `${confirm ? "확인자" : "승인자"} ${r.reviewer.name}`,
        ];
      case "REJECTED":
        return [
          closed ? "요청 닫힘" : "반려됨",
          r.decisionReason && `사유: ${r.decisionReason}`,
          r.decidedBy?.name,
          r.decidedAt && formatDateTime(r.decidedAt),
        ];
      case "APPROVED":
        return ["승인됨", r.decidedAt && formatDateTime(r.decidedAt)];
      case "CONFIRMED":
        return ["확인됨", r.decidedAt && formatDateTime(r.decidedAt)];
      default:
        return [r.status];
    }
  })();
  const [state, ...rest] = parts.filter(Boolean);
  return [`${requestTypeLabel(r.requestType)} ${state ?? ""}`.trim(), ...rest].join(" · ");
}

/**
 * 대상 상세(처리·실사·대차) 위의 승인 요청 안내(공통 부품 "승인 요청 안내", U4-5). 서버가 대상 상세에 붙여 준 `reviews`
 * (요청 유형마다 가장 최근 것)를 한 줄씩 보인다. 승인 요청 상세는 `APPROVE`이거나 내가 낸 요청일 때만 열리므로(아니면
 * 404) 그때만 "승인 요청 보기" 링크를 단다. 요청이 없으면 아무것도 그리지 않는다.
 * follow는 대상 화면이 그 요청 줄 아래에 덧붙일 문장(다음에 할 일·재고 반영 여부)이다. 대상 화면은 같은 상태의 안내를
 * 따로 두지 않고 여기에 합친다(같은 상태 안내가 두 번 쌓이지 않게).
 * 반려된 요청 중 요청자가 대상을 지우거나 취소해 닫힌 것은 반려 색 없이 "요청 닫힘"으로 보인다. 기본은 결정한 사람이
 * 요청자 본인인지로 가리고(reviewClosed), 대상 화면이 자기 상태로 더 정확히 알면 closed로 정한다.
 */
export function ReviewNotice({
  reviews,
  follow,
  closed = reviewClosed,
}: {
  reviews: ReviewSummary[] | undefined;
  follow?: (review: ReviewSummary) => string | undefined;
  closed?: (review: ReviewSummary) => boolean;
}) {
  const canApprove = useCan("APPROVE");
  const myId = useMe().data?.id;
  if (!reviews?.length) return null;
  return (
    <Stack spacing={1} sx={{ mb: 2 }}>
      {reviews.map((r, index) => {
        const linkable = !!r.id && (canApprove || (!!myId && r.requestedBy?.id === myId));
        const next = follow?.(r);
        const isClosed = r.status === "REJECTED" && closed(r);
        const severity = isClosed ? "info" : r.status ? SEVERITY[r.status] : "info";
        return (
          <Alert key={r.id ?? index} severity={severity}>
            {reviewNoticeText(r, isClosed)}
            {linkable && (
              <>
                {" "}
                <Link component={RouterLink} to={`${REVIEWS_PATH}/${r.id}`}>
                  승인 요청 보기
                </Link>
              </>
            )}
            {next && (
              <Box component="span" sx={{ display: "block" }}>
                {next}
              </Box>
            )}
          </Alert>
        );
      })}
    </Stack>
  );
}
