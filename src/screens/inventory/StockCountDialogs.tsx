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
  Typography,
} from "@mui/material";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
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
import { focusInvalidSoon } from "../common/focus";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { useNotice } from "../common/notice";
import { NumberField, quantityProblem } from "../common/numbers";
import { SerialListField, serialProblem, serialsOf } from "../common/serials";
import { readLatest } from "../common/useEditForm";
import { sentLineLabel, useIdempotencyKey, WorkError } from "../common/work";
import { PartnerPicker, type PartnerChoice } from "../partner/PartnerPicker";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { ApproverPicker, type Approver } from "../user/ApproverPicker";
import { LocationPicker } from "../warehouse/LocationPicker";
import type { Location } from "../warehouse/warehouses";
import { STOCK_CONDITIONS, type StockCondition } from "./inventory";
import {
  hasDifference,
  lineName,
  quantityText,
  STOCK_COUNTS_PATH,
  type StockCount,
  type StockCountLine,
} from "./stockCounts";
import { dialogClose } from "../common/dialog";

// S-81 실사 상세의 동작과 수량 입력. 오류로 끝난 요청도 반영됐을 수 있어, 그 대화상자를 닫을 때 성공했을 때와 같은
// 화면을 다시 읽는다. 연 동안에는 "최신 내용 다시 보기"를 누를 때만 읽는다(보낼 version이 저절로 바뀌지 않게).

export type LineInput = components["schemas"]["Line"];

/** 한 줄 대화상자의 서버 오류는 보낸 줄이 하나라 "이 품목"이다. */
const singleLine = sentLineLabel(["이 품목"]);

/** 여러 줄을 저장하다 난 서버 오류의 이름. 보낸 줄의 품목으로 찾아, 오류 뒤 표를 고쳐도 다른 품목을 가리키지 않는다. */
export const sentLineName = (
  lines: StockCountLine[],
  sent: { variables?: { lines: LineInput[] } },
) =>
  sentLineLabel(
    sent.variables?.lines.map(({ lineId }) => {
      const line = lines.find((l) => l.id === lineId);
      return line && lineName(line);
    }),
  );

/** 시리얼 칸에 견줄 수량. 아직 제대로 넣지 않았으면 없다. */
const countOf = (quantity: string) =>
  quantityProblem(quantity, { zero: true }) ? undefined : Number(quantity);

/** 넣은 수량 글자를 보일 때. 숫자면 쉼표를 넣고, 아니면 넣은 그대로. */
const shownQuantity = (text: string) => (/^\d+$/.test(text) ? formatQuantity(Number(text)) : text);

/**
 * 서버에 보낼 시리얼: 아는 시리얼 + 모자란 만큼 빈 값(미확인·읽지 못함, 재고 원장 처리 규칙 12.2). 시리얼 제품이 아니면 빈
 * 목록.
 */
function serialsToSend(quantity: number, serials: string[] | null): string[] {
  if (!serials) return [];
  return [...serials, ...Array<string>(Math.max(0, quantity - serials.length)).fill("")];
}

/** 표에 넣고 저장하지 않은 수량. base는 넣기 시작할 때 저장돼 있던 품목이다. */
interface Draft {
  value: string;
  base: StockCountLine;
}

/**
 * 표의 초안(품목 id → 넣은 수량). version은 첫 초안을 넣을 때의 실사 version이다. 저장은 이것으로 보내, 화면에
 * 돌아올 때 실사를 다시 받았어도 다른 사람이 먼저 저장한 것을 말없이 덮지 않고 충돌로 알게 한다.
 */
export interface Drafts {
  version?: number;
  lines: Record<string, Draft>;
}

/** 저장된 값과 다른 초안: [품목 id, 넣은 값]. */
export function changedDrafts(lines: StockCountLine[], drafts: Drafts): [string, string][] {
  return Object.entries(drafts.lines).flatMap(([id, { value }]): [string, string][] => {
    const line = lines.find((l) => l.id === id);
    // 이 실사에 없는 품목(지워졌거나 다른 실사의 것)은 세지 않는다.
    return line && value !== quantityText(line.countedQuantity) ? [[id, value]] : [];
  });
}

/**
 * 넣기 시작한 때(base)의 수량이 지금과 다르다. 실사 중 예외 처리가 장부 수량만 고친 품목도 든다. 그 전에 센 값을 그대로
 * 저장하면 없는 차이가 생긴다.
 */
