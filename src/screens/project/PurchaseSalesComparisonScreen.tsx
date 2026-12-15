import {
  alpha,
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterTradeDocumentChange, tradeDocumentKeys } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { booleanOf, nextSearch } from "../common/lists";
import { WorkError } from "../common/work";
import { productLabel } from "../product/ProductPicker";
import {
  comparisonResultLabel,
  documentStatusLabel,
  isPurchaseSide,
  PROJECTS_PATH,
  projectLabel,
  TRADE_DOCUMENTS_PATH,
  tradeTypeLabel,
  useComparison,
  useProject,
  useTradeDocument,
  type ComparisonItem,
  type ComparisonLine,
  type ComparisonQuery,
  type Project,
  comparisonResultTone,
} from "./projects";
import { PageHeader } from "../common/PageHeader";
import { StatusChip } from "../common/DetailList";
import { dialogClose } from "../common/dialog";

type Side = "PURCHASE" | "SALES";

/** B6: 차이 있는 줄은 하늘색 배경, 매입과 매출은 글자 색을 달리한다. */
const PURCHASE_COLOR = "primary.dark";
const SALES_COLOR = "success.dark";
type ProjectDocument = NonNullable<Project["documents"]>[number];

/** 고른 품목. 제품마다 하나만 고를 수 있다(서버가 같은 제품 두 줄을 막는다). */
interface Picked {
  side: Side;
  lines: { productId: string; line: ComparisonLine; label: string }[];
}

const docLabel = (doc: { tradeType?: ProjectDocument["tradeType"]; documentNo?: string }) =>
  `${tradeTypeLabel(doc.tradeType)} ${doc.documentNo || "(번호 없음)"}`;

function toComparisonQuery(search: URLSearchParams): ComparisonQuery {
  return {
    diffOnly: booleanOf(search.get("diffOnly")),
    purchaseDocumentId: search.get("purchaseDocumentId") || undefined,
    salesDocumentId: search.get("salesDocumentId") || undefined,
  };
}

/**
 * S-35 매입·매출 비교(B6). 같은 프로젝트의 매입 쪽(발주서·선발주)과 매출을 제품별로 맞대 보고, 한쪽에만
 * 있는 품목을 반대쪽 문서로 복사한다(DOCUMENT_MANAGE). 취소된 문서는 빼고, 수량은 마감한 수량을 뺀
 * 값이다. 문서 고르기·다른 것만 보기는 주소에 담는다.
 */
