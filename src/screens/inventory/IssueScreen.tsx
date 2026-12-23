import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useReducer, useState, type ReactNode } from "react";
import { Controller, useFieldArray, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { z } from "zod";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterIssue, afterReversal, allocationKeys, productKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { COLOR, TOUCH_LINKS } from "../../theme";
import { useConfirm } from "../common/ConfirmDialog";
import { onInvalid } from "../common/focus";
import { useLeaveGuard } from "../common/leave";
import { LineEntryTable, type EntryLine } from "../common/LineEntryTable";
import { FillAllButton, fillLineQuantities, overText } from "../common/lineParts";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { doneState, NextSteps, type NextStep } from "../common/NextSteps";
import { NumberField, quantityProblem } from "../common/numbers";
import {
  BusinessDateField,
  sentLineLabel,
  today,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
  preventEnterSubmit,
} from "../common/work";
import { productSwapped, QueryState, ReopenGuard, useOpened } from "../common/QueryState";
import { EquipmentPicker, useSerialLookupBusy } from "../equipment/EquipmentPicker";
import type { Equipment } from "../equipment/equipment";
import { productLabel } from "../product/ProductPicker";
import { bundleLabel, type Bundle } from "../product/bundles";
import {
  projectLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useTradeDocument,
  type TradeDocument,
  type TradeLine,
} from "../project/projects";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import {
  CorrectionHeader,
  tradeLinePrefill,
  useCorrectionReason,
  type TradeLinePrefill,
} from "./correction";
import { TRANSACTIONS_PATH, type StockTransaction } from "./inventory";
import { sameStockTotal, useOverStock } from "./overStock";
import { OtherDocumentButton, PendingDocumentList } from "./PendingDocumentList";
import { StockLocationPicker } from "./StockLocationPicker";
import { PageHeader, PageTabs } from "../common/PageHeader";
import { pickingOfDocument } from "../print/paths";
import { PrintLink } from "../print/PrintPage";
import { BeforeOpeningNotice } from "./BeforeOpeningNotice";
import { deliveryPath, ISSUE_TABS, useDeliveryList, type Delivery } from "../delivery/deliveries";

export type IssueResult = components["schemas"]["IssueResponse"];

/** 구성 묶음 납품(S-63): 고른 묶음과 세트 수. invalid면 세트 수 칸이 비었거나 잘못돼 보내지 않는다(setQuantity는 마지막 올바른 값). */
export interface BundleIssue {
  bundle: Bundle;
  setQuantity: number;
  invalid?: boolean;
}

/** 더 내보낼 수 있는 수량. 정정은 원래 출고를 취소한 수량만큼 잔량이 돌아온 것으로 본다. */
const issuable = (line: TradeLine | undefined, prefill: Map<string, TradeLinePrefill>) =>
  (line?.remainingQuantity ?? 0) + (prefill.get(line?.id ?? "")?.quantity ?? 0);

const lineSchema = z
  .object({
    tradeLineId: z.string(),
    lineNo: z.number(),
    productId: z.string(),
    product: z.string(),
    unit: z.string(),
    ordered: z.number(),
    remaining: z.number(),
    serialManaged: z.boolean(),
    quantity: z.string(),
    location: z.custom<Location | null>(),
    equipment: z.custom<Equipment[]>(),
    /** 정정하는 출고의 원래 장비(고르기 목록에 항상 보인다). */
    original: z.custom<Equipment[]>(),
    /** 구성 묶음 납품이면 이 제품을 보낼 수 있는 최대 수(세트당 수량 × 세트 수, 같은 제품 품목 합계). */
    expected: z.number().nullable(),
    /** 화면이 마지막으로 채운 수량. 수량이 이것과 같으면 사람이 고치지 않은 것으로 보고 세트 수가 바뀔 때 다시 채운다. */
    filled: z.string(),
  })
  .superRefine((line, ctx) => {
    // 시리얼 제품은 고른 장비 수가 수량이다.
    const quantity = line.serialManaged ? line.equipment.length : Number(line.quantity);
    if (!line.serialManaged) {
      if (line.quantity.trim() === "") return; // 이번에 내보내지 않는 품목
      const message = quantityProblem(line.quantity);
      if (message) {
        ctx.addIssue({ code: "custom", path: ["quantity"], message });
        return;
      }
    } else if (quantity === 0) {
      return;
    }
    if (quantity > line.remaining) {
      ctx.addIssue({
        code: "custom",
        path: [line.serialManaged ? "equipment" : "quantity"],
        message: `잔량(${formatQuantity(line.remaining)})보다 많습니다`,
      });
    }
    if (!line.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "위치를 골라 주세요" });
  });

type IssueFormLine = z.infer<typeof lineSchema>;

function isIssued(line: IssueFormLine): boolean {
  return line.serialManaged ? line.equipment.length > 0 : line.quantity.trim() !== "";
}

function issuedQuantity(line: IssueFormLine): number {
  return line.serialManaged ? line.equipment.length : Number(line.quantity) || 0;
}

/** 제품마다 이번에 보내는 수량 합계(구성 묶음은 같은 제품 품목이 여럿이어도 합쳐 센다). */
function sentByProduct(lines: IssueFormLine[]): Map<string, number> {
  const sent = new Map<string, number>();
  lines.forEach((line) =>
    sent.set(line.productId, (sent.get(line.productId) ?? 0) + issuedQuantity(line)),
  );
  return sent;
}

