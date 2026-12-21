import {
  alpha,
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormHelperText,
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
import { useId, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { afterTradeDocumentChange } from "../../api/invalidation";
import { Can } from "../../auth/can";
import { booleanOf, formatQuantity, nextSearch } from "../common/lists";
import { useNotice } from "../common/notice";
import { isVersionConflict, sentLineLabel, WorkError } from "../common/work";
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
import { QueryNotice, QueryState } from "../common/QueryState";
import { StatusChip } from "../common/DetailList";
import { dialogClose } from "../common/dialog";
import { focusInvalidSoon } from "../common/focus";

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

/** 고른 것 가운데 지금 비교에서도 한쪽에만 있는 품목. 다시 읽어 와 반대쪽에도 생긴 품목(복사된 것)은 빠진다. */
function stillOneSided(picked: Picked | null, items: ComparisonItem[]): Picked | null {
  if (!picked) return null;
  const purchase = picked.side === "PURCHASE";
  const pickable = items
    .filter((item) => item.result === (purchase ? "PURCHASE_ONLY" : "SALES_ONLY"))
    .flatMap((item) => (purchase ? item.purchaseLines : item.salesLines) ?? []);
  const lines = picked.lines.filter((p) => pickable.some((line) => line.id === p.line.id));
  return lines.length ? { ...picked, lines } : null;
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
  const project = useProject(id);
  return (
    <QueryState
      query={project}
      notFound="없는 프로젝트입니다."
      back={{ to: PROJECTS_PATH, label: "프로젝트 목록" }}
    >
      {(p) => <Comparison id={id} project={p} />}
    </QueryState>
  );
}

/** 오류로 끝난 마지막 복사의 때. 화면을 나갔다 와도 그 뒤에 읽은 비교가 올 때까지 막게 화면 밖에 둔다. */
let lastUnsureAt = 0;
const markUnsure = () => (lastUnsureAt = Date.now());

function Comparison({ id, project }: { id: string; project: Project }) {
  const [search, setSearch] = useSearchParams();
  const query = toComparisonQuery(search);
  const comparison = useComparison(id, query);
  const [chosen, setChosen] = useState<Picked | null>(null);
  // key를 바꿔 열 때마다 복사 대화상자를 새로 만든다.
  const [copy, setCopy] = useState({ open: false, key: 0 });
  const closeCopy = () => setCopy((c) => ({ ...c, open: false }));
  // 오류로 끝난 복사를 닫은 때. 복사됐을 수 있어 그 뒤에 읽은 비교가 올 때까지 복사 버튼을 막는다. 옛 비교를 보고 다른
  // 문서로 복사하면 같은 품목이 두 번 들어간다.
  const [unsureAt, setUnsureAt] = useState(lastUnsureAt);
  const stale = comparison.dataUpdatedAt < unsureAt;

  const documents = (project.documents ?? []).filter((d) => d.status !== "CANCELLED");
  const purchaseDocs = documents.filter((d) => isPurchaseSide(d.tradeType));
  const salesDocs = documents.filter((d) => d.tradeType === "SALES");
  const items = comparison.data?.items ?? [];
  const picked = stillOneSided(chosen, items);

  function update(changes: Record<string, string | undefined>) {
    setChosen(null);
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
    setChosen(lines.length ? { side, lines } : null);
  }

  /** 대화상자에는 연 때 고른 것을 준다. 연 동안 비교를 다시 읽어 와도 같은 버튼은 같은 품목을 보낸다. */
  function openCopy() {
    setChosen(picked);
    setCopy((c) => ({ open: true, key: c.key + 1 }));
  }

  return (
    <Box sx={{ maxWidth: 1300 }}>
      <PageHeader
        back={{ to: `${PROJECTS_PATH}/${id}`, label: projectLabel(project) }}
        title="매입·매출 비교"
      />

      <Stack direction="row" spacing={2} sx={{ mb: 2, flexWrap: "wrap", alignItems: "center" }}>
        <DocumentSelect
          label="발주서·선발주"
          value={query.purchaseDocumentId}
          options={purchaseDocs}
          onChange={(v) => update({ purchaseDocumentId: v })}
        />
        <DocumentSelect
          label="매출서"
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
            disabled={!picked || stale}
            onClick={openCopy}
            aria-label="고른 품목 반대쪽으로 복사"
          >
            {picked
              ? `고른 ${formatQuantity(picked.lines.length)}개를 ${picked.side === "PURCHASE" ? "매출서" : "발주서·선발주"}로 복사`
              : "반대쪽으로 복사"}
          </Button>
        </Can>
      </Stack>

      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        취소된 문서는 빼고 작성 중 문서는 넣어 셉니다(프로젝트 진행표는 확정·완료 문서만 셉니다).
        수량은 마감한 수량을 뺀 값입니다. 한쪽에만 있는 품목은 골라서 반대쪽 문서로 복사할 수
        있습니다(한 번에 한쪽, 제품마다 한 줄).
      </Typography>

      {stale && (comparison.isError || comparison.isPaused) ? (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => void comparison.refetch()}>
              다시 시도
            </Button>
          }
        >
          앞서 보낸 복사가 반영됐을 수 있습니다. 비교를 다시 읽어야 복사할 수 있습니다.
        </Alert>
      ) : (
        <QueryNotice query={comparison} />
      )}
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
                  {formatQuantity(item.purchaseQuantity)}
                </TableCell>
                <TableCell align="right" sx={{ color: SALES_COLOR }}>
                  {formatQuantity(item.salesQuantity)}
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

      {chosen && (
        <CopyLineDialog
          key={copy.key}
          open={copy.open}
          projectId={id}
          picked={chosen}
          targets={(chosen.side === "PURCHASE" ? salesDocs : purchaseDocs).filter(
            (d) => d.status === "DRAFT" || d.status === "CONFIRMED",
          )}
          onClose={(unsure) => {
            closeCopy();
            if (unsure) setUnsureAt(markUnsure());
          }}
          onCopied={() => {
            closeCopy();
            setChosen(null);
          }}
        />
      )}
    </Box>
  );
}