const countChanged = (base: StockCountLine, now: StockCountLine) =>
  quantityText(base.countedQuantity) !== quantityText(now.countedQuantity) ||
  base.bookQuantity !== now.bookQuantity;

/** 바뀐 품목에 저장된 수량이 없으면 실사 중 예외 처리가 비운 것이다(재고 원장 처리 규칙 #85). */
export const RECOUNT = "재고 처리가 있었음 · 다시 세어 주세요";

/** 초안을 넣은 뒤 다른 사람이 저장했거나 예외 처리로 비워진 품목. 저장하면 덮으므로 저장된 값을 함께 보인다. */
export function changedByOthers(lines: StockCountLine[], drafts: Drafts): StockCountLine[] {
  const ids = new Set(changedDrafts(lines, drafts).map(([id]) => id));
  return lines.filter((l) => ids.has(l.id!) && countChanged(drafts.lines[l.id!]!.base, l));
}

/** changedByOthers의 품목을 이름으로 알린다. 긴 표에서 그 줄이 화면 밖에 있어도 저장하기 전에 알게 한다. */
export function ChangedByOthersAlert({
  lines,
  drafts,
}: {
  lines: StockCountLine[];
  drafts: Drafts;
}) {
  if (lines.length === 0) return null;
  return (
    <Alert severity="warning">
      수량을 넣은 뒤 바뀐 품목이 있습니다. 저장하면 넣은 값으로 바뀝니다:{" "}
      {lines
        .map((l) => {
          const stored =
            l.countedQuantity == null ? RECOUNT : `저장된 값 ${formatQuantity(l.countedQuantity)}`;
          return `${lineName(l)} ${stored}, 넣은 값 ${shownQuantity(drafts.lines[l.id!]!.value) || "없음"}`;
        })
        .join(" / ")}
    </Alert>
  );
}

/**
 * 표의 한 칸을 고친다. 저장하지 않은 초안이 없으면 지금 실사의 version에서 새로 시작하고, 저장된 값으로 되돌린
 * 초안은 버린다. 저장하는 중(saving)에는 저장된 값이 곧 바뀌므로 지금 값과 같은 초안도 남긴다. 저장된 수량이 없는
 * 품목에 새로 넣은 값은 지금 센 것이라 base도 지금이다.
 */
export function withDraft(
  drafts: Drafts,
  count: StockCount,
  line: StockCountLine,
  value: string,
  saving: boolean,
): Drafts {
  const id = line.id!;
  const started = saving
    ? Object.keys(drafts.lines).length > 0
    : changedDrafts(count.lines ?? [], drafts).length > 0;
  const { version, lines }: Drafts = started ? drafts : { version: count.version, lines: {} };
  if (!saving && value === quantityText(line.countedQuantity)) {
    return { version, lines: Object.fromEntries(Object.entries(lines).filter(([k]) => k !== id)) };
  }
  const base = line.countedQuantity == null ? line : (lines[id]?.base ?? line);
  return { version, lines: { ...lines, [id]: { value, base } } };
}

/** 저장할 수 없는 초안: 품목 id → 까닭. */
export function draftProblems(lines: StockCountLine[], drafts: Drafts): Map<string, string> {
  return new Map(
    changedDrafts(lines, drafts).flatMap(([id, value]): [string, string][] => {
      const serial = lines.find((l) => l.id === id)?.serialManaged;
      const problem = quantityProblem(value, { zero: true, serial });
      return problem ? [[id, problem]] : [];
    }),
  );
}

