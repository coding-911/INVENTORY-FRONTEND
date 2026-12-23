import {
  Link as MuiLink,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  Box,
} from "@mui/material";
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import { DetailItem, DetailList } from "../common/DetailList";
import { formatDateTime, formatQuantityUnit } from "../common/lists";
import { serialLabel } from "../equipment/equipment";
import { reasonCodeLabel, signed, useTransaction, type LedgerLine } from "../inventory/inventory";
import {
  hasDifference,
  serialResultLabel,
  useStockCount,
  type StockCountLine,
} from "../inventory/stockCounts";
import { useLoan, type Loan } from "../loan/loans";
import { requestTypeLabel, targetPath, type ReviewRequest } from "./reviews";
import { RULED, RULED_ITEM } from "../common/SubjectBar";
import { TOUCH_LINKS } from "../../theme";

/**
 * S-90 승인 상세 맨 위의 "승인할 내용"(확인 종류는 "확인할 내용"). 대상 화면을 오가지 않고 판단하게 유형마다 대상 상세에서
 * 승인할 것만 보인다: 폐기는 처리할 줄과 사유, 발주 없이 입고는 입고 줄·업체·사유, 대여 출고는 대차 품목·업체·기한, 동급
 * 정산은 승인 대기 정산 줄(원래 제품 → 대체 제품), 실사 차이는 차이 있는 줄과 그 아래 시리얼 차이. 시리얼 변경은 요청
 * 요약의 "전 → 후"를 크게 보이고, 기한 변경은 이 요청이 확인할 기한 변경(대차 변경 이력)을 모두와 지금 기한을 보인다.
 * 대상을 못 읽으면(권한·삭제) 요약 한 줄로 물러선다. 대상 상세 조회는 대상 화면과 같은 캐시를 쓴다.
 */
export function ReviewTargetSummary({ review }: { review: ReviewRequest }) {
  const title = review.kind === "CONFIRM" ? "확인할 내용" : "승인할 내용";
  const to = targetPath(review.target);
  return (
    <Box
      component="section"
      aria-label={title}
      sx={{ ...RULED, ...RULED_ITEM, mb: 2, "& dl": { mb: 0 }, ...TOUCH_LINKS }}
    >
      <Typography variant="subtitle1" component="h3" sx={{ mb: 1, fontWeight: 600 }}>
        {title}
      </Typography>
      <Content review={review} />
      {to && (
        <MuiLink component={Link} to={to} variant="body2" sx={{ display: "inline-block", mt: 1.5 }}>
          대상 보기
        </MuiLink>
      )}
    </Box>
  );
}

function Content({ review }: { review: ReviewRequest }) {
  const type = review.target?.type;
  const id = review.target?.id;
  if (!id) return <Fallback review={review} />;
  switch (review.requestType) {
    case "DISPOSAL":
    case "UNPLANNED_RECEIPT":
      if (type === "STOCK_TRANSACTION") return <TransactionContent review={review} id={id} />;
      break;
    case "LOAN_OUT":
    case "EQUIVALENT_SETTLEMENT":
      if (type === "LOAN_DOCUMENT") return <LoanContent review={review} id={id} />;
      break;
    case "LOAN_DUE_CHANGE":
      if (type === "LOAN_DOCUMENT") return <DueChangeContent review={review} id={id} />;
      break;
    case "COUNT_DIFFERENCE":
      if (type === "STOCK_COUNT") return <CountContent review={review} id={id} />;
      break;
    case "SERIAL_CHANGE":
      return <ChangeText review={review} />;
  }
  return <Fallback review={review} />;
}

/** 대상을 못 읽었거나 보일 줄이 없을 때: 요청 요약 한 줄. */
function Fallback({ review, note }: { review: ReviewRequest; note?: string }) {
  return (
    <Stack spacing={0.5}>
      {note && (
        <Typography variant="body2" color="text.secondary">
          {note}
        </Typography>
      )}
      <Typography sx={{ overflowWrap: "anywhere" }}>
        {review.summary || requestTypeLabel(review.requestType)}
      </Typography>
    </Stack>
  );
}

const NOT_READ = "대상 내용을 불러오지 못해 요청 요약만 보입니다.";

function Loading() {
  return (
    <Stack spacing={1} aria-label="불러오는 중" aria-busy>
      <Skeleton variant="text" width={240} />
      <Skeleton variant="rounded" height={64} />
    </Stack>
  );
}

/** "전 → 후"가 든 요청 요약(시리얼 변경·기한 변경)을 크게. */
function ChangeText({ review }: { review: ReviewRequest }) {
  return (
    <Typography variant="h6" component="p" sx={{ overflowWrap: "anywhere" }}>
      {review.summary || requestTypeLabel(review.requestType)}
    </Typography>
  );
}