function differenceOf(item: ComparisonItem): string {
  if (item.unsoldQuantity) return `미판매 ${formatQuantity(item.unsoldQuantity)}`;
  if (item.shortQuantity) return `부족 ${formatQuantity(item.shortQuantity)}`;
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
            {line.lineNo}번 · {formatQuantity(line.quantity)}개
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
 * 고른 품목을 반대쪽 문서(작성 중·확정)로 복사. 대상 문서의 version은 문서 상세에서 읽는다. 오류로 끝난 요청도
 * 반영됐을 수 있어, 닫을 때 성공했을 때와 같은 화면을 다시 읽는다. 다른 사람이 먼저 고쳤으면(VERSION_CONFLICT)
 * 복사 대신 최신 내용 다시 보기(취소와 같다)를 보여 준다. 고른 품목은 닫아도 남고, 복사된 것은 다시 읽어 오면 빠진다.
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
  /** unsure: 오류로 끝난 채 닫아 복사가 반영됐는지 모른다. */
  onClose: (unsure: boolean) => void;
  onCopied: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const [targetId, setTargetId] = useState("");
  const target = useTradeDocument(targetId, open && !!targetId);
  const box = useRef<HTMLDivElement>(null);
  const [checked, setChecked] = useState(false);
  const missing = checked && !targetId;
  // 오류로 끝난 요청이 있다. 문서를 다시 골라 오류를 지워도 닫을 때 다시 읽게 따로 둔다.
  const [failed, setFailed] = useState(false);
  const copy = useMutation({
    mutationFn: async (lines: Picked["lines"]) =>
      unwrap(
        await api.POST("/api/v1/project/{id}/purchase-sales-comparison/copy-line", {
          params: { path: { id: projectId } },
          body: {
            sourceLineIds: lines.map((p) => p.line.id!),
            targetDocumentId: targetId,
            targetVersion: target.data!.version!,
          },
        }),
      ),
    onSuccess: async () => {
      await afterTradeDocumentChange(queryClient, targetId);
      setTargetId("");
      onCopied();
      notify({
        message: `고른 품목을 ${docLabel(targets.find((d) => d.id === targetId) ?? {})}에 복사했습니다`,
      });
    },
    onError: () => {
      // 대화상자를 닫지 않고 화면을 나갈 수도 있다.
      markUnsure();
      setFailed(true);
    },
  });
  const conflict = isVersionConflict(copy.error);

  function send() {
    setChecked(true);
    if (targetId) copy.mutate(picked.lines);
    else focusInvalidSoon(box);
  }

  function close() {
    onClose(failed);
    if (failed) void afterTradeDocumentChange(queryClient, targetId);
  }

  const sideLabel = picked.side === "PURCHASE" ? "매출서" : "발주서·선발주";
  const sentLabel = sentLineLabel(
    copy.variables?.map((p) => p.label),
    { targetDocumentId: "복사할 문서", sourceLineIds: "고른 품목" },
  );
  // 이 요청은 품목을 lines가 아니라 sourceLineIds로 보낸다.
  const lineLabel = (field: string) => sentLabel(field.replace(/^sourceLineIds(?=\[)/, "lines"));

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: targetId !== "", pending: copy.isPending })}
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle>{`고른 품목을 ${sideLabel}로 복사`}</DialogTitle>
      <DialogContent ref={box}>
        {copy.isError && (
          <Box sx={{ mb: 2 }}>
            <WorkError error={copy.error} fieldLabel={lineLabel} />
          </Box>
        )}
        <DialogContentText sx={{ mb: 2 }}>
          고른 문서에 새 품목으로 더합니다:{" "}
          {picked.lines.map((p) => `${p.label} ${formatQuantity(p.line.quantity)}개`).join(", ")}
        </DialogContentText>
        {targets.length === 0 ? (
          <Alert severity="info">복사할 수 있는 작성 중·확정 {sideLabel}가 없습니다.</Alert>
        ) : (
          <FormControl fullWidth required error={missing} sx={{ mt: 1 }} disabled={copy.isPending}>
            <InputLabel id="copy-line-target">복사할 문서</InputLabel>
            <Select
              labelId="copy-line-target"
              label="복사할 문서"
              aria-describedby={missing ? "copy-line-target-help" : undefined}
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
            {missing && (
              <FormHelperText id="copy-line-target-help">복사할 문서를 골라 주세요</FormHelperText>
            )}
          </FormControl>
        )}
        {target.isFetching && <LinearProgress sx={{ mt: 2 }} aria-label="문서 불러오는 중" />}
        {target.isError && (
          <Box sx={{ mt: 2 }}>
            <QueryNotice query={target} />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={copy.isPending}>
          취소
        </Button>
        {conflict ? (
          <Button variant="contained" onClick={close}>
            최신 내용 다시 보기
          </Button>
        ) : (
          <Button
            variant="contained"
            disabled={
              targets.length === 0 ||
              (!!targetId && !target.data) ||
              target.isFetching ||
              copy.isPending
            }
            onClick={send}
          >
            복사
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