const issueSchema = z
  .object({
    businessDate: z.string().min(1, "납품일을 넣어 주세요"),
    place: z.string().max(300, "300자까지 넣을 수 있습니다"),
    referenceNo: z.string().max(100, "100자까지 넣을 수 있습니다"),
    note: z.string().max(1000, "1000자까지 넣을 수 있습니다"),
    lines: z.array(lineSchema),
  })
  .refine((v) => v.lines.some(isIssued), {
    path: ["lines"],
    message: "내보낼 품목의 수량(시리얼 제품은 장비)을 하나 이상 넣어 주세요",
  })
  .superRefine((v, ctx) => {
    // 구성 묶음: 제품마다 세트당 수량 × 세트 수까지(서버 EXCEEDS_SET). 그 제품의 첫 품목에 알린다.
    const sent = sentByProduct(v.lines);
    const reported = new Set<string>();
    v.lines.forEach((line, i) => {
      if (line.expected === null || reported.has(line.productId)) return;
      reported.add(line.productId);
      if ((sent.get(line.productId) ?? 0) > line.expected) {
        ctx.addIssue({
          code: "custom",
          path: ["lines", i, line.serialManaged ? "equipment" : "quantity"],
          message: `세트 수량(${formatQuantity(line.expected)})보다 많습니다`,
        });
      }
    });
  });
type IssueForm = z.infer<typeof issueSchema>;

/**
 * S-60 창고 출고. 확정된 매출서를 고르고(주소 ?documentId=), 내보낼 품목마다 자사 창고 위치와 수량을
 * 넣는다. 그 위치의 정상 재고에서 나가고, 시리얼 제품은 장비를 고른다(고른 장비가 납품 완료가 된다).
 * 부분 출고가 된다. 끝나면 만든 납품 번호와 처리 묶음(S-49)을 보여 준다.
 */
export function IssueScreen({ correcting }: { correcting?: StockTransaction }) {
  const [search] = useSearchParams();
  const documentId = search.get("documentId") ?? "";
  const done = useDoneResult();

  if (correcting) {
    return (
      <Box sx={{ maxWidth: 1200 }}>
        <CorrectionHeader transaction={correcting} title="창고 출고" />
        <IssueForDocument
          documentId={correcting.source?.id ?? ""}
          correcting={correcting}
          onDone={() => undefined}
        />
      </Box>
    );
  }
  return (
    <Box sx={{ maxWidth: 1200 }}>
      <PageHeader
        title="출고"
        meta="확정된 매출서의 창고 경유 품목을 창고 재고에서 고객사로 내보냅니다. 구성 묶음을 세트로 내보낼 때는 구성 묶음, 공급사가 고객사로 바로 보낸 것은 현장 직납에서 기록합니다."
        views={<PageTabs label="출고" tabs={ISSUE_TABS} />}
      />
      <BeforeOpeningNotice />
      {done.result ? (
        <IssueDone result={done.result} again={done.again} />
      ) : (
        <>
          {documentId ? (
            <>
              <IssueDocumentBar documentId={documentId}>
                <PrintLink to={pickingOfDocument(documentId)} label="피킹 리스트 인쇄" />
              </IssueDocumentBar>
              <IssueForDocument key={documentId} documentId={documentId} onDone={done.set} />
            </>
          ) : (
            <PendingDocumentList
              label="출고할 문서"
              tradeType={["SALES"]}
              route="WAREHOUSE"
              empty="창고 경유 품목에 잔량이 남은 확정 매출서가 없습니다."
            />
          )}
        </>
      )}
    </Box>
  );
}

/**
 * 출고 결과는 출고 화면 자리에서 보인다. "이 문서에서 더 출고"는 같은 주소로 다시 가는 링크라, 옮겨 온 자리(location.key)가
 * 바뀌면 결과를 접고 입력을 새로 연다.
 */
export function useDoneResult() {
  const location = useLocation();
  const [done, setDone] = useState<{ result: IssueResult; at: string } | null>(null);
  return {
    result: done?.at === location.key ? done.result : null,
    again: `${location.pathname}${location.search}`,
    set: (result: IssueResult) => setDone({ result, at: location.key }),
  };
}

/** 출고 직후: 만든 납품과 무엇을 몇 개 보냈는지, 다음 할 일. again은 같은 문서를 다시 여는 주소다. */
export function IssueDone({ result, again }: { result: IssueResult; again: string }) {
  const delivery = result.delivery;
  const documentId = delivery?.salesDocument?.id ?? "";
  // 출고 뒤 다시 읽은 문서로 더 내보낼 품목이 남았는지 본다.
  const document = useTradeDocument(documentId);
  const left =
    document.data?.status === "CONFIRMED" &&
    !!document.data.lines?.some((l) => l.route === "WAREHOUSE" && (l.remainingQuantity ?? 0) > 0);
  const steps: NextStep[] = [
    { label: "납품 보기", to: deliveryPath(delivery?.id ?? ""), primary: true },
    ...(left ? [{ label: "이 문서에서 더 출고", to: again }] : []),
    { label: "처리 보기", to: `${TRANSACTIONS_PATH}/${result.transaction?.id}` },
    { label: "매출서 보기", to: `${TRADE_DOCUMENTS_PATH}/${documentId}` },
  ];
  return (
    <NextSteps message={`납품 ${delivery?.deliveryNo}을(를) 만들었습니다`} steps={steps}>
      <IssuedSummary delivery={delivery} />
    </NextSteps>
  );
}

/** 납품 회차의 품목을 제품마다 합쳐 보인다. 시리얼 제품은 장비 대수다. */
function IssuedSummary({ delivery }: { delivery?: Delivery }) {
  const products = new Map<string, { label: string; quantity: number; equipment: number }>();
  for (const line of delivery?.lines ?? []) {
    const id = line.product?.id ?? "";
    const now = products.get(id) ?? {
      label: productLabel(line.product),
      quantity: 0,
      equipment: 0,
    };
    now.quantity += line.quantity ?? 0;
    if (line.equipment) now.equipment += 1;
    products.set(id, now);
  }
  return (
    <>
      <Box>
        {delivery?.customer?.partnerName} · 납품일 {delivery?.deliveryDate}
        {delivery?.bundle &&
          ` · 묶음 ${delivery.bundle.bundleCode} ${formatQuantity(delivery.bundleSetQuantity)}세트`}
      </Box>
      {delivery?.componentShortage && (
        <Box>
          구성품이 모자라 &quot;구성품 부족&quot; 납품으로 남았습니다. 덜 보낸 수량은 매출 잔량으로
          남습니다.
        </Box>
      )}
      {products.size > 0 && (
        <Box component="ul" sx={{ m: 0, pl: 2 }}>
          {[...products].map(([id, p]) => (
            <li key={id}>
              {p.label}{" "}
              {p.equipment > 0
                ? `${formatQuantity(p.equipment)}대`
                : `${formatQuantity(p.quantity)}개`}
            </li>
          ))}
        </Box>
      )}
    </>
  );
}