/** 저장할 입력. 수량만 바꾸고 다시 셈·메모는 그대로 보낸다. 잘못 넣은 수량이 있으면 null. */
export function draftInputs(lines: StockCountLine[], drafts: Drafts): LineInput[] | null {
  if (draftProblems(lines, drafts).size > 0) return null;
  return changedDrafts(lines, drafts).map(([id, value]) => {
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

/** 수량을 잘못 넣은 품목 이름. 이것이 있으면 저장할 수 없다. */
export function invalidDraftNames(lines: StockCountLine[], drafts: Drafts): string[] {
  const problems = draftProblems(lines, drafts);
  return lines.filter((l) => problems.has(l.id!)).map(lineName);
}

/**
 * 끝난 내 저장. version을 from에서 to로 올렸다. 그 사이 다른 사람의 저장은 없으므로 from에서 넣기 시작한 값은
 * to로 이어 간다. 저장한 품목(handled의 품목)의 저장된 값은 lines에서 읽는다.
 */
export interface OwnSave {
  from: number;
  to: number;
  lines: StockCountLine[];
  /** 저장한 품목 id → 이 저장으로 끝난 표의 초안. 그 값 그대로인 초안만 버린다. */
  handled: Map<string, string | undefined>;
}

/** 내 저장을 다른 사람의 저장으로 잘못 알지 않게 version을 이어 간다. */
export const versionAfterSave = <T extends number | undefined>(version: T, save: OwnSave) =>
  version === save.from ? save.to : version;

/** 내가 저장한 품목이면 저장된 내용. */
export const lineAfterSave = (id: string | undefined, save: OwnSave) =>
  save.handled.has(id ?? "") ? save.lines.find((l) => l.id === id) : undefined;

/** 내 저장이 끝난 뒤의 초안. 저장하는 동안 더 넣거나 다시 고친 값은 남긴다. */
export function draftsAfterSave(drafts: Drafts, save: OwnSave): Drafts {
  return {
    version: versionAfterSave(drafts.version, save),
    lines: Object.fromEntries(
      Object.entries(drafts.lines)
        .filter(([id, draft]) => save.handled.get(id) !== draft.value)
        .map(([id, draft]) => {
          const saved = lineAfterSave(id, save);
          return [id, saved ? { ...draft, base: saved } : draft];
        }),
    ),
  };
}

/**
 * 실사 수량 입력(PATCH). 보낸 품목만 바뀐다. 받은 실사로 상세를 바로 바꾼다. version은 넣은 값의 기준이 된
 * version이다(없으면 지금 실사). saving은 이 실사의 저장이 하나라도 가는 중인지다. 그동안은 version이 곧 올라 새로
 * 보낸 저장이 충돌하므로 저장 버튼을 모두 막는다.
 */
export function useEnterLines(
  count: StockCount,
  { version = count.version!, onSaved }: { version?: number; onSaved: (save: OwnSave) => void },
) {
  const queryClient = useQueryClient();
  const notify = useNotice();
  const id = count.id!;
  const mutationKey = ["stock-count-line", id];
  const saving = useIsMutating({ mutationKey }) > 0;
  const enter = useMutation({
    mutationKey,
    mutationFn: async ({ lines }: { lines: LineInput[]; handled: OwnSave["handled"] }) => ({
      from: version,
      saved: unwrap(
        await api.PATCH("/api/v1/inventory/stock-count/{id}/line", {
          params: { path: { id } },
          body: { version, lines },
        }),
      ),
    }),
    onSuccess: async ({ from, saved }, { lines, handled }) => {
      queryClient.setQueryData(stockCountKeys.detail(id), saved);
      // 한 번 저장하면 version이 1 오른다. 더 올랐으면 응답에 다른 사람의 저장도 들었으니 이어 가지 않는다.
      const alone = saved.version! <= from + 1;
      onSaved({
        from,
        to: alone ? saved.version! : from,
        lines: alone ? (saved.lines ?? []) : [],
        handled,
      });
      notify({ message: `실사 품목 ${formatQuantity(lines.length)}개를 저장했습니다` });
      await afterStockCountChange(queryClient, id);
    },
  });
  return { ...enter, saving };
}

/**
 * 다른 사람이 먼저 고쳐(VERSION_CONFLICT) 막혔으면 보내기 버튼 대신 "최신 내용 다시 보기"를 둔다. 상세만 다시 받고
 * 오류를 지운다. 넣은 값은 그대로 둔다. onReloaded로 받은 실사를 넘겨 새 version으로 보내게 한다. 못 받았으면(unread)
 * 오류도 그대로 두어 다시 누르게 한다.
 */
export function useConflictReload(
  count: StockCount,
  sent: { error: unknown; reset: () => void },
  onReloaded?: (count: StockCount) => void,
) {
  const queryClient = useQueryClient();
  const [unread, setUnread] = useState(false);
  return {
    conflict: sent.error instanceof ApiError && sent.error.code === "VERSION_CONFLICT",
    unread,
    reload: async () => {
      const fresh = await readLatest<StockCount>(queryClient, stockCountKeys.detail(count.id!));
      setUnread(!fresh);
      if (!fresh) return;
      onReloaded?.(fresh);
      sent.reset();
    },
  };
}

/**
 * 대화상자에서 보낸 요청의 오류. 최신 내용을 다시 받지 못했으면(unread) 그것도 알린다. 화면의 같은 알림은 대화상자에
 * 가린다. 실사 동작은 처리 묶음을 만들지 않아(조정은 승인 때) 응답을 잃으면 실사 상세에서 본다.
 */
function SendError({
  count,
  sent,
  unread,
  fieldLabel,
}: {
  count: StockCount;
  sent: { isError: boolean; error: unknown };
  unread: boolean;
  fieldLabel?: (field: string) => string;
}) {
  if (!sent.isError) return null;
  return (
    <>
      <WorkError
        error={sent.error}
        fieldLabel={fieldLabel}
        check={{ label: "실사 상세", to: `${STOCK_COUNTS_PATH}/${count.id}` }}
      />
      {unread && (
        <Typography variant="body2" color="text.secondary" role="status">
          최신 내용을 불러오지 못했습니다. 보이는 내용이 지금과 다를 수 있습니다.
        </Typography>
      )}
    </>
  );
}

/** 충돌이 났을 때 보내기 버튼 자리에 두는 버튼. */
function ReloadButton({ reload }: { reload: () => Promise<void> }) {
  return (
    <Button variant="contained" onClick={() => void reload()}>
      최신 내용 다시 보기
    </Button>
  );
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
  const notify = useNotice();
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
      notify({ message: "실사를 시작했습니다" });
    },
    onError: idempotency.afterError,
  });
  // 준비된 실사는 시작과 취소로만 바뀐다. 충돌했으면 다른 사람이 이미 한 것이라 새로 받고 닫는다.
  const { conflict, unread, reload } = useConflictReload(count, start, onClose);

  function close() {
    onClose();
    if (start.isError) void afterStockCountChange(queryClient, count.id!);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { pending: start.isPending })}
      aria-labelledby="start-title"
    >
      <DialogTitle id="start-title">실사 시작</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <SendError count={count} sent={start} unread={unread} />
          <DialogContentText>
            시작하면 범위 안 재고의 다른 처리(입고·출고·옮기기 등)가 끝날 때까지 막히고, 지금 장부
            수량과 장비를 적습니다.
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={start.isPending}>
          닫기
        </Button>
        {conflict ? (
          <ReloadButton reload={reload} />
        ) : (
          <Button variant="contained" disabled={start.isPending} onClick={() => start.mutate()}>
            시작
          </Button>
        )}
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
  onSaved,
  onReloaded,
  onClose,
  onDone,
}: {
  count: StockCount;
  open: boolean;
  drafts: Drafts;
  onSaved: (save: OwnSave) => void;
  /** 표의 초안을 저장하다 충돌해 최신 내용을 다시 받았다. */
  onReloaded: (count: StockCount) => void;
  onClose: () => void;
  /** 제출 결과. stockCount는 제출한 직후의 실사다. */
  onDone: (result: components["schemas"]["StockCountSubmitResponse"]) => void;
}) {
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const enter = useEnterLines(count, { version: drafts.version, onSaved });
  const { conflict, unread, reload } = useConflictReload(count, enter, onReloaded);
  const [reviewer, setReviewer] = useState<Approver | null>(null);
  const [missing, setMissing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const lines = count.lines ?? [];
  const unsaved = changedDrafts(lines, drafts).length;
  const toSave = draftInputs(lines, drafts);
  const uncounted = lines.filter((l) => l.countedQuantity == null).length;
  const different = lines.filter(hasDifference).length;
  // 장부를 숨긴 사람은 차이가 있는지 알 수 없어 승인자를 늘 고른다. 차이가 없으면 서버가 쓰지 않는다.
  const hidden = !!count.bookHidden;
  const needsReviewer = hidden || different > 0;

  const submit = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/api/v1/inventory/stock-count/{id}/submit", {
          params: { path: { id: count.id! }, header: { "Idempotency-Key": idempotency.key } },
          body: { version: count.version!, reviewerId: needsReviewer ? reviewer?.id : undefined },
        }),
      ),
    onSuccess: async (result) => {
      idempotency.renew();
      await afterStockCountSubmit(queryClient, count.id!);
      onClose();
      onDone(result);
    },
    onError: idempotency.afterError,
  });
  // 다른 사람이 이미 냈거나 취소했으면 낼 수 없어 닫는다.
  const submitConflict = useConflictReload(
    count,
    submit,
    (fresh) => fresh.status !== "IN_PROGRESS" && onClose(),
  );

  const pending = submit.isPending || enter.isPending;

  function close() {
    onClose();
    if (submit.isError) void afterStockCountSubmit(queryClient, count.id!);
    else if (enter.isError) void afterStockCountChange(queryClient, count.id!);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: reviewer !== null, pending })}
      aria-labelledby="submit-title"
      fullWidth
    >
      <DialogTitle id="submit-title">실사 제출</DialogTitle>
      <DialogContent ref={box}>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <SendError count={count} sent={submit} unread={submitConflict.unread} />
          <SendError
            count={count}
            sent={enter}
            unread={unread}
            fieldLabel={sentLineName(lines, enter)}
          />
          <ChangedByOthersAlert lines={changedByOthers(lines, drafts)} drafts={drafts} />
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
                      disabled={enter.saving}
                      onClick={() =>
                        enter.mutate({
                          lines: toSave,
                          handled: new Map(changedDrafts(lines, drafts)),
                        })
                      }
                    >
                      저장하고 계속
                    </Button>
                  )
                )
              }
            >
              표에 저장하지 않은 수량이 {formatQuantity(unsaved)}개 있습니다. 저장한 수량으로만
              판단하므로 먼저 저장해야 낼 수 있습니다.
              {!toSave &&
                ` 수량을 잘못 넣은 칸이 있어 표에서 고쳐야 합니다: ${invalidDraftNames(lines, drafts).join(", ")}`}
            </Alert>
          ) : uncounted > 0 ? (
            <Alert severity="warning">
              세지 않은 품목이 {formatQuantity(uncounted)}개 있습니다. 모두 센 뒤에 낼 수
              있습니다(없으면 0).
            </Alert>
          ) : !needsReviewer ? (
            <DialogContentText>
              차이가 없습니다. 제출하면 바로 완료되고 범위의 잠금이 풀립니다.
            </DialogContentText>
          ) : (
            <>
              <DialogContentText>
                {hidden
                  ? "장부와 차이가 있으면 고른 승인자에게 승인 요청이 가고, 없으면 바로 완료됩니다."
                  : `차이가 있는 품목이 ${formatQuantity(different)}개 있습니다.`}{" "}
                승인되면 기준일({count.baseDate})로 실사 조정이 기록됩니다.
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
        <Button onClick={close} disabled={pending}>
          닫기
        </Button>
        {submitConflict.conflict ? (
          <ReloadButton reload={submitConflict.reload} />
        ) : (
          <Button
            variant="contained"
            disabled={submit.isPending || uncounted > 0 || unsaved > 0}
            onClick={() => {
              if (needsReviewer && !reviewer) {
                setMissing(true);
                focusInvalidSoon(box);
                return;
              }
              submit.mutate();
            }}
          >
            제출
          </Button>
        )}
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
  const notify = useNotice();
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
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
      notify({ message: "실사를 취소했습니다" });
    },
  });
  // 다른 사람이 이미 끝냈거나 취소했으면 취소할 수 없어 닫는다.
  const { conflict, unread, reload } = useConflictReload(
    count,
    cancel,
    (fresh) => (fresh.status === "APPROVED" || fresh.status === "CANCELLED") && onClose(),
  );

  function close() {
    onClose();
    if (cancel.isError) void afterStockCountSubmit(queryClient, count.id!);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, { dirty: reason.trim() !== "", pending: cancel.isPending })}
      aria-labelledby="cancel-title"
      fullWidth
    >
      <DialogTitle id="cancel-title">실사 취소</DialogTitle>
      <DialogContent ref={box}>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <SendError count={count} sent={cancel} unread={unread} />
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
        <Button onClick={close} disabled={cancel.isPending}>
          닫기
        </Button>
        {conflict ? (
          <ReloadButton reload={reload} />
        ) : (
          <Button
            variant="contained"
            color="error"
            disabled={cancel.isPending}
            onClick={() => {
              if (!reason.trim()) {
                setMissing(true);
                focusInvalidSoon(box);
                return;
              }
              cancel.mutate();
            }}
          >
            실사 취소
          </Button>
        )}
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

