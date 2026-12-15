import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import {
  afterStockCountChange,
  afterStockCountSubmit,
  stockCountKeys,
} from "../../api/invalidation";
import type { components } from "../../api/schema";
import { REVIEWS_PATH } from "../admin/reviews";
import { useIdempotencyKey, WorkError } from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { STOCK_CONDITIONS, type StockCondition } from "./inventory";
import {
  hasDifference,
  lineName,
  sentLineLabel,
  type StockCount,
  type StockCountLine,
} from "./stockCounts";
import { dialogClose } from "../common/dialog";

export type LineInput = components["schemas"]["Line"];

/** 한 줄 대화상자의 서버 오류는 보낸 줄이 하나라 "이 품목"이다. */
const singleLine = (field: string) => (/^lines\[0]/.test(field) ? "이 품목" : field);

/** 시리얼 칸의 한 줄 = 시리얼 하나. 빈 줄은 무시한다. */
function serialsOf(text: string): string[] {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 시리얼 제품의 수량·시리얼 입력 검사. 시리얼은 수량보다 많을 수 없고 같은 시리얼이 두 번 있으면 안 된다. 모자란 만큼은
 * 시리얼을 모르는 장비(미확인·읽지 못함)로 센다(재고 원장 처리 규칙 12.2).
 */
function checkCount(quantity: string, serials: string[] | null): string | undefined {
  if (!/^\d+$/.test(quantity)) return "0 이상의 수량을 넣어 주세요";
  if (serials && serials.length > Number(quantity)) return "시리얼이 수량보다 많습니다";
  if (serials && new Set(serials).size !== serials.length) return "같은 시리얼이 두 번 있습니다";
  return undefined;
}

/** 서버에 보낼 시리얼: 아는 시리얼 + 모자란 만큼 빈 값. 시리얼 제품이 아니면 빈 목록. */
function serialsToSend(quantity: number, serials: string[] | null): string[] {
  if (!serials) return [];
  return [...serials, ...Array<string>(Math.max(0, quantity - serials.length)).fill("")];
}

/** 표에서 고쳤지만 저장하지 않은 수량. 품목 id → 넣은 값이고, 저장된 값과 다른 것만. */
export type Drafts = Record<string, string>;

export function changedDrafts(lines: StockCountLine[], drafts: Drafts): [string, string][] {
  return Object.entries(drafts).filter(([id, value]) => {
    const line = lines.find((l) => l.id === id);
    // 이 실사에 없는 품목(지워졌거나 다른 실사의 것)은 세지 않는다.
    if (!line) return false;
    return value !== (line.countedQuantity == null ? "" : String(line.countedQuantity));
  });
}

/** 저장할 입력. 수량만 바꾸고 다시 셈·메모는 그대로 보낸다. 숫자가 아닌 값이 있으면 null. */
export function draftInputs(lines: StockCountLine[], drafts: Drafts): LineInput[] | null {
  const changed = changedDrafts(lines, drafts);
  if (changed.some(([, v]) => !/^\d+$/.test(v))) return null;
  return changed.map(([id, value]) => {
    const original = lines.find((l) => l.id === id)!;
    return {
      lineId: id,
      countedQuantity: Number(value),
      recounted: original.recounted,
      note: original.note,
      serials: [],
    };
  });
}

/** 숫자가 아닌 초안이 있는 품목 이름. 이것이 있으면 저장할 수 없다. */
export function invalidDraftNames(lines: StockCountLine[], drafts: Drafts): string[] {
  const ids = new Set(
    changedDrafts(lines, drafts)
      .filter(([, v]) => !/^\d+$/.test(v))
      .map(([id]) => id),
  );
  return lines.filter((l) => ids.has(l.id!)).map(lineName);
}

/**
 * 실사 수량 입력(PATCH). 보낸 품목만 바뀐다. 받은 실사로 상세를 바로 바꾼다. onSaved는 저장한 품목 id로
 * 부른다. 대화상자가 응답 전에 없어져도 불린다.
 */
export function useEnterLines(
  count: StockCount,
  { onSaved }: { onSaved?: (lineIds: string[]) => void } = {},
) {
  const queryClient = useQueryClient();
  const id = count.id!;
  return useMutation({
    mutationFn: async (lines: LineInput[]) =>
      unwrap(
        await api.PATCH("/api/v1/inventory/stock-count/{id}/line", {
          params: { path: { id } },
          body: { version: count.version!, lines },
        }),
      ),
    onSuccess: async (_data, lines) => {
      await afterStockCountChange(queryClient, id);
      onSaved?.(lines.flatMap((l) => (l.lineId ? [l.lineId] : [])));
    },
  });
}

/**
 * 다른 사람이 먼저 고쳐(VERSION_CONFLICT) 수량 저장이 막혔으면 저장 대신 "최신 내용 다시 보기"를 둔다. 상세만
 * 다시 받고 오류를 지운다. 표의 초안은 그대로 두어 새 내용과 다시 비교하고 새 version으로 보낸다.
 */
export function useConflictReload(count: StockCount, enter: { error: unknown; reset: () => void }) {
  const queryClient = useQueryClient();
  return {
    conflict: enter.error instanceof ApiError && enter.error.code === "VERSION_CONFLICT",
    reload: async () => {
      await queryClient.invalidateQueries({ queryKey: stockCountKeys.detail(count.id!) });
      enter.reset();
    },
  };
}

/** S-81 실사 시작: 범위를 잠그고(INV-48) 지금 장부 수량·장비를 적는다. 기준일 당일에만. */
export function StartDialog({
  count,
  open,
  onClose,
}: {
  count: StockCount;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const start = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/inventory/stock-count/{id}/start", {
          params: { path: { id: count.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { version: count.version! },
        }),
      ),
    onSuccess: async () => {
      idempotency.renew();
      await afterStockCountChange(queryClient, count.id!);
      onClose();
    },
    onError: idempotency.afterError,
  });

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { pending: start.isPending })}
      aria-labelledby="start-title"
    >
      <DialogTitle id="start-title">실사 시작</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {start.isError && <WorkError error={start.error} />}
          <DialogContentText>
            시작하면 범위 안 재고의 다른 처리(입고·출고·옮기기 등)가 끝날 때까지 막히고, 지금 장부
            수량과 장비를 적습니다.
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        <Button variant="contained" disabled={start.isPending} onClick={() => start.mutate()}>
          시작
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * S-81 실사 제출. 세지 않은 품목이 있으면 낼 수 없다. 차이가 없으면 바로 끝나 잠금이 풀리고(#85), 있으면 승인자를 골라
 * 승인 요청을 보낸다. 승인하면 기준일로 실사 조정이 기록되고, 반려하면 입력을 두고 다시 센다(#61).
 * 표에 저장하지 않은 수량이 있으면 그것을 먼저 저장해야 낼 수 있다(저장한 수량으로만 판단하므로).
 */
export function SubmitDialog({
  count,
  open,
  drafts,
  onDraftsSaved,
  onClose,
  onDone,
}: {
  count: StockCount;
  open: boolean;
  drafts: Drafts;
  /** 저장한 초안(품목 id → 보낸 값). 그 값 그대로인 초안만 버린다. */
  onDraftsSaved: (sent: Map<string, string>) => void;
  onClose: () => void;
  onDone: (reviewRequestId: string | undefined) => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const enter = useEnterLines(count);
  const { conflict, reload } = useConflictReload(count, enter);
  const [reviewer, setReviewer] = useState<Approver | null>(null);
  const [missing, setMissing] = useState(false);
  const lines = count.lines ?? [];
  const unsaved = changedDrafts(lines, drafts).length;
  const toSave = draftInputs(lines, drafts);
  const uncounted = lines.filter((l) => l.countedQuantity == null).length;
  const different = lines.filter(hasDifference).length;

  const submit = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/inventory/stock-count/{id}/submit", {
          params: { path: { id: count.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { version: count.version!, reviewerId: different ? reviewer?.id : undefined },
        }),
      ),
    onSuccess: async (result) => {
      idempotency.renew();
      await afterStockCountSubmit(queryClient, count.id!);
      onClose();
      onDone(result.reviewRequestId);
    },
    onError: idempotency.afterError,
  });

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { pending: submit.isPending || enter.isPending })}
      aria-labelledby="submit-title"
      fullWidth
    >
      <DialogTitle id="submit-title">실사 제출</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {submit.isError && <WorkError error={submit.error} />}
          {enter.isError && (
            <WorkError
              error={enter.error}
              fieldLabel={sentLineLabel(
                (toSave ?? []).map((i) => lines.find((l) => l.id === i.lineId)),
              )}
            />
          )}
          {unsaved > 0 ? (
            <Alert
              severity="warning"
              action={
                conflict ? (
                  <Button color="inherit" size="small" onClick={() => void reload()}>
                    최신 내용 다시 보기
                  </Button>
                ) : (
                  toSave && (
                    <Button
                      color="inherit"
                      size="small"
                      disabled={enter.isPending}
                      onClick={() => {
                        // 누른 때 보낸 값. 닫고 표에 더 넣은 값은 저장이 끝나도 남긴다.
                        const sent = new Map(changedDrafts(lines, drafts));
                        enter.mutate(toSave, { onSuccess: () => onDraftsSaved(sent) });
                      }}
                    >
                      저장하고 계속
                    </Button>
                  )
                )
              }
            >
              표에 저장하지 않은 수량이 {unsaved}개 있습니다. 저장한 수량으로만 판단하므로 먼저
              저장해야 낼 수 있습니다.
              {!toSave &&
                ` 숫자가 아닌 칸이 있어 표에서 고쳐야 합니다: ${invalidDraftNames(lines, drafts).join(", ")}`}
            </Alert>
          ) : uncounted > 0 ? (
            <Alert severity="warning">
              세지 않은 품목이 {uncounted}개 있습니다. 모두 센 뒤에 낼 수 있습니다(없으면 0).
            </Alert>
          ) : different === 0 ? (
            <DialogContentText>
              차이가 없습니다. 내면 바로 끝나고 범위의 잠금이 풀립니다.
            </DialogContentText>
          ) : (
            <>
              <DialogContentText>
                차이가 있는 품목이 {different}개 있습니다. 승인되면 기준일({count.baseDate})로 실사
                조정이 기록됩니다.
              </DialogContentText>
              <ApproverPicker
                value={reviewer}
                onChange={(next) => {
                  setReviewer(next);
                  setMissing(false);
                }}
                error={missing}
                helperText={missing ? "승인자를 골라 주세요" : undefined}
              />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        <Button
          variant="contained"
          disabled={submit.isPending || uncounted > 0 || unsaved > 0}
          onClick={() => {
            if (different && !reviewer) {
              setMissing(true);
              return;
            }
            submit.mutate();
          }}
        >
          제출
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** S-81 실사 취소. 끝나기 전까지. 승인 대기였으면 승인 요청도 닫힌다. 사유는 필수. */
export function CancelDialog({
  count,
  open,
  onClose,
}: {
  count: StockCount;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const cancel = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/inventory/stock-count/{id}/cancel", {
          params: { path: { id: count.id! } },
          body: { version: count.version!, reason: reason.trim() },
        }),
      ),
    onSuccess: async () => {
      await afterStockCountSubmit(queryClient, count.id!);
      onClose();
    },
  });

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, { dirty: reason.trim() !== "", pending: cancel.isPending })}
      aria-labelledby="cancel-title"
      fullWidth
    >
      <DialogTitle id="cancel-title">실사 취소</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {cancel.isError && <WorkError error={cancel.error} />}
          {count.status === "REVIEW" && (
            <Alert severity="info">승인 대기 중인 요청도 닫힙니다.</Alert>
          )}
          <TextField
            label="취소 사유"
            required
            multiline
            minRows={2}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setMissing(false);
            }}
            error={missing}
            helperText={missing ? "취소 사유를 넣어 주세요" : undefined}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        <Button
          variant="contained"
          color="error"
          disabled={cancel.isPending}
          onClick={() => {
            if (!reason.trim()) {
              setMissing(true);
              return;
            }
            cancel.mutate();
          }}
        >
          실사 취소
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** 지금 입력돼 있는 시리얼(장부에만 있음 빼고, 모르는 장비 빼고). */
function enteredSerials(line: StockCountLine): string[] {
  return (line.serials ?? [])
    .filter((s) => s.result !== "MISSING" && s.serialNo)
    .map((s) => s.serialNo!);
}