/**
 * 한 문서의 출고 입력. 구성 묶음 납품이면 그 묶음의 구성품 품목만 보인다. 정정은 원래 출고가 구성 묶음 납품이었으면 같은 묶음·세트
 * 수와 납품 때 구성(Delivery.bundleComponents)으로 다시 낸다(묶음 정보가 빠지지 않게).
 */
export function IssueForDocument({
  documentId,
  correcting,
  bundle: chosenBundle,
  onDone,
}: {
  documentId: string;
  correcting?: StockTransaction;
  bundle?: BundleIssue;
  onDone: (result: IssueResult) => void;
}) {
  const document = useTradeDocument(documentId);
  const [generation, reopen] = useReducer((n: number) => n + 1, 0);
  const prefill = useMemo(
    () => (correcting ? tradeLinePrefill(correcting) : new Map<string, TradeLinePrefill>()),
    [correcting],
  );
  // 정정은 원래 출고의 납품 장소를 채운다(처리 묶음으로 회차를 찾는다).
  const original = useDeliveryList({ transactionId: correcting?.id, size: 1 }, !!correcting?.id);
  const originalDelivery = original.data?.items?.[0];
  // 정정은 원래 회차에 남은 납품 때 구성으로 채운다. 묶음 구성이 그 뒤 바뀌었거나 사용 중지돼도 그대로다(서버도 이 구성으로 검사한다).
  const bundle: BundleIssue | undefined =
    chosenBundle ??
    (correcting && originalDelivery?.bundle
      ? {
          bundle: { ...originalDelivery.bundle, components: originalDelivery.bundleComponents },
          setQuantity: originalDelivery.bundleSetQuantity ?? 1,
        }
      : undefined);
  const components = new Set(bundle?.bundle.components?.map((c) => c.product?.id));
  // 창고 경유이고 잔량이 남은 품목만 출고한다(현장 직납·끝난 품목은 서버가 막는다).
  const lines = (document.data?.lines ?? []).filter(
    (line) =>
      line.route === "WAREHOUSE" &&
      issuable(line, prefill) > 0 &&
      (!bundle || components.has(line.product?.id)),
  );
  // 시리얼 관리 여부는 문서 품목에 없어 제품 상세에서 읽는다(제품 상세 캐시를 같이 쓴다).
  const products = useQueries({
    queries: [...new Set(lines.map((line) => line.product?.id ?? ""))].map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/product/{id}", { params: { path: { id } } })),
    })),
  });

  const doc = document.data;
  const others = correcting ? [...products, original] : products;
  const open =
    doc?.tradeType === "SALES" &&
    (doc.status === "CONFIRMED" || (!!correcting && doc.status === "COMPLETED"));
  const issuing = open && lines.length > 0;
  const serialManaged = new Map(products.map((p) => [p.data?.id, p.data?.serialManaged === true]));
  // 연 때의 품목을 붙잡는다. 연 뒤에 출고할 품목이 없어졌으면 폼 위에 알리기만 하고, 잔량은 새로 읽은 것을 보인다.
  const entry = useOpened(
    `${documentId}#${generation}`,
    issuing && others.every((q) => q.data !== undefined)
      ? { lines, serialManaged, place: originalDelivery?.place ?? "", bundle }
      : undefined,
    !document.isFetching,
  );

  return (
    <QueryState
      query={document}
      others={others}
      opened={!!entry}
      notFound="없는 거래 문서입니다."
      back={{ to: TRADE_DOCUMENTS_PATH, label: "거래 문서 목록" }}
    >
      {(now) => {
        const title = `${tradeTypeLabel(now.tradeType)} ${now.documentNo ?? "(번호 없음)"}`;
        return (
          <>
            {!issuing && (
              <Alert severity="info" sx={{ mb: 2 }}>
                {open && bundle
                  ? `${title}에는 ${bundleLabel(bundle.bundle)}의 구성품 중 출고할 품목이 없습니다. 창고 경유 품목 중 잔량이 남은 구성품만 세트로 출고합니다.`
                  : `${title}은(는) 출고할 품목이 없습니다. 확정된 매출서의 창고 경유 품목 중 잔량이 남은 것만 출고합니다.`}
              </Alert>
            )}
            {entry && (
              <ReopenGuard
                key={generation}
                changed={
                  productSwapped(entry.lines, now.lines) && "문서 품목의 제품이 바뀌었습니다."
                }
                onReopen={reopen}
              >
                <IssueEntry
                  document={now}
                  lines={entry.lines}
                  serialManaged={(id) => entry.serialManaged.get(id) ?? false}
                  onDone={onDone}
                  correcting={correcting}
                  prefill={prefill}
                  place={entry.place}
                  // 세트 수는 부모가 바꾼다. 정정의 묶음은 연 때의 것이다.
                  bundle={chosenBundle ?? entry.bundle}
                />
              </ReopenGuard>
            )}
          </>
        );
      }}
    </QueryState>
  );
}

/** 출고할 문서 한 줄: 문서 번호(문서 상세 링크) · 납품처 · 프로젝트. */
function DocumentSummary({ document }: { document: TradeDocument }) {
  return (
    <Typography sx={{ fontWeight: 500, ...TOUCH_LINKS }}>
      <Link to={`${TRADE_DOCUMENTS_PATH}/${document.id}`}>
        {tradeTypeLabel(document.tradeType)} {document.documentNo ?? "(번호 없음)"}
      </Link>{" "}
      · 납품처 {document.partner?.partnerName} · {projectLabel(document.project)}
    </Typography>
  );
}