/** 시리얼 칸이 비었을 때의 안내. */
const UNKNOWN_SERIALS = "시리얼을 모르는 장비는 비워 두면 미확인으로 셉니다";

/** 품목 내용 한 줄. 연 때·저장된 것·지금 넣은 것을 견주고, 저장된 것을 보여 줄 때 쓴다. */
function contentText(
  quantity: string,
  serials: string[],
  recounted: boolean | undefined,
  note: string | undefined,
): string {
  return [
    `저장된 값 ${shownQuantity(quantity)}`,
    serials.length > 0 && `시리얼 ${[...serials].sort().join(", ")}`,
    recounted && "다시 셈",
    note && `메모 ${note}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
const savedContent = (l: StockCountLine) =>
  contentText(quantityText(l.countedQuantity), enteredSerials(l), l.recounted, l.note);

/**
 * S-81 품목 하나 입력: 실물 수량, 시리얼(시리얼 제품), 다시 셈, 메모. 연 때의 version으로 저장해 그 뒤 다른 사람이
 * 저장했으면 충돌로 알게 하고, 이 품목이 바뀌었으면 저장된 내용을 함께 보인다. 저장된 것이 지금 넣은 것과 같으면(내
 * 저장의 응답을 못 받은 것일 수 있다) 덮을 것이 없어 알리지 않는다.
 */
export function LineDialog({
  count,
  line,
  version,
  draft,
  open,
  onSaved,
  onReloaded,
  onClose,
}: {
  count: StockCount;
  /** 넣은 값의 기준: 연 때(표의 초안으로 열었으면 그 초안을 넣기 시작한 때) 저장돼 있던 내용과 그 version. */
  line: StockCountLine;
  version: number;
  /** 표에 넣고 저장하지 않은 수량. 있으면 그것으로 연다. */
  draft?: string;
  open: boolean;
  onSaved: (save: OwnSave) => void;
  /** 충돌해 최신 내용을 다시 받았다. */
  onReloaded: (count: StockCount) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const enter = useEnterLines(count, { version, onSaved });
  const { conflict, unread, reload } = useConflictReload(count, enter, onReloaded);
  // 연 때의 값. 이것과 다르면 넣은 것이 있다고 보고 Esc로 닫지 않는다.
  const [initial] = useState(() => ({
    quantity: draft ?? quantityText(line.countedQuantity),
    serialText: enteredSerials(line).join("\n"),
    recounted: line.recounted ?? false,
    note: line.note ?? "",
  }));
  const [quantity, setQuantity] = useState(initial.quantity);
  const [serialText, setSerialText] = useState(initial.serialText);
  const [recounted, setRecounted] = useState(initial.recounted);
  const [note, setNote] = useState(initial.note);
  const [invalid, setInvalid] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const serials = line.serialManaged ? serialsOf(serialText) : null;
  const now = count.lines?.find((l) => l.id === line.id) ?? line;
  const recount = now.countedQuantity == null && countChanged(line, now);
  const stored = savedContent(now);
  const savedByOther =
    now.countedQuantity != null &&
    stored !== savedContent(line) &&
    stored !== contentText(quantity, serials ?? [], recounted, note.trim());

  function save() {
    const problem = quantityProblem(quantity, { zero: true, serial: !!serials });
    setInvalid(problem);
    // 시리얼 칸의 잘못은 넣는 동안 그 칸에 이미 보인다.
    if (problem || (serials && serialProblem(serials, Number(quantity)))) {
      focusInvalidSoon(box);
      return;
    }
    enter.mutate(
      {
        lines: [
          {
            lineId: line.id,
            countedQuantity: Number(quantity),
            recounted,
            note: note.trim() || undefined,
            serials: serialsToSend(Number(quantity), serials),
          },
        ],
        handled: new Map([[line.id!, draft]]),
      },
      { onSuccess: onClose },
    );
  }

  function close() {
    onClose();
    if (enter.isError) void afterStockCountChange(queryClient, count.id!);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, {
        dirty:
          quantity !== initial.quantity ||
          serialText !== initial.serialText ||
          recounted !== initial.recounted ||
          note !== initial.note,
        pending: enter.isPending,
      })}
      aria-labelledby="line-title"
      fullWidth
    >
      <DialogTitle id="line-title">
        {line.product?.itemCode} {line.product?.productName} · {line.location?.locationCode}
      </DialogTitle>
      <DialogContent ref={box}>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <SendError count={count} sent={enter} unread={unread} fieldLabel={singleLine} />
          {recount && <Alert severity="warning">{RECOUNT}</Alert>}
          {savedByOther && (
            <Alert severity="warning">
              다른 사람이 이 품목을 저장했습니다({stored}). 저장하면 지금 넣은 내용으로 바뀝니다.
            </Alert>
          )}
          <NumberField
            label="실물 수량"
            unit={line.product?.unit}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={!!invalid}
            helperText={
              invalid ??
              (now.bookQuantity == null
                ? undefined
                : `장부 ${formatQuantityUnit(now.bookQuantity, line.product?.unit)}`)
            }
            sx={{ width: 200 }}
          />
          {line.serialManaged && (
            <SerialListField
              minRows={4}
              value={serialText}
              onChange={setSerialText}
              quantity={countOf(quantity)}
              helperText={UNKNOWN_SERIALS}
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
        <Button onClick={close} disabled={enter.isPending}>
          취소
        </Button>
        {conflict ? (
          <ReloadButton reload={reload} />
        ) : (
          <Button variant="contained" disabled={enter.saving} onClick={save}>
            저장
          </Button>
        )}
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
  onSaved,
  onClose,
}: {
  count: StockCount;
  open: boolean;
  onSaved: (save: OwnSave) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const enter = useEnterLines(count, { onSaved });
  const { conflict, unread, reload } = useConflictReload(count, enter);
  const [product, setProduct] = useState<ProductChoice | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [condition, setCondition] = useState<StockCondition>("AVAILABLE");
  const [ownerType, setOwnerType] = useState<OwnerType>("OWN");
  const [owner, setOwner] = useState<PartnerChoice | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [serialText, setSerialText] = useState("");
  const [note, setNote] = useState("");
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  const box = useRef<HTMLDivElement>(null);
  const serials = product?.serialManaged ? serialsOf(serialText) : null;

  function save() {
    const problems: Record<string, string> = {};
    if (!product) problems.product = "제품을 골라 주세요";
    if (!location) problems.location = "위치를 골라 주세요";
    if (ownerType === "THIRD_PARTY" && !owner) problems.owner = "소유 업체를 골라 주세요";
    const countProblem = quantityProblem(quantity, { zero: true, serial: !!serials });
    if (countProblem) problems.quantity = countProblem;
    setInvalid(problems);
    if (Object.keys(problems).length || (serials && serialProblem(serials, Number(quantity)))) {
      focusInvalidSoon(box);
      return;
    }
    enter.mutate(
      {
        lines: [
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
        handled: new Map(),
      },
      { onSuccess: onClose },
    );
  }

  function close() {
    onClose();
    if (enter.isError) void afterStockCountChange(queryClient, count.id!);
  }

  return (
    <Dialog
      open={open}
      onClose={dialogClose(close, {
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
      <DialogContent ref={box}>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <SendError count={count} sent={enter} unread={unread} fieldLabel={singleLine} />
          <ProductPicker
            required
            value={product}
            onChange={setProduct}
            error={!!invalid.product}
            helperText={invalid.product}
          />
          <LocationPicker
            label="위치"
            required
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
                required
                value={owner}
                onChange={setOwner}
                error={!!invalid.owner}
                helperText={invalid.owner}
              />
            )}
          </Stack>
          <NumberField
            label="실물 수량"
            unit={product?.unit}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            error={!!invalid.quantity}
            helperText={invalid.quantity}
            sx={{ width: 200 }}
          />
          {product?.serialManaged && (
            <SerialListField
              minRows={3}
              value={serialText}
              onChange={setSerialText}
              quantity={countOf(quantity)}
              helperText={UNKNOWN_SERIALS}
            />
          )}
          <TextField label="메모" value={note} onChange={(e) => setNote(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={enter.isPending}>
          취소
        </Button>
        {conflict ? (
          <ReloadButton reload={reload} />
        ) : (
          <Button variant="contained" disabled={enter.saving} onClick={save}>
            추가
          </Button>
        )}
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
    <Alert severity="success">차이가 없어 실사를 완료했습니다. 잠금이 풀렸습니다.</Alert>
  );
}
