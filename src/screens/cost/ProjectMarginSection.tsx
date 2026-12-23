import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Collapse,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { Fragment, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { COLOR, DOT, TOUCH_LINKS } from "../../theme";
import { HiddenText } from "../common/HiddenText";
import { formatQuantity } from "../common/lists";
import { LongCell } from "../common/ListTable";
import { QueryNotice } from "../common/QueryState";
import { Section } from "../common/Section";
import {
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  type Project,
  type TradeType,
} from "../project/projects";
import {
  basisLabel,
  useProjectMargin,
  type MarginSummary,
  type MarginWarning,
  type ProductMargin,
  type ProjectMargin,
} from "./margins";
import { formatAmount, linePricePath } from "./prices";

const won = (value: string | undefined) => (value ? `${formatAmount(value)}원` : "—");

/**
 * S-31 프로젝트 금액·마진 (COST_VIEW, 가이드 K3, 재고 원장 처리 규칙 14절). 부가세 제외 원화로 예정(문서 기준)과
 * 실제(납품·출고 기준)를 나란히 본다. 원가를 모르는 수량은 금액에 넣지 않고 수량과 경고로 보인다. 부대비용은 프로젝트
 * 합계에만 들어가고 제품별 마진에는 넣지 않는다.
 */
export function ProjectMarginSection({ project }: { project: Project }) {
  const margin = useProjectMargin(project.id!);
  return (
    <Section label="금액·마진">
      <QueryNotice query={margin} />
      {margin.data && <MarginBody margin={margin.data} />}
    </Section>
  );
}

/** 넓은 PC 화면. 태블릿은 가로로 돌려도 여기에 들지 않는다. */
const PC = "@media (min-width: 1200px) and (pointer: fine)";

/** PC에서는 합계 표와 설명 오른쪽에 확인할 제품을 나란히 둔다. 그 밖에는 차례로 쌓는다. */
const BESIDE = {
  display: "grid",
  gap: 1.5,
  [PC]: {
    gridTemplateColumns: "minmax(0, 5fr) minmax(0, 6fr)",
    gridTemplateRows: "auto 1fr",
    columnGap: 5,
    mb: 2,
  },
};

/** 확인할 제품. PC에서는 상자 없이 까닭을 한 줄에 하나씩 두고, 태블릿에서는 알림 상자에 이어 쓴다. */
const CHECK_LIST = {
  "& li i": { fontStyle: "normal" },
  [PC]: {
    gridColumn: 2,
    gridRow: "1 / span 2",
    alignSelf: "start",
    p: 0,
    border: 0,
    bgcolor: "transparent",
    "& .MuiAlert-icon, & li i": { display: "none" },
    "& .MuiAlert-message": { flexGrow: 1, minWidth: 0, p: 0 },
    // 옆 합계 표의 머리 줄과 높이·아래 선을 맞춘다.
    "& .MuiAlertTitle-root": {
      display: "flex",
      alignItems: "center",
      gap: 1,
      m: 0,
      height: 36.5,
      fontSize: "0.78125rem",
      fontWeight: 700,
      borderBottom: `1.5px solid ${COLOR.green}`,
      "&::before": {
        content: '""',
        width: 8,
        height: 8,
        borderRadius: "50%",
        bgcolor: DOT.warning,
      },
    },
    "& ul": { p: 0, listStyle: "none" },
    "& li": { py: 1, borderBottom: `1px solid ${COLOR.line}`, fontSize: "0.84375rem" },
    "& li strong > span": { fontWeight: 400 },
    "& li > span": {
      display: "block",
      mt: 0.25,
      fontSize: "0.78125rem",
      color: "text.secondary",
    },
  },
};

function MarginBody({ margin }: { margin: ProjectMargin }) {
  const products = margin.products ?? [];
  const groups = groupWarnings(margin.warnings ?? [], products);
  const missing = products.map(missingOf);
  // 매입 단가가 없는 수량은 서버가 원가 모름에 이미 센다. 여기서는 매출 단가만 센다.
  const plannedMissing = sum(missing.map((m) => m.sales));
  const actualMissing = sum(missing.map((m) => m.delivered));
  return (
    <>
      <Box sx={groups.length > 0 ? BESIDE : { display: "grid", gap: 1.5 }}>
        <SummaryTable
          planned={margin.planned}
          actual={margin.actual}
          plannedMissing={plannedMissing}
          actualMissing={actualMissing}
        />
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: "76ch" }}>
          부가세 제외 원화. 원가는 매입·선발주·배정 재고(예정), 출고·직납·교체(실제)에 부대비용을
          더한 것입니다. 단가·원가를 모르는 수량은 금액에 넣지 않았습니다(마진은 아는 금액만으로
          계산).
        </Typography>
        {groups.length > 0 && (
          <Alert severity="warning" sx={CHECK_LIST}>
            <AlertTitle>확인할 제품 {formatQuantity(groups.length)}개</AlertTitle>
            <Box component="ul" sx={{ m: 0, pl: 2, ...TOUCH_LINKS }}>
              {groups.map(({ product, details }) => (
                <li key={product?.id}>
                  <strong>
                    {product?.itemCode} <span>{product?.productName}</span>
                  </strong>
                  <i>: </i>
                  {details.map((detail, i) => (
                    <Fragment key={i}>
                      {i > 0 && <i> · </i>}
                      <span>{detail}</span>
                    </Fragment>
                  ))}
                </li>
              ))}
            </Box>
          </Alert>
        )}
      </Box>
      {products.length > 0 ? (
        <ProductTable products={products} />
      ) : (
        <Typography color="text.secondary">매출서·발주서나 배정이 아직 없습니다.</Typography>
      )}
    </>
  );
}