/** 코드(Item Code·시리얼·위치 코드)는 "-" 뒤에서만 줄을 바꾼다. 글자 중간에서 끊기면 다른 코드로 읽힌다. */
function Code({ children }: { children?: string | null }) {
  if (!children) return null;
  const parts = children.split("-");
  return (
    <span style={{ overflowWrap: "normal", wordBreak: "normal" }}>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 && (
            <>
              -<wbr />
            </>
          )}
        </Fragment>
      ))}
    </span>
  );
}

/** 코드와 이름: 코드는 "-" 뒤에서만, 이름은 어디서든 줄을 바꾼다. */
const named = (code: string | undefined | null, name: string | undefined | null) => (
  <>
    <Code>{code}</Code>
    {code && name ? " " : ""}
    {name}
  </>
);
const product = named;

/**
 * 표의 열. code(날짜 등)·number는 줄바꿈하지 않고(number는 오른쪽 맞춤), id(Item Code)는 "-" 뒤에서만, 나머지(제품명·
 * 사유 등)는 어디서든 줄바꿈해서 상세 칸(1280 폭에서 약 590px)에 가로 스크롤 없이 들어가게 한다. 칸 안의 코드는 `Code`로
 * 감싸 글자 중간에서 끊기지 않게 한다. decorative는 뜻 없는 칸(→)이라 세로로 놓을 때 감춘다.
 */
interface Column {
  label: string;
  kind?: "code" | "id" | "number" | "text" | "decorative";
}

interface SummaryRow {
  key: string | number;
  cells: ReactNode[];
  /** 그 줄 아래 한 줄로 보일 것(예: 실사의 시리얼 차이). 열로 두면 표가 넓어진다. */
  below?: ReactNode;
}

const CELL = {
  code: { whiteSpace: "nowrap" },
  id: {},
  number: { whiteSpace: "nowrap" },
  decorative: { whiteSpace: "nowrap", px: 0.5 },
  text: { overflowWrap: "anywhere", minWidth: 80 },
} as const;

/** 자리가 이보다 좁으면(한 단의 좁은 창) 줄마다 "열 이름 값"을 세로로 놓는다. */
const STACKED = "@container (max-width: 479.98px)";

