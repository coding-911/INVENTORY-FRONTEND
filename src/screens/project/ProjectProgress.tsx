import {
  Alert,
  Button,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Can } from "../../auth/can";
import { ALLOCATIONS_PATH } from "../allocation/allocations";
import { StatusChip } from "../common/DetailList";
import { GLOSSARY } from "../common/glossary";
import { HintLabel } from "../common/HintLabel";
import { LongCell } from "../common/ListTable";
import { formatQuantity } from "../common/lists";
import { QueryNotice } from "../common/QueryState";
import { DELIVERIES_PATH } from "../delivery/deliveries";
import { productLabel } from "../product/ProductPicker";
import { PRODUCTS_PATH } from "../product/products";
import {
  documentsOf,
  PROGRESS_STATE_HELP,
  progressStateChip,
  TRADE_DOCUMENT_NEW_PATH,
  TRADE_DOCUMENTS_PATH,
  type ProgressItem,
  type Project,
  type ProjectProgress as Progress,
} from "./projects";

/**
 * 열 이름과 뜻. 숫자의 계산 기준은 API "프로젝트 진행"과 같다(매출·발주는 이미 마감을 뺀 수량, 남은 납품 = 매출 − 납품).
 * 결론인 확인 칩은 제품 바로 뒤에 두어 태블릿 폭(본문 약 750px)에서도 가로로 밀지 않고 보인다.
 */
const COLUMNS: { label: string; hint?: string; numeric?: boolean }[] = [
  { label: "제품" },
  { label: "확인" },
  {
    label: "발주",
    hint: "발주서·선발주 수량입니다. 잔량을 마감한 수량은 뺍니다.",
    numeric: true,
  },
  {
    label: "입고",
    hint: '발주에서 창고로 받은 수량입니다. 공급사가 현장으로 바로 보낸 것은 "직납 n"으로 적습니다.',
    numeric: true,
  },
  { label: "매출", hint: "매출서 수량입니다. 잔량을 마감한 수량은 뺍니다.", numeric: true },
  {
    label: "납품",
    hint: "고객에게 보낸 수량입니다. 창고 출고와 현장 직납을 합치고 반품은 뺍니다.",
    numeric: true,
  },
  {
    label: "남은 납품",
    hint: '매출 수량(마감을 이미 뺀 수량)에서 납품을 뺀 수량입니다. 그중 현장 직납으로 보낼 것은 "직납 n"으로 적습니다.',
    numeric: true,
  },
  { label: "배정", hint: GLOSSARY.allocation },
];

/**
 * S-31 진행표 (U5-1). 제품마다 발주부터 납품·배정까지 한 줄로 보이고, 숫자를 누르면 그 조건의 목록을 연다. 확정·완료 문서만
 * 세고 작성 중 문서는 건수만 위에 적는다(Q2). 모자람은 창고 경유와 직납을 따로 세어 더한다(Q1, PROGRESS_STATE_HELP).
 */
