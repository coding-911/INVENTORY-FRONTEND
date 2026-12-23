import {
  Autocomplete,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from "@mui/material";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { formatQuantity } from "../common/lists";
import {
  projectLabel,
  PURCHASE_SIDE,
  tradeTypeLabel,
  useProjectList,
  useTradeDocument,
  useTradeDocumentList,
  type TradeDocument,
  type TradeDocumentListQuery,
} from "../project/projects";

/** 직납으로 받은 공급사 발주 품목. remaining은 그 발주 품목의 잔량. */
export interface PurchaseChoice {
  lineId: string;
  lineNo: number;
  documentId: string;
  documentNo: string;
  remaining: number;
}

const SEARCH_DELAY_MS = 300;

type DocumentChoice = Pick<
  TradeDocument,
  "id" | "documentNo" | "tradeType" | "partner" | "project"
>;

const documentLabel = (d: DocumentChoice) =>
  `${d.documentNo ?? "(번호 없음)"}${d.partner?.partnerName ? ` · ${d.partner.partnerName}` : ""}`;

/**
 * 직납 발주 품목 고르기 (S-61). 그 제품의 직납 품목에 잔량이 남은 확정 매입·선발주 문서를 문서번호로 찾고(오래된 것부터 20개),
 * 고른 문서에서 직납 경로이고 잔량이 남은 그 제품 품목을 고른다. 품목이 하나면 바로 고른다. 발주는 매출과 같은
 * 프로젝트(projectId)나 스탁 프로젝트 것만 보인다(서버도 그 밖은 TRADE_LINE_MISMATCH로 막는다). 같은 프로젝트 문서가 먼저다.
 */
export function PurchaseLinePicker({
  productId,
  projectId,
  required,
  value,
  onChange,
  error,
  helperText,
}: {
  productId: string;
  projectId: string;
  required?: boolean;
  value: PurchaseChoice | null;
  onChange: (value: PurchaseChoice | null) => void;
  error?: boolean;
  helperText?: string;
}) {
  const [document, setDocument] = useState<DocumentChoice | null>(
    value ? { id: value.documentId, documentNo: value.documentNo } : null,
  );
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const stock = useProjectList({ keyword: "STOCK", includeStock: true, size: 10 });
  const stockId = stock.data?.items?.find((p) => p.isStock)?.id;
  const query = {
    tradeType: PURCHASE_SIDE,
    status: ["CONFIRMED"],
    productId,
    route: "DIRECT" as const,
    hasRemaining: true,
    // 고른 문서의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 문서도 보인다.
    documentNo:
      keyword && keyword !== (document ? documentLabel(document) : "") ? keyword : undefined,
    size: 20,
    sort: ["documentDate,asc"],
  } satisfies TradeDocumentListQuery;
  const own = useTradeDocumentList({ ...query, projectId }, !!projectId);
  const fromStock = useTradeDocumentList(
    { ...query, projectId: stockId },
    !!stockId && stockId !== projectId,
  );
  const options = [...(own.data?.items ?? []), ...(fromStock.data?.items ?? [])];
  const list = {
    isError: own.isError || fromStock.isError || stock.isError,
    isFetching: own.isFetching || fromStock.isFetching || stock.isFetching,
    refetch: () => {
      void own.refetch();
      void stock.refetch();
      if (stockId) void fromStock.refetch();
    },
  };
  const detail = useTradeDocument(document?.id ?? "", !!document?.id);
  const candidates = (detail.data?.lines ?? [])
    .filter(
      (l) => l.route === "DIRECT" && l.product?.id === productId && (l.remainingQuantity ?? 0) > 0,
    )
    .map((l): PurchaseChoice => ({
      lineId: l.id!,
      lineNo: l.lineNo ?? 0,
      documentId: detail.data!.id!,
      documentNo: detail.data!.documentNo ?? "",
      remaining: l.remainingQuantity ?? 0,
    }));
  const only = candidates.length === 1 ? candidates[0] : undefined;
  // 고를 품목이 하나뿐이면 바로 고른다.
  useEffect(() => {
    if (only && value?.lineId !== only.lineId) onChange(only);
  }, [only, value?.lineId, onChange]);

  const empty = !!document && detail.isSuccess && candidates.length === 0;
  return (
    <Stack spacing={0.5}>
      <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap", rowGap: 2 }}>
        <Autocomplete<DocumentChoice>
          value={document}
          onChange={(_, next) => {
            // 같은 문서를 다시 고른 것이면 고른 품목을 그대로 둔다.
            if (next?.id === document?.id) return;
            setDocument(next);
            onChange(null);
          }}
          inputValue={input}
          onInputChange={(_, next) => setInput(next)}
          options={options}
          filterOptions={(options) => options}
          getOptionLabel={documentLabel}
          renderOption={(props, option) => (
            <li {...props} key={option.id}>
              {tradeTypeLabel(option.tradeType)} {documentLabel(option)}
              {option.project?.id !== projectId && ` · ${projectLabel(option.project)}`}
            </li>
          )}
          isOptionEqualToValue={(option, selected) => option.id === selected.id}
          {...pickerList(
            list,
            "이 프로젝트·스탁 프로젝트에 이 제품의 잔량이 남은 확정 발주가 없습니다",
          )}
          // 줄 입력 표는 최소 폭을 없앤다. 그때도 칸을 채우고, 품목 칸과 같이 못 들어가면 줄을 나눈다.
          sx={{ minWidth: 280, flex: "1 1 200px" }}
          renderInput={(params) => (
            <TextField
              {...params}
              label="발주 문서"
              required={required}
              // 문서를 골랐어도 발주 품목을 고르는 칸이 없으면 이 칸이 잘못된 것이다.
              error={empty || (error && candidates.length <= 1)}
            />
          )}
        />
        {candidates.length > 1 && (
          <FormControl sx={{ minWidth: 160 }} required={required} error={error && !value}>
            <InputLabel id={`purchase-line-${productId}`}>발주 품목</InputLabel>
            <Select
              labelId={`purchase-line-${productId}`}
              label="발주 품목"
              value={value?.lineId ?? ""}
              onChange={(e) =>
                onChange(candidates.find((c) => c.lineId === e.target.value) ?? null)
              }
            >
              {candidates.map((c) => (
                <MenuItem key={c.lineId} value={c.lineId}>
                  {c.lineNo}번 · 잔량 {formatQuantity(c.remaining)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
      </Stack>
      <FormHelperText error={error || empty}>
        {empty
          ? "이 발주에는 직납으로 받을 이 제품의 잔량이 없습니다"
          : (helperText ??
            (value
              ? `${value.documentNo} ${value.lineNo}번 품목 · 발주 잔량 ${formatQuantity(value.remaining)}`
              : ""))}
      </FormHelperText>
    </Stack>
  );
}