export function PurchaseSalesComparisonScreen() {
  const { id = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const query = toComparisonQuery(search);
  const project = useProject(id);
  const comparison = useComparison(id, query);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [copyOpen, setCopyOpen] = useState(false);

  if (project.isPending) {
    return <CircularProgress />;
  }
  if (project.isError) {
    return (
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="error">
          {project.error instanceof ApiError && project.error.status === 404
            ? "없는 프로젝트입니다."
            : errorMessage(project.error)}
        </Alert>
        <Button component={Link} to={PROJECTS_PATH}>
          프로젝트 목록
        </Button>
      </Stack>
    );
  }

  const documents = (project.data.documents ?? []).filter((d) => d.status !== "CANCELLED");
  const purchaseDocs = documents.filter((d) => isPurchaseSide(d.tradeType));
  const salesDocs = documents.filter((d) => d.tradeType === "SALES");
  const items = comparison.data?.items ?? [];

  function update(changes: Record<string, string | undefined>) {
    setPicked(null);
    setSearch(nextSearch(search, changes));
  }

  function toggle(side: Side, item: ComparisonItem, line: ComparisonLine) {
    const productId = item.product?.id ?? "";
    const current = picked?.side === side ? picked.lines : [];
    const same = current.find((p) => p.productId === productId);
    const rest = current.filter((p) => p.productId !== productId);
    const lines =
      same?.line.id === line.id
        ? rest
        : [...rest, { productId, line, label: productLabel(item.product) }];
    setPicked(lines.length ? { side, lines } : null);
  }

  return (
    <Box sx={{ maxWidth: 1300 }}>
      <PageHeader
        back={{ to: `${PROJECTS_PATH}/${id}`, label: projectLabel(project.data) }}
        title="매입·매출 비교"
      />

      <Stack direction="row" spacing={2} sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}>
        <DocumentSelect
          label="매입 문서"
          value={query.purchaseDocumentId}
          options={purchaseDocs}
          onChange={(v) => update({ purchaseDocumentId: v })}
        />
        <DocumentSelect
          label="매출 문서"
          value={query.salesDocumentId}
          options={salesDocs}
          onChange={(v) => update({ salesDocumentId: v })}
        />
        <FormControlLabel
          control={
            <Checkbox
              checked={!!query.diffOnly}
              onChange={(e) => update({ diffOnly: e.target.checked ? "true" : undefined })}
            />
          }
          label="다른 것만"
        />
        <Can need="DOCUMENT_MANAGE">
          <Button
            variant="contained"
            disabled={!picked}
            onClick={() => setCopyOpen(true)}
            aria-label="고른 품목 반대쪽으로 복사"
          >
            {picked
              ? `고른 ${picked.lines.length}개를 ${picked.side === "PURCHASE" ? "매출" : "매입"} 문서로 복사`
              : "반대쪽으로 복사"}
          </Button>
        </Can>
      </Stack>

      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        취소된 문서는 빼고 셉니다. 수량은 마감한 수량을 뺀 값입니다. 한쪽에만 있는 품목은 골라서
        반대쪽 문서로 복사할 수 있습니다(한 번에 한쪽, 제품마다 한 줄).
      </Typography>

      {comparison.isError && <Alert severity="error">{errorMessage(comparison.error)}</Alert>}
      {comparison.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="매입·매출 비교" sx={{ whiteSpace: "nowrap" }}>
          <TableHead>
            <TableRow>
              <TableCell>제품</TableCell>
              <TableCell align="right">매입</TableCell>
              <TableCell align="right">매출</TableCell>
              <TableCell>차이</TableCell>
              <TableCell>결과</TableCell>
              <TableCell>매입 품목</TableCell>
              <TableCell>매출 품목</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((item) => (
              <TableRow
                key={item.product?.id}
                sx={
                  item.result === "MATCH"
                    ? undefined
                    : { bgcolor: (theme) => alpha(theme.palette.info.light, 0.12) }
                }
              >
                <TableCell>{productLabel(item.product)}</TableCell>
                <TableCell align="right" sx={{ color: PURCHASE_COLOR }}>
                  {item.purchaseQuantity}
                </TableCell>
                <TableCell align="right" sx={{ color: SALES_COLOR }}>
                  {item.salesQuantity}
                </TableCell>
                <TableCell>{differenceOf(item)}</TableCell>
                <TableCell>
                  <StatusChip
                    label={comparisonResultLabel(item.result)}
                    tone={comparisonResultTone(item.result)}
                  />
                </TableCell>
                <TableCell sx={{ color: PURCHASE_COLOR }}>
                  <LineList
                    item={item}
                    lines={item.purchaseLines ?? []}
                    side="PURCHASE"
                    pickable={item.result === "PURCHASE_ONLY"}
                    picked={picked}
                    onToggle={toggle}
                  />
                </TableCell>
                <TableCell sx={{ color: SALES_COLOR }}>
                  <LineList
                    item={item}
                    lines={item.salesLines ?? []}
                    side="SALES"
                    pickable={item.result === "SALES_ONLY"}
                    picked={picked}
                    onToggle={toggle}
                  />
                </TableCell>
              </TableRow>
            ))}
            {comparison.isSuccess && items.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  {query.diffOnly ? "다른 품목이 없습니다." : "비교할 품목이 없습니다."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {picked && (
        <CopyLineDialog
          open={copyOpen}
          projectId={id}
          picked={picked}
          targets={(picked.side === "PURCHASE" ? salesDocs : purchaseDocs).filter(
            (d) => d.status === "DRAFT" || d.status === "CONFIRMED",
          )}
          onClose={() => setCopyOpen(false)}
          onCopied={() => {
            setCopyOpen(false);
            setPicked(null);
          }}
        />
      )}
    </Box>
  );
}

function differenceOf(item: ComparisonItem): string {
  if (item.unsoldQuantity) return `미판매 ${item.unsoldQuantity}`;
  if (item.shortQuantity) return `부족 ${item.shortQuantity}`;
  return "";
}

function DocumentSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: ProjectDocument[];
  onChange: (value: string | undefined) => void;
}) {
  const id = useId();
  return (
    <FormControl size="small" sx={{ minWidth: 220 }}>
      <InputLabel id={id}>{label}</InputLabel>
      <Select
        labelId={id}
        label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <MenuItem value="">전체</MenuItem>
        {options.map((doc) => (
          <MenuItem key={doc.id} value={doc.id}>
            {docLabel(doc)} · {doc.partner?.partnerName ?? ""}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

/** 한 제품의 한쪽 품목들. 한쪽에만 있는 품목이면 고를 수 있다. 다른 쪽을 고르는 중이면 막는다. */
function LineList({
  item,
  lines,
  side,
  pickable,
  picked,
  onToggle,
}: {
  item: ComparisonItem;
  lines: ComparisonLine[];
  side: Side;
  pickable: boolean;
  picked: Picked | null;
  onToggle: (side: Side, item: ComparisonItem, line: ComparisonLine) => void;
}) {
  return (
    <Stack spacing={0}>
      {lines.map((line) => {
        const text = (
          <>
            <Link to={`${TRADE_DOCUMENTS_PATH}/${line.document?.id}`}>
              {docLabel(line.document ?? {})}
            </Link>{" "}
            {line.lineNo}번 · {line.quantity}개
          </>
        );
        if (!pickable) {
          return (
            <Typography key={line.id} variant="body2">
              {text}
            </Typography>
          );
        }
        const checked = !!picked?.lines.some((p) => p.line.id === line.id);
        return (
          <Can
            key={line.id}
            need="DOCUMENT_MANAGE"
            otherwise={<Typography variant="body2">{text}</Typography>}
          >
            <Stack direction="row" sx={{ alignItems: "center" }}>
              <Checkbox
                size="small"
                checked={checked}
                disabled={!!picked && picked.side !== side}
                onChange={() => onToggle(side, item, line)}
                slotProps={{
                  input: {
                    "aria-label": `${productLabel(item.product)} ${docLabel(line.document ?? {})} ${line.lineNo}번 고르기`,
                  },
                }}
              />
              <Typography variant="body2">{text}</Typography>
            </Stack>
          </Can>
        );
      })}
    </Stack>
  );
}

/**
 * 고른 품목을 반대쪽 문서(작성 중·확정)로 복사. 대상 문서의 version은 문서 상세에서 읽는다. 다른 사람이
 * 먼저 고쳤으면(VERSION_CONFLICT) 대상 문서를 다시 읽어 다시 보낼 수 있게 한다.
 */
function CopyLineDialog({
  open,
  projectId,
  picked,
  targets,
  onClose,
  onCopied,
}: {
  open: boolean;
  projectId: string;
  picked: Picked;
  targets: ProjectDocument[];
  onClose: () => void;
  onCopied: () => void;
}) {
  const queryClient = useQueryClient();
  const [targetId, setTargetId] = useState("");
  const target = useTradeDocument(targetId, open && !!targetId);
  const copy = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/project/{id}/purchase-sales-comparison/copy-line", {
          params: { path: { id: projectId } },
          body: {
            sourceLineIds: picked.lines.map((p) => p.line.id!),
            targetDocumentId: targetId,
            targetVersion: target.data!.version!,
          },
        }),
      ),
    onSuccess: async () => {
      await afterTradeDocumentChange(queryClient, targetId);
      setTargetId("");
      onCopied();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "VERSION_CONFLICT") {
        void queryClient.invalidateQueries({ queryKey: tradeDocumentKeys.detail(targetId) });
      }
    },
  });
  const sideLabel = picked.side === "PURCHASE" ? "매출" : "매입";
  const lineLabel = (field: string) => {
    const match = /^sourceLineIds\[(\d+)\]/.exec(field);
    return match ? (picked.lines[Number(match[1])]?.label ?? field) : field;
  };

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { pending: copy.isPending })}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>{`고른 품목을 ${sideLabel} 문서로 복사`}</DialogTitle>
      <DialogContent>
        {copy.isError && (
          <Box sx={{ mb: 2 }}>
            <WorkError error={copy.error} fieldLabel={lineLabel} />
          </Box>
        )}
        <DialogContentText sx={{ mb: 2 }}>
          고른 문서에 새 품목으로 더합니다:{" "}
          {picked.lines.map((p) => `${p.label} ${p.line.quantity}개`).join(", ")}
        </DialogContentText>
        {targets.length === 0 ? (
          <Alert severity="info">복사할 수 있는 작성 중·확정 {sideLabel} 문서가 없습니다.</Alert>
        ) : (
          <FormControl fullWidth sx={{ mt: 1 }}>
            <InputLabel id="copy-line-target">복사할 문서</InputLabel>
            <Select
              labelId="copy-line-target"
              label="복사할 문서"
              value={targetId}
              onChange={(e) => {
                copy.reset();
                setTargetId(e.target.value);
              }}
            >
              {targets.map((doc) => (
                <MenuItem key={doc.id} value={doc.id}>
                  {docLabel(doc)} · {doc.partner?.partnerName ?? ""} ·{" "}
                  {documentStatusLabel(doc.status)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        {target.isFetching && <LinearProgress sx={{ mt: 2 }} aria-label="문서 불러오는 중" />}
        {target.isError && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {errorMessage(target.error)}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        <Button
          variant="contained"
          disabled={!target.data || target.isFetching || copy.isPending}
          onClick={() => copy.mutate()}
        >
          복사
        </Button>
      </DialogActions>
    </Dialog>
  );
}