export function ProjectProgress({
  project,
  progress,
}: {
  project: Project;
  progress: UseQueryResult<Progress | undefined>;
}) {
  const items = progress.data?.items ?? [];
  const drafts = progress.data?.draftDocumentCount ?? 0;
  const creatable = project.status === "ACTIVE";
  return (
    <Stack component="section" aria-label="진행" spacing={2}>
      <Typography variant="h6" component="h2">
        진행
      </Typography>
      <QueryNotice query={progress} />
      {drafts > 0 && (
        <Alert
          severity="info"
          action={
            <Button
              color="inherit"
              size="small"
              component={Link}
              to={`${TRADE_DOCUMENTS_PATH}?projectId=${project.id}&status=DRAFT`}
            >
              보기
            </Button>
          }
        >
          작성 중 문서 {formatQuantity(drafts)}건은 숫자에 넣지 않았습니다.
        </Alert>
      )}
      {progress.isSuccess && items.length === 0 && (
        <Stack direction="row" sx={{ alignItems: "center", gap: 2 }}>
          <Typography color="text.secondary">
            {drafts > 0 ? "확정한 거래 문서가 아직 없습니다." : "거래 문서가 아직 없습니다."}
          </Typography>
          {creatable && (
            <Can need="DOCUMENT_MANAGE">
              <Button
                variant="outlined"
                size="small"
                component={Link}
                to={`${TRADE_DOCUMENT_NEW_PATH}?projectId=${project.id}`}
              >
                거래 문서 만들기
              </Button>
            </Can>
          )}
        </Stack>
      )}
      {items.length > 0 && (
        <TableContainer>
          <Table size="small" aria-label="제품별 진행" sx={{ whiteSpace: "nowrap" }}>
            <TableHead>
              <TableRow>
                {COLUMNS.map((c) => (
                  <TableCell key={c.label} align={c.numeric ? "right" : undefined}>
                    {c.hint ? <HintLabel label={c.label} hint={c.hint} /> : c.label}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((item) => (
                <ProgressRow key={item.product?.id} projectId={project.id!} item={item} />
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Stack>
  );
}

function ProgressRow({ projectId, item }: { projectId: string; item: ProgressItem }) {
  const productId = item.product?.id ?? "";
  const { purchase = {}, sales = {}, allocation = {} } = item;
  const chip = progressStateChip(item);
  const allocated = [
    ["보유", allocation.stock],
    ["검수 대기", allocation.received],
    ["예정", allocation.planned],
  ] as const;
  const anyAllocated = allocated.some(([, n]) => (n ?? 0) > 0);
  return (
    <TableRow>
      <LongCell text={productLabel(item.product)} maxWidth={200}>
        <Link to={`${PRODUCTS_PATH}/${productId}`}>{item.product?.itemCode}</Link>{" "}
        {item.product?.productName}
      </LongCell>
      <TableCell>
        <StatusChip
          label={chip.label}
          tone={chip.tone}
          description={item.state ? PROGRESS_STATE_HELP[item.state] : undefined}
        />
      </TableCell>
      <TableCell align="right">
        <Count
          value={purchase.ordered}
          to={documentsOf(projectId, productId, ["PURCHASE", "PRE_ORDER"])}
          label={`${item.product?.itemCode} 발주 문서`}
        />
      </TableCell>
      <TableCell align="right">
        {formatQuantity(purchase.received)}
        {(purchase.direct ?? 0) > 0 && ` · 직납 ${formatQuantity(purchase.direct)}`}
      </TableCell>
      <TableCell align="right">
        <Count
          value={sales.ordered}
          to={documentsOf(projectId, productId, ["SALES"])}
          label={`${item.product?.itemCode} 매출 문서`}
        />
      </TableCell>
      <TableCell align="right">
        <Count
          value={sales.delivered}
          to={`${DELIVERIES_PATH}?projectId=${projectId}&productId=${productId}`}
          label={`${item.product?.itemCode} 납품 회차`}
        />
      </TableCell>
      <TableCell align="right">
        {formatQuantity(sales.remaining)}
        {(sales.directRemaining ?? 0) > 0 && ` (직납 ${formatQuantity(sales.directRemaining)})`}
      </TableCell>
      <TableCell>
        {anyAllocated ? (
          <Link
            to={`${ALLOCATIONS_PATH}?projectId=${projectId}&productId=${productId}`}
            aria-label={`${item.product?.itemCode} 배정 ${allocatedText(allocated)}`}
          >
            {allocatedText(allocated)}
          </Link>
        ) : (
          "—"
        )}
      </TableCell>
    </TableRow>
  );
}

const allocatedText = (parts: readonly (readonly [string, number | undefined])[]) =>
  parts
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([label, n]) => `${label} ${formatQuantity(n)}`)
    .join(" · ");

/** 0이 아니면 그 목록으로 가는 숫자. 0은 갈 곳이 없어 글자로만 둔다. */
function Count({ value, to, label }: { value?: number; to: string; label: string }): ReactNode {
  if (!value) return formatQuantity(value ?? 0);
  return (
    <Link to={to} aria-label={`${label} ${formatQuantity(value)}`}>
      {formatQuantity(value)}
    </Link>
  );
}