/** S-81 품목 하나 입력: 실물 수량, 시리얼(시리얼 제품), 다시 셈, 메모. */
export function LineDialog({
  count,
  line,
  draft,
  open,
  onSaved,
  onClose,
}: {
  count: StockCount;
  line: StockCountLine;
  /** 표에 넣고 저장하지 않은 수량. 있으면 그것으로 연다. */
  draft?: string;
  open: boolean;
  /**
   * 저장하면 표의 그 품목 초안을 버린다(저장한 값이 초안에 덮이지 않게). 응답 전에 닫혀도 불린다. 연 때의 초안을
   * 함께 넘겨, 닫고 표에서 다시 고친 값은 남긴다.
   */
  onSaved?: (lineIds: string[], openedDraft?: string) => void;
  onClose: () => void;
}) {
  // 연 때의 표 초안. 닫힌 뒤에도 draft는 표를 따라 바뀌므로 따로 잡아 둔다.
  const [openedDraft] = useState(draft);
  const enter = useEnterLines(count, { onSaved: (ids) => onSaved?.(ids, openedDraft) });
  // 연 때의 수량. 표의 초안으로 열었으면 그것과 비교해야 고친 것이 있는지 안다.
  const [initialQuantity] = useState(
    draft ?? (line.countedQuantity == null ? "" : String(line.countedQuantity)),
  );
  const [quantity, setQuantity] = useState(initialQuantity);
  const [serialText, setSerialText] = useState(enteredSerials(line).join("\n"));
  const [recounted, setRecounted] = useState(line.recounted ?? false);
  const [note, setNote] = useState(line.note ?? "");
  const [invalid, setInvalid] = useState<string>();
  const serials = line.serialManaged ? serialsOf(serialText) : null;
  const unknown = serials && /^\d+$/.test(quantity) ? Number(quantity) - serials.length : 0;

  function save() {
    const problem = checkCount(quantity, serials);
    setInvalid(problem);
    if (problem) return;
    enter.mutate(
      [
        {
          lineId: line.id,
          countedQuantity: Number(quantity),
          recounted,
          note: note.trim() || undefined,
          serials: serialsToSend(Number(quantity), serials),
        },
      ],
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, {
        dirty:
          quantity !== initialQuantity ||
          serialText !== enteredSerials(line).join("\n") ||
          recounted !== (line.recounted ?? false) ||
          note !== (line.note ?? ""),
        pending: enter.isPending,
      })}
      aria-labelledby="line-title"
      fullWidth
    >
      <DialogTitle id="line-title">
        {line.product?.itemCode} {line.product?.productName} · {line.location?.locationCode}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {enter.isError && <WorkError error={enter.error} fieldLabel={singleLine} />}
          <TextField
            label="실물 수량"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={!!invalid}
            helperText={invalid ?? `장부 ${line.bookQuantity ?? 0}`}
            slotProps={{ htmlInput: { inputMode: "numeric" } }}
            sx={{ width: 200 }}
          />
          {line.serialManaged && (
            <TextField
              label="시리얼 (한 줄에 하나)"
              multiline
              minRows={4}
              value={serialText}
              onChange={(e) => setSerialText(e.target.value)}
              helperText={
                unknown > 0
                  ? `시리얼을 모르는 장비 ${unknown}대는 미확인으로 셉니다`
                  : "센 장비의 시리얼을 넣습니다"
              }
            />
          )}
          <FormControlLabel
            label="다시 셈"
            control={
              <Checkbox checked={recounted} onChange={(e) => setRecounted(e.target.checked)} />
            }
          />
          <TextField label="메모" value={note} onChange={(e) => setNote(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        <Button variant="contained" disabled={enter.isPending} onClick={save}>
          저장
        </Button>
      </DialogActions>
    </Dialog>
  );
}

type OwnerType = NonNullable<LineInput["ownerType"]>;

/**
 * S-81 장부에 없던 품목 추가. 범위 안 자사 창고 위치의 (제품, 위치, 상태, 소유)여야 하고 이미 있는 품목이면 그
 * 줄로 넣는다(서버가 LINE_EXISTS로 막는다).
 */
export function AddLineDialog({
  count,
  open,
  onClose,
}: {
  count: StockCount;
  open: boolean;
  onClose: () => void;
}) {
  const enter = useEnterLines(count);
  const [product, setProduct] = useState<ProductChoice | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [condition, setCondition] = useState<StockCondition>("AVAILABLE");
  const [ownerType, setOwnerType] = useState<OwnerType>("OWN");
  const [owner, setOwner] = useState<PartnerChoice | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [serialText, setSerialText] = useState("");
  const [note, setNote] = useState("");
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  const serials = product?.serialManaged ? serialsOf(serialText) : null;

  function save() {
    const problems: Record<string, string> = {};
    if (!product) problems.product = "제품을 골라 주세요";
    if (!location) problems.location = "위치를 골라 주세요";
    if (ownerType === "THIRD_PARTY" && !owner) problems.owner = "소유 업체를 골라 주세요";
    const countProblem = checkCount(quantity, serials);
    if (countProblem) problems.quantity = countProblem;
    setInvalid(problems);
    if (Object.keys(problems).length) return;
    enter.mutate(
      [
        {
          productId: product!.id,
          locationId: location!.id,
          stockCondition: condition,
          ownerType,
          ownerPartnerId: ownerType === "THIRD_PARTY" ? owner!.id : undefined,
          countedQuantity: Number(quantity),
          note: note.trim() || undefined,
          serials: serialsToSend(Number(quantity), serials),
        },
      ],
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(onClose, {
        dirty:
          product !== null ||
          location !== null ||
          owner !== null ||
          quantity !== "1" ||
          condition !== "AVAILABLE" ||
          ownerType !== "OWN" ||
          serialText.trim() !== "" ||
          note.trim() !== "",
        pending: enter.isPending,
      })}
      aria-labelledby="add-line-title"
      fullWidth
    >
      <DialogTitle id="add-line-title">장부에 없던 품목 추가</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {enter.isError && <WorkError error={enter.error} fieldLabel={singleLine} />}
          <ProductPicker
            value={product}
            onChange={setProduct}
            error={!!invalid.product}
            helperText={invalid.product}
          />
          <LocationPicker
            label="위치"
            types={["INTERNAL"]}
            value={location}
            onChange={setLocation}
            error={!!invalid.location}
            helperText={invalid.location ?? "실사 범위 안 자사 창고 위치"}
          />
          <Stack direction="row" spacing={2}>
            <FormControl sx={{ minWidth: 140 }}>
              <InputLabel id="add-line-condition">상태</InputLabel>
              <Select
                labelId="add-line-condition"
                label="상태"
                value={condition}
                onChange={(e) => setCondition(e.target.value as StockCondition)}
              >
                {STOCK_CONDITIONS.map((c) => (
                  <MenuItem key={c.value} value={c.value}>
                    {c.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl sx={{ minWidth: 120 }}>
              <InputLabel id="add-line-owner">소유</InputLabel>
              <Select
                labelId="add-line-owner"
                label="소유"
                value={ownerType}
                onChange={(e) => setOwnerType(e.target.value as OwnerType)}
              >
                <MenuItem value="OWN">자사</MenuItem>
                <MenuItem value="THIRD_PARTY">타사</MenuItem>
              </Select>
            </FormControl>
            {ownerType === "THIRD_PARTY" && (
              <PartnerPicker
                label="소유 업체"
                value={owner}
                onChange={setOwner}
                error={!!invalid.owner}
                helperText={invalid.owner}
              />
            )}
          </Stack>
          <TextField
            label="실물 수량"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={!!invalid.quantity}
            helperText={invalid.quantity}
            slotProps={{ htmlInput: { inputMode: "numeric" } }}
            sx={{ width: 200 }}
          />
          {product?.serialManaged && (
            <TextField
              label="시리얼 (한 줄에 하나)"
              multiline
              minRows={3}
              value={serialText}
              onChange={(e) => setSerialText(e.target.value)}
              helperText="시리얼을 모르는 장비는 비워 두면 미확인으로 셉니다"
            />
          )}
          <TextField label="메모" value={note} onChange={(e) => setNote(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>닫기</Button>
        <Button variant="contained" disabled={enter.isPending} onClick={save}>
          추가
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** 제출 뒤 안내. 승인 요청을 만들었으면 그 요청으로 가는 길을 준다. */
export function SubmittedNotice({ reviewRequestId }: { reviewRequestId: string | undefined }) {
  return reviewRequestId ? (
    <Alert severity="success">
      승인 요청을 보냈습니다. <Link to={`${REVIEWS_PATH}/${reviewRequestId}`}>요청 보기</Link>
    </Alert>
  ) : (
    <Alert severity="success">차이가 없어 실사를 끝냈습니다. 잠금이 풀렸습니다.</Alert>
  );
}
