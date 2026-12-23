import {
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListItemText,
  MenuItem,
  Select,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { SearchSelect } from "../common/SearchSelect";
import { useCan } from "../../auth/can";
import { useMe } from "../../auth/me";
import { StatusChip } from "../common/DetailList";
import { FilterBar, ListPager, ListTotal, useLastPageWhenGone } from "../common/ListTable";
import {
  clearedSearch,
  DEFAULT_PAGE_SIZE,
  formatDateTime,
  hasFilters,
  nextSearch,
} from "../common/lists";
import { PageHeader } from "../common/PageHeader";
import { QueryNotice } from "../common/QueryState";
import { nextAfter, QueuePane } from "../common/QueuePane";
import { ReviewDetail } from "./ReviewDetail";
import {
  REQUEST_TYPES,
  requestLine,
  REVIEW_KINDS,
  REVIEW_STATUSES,
  reviewListQuery,
  REVIEWS_PATH,
  reviewKindLabel,
  reviewStatusLabel,
  reviewStateLabel,
  reviewStateTone,
  reviewsTitle,
  toReviewQuery,
  useCachedReview,
  useReviewCounts,
  useReviewList,
  type ReviewQuery,
  type ReviewRequest,
  type ReviewStatus,
} from "./reviews";
import { Tag } from "../common/Tag";

/** 대기함 위 보기 전환(APPROVE만): 승인 요청 | 사후 확인 | 내 요청. 주소의 view. */
type View = "approval" | "confirm" | "mine";
const VIEWS: { value: View; label: string }[] = [
  // 처리 버튼 "승인"과 겹치지 않게 요청 구분 이름("승인 요청")을 쓴다.
  { value: "approval", label: reviewKindLabel("APPROVAL") },
  { value: "confirm", label: reviewKindLabel("CONFIRM") },
  { value: "mine", label: "내 요청" },
];

/** 승인을 받아야 반영되는 요청 유형(백엔드 ReviewRequest). 나머지는 사후 확인이다. */
const APPROVAL_TYPES = new Set([
  "DISPOSAL",
  "LOAN_OUT",
  "EQUIVALENT_SETTLEMENT",
  "COUNT_DIFFERENCE",
]);
const ALL_STATUSES = REVIEW_STATUSES.map((s) => s.value);

/** 요청 유형이 그 구분(승인·사후 확인)에 드는지. 구분을 정하지 않았으면 다 든다. */
function fitsKind(requestType: string, kind: string | undefined): boolean {
  if (!kind) return true;
  return APPROVAL_TYPES.has(requestType) === (kind === "APPROVAL");
}

/** 보기의 구분. "내 요청"은 보기를 바꿀 때 구분 필터를 풀므로 정하지 않는다. */
function kindOfView(view: View): string | undefined {
  if (view === "approval") return "APPROVAL";
  if (view === "confirm") return "CONFIRM";
  return undefined;
}

const SORTS = [
  { value: "requestedAt,asc", label: "오래된 요청부터" },
  { value: "requestedAt,desc", label: "최근 요청부터" },
  { value: "decidedAt,desc", label: "최근 처리부터" },
];

/**
 * 고른 보기. 주소에 view가 없으면 옛 주소의 mine·kind, 요청 유형 필터, 연 요청의 구분 순으로 정한다. 그래서 알림·홈에서
 * 사후 확인 요청을 열면 왼쪽에 사후 확인 대기열이 보인다.
 */
function viewOf(search: URLSearchParams, selected: ReviewRequest | undefined): View {
  const view = search.get("view");
  if (view === "approval" || view === "confirm" || view === "mine") return view;
  if (search.get("mine") === "true") return "mine";
  const requestType = search.get("requestType");
  const kind =
    search.get("kind") ??
    (requestType ? (APPROVAL_TYPES.has(requestType) ? "APPROVAL" : "CONFIRM") : selected?.kind);
  return kind === "CONFIRM" ? "confirm" : "approval";
}

/**
 * S-90 승인·확인 대기함 (기능별 가이드 O1). 왼쪽 좁은 목록에서 고르면 오른쪽에 상세가 열리고, 처리하면 같은 목록의 다음 건이
 * 열린다(QueuePane). 주소는 목록 /admin/review, 고른 건 /admin/review/{id}이고 필터는 쿼리로 남는다.
 *
 * APPROVE 권한자: 위 보기 전환 "승인 요청 N | 사후 확인 N | 내 요청 N"(이름은 요청 구분 `reviewKindLabel`). 앞의 둘은 대기 중인 것을 오래된 순으로 본다.
 * 고른 승인자가 나인 요청은 줄에 "나에게"를 단다(처리는 APPROVE 권한자 누구나 하므로 걸러 두지 않는다).
 * APPROVE가 없으면 서버가 자기가 낸 요청만 주므로 "내 요청"으로 보이고, 끝난 요청도 보이게 상태 전체를 최근 순으로 본다.
 * "내 요청" 보기도 같다.
 */
export function ReviewListScreen() {
  const { id } = useParams();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // decided: 처리한 뒤 옮겨 온 것(다음 건의 제목, 남은 건이 없으면 목록으로 포커스를 옮긴다).
  // shown: 한 단에서 상세의 "← 목록"으로 돌아온 것(방금 본 줄을 보이고 그 줄로 포커스를 옮긴다).
  const location = useLocation();
  const state = location.state as { decided?: boolean; shown?: string } | null;
  const afterDecision = state?.decided === true;
  const canApprove = useCan("APPROVE");
  const me = useMe().data;
  // 상세가 읽어 온 요청(같은 캐시). 보기를 정하는 데만 쓰고 여기서 따로 읽지 않는다.
  const selected = useCachedReview(id);
  const view = viewOf(search, selected);
  const requester = !canApprove || view === "mine";
  const counts = useReviewCounts();

  const base = toReviewQuery(search);
  const statuses: ReviewStatus[] = base.status?.length
    ? base.status
    : requester
      ? ALL_STATUSES
      : ["PENDING"];
  const sort = search.get("sort") ?? (requester ? "requestedAt,desc" : "requestedAt,asc");
  const kind = requester ? base.kind : view === "confirm" ? "CONFIRM" : "APPROVAL";
  const query: ReviewQuery = {
    ...base,
    // 고르지 않았으면 대기만(서버 기본값). 요청자 보기는 끝난 요청도 본다.
    status: base.status?.length ? base.status : requester ? ALL_STATUSES : undefined,
    kind,
    // 구분에 들지 않는 요청 유형(옛 주소 등)은 늘 0건이라 쓰지 않는다.
    requestType:
      base.requestType && fitsKind(base.requestType, kind) ? base.requestType : undefined,
    mine: canApprove && view === "mine" ? true : undefined,
    assignedToMe: requester ? undefined : base.assignedToMe,
    sort: [sort],
  };
  const list = useReviewList(query);
  const items = list.data?.items ?? [];
  const typeOptions = REQUEST_TYPES.filter((t) => fitsKind(t.value, kind));
  const pagination = {
    count: list.data?.totalCount ?? 0,
    page: query.page ?? 1,
    size: query.size ?? DEFAULT_PAGE_SIZE,
    onChange: (changes: { page?: string; size?: string }) => update(changes, !!changes.page),
  };
  // 보던 쪽의 마지막 건을 처리해(다른 승인자가 처리해도) 쪽이 없어지면 마지막 쪽으로 옮긴다.
  // 처리한 뒤 다른 건으로 옮기는 중이면(그 주소를 그리기 전에 지금 쪽을 다시 읽어 빈 쪽이 되어도) 쪽을 옮기지 않는다.
  // 옮기면 옛 주소로 바꿔 써서 옮겨 간 곳의 쪽·포커스 표시를 지운다.
  const [leftFrom, setLeftFrom] = useState<string>();
  const pastEnd = useLastPageWhenGone({
    query: list,
    rowCount: items.length,
    pagination: leftFrom === location.key ? undefined : pagination,
  });
  const pendingOnly = statuses.length === 1 && statuses[0] === "PENDING";
  // 줄·다음 건 주소에는 보기를 적어 둔다(연 요청에 따라 보기가 바뀌지 않게).
  const kept = canApprove ? nextSearch(search, { view }, true) : search;
  const listTo = { pathname: REVIEWS_PATH, search: kept.toString() };
  const detailTo = (next: string) => ({
    pathname: `${REVIEWS_PATH}/${next}`,
    search: kept.toString(),
  });

  function update(changes: Record<string, string | string[] | undefined>, keepPage = false) {
    setSearch(nextSearch(search, changes, keepPage));
  }

  /**
   * 처리한 요청이 대기 목록에서 빠지므로 다음 건(마지막이면 앞 건)을 연다. 이 쪽에 남은 건이 없고 앞 쪽이 있으면 앞 쪽을
   * 읽어 그 마지막 건을 열고 주소의 쪽도 앞 쪽으로 바꾼다(남은 건이 정말 없을 때만 목록으로). 끝난 것도 보는 목록이면 그
   * 자리에 둔다. 다른 곳으로 옮겼는지 돌려준다(옮기지 않았으면 상세가 제목으로 포커스를 옮긴다).
   */
  async function decided(decidedId: string): Promise<boolean> {
    if (!pendingOnly) return false;
    const after = { state: { decided: true } };
    setLeftFrom(location.key);
    const next = nextAfter(
      items.map((r) => r.id ?? ""),
      decidedId,
    );
    if (next) {
      void navigate(detailTo(next), after);
      return true;
    }
    const page = query.page ?? 1;
    if (page > 1) {
      const previous = await queryClient
        // 처리 뒤 한 번만 묻는다(실패하면 다시 시도하지 않고 바로 목록으로).
        .fetchQuery({ ...reviewListQuery({ ...query, page: page - 1 }), retry: false })
        .catch(() => undefined);
      const last = previous?.items?.at(-1)?.id;
      if (last) {
        const at = nextSearch(kept, { page: String(page - 1) }, true);
        void navigate({ pathname: `${REVIEWS_PATH}/${last}`, search: at.toString() }, after);
        return true;
      }
    }
    void navigate(listTo, after);
    return true;
  }

  const counted = (v: View) => {
    const n = counts[v];
    const label = VIEWS.find((x) => x.value === v)!.label;
    return n === undefined ? label : `${label} ${n.toLocaleString("ko-KR")}`;
  };

  // 자리가 좁아 상세만 보일 때는 목록 위 보기·필터도 감춘다(상세의 "← 목록"으로 돌아간다).
  const listOnly = id ? { "@container (max-width: 899.98px)": { display: "none" } } : undefined;

  return (
    <Box sx={{ containerType: "inline-size" }}>
      <PageHeader
        title={reviewsTitle(canApprove)}
        views={
          canApprove && (
            <Box sx={listOnly}>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={view}
                aria-label="보기"
                onChange={(_, next: View | null) => {
                  if (!next) return;
                  // 다른 대기열로 가면 보던 요청은 그 목록에 없으므로 고른 것을 푼다. 새 구분에 들지 않는 요청 유형 필터도 푼다.
                  const type = search.get("requestType");
                  void navigate({
                    pathname: REVIEWS_PATH,
                    search: nextSearch(search, {
                      view: next,
                      kind: undefined,
                      mine: undefined,
                      requestType: type && fitsKind(type, kindOfView(next)) ? type : undefined,
                    }).toString(),
                  });
                }}
              >
                {VIEWS.map((v) => (
                  <ToggleButton key={v.value} value={v.value}>
                    {counted(v.value)}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            </Box>
          )
        }
      />
      <Box sx={listOnly}>
        <FilterBar
          onClear={hasFilters(search) ? () => setSearch(clearedSearch(search)) : undefined}
        >
          <FormControl sx={{ minWidth: 160, maxWidth: 320 }}>
            <InputLabel id="review-status-filter">상태</InputLabel>
            <Select<string[]>
              multiple
              labelId="review-status-filter"
              label="상태"
              value={statuses}
              onChange={(e) => {
                const value = e.target.value;
                update({ status: typeof value === "string" ? value.split(",") : value });
              }}
              renderValue={(values) =>
                values.length === ALL_STATUSES.length
                  ? "전체"
                  : values.map(reviewStatusLabel).join(", ")
              }
            >
              {REVIEW_STATUSES.map((s) => (
                <MenuItem key={s.value} value={s.value}>
                  <Checkbox size="small" checked={statuses.includes(s.value)} />
                  <ListItemText primary={s.label} />
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {requester && (
            <FormControl sx={{ minWidth: 130 }}>
              <InputLabel id="review-kind-filter">구분</InputLabel>
              <Select
                labelId="review-kind-filter"
                label="구분"
                value={query.kind ?? ""}
                onChange={(e) => {
                  const next = e.target.value || undefined;
                  const type = query.requestType;
                  update({
                    kind: next,
                    requestType: type && fitsKind(type, next) ? type : undefined,
                  });
                }}
              >
                <MenuItem value="">전체</MenuItem>
                {REVIEW_KINDS.map((k) => (
                  <MenuItem key={k.value} value={k.value}>
                    {k.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          <SearchSelect
            label="요청 유형"
            emptyLabel="전체"
            options={typeOptions}
            value={query.requestType ?? ""}
            onChange={(value) => update({ requestType: value || undefined })}
            sx={{ minWidth: 220 }}
          />
          <FormControl sx={{ minWidth: 150 }}>
            <InputLabel id="review-sort">순서</InputLabel>
            <Select
              labelId="review-sort"
              label="순서"
              value={sort}
              onChange={(e) => update({ sort: e.target.value })}
            >
              {SORTS.map((s) => (
                <MenuItem key={s.value} value={s.value}>
                  {s.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {!requester && (
            <FormControlLabel
              label="나에게 온 요청만"
              control={
                <Checkbox
                  checked={query.assignedToMe === true}
                  onChange={(e) => update({ assignedToMe: e.target.checked ? "true" : undefined })}
                />
              }
            />
          )}
        </FilterBar>
        <QueryNotice query={list} />
        {list.data && <ListTotal count={list.data.totalCount ?? 0} />}
      </Box>
      <QueuePane
        label="승인·확인 요청 목록"
        items={items}
        getId={(r) => r.id ?? ""}
        rowTo={(r) => detailTo(r.id ?? "")}
        selectedId={id}
        renderRow={(r) => (
          <ReviewRow
            review={r}
            requester={requester}
            showStatus={!pendingOnly}
            toMe={!requester && !!me?.id && r.reviewer?.id === me.id}
          />
        )}
        renderDetail={(selectedId) => (
          <ReviewDetail
            key={selectedId}
            id={selectedId}
            listTo={listTo}
            onDecided={decided}
            focusTitle={afterDecision}
          />
        )}
        empty={
          list.isPending || pastEnd
            ? "불러오는 중…"
            : list.isError
              ? "목록을 불러오지 못했습니다."
              : pendingOnly && !requester
                ? "처리할 요청이 없습니다"
                : "조건에 맞는 요청이 없습니다."
        }
        listFooter={<ListPager {...pagination} />}
        focusList={afterDecision && !id}
        focusId={id ? undefined : state?.shown}
      />
    </Box>
  );
}

/**
 * 대기열 한 줄: 유형·요약, "요청한 사람 → 승인자"(요청자 보기는 승인자만)·요청한 때와 나를 고른 요청의 "나에게", 그 아래
 * 끝난 것도 보는 목록의 상태와 요청자 보기의 구분. 줄 전체가 링크라 안에 링크·버튼을 넣지 않는다.
 */
function ReviewRow({
  review: r,
  requester,
  showStatus,
  toMe,
}: {
  review: ReviewRequest;
  requester: boolean;
  showStatus: boolean;
  toMe: boolean;
}) {
  const line = requestLine(r);
  const reviewer = r.reviewer?.name ?? "승인 권한자";
  const who = requester ? `승인자 ${reviewer}` : `${r.requestedBy?.name ?? ""} → ${reviewer}`;
  return (
    <>
      <Typography variant="body2" noWrap title={line} sx={{ fontWeight: 500 }}>
        {line}
      </Typography>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
        <Typography
          variant="caption"
          color="text.secondary"
          component="div"
          noWrap
          sx={{ flexGrow: 1, minWidth: 0 }}
        >
          {who} · {formatDateTime(r.requestedAt)}
        </Typography>
        {toMe && <Tag strong label="나에게" />}
      </Stack>
      {(showStatus || requester) && (
        <Stack direction="row" spacing={1.5} sx={{ mt: 0.25, alignItems: "center" }}>
          {showStatus && <StatusChip label={reviewStateLabel(r)} tone={reviewStateTone(r)} />}
          {requester && <Tag label={reviewKindLabel(r.kind)} />}
        </Stack>
      )}
    </>
  );
}