/**
 * 경고를 제품마다 한 줄로 묶는다. 단가 없음은 문구에 이미 "단가 없음"이 들어 있고, 문구 속 "SO-1 3번 품목"은 그 품목의 금액
 * 줄로 가는 링크로 바꾼다(N0-1). 짚을 품목은 이 제품의 문서 품목 중 단가가 없는 것에서 찾는다.
 */
function groupWarnings(warnings: MarginWarning[], products: ProductMargin[]) {
  const groups = new Map<string, { product: MarginWarning["product"]; details: ReactNode[] }>();
  for (const w of warnings) {
    const key = w.product?.id ?? "";
    const group = groups.get(key) ?? { product: w.product, details: [] };
    group.details.push(
      w.type === "COST_UNKNOWN"
        ? `원가 모름(${w.detail})`
        : priceMissingDetail(
            w.detail ?? "",
            products.find((p) => p.product?.id === key),
          ),
    );
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** "매출 SO-1 3번 품목 단가 없음"의 품목 부분을 그 품목의 금액 줄 링크로. 못 찾으면 글자 그대로. */
function priceMissingDetail(detail: string, product: ProductMargin | undefined): ReactNode {
  const lines = [...(product?.sales?.lines ?? []), ...(product?.purchase?.lines ?? [])];
  for (const l of lines) {
    if (l.unitPriceKrw || !l.documentId || !l.tradeLineId) continue;
    const label = `${l.documentNo ?? "번호 없는 문서"} ${l.lineNo}번 품목`;
    const at = detail.indexOf(label);
    if (at < 0) continue;
    return (
      <>
        {detail.slice(0, at)}
        <Link to={linePricePath(l.documentId, l.tradeLineId)}>{label}</Link>
        {detail.slice(at + label.length)}
      </>
    );
  }
  return detail;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** 단가가 없는 문서 품목의 수량. 그 수량은 금액에 들어가지 않았다. */
function missingOf(p: ProductMargin) {
  const sales = p.sales?.lines?.filter((l) => !l.unitPriceKrw) ?? [];
  const purchase = p.purchase?.lines?.filter((l) => !l.unitPriceKrw) ?? [];
  return {
    sales: sum(sales.map((l) => l.quantity ?? 0)),
    delivered: sum(sales.map((l) => l.deliveredQuantity ?? 0)),
    purchase: sum(purchase.map((l) => l.quantity ?? 0)),
  };
}

function SummaryTable({
  planned,
  actual,
  plannedMissing,
  actualMissing,
}: {
  planned?: MarginSummary;
  actual?: MarginSummary;
  plannedMissing: number;
  actualMissing: number;
}) {
  const rows: [string, (s: MarginSummary | undefined, missing: number) => string][] = [
    ["매출", (s) => won(s?.salesKrw)],
    ["원가", (s) => won(s?.costKrw)],
    ["그중 부대비용", (s) => won(s?.extraCostKrw)],
    ["마진", (s) => won(s?.marginKrw)],
    ["마진율", (s) => (s?.marginRate ? `${s.marginRate}%` : "—")],
  ];
  if (planned?.unknownCostQuantity || actual?.unknownCostQuantity) {
    rows.push([
      "원가 모름",
      (s) => (s?.unknownCostQuantity ? `${formatQuantity(s.unknownCostQuantity)}개` : ""),
    ]);
  }
  if (plannedMissing || actualMissing) {
    rows.push(["매출 단가 없음", (_, missing) => (missing ? `${formatQuantity(missing)}개` : "")]);
  }
  return (
    <TableContainer sx={{ maxWidth: 480 }}>
      <Table size="small" aria-label="마진 합계" sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            <TableCell>
              <HiddenText>항목</HiddenText>
            </TableCell>
            <TableCell align="right">예정</TableCell>
            <TableCell align="right">실제</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map(([label, value]) => (
            <TableRow
              key={label}
              sx={label.startsWith("마진") ? { "& > *": { fontWeight: 700 } } : undefined}
            >
              <TableCell component="th" scope="row">
                {label}
              </TableCell>
              <TableCell align="right">{value(planned, plannedMissing)}</TableCell>
              <TableCell align="right">{value(actual, actualMissing)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/**
 * 금액 위, 수량 아래. 수량이 없으면(그 칸에 해당하는 것이 없으면) 비운다. 금액을 모르는 수량(missing)은 금액에 들어가지
 * 않았으므로 따로 보이고, 전부 모르면 0원 대신 그 이름(단가 없음·원가 모름)을 보인다.
 */
function Amount({
  amount,
  quantity,
  missing = 0,
  missingLabel = "단가 없음",
}: {
  amount?: string;
  quantity?: number;
  missing?: number;
  missingLabel?: string;
}) {
  if (!quantity) return null;
  const all = missing >= quantity;
  return (
    <>
      {all ? (
        <Typography variant="body2" color="warning.main">
          {missingLabel}
        </Typography>
      ) : (
        won(amount)
      )}
      <Typography variant="caption" component="div" color="text.secondary">
        {formatQuantity(quantity)}개
      </Typography>
      {!!missing && !all && (
        <Typography variant="caption" component="div" color="warning.main">
          {missingLabel} {formatQuantity(missing)}개
        </Typography>
      )}
    </>
  );
}

/** 마진. 금액을 모르는 수량이 있으면 아는 금액만으로 계산한 것이라고 적는다. */
function Margin({ amount, partial }: { amount?: string; partial: boolean }) {
  return (
    <>
      <Box component="span" sx={Number(amount) ? { fontWeight: 700 } : { color: "text.secondary" }}>
        {won(amount)}
      </Box>
      {partial && (
        <Typography variant="caption" component="div" color="warning.main">
          아는 금액만
        </Typography>
      )}
    </>
  );
}

const PRODUCT_COLUMNS = 9;

function ProductTable({ products }: { products: ProductMargin[] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <TableContainer>
      <Table size="small" aria-label="제품별 마진" sx={{ whiteSpace: "nowrap" }}>
        <TableHead>
          <TableRow>
            <TableCell>제품</TableCell>
            <TableCell align="right">매출</TableCell>
            <TableCell align="right">매입</TableCell>
            <TableCell align="right">배정 재고</TableCell>
            <TableCell align="right">예정 마진</TableCell>
            <TableCell align="right">납품</TableCell>
            <TableCell align="right">실제 원가</TableCell>
            <TableCell align="right">실제 마진</TableCell>
            <TableCell>
              <HiddenText>동작</HiddenText>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {products.map((p) => {
            const id = p.product?.id ?? "";
            const code = p.product?.itemCode ?? "";
            const cost = p.actualCost;
            const stock = p.allocatedStock;
            const lines = (p.sales?.lines?.length ?? 0) + (p.purchase?.lines?.length ?? 0);
            const m = missingOf(p);
            return (
              <Fragment key={id}>
                <TableRow
                  sx={
                    expanded === id
                      ? { "& > td": { bgcolor: COLOR.open, borderBottom: "none" } }
                      : undefined
                  }
                >
                  <LongCell wrap maxWidth={220} sx={{ minWidth: 100 }}>
                    {code}
                    <Typography variant="caption" color="text.secondary" component="div">
                      {p.product?.productName}
                    </Typography>
                  </LongCell>
                  <TableCell align="right">
                    <Amount
                      amount={p.sales?.amountKrw}
                      quantity={p.sales?.quantity}
                      missing={m.sales}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Amount
                      amount={p.purchase?.amountKrw}
                      quantity={p.purchase?.quantity}
                      missing={m.purchase}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Amount
                      amount={stock?.amountKrw}
                      quantity={stock?.quantity}
                      missing={stock?.unknownQuantity}
                      missingLabel="원가 모름"
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Margin
                      amount={p.plannedMarginKrw}
                      partial={!!(m.sales || m.purchase || stock?.unknownQuantity)}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Amount
                      amount={p.sales?.deliveredAmountKrw}
                      quantity={p.sales?.deliveredQuantity}
                      missing={m.delivered}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Amount
                      amount={cost?.amountKrw}
                      quantity={cost?.quantity}
                      missing={cost?.unknownQuantity}
                      missingLabel="원가 모름"
                    />
                    {!!cost?.bases?.length && (
                      <Typography variant="caption" component="div" color="text.secondary">
                        {cost.bases.map(basisLabel).join(", ")}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Margin
                      amount={p.actualMarginKrw}
                      partial={!!(m.delivered || cost?.unknownQuantity)}
                    />
                  </TableCell>
                  <TableCell align="right">
                    {lines > 0 && (
                      <Button
                        size="small"
                        sx={{ px: 0.5 }}
                        aria-expanded={expanded === id}
                        aria-label={`${code} 문서 품목`}
                        onClick={() => setExpanded((e) => (e === id ? null : id))}
                      >
                        품목 {lines}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
                {lines > 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={PRODUCT_COLUMNS}
                      sx={{
                        // 접힌 동안에는 자리를 차지하지 않는다(태블릿의 줄 높이보다 세게).
                        "&&": { height: 0 },
                        py: 0,
                        ...(expanded === id
                          ? { bgcolor: COLOR.openSub, borderBottomColor: COLOR.openEnd }
                          : { borderBottom: "none" }),
                      }}
                    >
                      <Collapse in={expanded === id} unmountOnExit>
                        <LineTable product={p} />
                      </Collapse>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** 이 제품이 들어간 매출·매입 문서 품목. 단가가 없는 품목은 금액에 넣지 않았다. */
function LineTable({ product }: { product: ProductMargin }) {
  const code = product.product?.itemCode ?? "";
  return (
    <Box sx={{ pt: 0.5, pb: 1 }}>
      <Table
        size="small"
        aria-label={`${code} 문서 품목`}
        sx={{
          width: "auto",
          whiteSpace: "nowrap",
          "& th, & td": { border: 0, py: 0.25, pr: 3 },
          "& th": { fontSize: "0.75rem", fontWeight: 400 },
          "& th:first-of-type, & td:first-of-type": { pl: 0 },
        }}
      >
        <TableHead>
          <TableRow>
            <TableCell>구분</TableCell>
            <TableCell>문서</TableCell>
            <TableCell align="right">수량</TableCell>
            <TableCell align="right">단가</TableCell>
            <TableCell align="right">금액</TableCell>
            <TableCell align="right">납품</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {product.sales?.lines?.map((l) => (
            <TableRow key={l.tradeLineId}>
              <TableCell>{tradeTypeLabel("SALES")}</TableCell>
              <TableCell>
                <DocumentLink id={l.documentId} no={l.documentNo} lineNo={l.lineNo} />
              </TableCell>
              <TableCell align="right">{formatQuantity(l.quantity)}</TableCell>
              <TableCell align="right">{unitPrice(l.unitPriceKrw)}</TableCell>
              <TableCell align="right">{l.unitPriceKrw ? won(l.amountKrw) : "—"}</TableCell>
              <TableCell align="right">
                {l.deliveredQuantity
                  ? `${formatQuantity(l.deliveredQuantity)}개${l.unitPriceKrw ? ` · ${won(l.deliveredAmountKrw)}` : ""}`
                  : ""}
              </TableCell>
            </TableRow>
          ))}
          {product.purchase?.lines?.map((l) => (
            <TableRow key={l.tradeLineId}>
              <TableCell>{tradeTypeLabel(l.tradeType as TradeType)}</TableCell>
              <TableCell>
                <DocumentLink id={l.documentId} no={l.documentNo} lineNo={l.lineNo} />
              </TableCell>
              <TableCell align="right">{formatQuantity(l.quantity)}</TableCell>
              <TableCell align="right">{unitPrice(l.unitPriceKrw)}</TableCell>
              <TableCell align="right">{l.unitPriceKrw ? won(l.amountKrw) : "—"}</TableCell>
              <TableCell />
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

const unitPrice = (value: string | undefined) => (value ? won(value) : "단가 없음");

function DocumentLink({ id, no, lineNo }: { id?: string; no?: string; lineNo?: number }) {
  return (
    <>
      <Link to={`${TRADE_DOCUMENTS_PATH}/${id}`}>{no ?? "번호 없음"}</Link> {lineNo}번
    </>
  );
}