function SummaryTable({
  label,
  columns,
  rows,
}: {
  label: string;
  columns: Column[];
  rows: SummaryRow[];
}) {
  const align = (c: Column) => (c.kind === "number" ? "right" : undefined);
  return (
    <TableContainer sx={{ containerType: "inline-size" }}>
      <Table
        size="small"
        aria-label={label}
        sx={{
          [STACKED]: {
            "& thead": { display: "none" },
            "& tbody, & tr": { display: "block" },
            "& tbody > tr": { py: 0.5, borderBottom: 1, borderColor: "divider" },
            "& tbody > tr.below-parent": { borderBottom: 0, pb: 0 },
            "& td": { display: "flex", gap: 1, border: 0, px: 0, py: 0.25, textAlign: "left" },
            "& td[data-label]::before": {
              content: "attr(data-label)",
              color: "text.secondary",
              flex: "0 0 6em",
            },
            "& td[aria-hidden]": { display: "none" },
          },
        }}
      >
        <TableHead>
          <TableRow>
            {columns.map((c, index) => (
              <TableCell
                key={index}
                align={align(c)}
                sx={c.kind === "id" ? CELL.code : CELL[c.kind ?? "text"]}
              >
                {c.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <Fragment key={row.key}>
              <TableRow
                className={row.below ? "below-parent" : undefined}
                sx={row.below ? { "& > td": { borderBottom: 0 } } : undefined}
              >
                {row.cells.map((cell, index) => {
                  const c = columns[index]!;
                  return (
                    <TableCell
                      key={index}
                      align={align(c)}
                      data-label={c.kind === "decorative" ? undefined : c.label}
                      aria-hidden={c.kind === "decorative" || undefined}
                      sx={CELL[c.kind ?? "text"]}
                    >
                      {c.kind === "id" && typeof cell === "string" ? <Code>{cell}</Code> : cell}
                    </TableCell>
                  );
                })}
              </TableRow>
              {row.below && (
                <TableRow>
                  <TableCell colSpan={columns.length} sx={{ pt: 0, overflowWrap: "anywhere" }}>
                    {row.below}
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** 폐기(처리할 줄·사유), 발주 없이 입고(입고한 줄·업체·사유). */
function TransactionContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useTransaction(id);
  if (query.isPending) return <Loading />;
  if (!query.data) return <Fallback review={review} note={NOT_READ} />;
  const t = query.data;
  const disposal = review.requestType === "DISPOSAL";
  return (
    <Stack spacing={1.5}>
      <LedgerLines label={disposal ? "폐기할 품목" : "입고한 품목"} lines={t.lines ?? []} />
      <DetailList label="요청 내용">
        {!disposal && <DetailItem label="업체">{t.counterpartyPartner?.partnerName}</DetailItem>}
        <DetailItem label="사유" wide>
          {t.reasonCode && `${reasonCodeLabel(t.reasonCode)} — `}
          {t.reason}
        </DetailItem>
      </DetailList>
    </Stack>
  );
}

function LedgerLines({ label, lines }: { label: string; lines: LedgerLine[] }) {
  return (
    <SummaryTable
      label={label}
      columns={[
        { label: "Item Code", kind: "id" },
        { label: "제품명" },
        { label: "수량", kind: "number" },
        { label: "시리얼" },
        { label: "위치" },
      ]}
      rows={lines.map((line) => ({
        key: line.id ?? line.lineNo ?? 0,
        cells: [
          line.itemCodeSnapshot ?? line.product?.itemCode,
          line.productNameSnapshot ?? line.product?.productName,
          // 폐기 줄은 음수로 오지만 "폐기할 수량"으로 읽힌다.
          formatQuantityUnit(Math.abs(line.quantityDelta ?? 0), line.product?.unit),
          line.equipment ? <Code>{serialLabel(line.equipment.serialNo)}</Code> : "",
          named(line.location?.locationCode, line.location?.locationName),
        ],
      }))}
    />
  );
}

/** 대여 출고(품목·업체·기한), 동급 모델 정산(승인 대기 정산 줄). */
function LoanContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useLoan(id);
  if (query.isPending) return <Loading />;
  if (!query.data) return <Fallback review={review} note={NOT_READ} />;
  const loan = query.data;
  if (review.requestType === "EQUIVALENT_SETTLEMENT") {
    return <EquivalentSettlements review={review} loan={loan} />;
  }
  return (
    <Stack spacing={1.5}>
      <DetailList label="요청 내용">
        <DetailItem label="업체">{loan.partner?.partnerName}</DetailItem>
        <DetailItem label="기한">{loan.dueDate ?? "없음"}</DetailItem>
        {loan.project && <DetailItem label="프로젝트">{loan.project.projectName}</DetailItem>}
      </DetailList>
      <SummaryTable
        label="대여할 품목"
        columns={[
          { label: "Item Code", kind: "id" },
          { label: "제품명" },
          { label: "수량", kind: "number" },
        ]}
        rows={(loan.lines ?? []).map((line) => ({
          key: line.id ?? line.lineNo ?? 0,
          cells: [
            line.product?.itemCode,
            line.product?.productName,
            formatQuantityUnit(line.quantity, line.product?.unit),
          ],
        }))}
      />
    </Stack>
  );
}

/**
 * 동급 모델 정산: 이 요청으로 만든 정산 줄(원래 제품 → 대체 제품). 처리가 끝난 요청도 정산 기록에 남은 요청 id로 찾는다.
 * 요청 id가 없는 옛 기록은 대기 중인 요청이면 승인 대기 줄로 보고, 아니면 요약으로 물러선다.
 */
function EquivalentSettlements({ review, loan }: { review: ReviewRequest; loan: Loan }) {
  const settlements = loan.settlements ?? [];
  const linked = settlements.filter((s) => !!review.id && s.reviewRequestId === review.id);
  const pending =
    linked.length > 0 || review.status !== "PENDING"
      ? linked
      : settlements.filter((s) => s.status === "PENDING_APPROVAL" && !s.reviewRequestId);
  if (pending.length === 0) return <Fallback review={review} />;
  const original = (lineNo: number | undefined) =>
    loan.lines?.find((line) => line.lineNo === lineNo)?.product;
  return (
    <Stack spacing={1.5}>
      <DetailList label="요청 내용">
        <DetailItem label="업체">{loan.partner?.partnerName}</DetailItem>
      </DetailList>
      <SummaryTable
        label={review.status === "PENDING" ? "승인할 정산" : "요청한 정산"}
        columns={[
          { label: "원래 제품" },
          { label: "", kind: "decorative" },
          { label: "대체 제품" },
          { label: "수량", kind: "number" },
          { label: "시리얼" },
        ]}
        rows={pending.map((s) => {
          const from = original(s.lineNo);
          return {
            key: s.id ?? "",
            cells: [
              product(from?.itemCode, from?.productName),
              "→",
              product(s.product?.itemCode, s.product?.productName),
              formatQuantityUnit(s.quantity, s.product?.unit),
              s.equipment ? <Code>{serialLabel(s.equipment.serialNo)}</Code> : "",
            ],
          };
        })}
      />
    </Stack>
  );
}

type LoanChange = NonNullable<Loan["changes"]>[number];

const time = (value: string | undefined) => (value ? Date.parse(value) : NaN);

/**
 * 이 확인 요청이 다루는 기한 변경. 요청은 변경마다 하나라, 요약의 "전 → 후"와 같은 변경 중 요청 시각에 가장 가까운 것이다
 * (서버 시계가 조금 달라도 맞게). 요약을 읽지 못하거나 같은 변경이 없으면 없다.
 */
function dueChange(review: ReviewRequest, changes: readonly LoanChange[]): LoanChange | undefined {
  const range = /기한 (\S+) → (\S+)$/.exec(review.summary ?? "");
  if (!range) return undefined;
  const requested = time(review.requestedAt);
  let found: LoanChange | undefined;
  let nearest = Infinity;
  for (const c of changes) {
    if (c.field !== "dueDate") continue;
    if ((c.oldValue ?? "없음") !== range[1] || c.newValue !== range[2]) continue;
    const gap = Math.abs(time(c.changedAt) - requested);
    if (found === undefined || gap < nearest) {
      nearest = gap;
      found = c;
    }
  }
  return found;
}

/**
 * 기한 변경: 요약의 "전 → 후"를 크게, 그 아래 그 변경의 사유·바꾼 사람과 지금 기한(확인 전에 또 바꿨으면 다르다). 대차를 못
 * 읽었으면 요약만.
 */
function DueChangeContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useLoan(id);
  if (query.isPending) {
    return (
      <Stack spacing={1}>
        <ChangeText review={review} />
        <Skeleton variant="text" width={240} />
      </Stack>
    );
  }
  const loan = query.data;
  if (!loan) return <ChangeText review={review} />;
  const change = dueChange(review, loan.changes ?? []);
  return (
    <Stack spacing={1.5}>
      <ChangeText review={review} />
      {change && (
        <DetailList label="기한 변경">
          <DetailItem label="사유" wide>
            {change.reason}
          </DetailItem>
          <DetailItem label="바꾼 사람">
            {[change.changedBy?.name, formatDateTime(change.changedAt)].filter(Boolean).join(" · ")}
          </DetailItem>
        </DetailList>
      )}
      <DetailList label="지금 대차">
        <DetailItem label="지금 기한">{loan.dueDate ?? "없음"}</DetailItem>
      </DetailList>
    </Stack>
  );
}

/** 실사 차이: 차이가 있는 품목과 어긋난 시리얼만. 시리얼 차이는 그 줄 아래 한 줄로. */
function CountContent({ review, id }: { review: ReviewRequest; id: string }) {
  const query = useStockCount(id);
  if (query.isPending) return <Loading />;
  if (!query.data) return <Fallback review={review} note={NOT_READ} />;
  const lines = (query.data.lines ?? []).filter(hasDifference);
  if (lines.length === 0) {
    return <Typography color="text.secondary">차이가 있는 품목이 없습니다.</Typography>;
  }
  return (
    <SummaryTable
      label="차이가 있는 품목"
      columns={[
        { label: "Item Code", kind: "id" },
        { label: "제품명" },
        { label: "위치" },
        { label: "장부", kind: "number" },
        { label: "실물", kind: "number" },
        { label: "차이", kind: "number" },
      ]}
      rows={lines.map((line) => {
        const serials = serialText(line);
        return {
          key: line.id ?? "",
          cells: [
            line.product?.itemCode,
            line.product?.productName,
            <Code key="location">{line.location?.locationCode}</Code>,
            formatQuantityUnit(line.bookQuantity, line.product?.unit),
            formatQuantityUnit(line.countedQuantity, line.product?.unit),
            signed(line.difference, line.product?.unit),
          ],
          below: serials ? <>시리얼 차이: {serials}</> : undefined,
        };
      })}
    />
  );
}

/** 어긋난 시리얼을 결과별로: "장부에만 있음 SN-1, SN-2 · 실물에만 있음 SN-3". */
function serialText(line: StockCountLine): ReactNode {
  const groups = new Map<string, string[]>();
  for (const s of line.serials ?? []) {
    if (s.result === "MATCHED") continue;
    const label = serialResultLabel(s.result);
    groups.set(label, [...(groups.get(label) ?? []), s.serialNo ?? ""]);
  }
  if (groups.size === 0) return null;
  return [...groups].map(([label, serials], index) => (
    <Fragment key={label}>
      {index > 0 && " · "}
      {label}{" "}
      {serials.map((serial, i) => (
        <Fragment key={i}>
          {i > 0 && ", "}
          <Code>{serial}</Code>
        </Fragment>
      ))}
    </Fragment>
  ));
}