/** 출고 화면 셋의 문서 줄: 왼쪽에 지금 문서, 오른쪽에 "다른 문서 고르기"와 그 화면의 동작(children). */
export function IssueDocumentBar({
  documentId,
  children,
}: {
  documentId: string;
  children?: ReactNode;
}) {
  const document = useTradeDocument(documentId).data;
  return (
    <Stack
      direction="row"
      sx={{
        minHeight: 40,
        mb: 2,
        py: 0.5,
        alignItems: "center",
        flexWrap: "wrap",
        columnGap: 2,
        borderTop: `1.5px solid ${COLOR.green}`,
        borderBottom: `1px solid ${COLOR.line}`,
      }}
    >
      {document?.tradeType === "SALES" && <DocumentSummary document={document} />}
      <Stack direction="row" spacing={1} sx={{ ml: "auto" }}>
        <OtherDocumentButton />
        {children}
      </Stack>
    </Stack>
  );
}

function IssueEntry({
  document,
  lines,
  serialManaged,
  onDone,
  correcting,
  prefill,
  place,
  bundle,
}: {
  document: TradeDocument;
  lines: TradeLine[];
  serialManaged: (productId: string | undefined) => boolean;
  onDone: (result: IssueResult) => void;
  correcting?: StockTransaction;
  prefill: Map<string, TradeLinePrefill>;
  place: string;
  bundle?: BundleIssue;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const idempotency = useIdempotencyKey();
  const correction = useCorrectionReason(correcting);
  const initialFill = fillQuantities(
    lines.map((line) => ({
      productId: line.product?.id ?? "",
      remaining: line.remainingQuantity ?? 0,
      serialManaged: serialManaged(line.product?.id),
      fixed: null,
    })),
    bundle,
  );
  const form = useForm<IssueForm>({
    resolver: zodResolver(issueSchema),
    defaultValues: {
      businessDate: correcting?.businessDate ?? today(),
      place,
      referenceNo: correcting?.referenceNo ?? "",
      note: correcting?.note ?? "",
      lines: lines.map((line, i) => {
        const before = prefill.get(line.id ?? "");
        const serial = serialManaged(line.product?.id);
        const quantity = prefill.size > 0 ? "" : (initialFill[i] ?? "");
        return {
          tradeLineId: line.id ?? "",
          lineNo: line.lineNo ?? 0,
          productId: line.product?.id ?? "",
          product: productLabel(line.product),
          unit: line.product?.unit ?? "",
          ordered: line.quantity ?? 0,
          remaining: issuable(line, prefill),
          serialManaged: serial,
          quantity: before && !serial ? String(before.quantity) : quantity,
          location: before?.location ?? null,
          equipment: before?.equipment ?? [],
          original: before?.equipment ?? [],
          expected: expectedOf(bundle, line.product?.id),
          filled: quantity,
        };
      }),
    },
  });
  // 세트 수가 바뀌면 폼은 그대로 두고 보낼 수와, 사람이 고치지 않은 수량만 다시 채운다(위치·장비·고친 수량은 남는다).
  const setQuantity = bundle?.setQuantity;
  useEffect(() => {
    if (!bundle || prefill.size > 0) return;
    refill(form, bundle, false);
    // bundle은 세트 수가 바뀔 때마다 새 객체라 세트 수로만 다시 채운다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setQuantity]);
  const fields = useFieldArray({ control: form.control, name: "lines" });
  const watched = useWatch({ control: form.control, name: "lines" });
  const release = useLeaveGuard(form.formState.isDirty || !!correction.reason);
  const projectStock = useProjectStock(document.project?.id, lines, prefill, watched);
  const [allLocation, setAllLocation] = useState<Location | null>(null);
  // 위치를 바꾸면 비울 장비가 있을 때 먼저 묻는다(장비는 위치에 딸려 새 위치에서 다시 고른다).
  const { confirm, dialog } = useConfirm();
  const movedLines = (next: Location | null) =>
    form.getValues("lines").flatMap((line, i) => (line.location?.id === next?.id ? [] : [i]));
  function moveLines(indexes: number[], next: Location | null) {
    indexes.forEach((i) => {
      form.setValue(`lines.${i}.location`, next, { shouldDirty: true });
      form.setValue(`lines.${i}.equipment`, []);
      form.setValue(`lines.${i}.original`, []);
    });
    recheck(form);
  }
  function changeAllLocation(next: Location | null) {
    const all = form.getValues("lines");
    const moved = movedLines(next);
    const count = moved.reduce((n, i) => n + all[i]!.equipment.length, 0);
    const apply = () => {
      setAllLocation(next);
      moveLines(moved, next);
    };
    if (count === 0) return apply();
    const from = [...new Set(moved.map((i) => codeOf(all[i]!.location)))].join(", ");
    confirm({
      title: "모든 품목 위치 바꾸기",
      message: (
        <Typography>
          품목 {formatQuantity(moved.length)}개의 위치를 {from}에서 {codeOf(next)}(으)로 바꾸면 고른
          장비 {formatQuantity(count)}대를 비웁니다. 장비는 위치에 딸려 있어 새 위치에서 다시 골라야
          합니다.
        </Typography>
      ),
      confirmLabel: "위치 바꾸기",
      onConfirm: apply,
    });
  }
  function changeLineLocation(index: number, next: Location | null) {
    const line = form.getValues(`lines.${index}`);
    if (next?.id === line.location?.id) return;
    const apply = () => moveLines([index], next);
    const count = line.equipment.length;
    if (count === 0) return apply();
    confirm({
      title: "위치 바꾸기",
      message: (
        <Typography>
          {line.lineNo}번 품목의 위치를 {codeOf(line.location)}에서 {codeOf(next)}(으)로 바꾸면 고른
          장비 {formatQuantity(count)}대를 비웁니다. 장비는 위치에 딸려 있어 새 위치에서 다시 골라야
          합니다.
        </Typography>
      ),
      confirmLabel: "위치 바꾸기",
      onConfirm: apply,
    });
  }
  /** 수량 품목에 잔량을 모두 넣는다. 시리얼 품목은 장비를 골라야 해 건너뛴다. */
  function fillRemaining() {
    fillLineQuantities(
      form.getValues("lines"),
      (line) => (line.serialManaged ? undefined : line.remaining),
      (_, i, quantity) => form.setValue(`lines.${i}.quantity`, quantity, { shouldDirty: true }),
    );
    recheck(form);
  }

  const issue = useMutation({
    mutationFn: async (values: IssueForm) => {
      const params = { header: { "Idempotency-Key": idempotency.key } };
      const body = {
        businessDate: values.businessDate,
        tradeDocumentId: document.id!,
        place: values.place.trim() || undefined,
        referenceNo: values.referenceNo.trim() || undefined,
        note: values.note.trim() || undefined,
        bundle: bundle
          ? { bundleId: bundle.bundle.id!, setQuantity: bundle.setQuantity }
          : undefined,
        lines: values.lines.filter(isIssued).map((line) => ({
          tradeLineId: line.tradeLineId,
          locationId: line.location!.id!,
          quantity: line.serialManaged ? line.equipment.length : Number(line.quantity),
          equipmentIds: line.serialManaged ? line.equipment.map((e) => e.id!) : undefined,
        })),
      };
      if (correcting) {
        const result = unwrap(
          await api.POST("/api/v1/delivery/issue/{transactionId}/correction", {
            params: { ...params, path: { transactionId: correcting.id! } },
            body: { ...body, reason: correction.reason },
          }),
        );
        // 정정은 새 출고 처리 상세로 간다(새 납품 회차는 그 처리에 딸린다).
        return { delivery: result?.delivery, transaction: result?.correction } as IssueResult;
      }
      return unwrap(await api.POST("/api/v1/delivery/issue", { params, body }));
    },
    onSuccess: async (result) => {
      idempotency.renew();
      if (correcting) {
        await afterReversal(queryClient);
        release();
        void navigate(`${TRANSACTIONS_PATH}/${result?.transaction?.id}`, {
          replace: true,
          state: doneState("출고를 정정했습니다"),
        });
        return;
      }
      await afterIssue(queryClient, document.id!, bundle?.bundle.id);
      onDone(result!);
    },
    onError: (error) => {
      idempotency.afterError(error);
      // 그새 바뀐 배정으로 줄의 출고 가능 수를 다시 읽는다.
      if (error instanceof ApiError && error.code === "ALLOCATED_TO_OTHER_PROJECT")
        void queryClient.invalidateQueries({ queryKey: allocationKeys.all });
    },
  });
  // 수량·잔량은 새로 읽은 문서를 따른다. 보내는 중이거나 보냈으면 그대로 둔다(보낸 것이 빠진 잔량으로 검사하지 않게).
  const sending = issue.isPending || issue.isSuccess;
  useEffect(() => {
    if (sending) return;
    form.getValues("lines").forEach((line, i) => {
      const now = document.lines?.find((l) => l.id === line.tradeLineId);
      form.setValue(`lines.${i}.ordered`, now?.quantity ?? 0);
      form.setValue(`lines.${i}.remaining`, issuable(now, prefill));
    });
    recheck(form);
  }, [form, document, prefill, sending]);

  const lookingUp = useSerialLookupBusy();
  const linesError =
    form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;
  const sent = sentByProduct(watched);
  const entryLines: EntryLine[] = fields.fields.map((item, index) => {
    const values = watched[index] ?? form.getValues(`lines.${index}`);
    const stock = projectStock(values.productId);
    const over = overHint(values, sent, stock.issuable);
    return {
      key: item.id,
      name: `${values.lineNo}번 품목`,
      active: isIssued(values),
      cells: {
        product: (
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>
              {values.lineNo}. {values.product}
            </Typography>
            <Box sx={NOTES}>
              {values.serialManaged && <span>시리얼 관리</span>}
              {stock.allocated > 0 && (
                <span>이 프로젝트 배정 {formatQuantityUnit(stock.allocated, values.unit)}</span>
              )}
              {stock.issuable !== undefined && (
                <span>이 프로젝트 출고 가능 {formatQuantityUnit(stock.issuable, values.unit)}</span>
              )}
            </Box>
          </Box>
        ),
        ordered: formatQuantityUnit(values.ordered, values.unit),
        remaining: formatQuantityUnit(values.remaining, values.unit),
        quantity: values.serialManaged ? (
          <Box>
            <Box sx={values.equipment.length ? undefined : NONE_PICKED}>
              {formatQuantity(values.equipment.length)}대
            </Box>
            {over && (
              <Typography variant="caption" component="div" color="error" sx={{ fontWeight: 600 }}>
                {over}
              </Typography>
            )}
          </Box>
        ) : (
          <IssueQuantityField
            form={form}
            index={index}
            line={values}
            over={over}
            correcting={!!correcting}
          />
        ),
        location: (
          <Controller
            control={form.control}
            name={`lines.${index}.location`}
            render={({ field, fieldState }) => (
              <StockLocationPicker
                label="위치"
                productId={values.productId}
                required={isIssued(values)}
                value={field.value}
                onChange={(next) => changeLineLocation(index, next)}
                error={!!fieldState.error}
                helperText={fieldState.error?.message}
              />
            )}
          />
        ),
      },
      detail: values.serialManaged && (
        <Controller
          control={form.control}
          name={`lines.${index}.equipment`}
          render={({ field, fieldState }) => (
            <EquipmentPicker
              label="내보낼 장비"
              original={values.original}
              projectId={document.project?.id}
              productId={values.productId}
              locationId={values.location?.id}
              stockCondition="AVAILABLE"
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
      ),
    };
  });
  const quantityLines = watched.some((line) => !line.serialManaged);

  return (
    <Stack
      component="form"
      onKeyDown={preventEnterSubmit}
      noValidate
      spacing={2}
      aria-label={correcting ? "창고 출고 정정" : "창고 출고"}
      onSubmit={(e) => {
        const ok = correction.check();
        void form.handleSubmit((values) => {
          if (ok) issue.mutate(values);
          else onInvalid(undefined, e);
        }, onInvalid)(e);
      }}
    >
      {correcting && <DocumentSummary document={document} />}
      {bundle && <BundleSummary bundle={bundle} lines={watched} />}
      {issue.isError && <IssueError error={issue.error} sent={issue.variables} />}
      {correction.field}
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <Controller
          control={form.control}
          name="businessDate"
          render={({ field, fieldState }) => (
            <BusinessDateField
              label="납품일"
              required
              value={field.value}
              onChange={field.onChange}
              error={!!fieldState.error}
              helperText={fieldState.error?.message}
            />
          )}
        />
        <TextField
          label="납품 장소"
          sx={{ minWidth: 280 }}
          {...form.register("place")}
          error={!!form.formState.errors.place}
          helperText={
            form.formState.errors.place?.message ??
            (correcting ? "정정하면 원래 납품 회차는 취소되고 새로 생깁니다" : undefined)
          }
        />
        <TextField
          label="거래명세서 번호"
          {...form.register("referenceNo")}
          error={!!form.formState.errors.referenceNo}
          helperText={form.formState.errors.referenceNo?.message}
        />
      </Stack>
      {dialog}
      <Typography variant="body2" color="text.secondary">
        이번에 내보낼 품목만 수량을 넣습니다(시리얼 제품은 장비를 고릅니다). 고른 위치의 정상
        재고에서 나갑니다. 비워 둔 품목은 출고하지 않습니다.
      </Typography>
      {linesError && <Alert severity="error">{linesError}</Alert>}
      <LineEntryTable
        label="출고할 품목"
        columns={COLUMNS}
        lines={entryLines}
        actions={
          <>
            {bundle
              ? prefill.size === 0 && (
                  <Button onClick={() => refill(form, bundle, true)}>수량 다시 채우기</Button>
                )
              : quantityLines && <FillAllButton label="잔량 모두 채우기" onClick={fillRemaining} />}
            <LocationPicker
              label="모든 품목 위치"
              types={["INTERNAL"]}
              value={allLocation}
              onChange={changeAllLocation}
            />
          </>
        }
      />
      <TextField
        label="메모"
        multiline
        minRows={2}
        sx={{ maxWidth: 640 }}
        {...form.register("note")}
      />
      <Box>
        <SubmitButton page busy={issue.isPending || lookingUp} disabled={!!bundle?.invalid}>
          {correcting ? "정정" : "출고"}
        </SubmitButton>
      </Box>
    </Stack>
  );
}

const COLUMNS = [
  { key: "product", header: "제품", minWidth: 200 },
  { key: "ordered", header: "주문", align: "right" as const },
  { key: "remaining", header: "잔량", align: "right" as const },
  {
    key: "quantity",
    header: "이번 수량",
    align: "right" as const,
    width: { xs: 132, lg: 150 },
    main: true,
  },
  { key: "location", header: "위치", width: { xs: 220, lg: 290 } },
];

/** 제품 이름 아래 작은 글자들. 가운뎃점으로 잇고, 좁으면 하나씩 통째로 다음 줄로 넘긴다. */
const NOTES = {
  typography: "caption",
  color: "text.secondary",
  "& > span": { display: "inline-block" },
  "& > span:not(:last-child)::after": { content: '"·"', marginInline: "0.35em" },
} as const;

/** 아직 장비를 고르지 않은 줄의 "0대". */
const NONE_PICKED = { fontWeight: 400, color: "text.secondary" } as const;

const codeOf = (location: Location | null | undefined) => location?.locationCode ?? "빈 위치";

/**
 * 누르기 전에 바로 보이는 넘침: 이번 수가 잔량을, 구성 묶음이면 그 제품 합계가 세트 수량을, 그 제품 합계가 이 프로젝트 출고 가능
 * 수를 넘는다. 출고 가능 수는 막지 않는다(그새 배정이 바뀌었을 수 있어 마지막 검사는 서버가 한다).
 */
function overHint(
  line: IssueFormLine,
  sent: Map<string, number>,
  issuable: number | undefined,
): string | undefined {
  const quantity = issuedQuantity(line);
  const over = overText(quantity, [["잔량", line.remaining]]);
  if (over || quantity <= 0) return over;
  return overText(sent.get(line.productId) ?? 0, [
    ...(line.expected !== null ? [["세트", line.expected] as const] : []),
    ...(issuable !== undefined ? [["출고 가능", issuable] as const] : []),
  ]);
}

/**
 * 수량 품목의 내보낼 수량 칸. 넘침이 없으면 고른 위치의 자사 정상 재고보다 많은지 본다. 정정은 원래 출고를 되돌린 재고로 다시
 * 내므로 지금 재고로 보지 않는다.
 */
function IssueQuantityField({
  form,
  index,
  line,
  over,
  correcting,
}: {
  form: UseFormReturn<IssueForm>;
  index: number;
  line: IssueFormLine;
  over: string | undefined;
  correcting: boolean;
}) {
  const error = form.formState.errors.lines?.[index]?.quantity;
  const lines = useWatch({ control: form.control, name: "lines" });
  const short = useOverStock({
    productId: correcting ? undefined : line.productId,
    stockCondition: "AVAILABLE",
    locationId: line.location?.id,
    quantity: line.quantity,
    total: sameStockTotal(
      lines.map((l) => ({
        productId: l.serialManaged ? undefined : l.productId,
        locationId: l.location?.id,
        quantity: l.quantity,
      })),
      index,
    ),
  });
  const hint = over ?? short;
  return (
    <NumberField
      label="내보낼 수량"
      unit={line.unit}
      sx={{ width: "100%", maxWidth: 150 }}
      {...form.register(`lines.${index}.quantity`)}
      error={!!error || !!hint}
      helperText={error?.message ?? hint}
    />
  );
}

/** 프로젝트·제품 하나의 활성 배정을 한 번에 읽는 수(서버 최대 페이지). 넘으면 summary로 어림한다. */
const ALLOCATION_ROWS = 200;

/**
 * 문서 프로젝트가 제품마다 출고할 수 있는 수(INV-35). 서버는 이 프로젝트의 배정을 먼저 소진한 뒤, 그 제품의 자사 창고 정상
 * 재고(모든 위치)가 남은 활성 보유 배정보다 적어지면 ALLOCATED_TO_OTHER_PROJECT로 막는다. 장비 배정은 그 장비를 낼 때만,
 * 수량 배정(장비 없음)은 수량으로 소진한다. 그래서 출고 가능 = 자사 정상 재고 − 자사 보유 배정 전체 + 이 프로젝트의 수량 배정 +
 * 고른 장비 중 이 프로젝트에 배정된 것이다. 위치마다의 재고는 수량 칸이 따로 본다. 정정은 원래 출고를 되돌린 수만큼 더 낼 수 있다.
 * allocated는 줄 머리의 "이 프로젝트 배정"(소유 전체 보유 배정, summary.stockQuantity). 프로젝트가 없으면 둘 다 보이지 않는다.
 */
function useProjectStock(
  projectId: string | undefined,
  lines: TradeLine[],
  prefill: Map<string, TradeLinePrefill>,
  picked: IssueFormLine[],
) {
  const ids = projectId
    ? [...new Set(lines.map((line) => line.product?.id ?? "").filter(Boolean))]
    : [];
  const lists = useQueries({
    queries: ids.map((productId) => {
      const query = {
        projectId,
        productId,
        status: ["ACTIVE" as const],
        page: 1,
        size: ALLOCATION_ROWS,
      };
      return {
        queryKey: allocationKeys.list(query),
        queryFn: async () => unwrap(await api.GET("/api/v1/allocation", { params: { query } })),
      };
    }),
  });
  const available = useQueries({
    queries: ids.map((productId) => ({
      queryKey: allocationKeys.available(productId),
      queryFn: async () =>
        unwrap(await api.GET("/api/v1/allocation/available", { params: { query: { productId } } })),
    })),
  });
  const returned = new Map<string, number>();
  for (const line of lines) {
    const id = line.product?.id ?? "";
    returned.set(id, (returned.get(id) ?? 0) + (prefill.get(line.id ?? "")?.quantity ?? 0));
  }
  const pickedIds = new Set(picked.flatMap((line) => line.equipment.flatMap((e) => e.id ?? [])));
  const byProduct = new Map(
    ids.map((id, i) => {
      const list = lists[i]?.data;
      const own = available[i]?.data?.owners?.find((o) => o.ownerType === "OWN");
      const items = list?.items ?? [];
      // 창고 출고는 자사 재고만 내고 자사 보유 배정만 소진한다. 장비 배정은 고른 장비만 소진된다.
      // 한 페이지를 넘으면 장비 배정을 가려낼 수 없어 summary(전체)로 어림한다.
      const ours =
        items.length >= (list?.totalCount ?? 0)
          ? items
              .filter(
                (a) =>
                  a.sourceType === "STOCK" &&
                  a.ownerType === "OWN" &&
                  (!a.equipment || pickedIds.has(a.equipment.id ?? "")),
              )
              .reduce((n, a) => n + (a.remainingQuantity ?? 0), 0)
          : (list?.summary?.stockQuantity ?? 0);
      const issuable =
        list && available[i]?.data
          ? Math.max(0, (own?.stockQuantity ?? 0) - (own?.allocatedQuantity ?? 0) + ours) +
            (returned.get(id) ?? 0)
          : undefined;
      return [id, { allocated: list?.summary?.stockQuantity ?? 0, issuable }] as const;
    }),
  );
  return (productId: string) => byProduct.get(productId) ?? { allocated: 0, issuable: undefined };
}

function expectedOf(bundle: BundleIssue | undefined, productId: string | undefined): number | null {
  const component = bundle?.bundle.components?.find((c) => c.product?.id === productId);
  return component ? (component.quantityPerSet ?? 0) * bundle!.setQuantity : null;
}

interface FillLine {
  productId: string;
  remaining: number;
  serialManaged: boolean;
  /** 사람이 고친 수량(그대로 둔다). 없으면 null. */
  fixed: string | null;
}

/**
 * 구성 묶음 납품에서 수량 제품 품목에 채울 수량. 제품마다 세트당 수량 × 세트 수에서 고친 수량을 뺀 만큼을 나머지 품목에 앞 품목
 * 잔량부터 채운다. 시리얼 제품은 장비를 골라야 해 비워 둔다. 묶음이 아니면 모두 비운다.
 */
function fillQuantities(lines: FillLine[], bundle: BundleIssue | undefined): string[] {
  const left = new Map<string, number>();
  for (const line of lines) {
    const expected = expectedOf(bundle, line.productId);
    if (expected !== null && !left.has(line.productId)) left.set(line.productId, expected);
  }
  for (const line of lines) {
    if (line.fixed !== null && left.has(line.productId))
      left.set(line.productId, left.get(line.productId)! - (Number(line.fixed) || 0));
  }
  return lines.map((line) => {
    if (line.fixed !== null) return line.fixed;
    const want = left.get(line.productId);
    if (want === undefined || line.serialManaged) return "";
    const quantity = Math.max(0, Math.min(want, line.remaining));
    left.set(line.productId, want - quantity);
    return quantity > 0 ? String(quantity) : "";
  });
}

/** 이미 한 번 보내려 했으면 다시 검사한다. setValue로 바꾼 칸에 옛 오류가 남지 않게. */
function recheck(form: UseFormReturn<IssueForm>) {
  if (form.formState.isSubmitted) void form.trigger();
}

/**
 * 세트 수에 맞춰 보낼 수(expected)를 바꾸고 수량을 다시 채운다. all이 아니면 사람이 고친 수량(채운 값과 다른 것)은 남긴다.
 * 이미 한 번 보내려 했으면 검사를 다시 한다.
 */
function refill(form: UseFormReturn<IssueForm>, bundle: BundleIssue, all: boolean) {
  const lines = form.getValues("lines");
  const quantities = fillQuantities(
    lines.map((line) => ({
      productId: line.productId,
      remaining: line.remaining,
      serialManaged: line.serialManaged,
      fixed: line.serialManaged || all || line.quantity === line.filled ? null : line.quantity,
    })),
    bundle,
  );
  lines.forEach((line, i) => {
    form.setValue(`lines.${i}.expected`, expectedOf(bundle, line.productId));
    if (line.serialManaged) return;
    if (all || line.quantity === line.filled) {
      form.setValue(`lines.${i}.quantity`, quantities[i]!);
      form.setValue(`lines.${i}.filled`, quantities[i]!);
    }
  });
  recheck(form);
}

/**
 * 구성품마다 보낼 수(세트당 수량 × 세트 수)와 지금 넣은 수. 덜 보내면 "구성품 부족" 납품이 되고 덜 보낸 수량은 매출 잔량으로 남는다
 * (#90). 문서에 출고할 품목이 없는 구성품도 부족으로 센다. 세트 수량보다 많이 넣으면 누르기 전에 초과를 보인다.
 */
function BundleSummary({ bundle, lines }: { bundle: BundleIssue; lines: IssueFormLine[] }) {
  const sent = sentByProduct(lines);
  const rows = (bundle.bundle.components ?? []).map((c) => {
    const expected = (c.quantityPerSet ?? 0) * bundle.setQuantity;
    return { product: productLabel(c.product), expected, sent: sent.get(c.product?.id ?? "") ?? 0 };
  });
  const short = rows.filter((r) => r.sent < r.expected);
  const over = rows.filter((r) => r.sent > r.expected);
  return (
    <Alert severity={over.length ? "error" : short.length ? "warning" : "success"}>
      {bundleLabel(bundle.bundle)} {formatQuantity(bundle.setQuantity)}세트:{" "}
      {over.length
        ? "세트 수량보다 많이 넣은 구성품이 있습니다. 줄여야 출고할 수 있습니다."
        : short.length
          ? '구성품이 모자라 "구성품 부족" 납품으로 남습니다. 덜 보낸 수량은 매출 잔량으로 남습니다.'
          : "구성품을 모두 보냅니다."}
      <Box component="ul" sx={{ m: 0, pl: 2 }}>
        {rows.map((r) => (
          <li key={r.product}>
            {r.product}: {formatQuantity(r.sent)} / {formatQuantity(r.expected)}
            {r.sent < r.expected && ` (${formatQuantity(r.expected - r.sent)} 부족)`}
            {r.sent > r.expected && ` (${formatQuantity(r.sent - r.expected)} 초과)`}
          </li>
        ))}
      </Box>
    </Alert>
  );
}

interface ExceedsDetails {
  lineNo?: number;
  remaining?: number;
  requested?: number;
}

/**
 * 다른 프로젝트 배정(INV-35). 장비면 그 장비, 수량이면 제품·소유마다 바뀐 뒤 자사 정상 재고(availableQuantity)와 이 프로젝트
 * 배정을 소진하고 남은 보유 배정(allocatedQuantity).
 */
interface AllocatedDetails {
  equipmentId?: string;
  productId?: string;
  availableQuantity?: number;
  allocatedQuantity?: number;
}

/** 잔량 초과·다른 프로젝트 배정은 어느 품목인지와 몇 개까지 되는지 함께 알린다(API "창고 출고"). */
function IssueError({ error, sent }: { error: unknown; sent: IssueForm | undefined }) {
  if (error instanceof ApiError && error.code === "DELIVERY_EXCEEDS_REMAINING") {
    const d = (error.details ?? {}) as ExceedsDetails;
    return (
      <Alert severity="error">
        {d.lineNo}번 품목: 잔량 {formatQuantity(d.remaining)}개인데 {formatQuantity(d.requested)}
        개를 내보내려 했습니다. 문서를 다시 보고 수량을 줄여 주세요.
      </Alert>
    );
  }
  const issued = sent?.lines.filter(isIssued) ?? [];
  if (error instanceof ApiError && error.code === "ALLOCATED_TO_OTHER_PROJECT") {
    const d = (error.details ?? {}) as AllocatedDetails;
    const withEquipment = issued.find((l) => l.equipment.some((e) => e.id === d.equipmentId));
    if (d.equipmentId && withEquipment) {
      const serial = withEquipment.equipment.find((e) => e.id === d.equipmentId)?.serialNo;
      return (
        <Alert severity="error">
          {withEquipment.lineNo}번 품목 {withEquipment.product}: 장비 {serial}은(는) 다른 프로젝트에
          배정돼 있습니다. 그 장비를 빼고 다시 골라 주세요.
        </Alert>
      );
    }
    const mine = issued.filter((l) => l.productId === d.productId);
    if (mine.length > 0 && d.availableQuantity !== undefined && d.allocatedQuantity !== undefined) {
      const requested = mine.reduce((n, l) => n + issuedQuantity(l), 0);
      // 보내기 전 자사 정상 재고 − 이번에 소진되지 않고 남는 보유 배정. 줄의 "출고 가능"과 같은 수다.
      const possible = Math.max(0, d.availableQuantity + requested - d.allocatedQuantity);
      return (
        <Alert severity="error">
          {mine.map((l) => `${l.lineNo}번`).join(", ")} 품목 {mine[0]!.product}: 다른 프로젝트에
          배정된 재고를 빼면 이 프로젝트는 {formatQuantity(possible)}개까지 출고할 수 있습니다(
          {formatQuantity(requested)}개를 내보내려 했습니다). 수량을 줄여 주세요.
        </Alert>
      );
    }
  }
  const names = issued.map((line) => `${line.lineNo}번 품목`);
  return <WorkError error={error} fieldLabel={sentLineLabel(names, FIELD_NAMES)} />;
}

const FIELD_NAMES: Record<string, string> = {
  businessDate: "납품일",
  place: "납품 장소",
  // 출고 요청에는 정정할 때만 사유가 있다.
  reason: "정정 사유",
  "bundle.bundleId": "구성 묶음",
  "bundle.setQuantity": "세트 수",
};
