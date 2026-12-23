import {
  Alert,
  Box,
  CircularProgress,
  FormControlLabel,
  Radio,
  RadioGroup,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, unwrap } from "../../api/errors";
import { afterAllocationChange, allocationKeys } from "../../api/invalidation";
import { onInvalid } from "../common/focus";
import { HiddenText } from "../common/HiddenText";
import { HintLabel } from "../common/HintLabel";
import { LongCell } from "../common/ListTable";
import { useLeaveGuard } from "../common/leave";
import { formatQuantity, formatQuantityUnit } from "../common/lists";
import { doneState } from "../common/NextSteps";
import { NumberField, quantityProblem } from "../common/numbers";
import { useCancelTo } from "../common/trail";
import {
  preventEnterSubmit,
  type CheckPlace,
  sentLineLabel,
  SubmitButton,
  useIdempotencyKey,
  WorkError,
} from "../common/work";
import { useSerialLookupBusy } from "../equipment/EquipmentPicker";
import { ownerLabel } from "../inventory/inventory";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { PROJECTS_PATH, useProject } from "../project/projects";
import { LoanPicker, type LoanChoice } from "../loan/LoanPicker";
import { LOANS_PATH, useLoan } from "../loan/loans";
import {
  ALLOCATIONS_PATH,
  allocationPath,
  ownerKey,
  plannableQuantity,
  tradeLineLabel,
  useAvailable,
  type AvailableEquipment,
  type PlannedCandidate,
} from "./allocations";
import { PageHeader } from "../common/PageHeader";
import { Quantity } from "../common/Quantity";
import { RULED, RULED_ITEM } from "../common/SubjectBar";
import { COLOR } from "../../theme";
import { QueryNotice } from "../common/QueryState";
import { AvailableEquipmentPicker } from "./AvailableEquipmentPicker";
import { isLoadingNew } from "../common/reading";

const fieldLabel = sentLineLabel(undefined, {
  loanDocumentId: "차입 문서",
  ownerType: "소유",
  ownerPartnerId: "소유 업체",
  sourceTradeLineId: "발주 품목",
  note: "비고",
});

const CHECK_ALLOCATIONS = "배정 현황에서 이미 배정됐는지 확인해 주세요";

/** 배정 출처마다 하는 일(규칙 #88). 출처 라디오 아래에 고른 것의 뜻을 늘 보인다. */
const SOURCE_HELP = {
  stock:
    "지금 자사 창고에 있는 정상 재고를 잡아 둡니다. 배정한 만큼은 다른 곳에 배정·출고되지 않습니다.",
  planned:
    "아직 받지 않은 확정 발주 품목(창고 경유)에 미리 잡아 둡니다. 입고하면 보유 재고 배정(검수 대기로 받으면 검수 대기 배정)이 되고, 불량으로 받으면 받은 수량만큼 풀립니다.",
};

/** 소유 열의 뜻. 타사 소유는 차입으로 빌려 온 재고다(원장 규칙 13절). */
const OWNER_HINT =
  "재고가 누구 것인지입니다. 타사(업체)는 그 업체에서 빌려 온 물건으로, 원물 반환으로 빌린 것은 납품할 수 없고 임시 설치만 됩니다. 차입 상환에는 자사 재고만 씁니다.";

/** 응답을 잃은 배정을 확인할 곳. 배정은 처리 이력에 남지 않아 보낸 대상·제품으로 필터한 배정 현황을 연다. */
function allocationsOf(sent: {
  target: { projectId?: string; loanDocumentId?: string };
  productId: string;
}): CheckPlace {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...sent.target, productId: sent.productId })) {
    if (value) search.set(name, value);
  }
  return { label: "배정 현황", to: `${ALLOCATIONS_PATH}?${search}` };
}

/**
 * S-51 배정하기 (STOCK_OPERATE). 제품을 고르면 소유별 배정 가능 수량(자사 창고 정상 재고 − 활성 배정)과 배정할 수
 * 있는 장비를 보여 준다. 수량으로 배정하면 소유를 고르고, 시리얼 제품은 장비 한 대를 골라 배정할 수도 있다(수량 1,
 * 소유는 장비를 따른다). 발주 예정으로 고르면 아직 받지 않은 확정 발주 품목(창고 경유)에 예정 배정한다(규칙 #88,
 * 발주 잔량 − 예정 배정까지). 진행 중인 스탁이 아닌 프로젝트에 배정하거나, ① 현물로 갚을 진행 중인 차입의 상환에 자사
 * 재고를 배정한다(원장 규칙 13.5). 주소의 projectId·loanDocumentId·productId로 미리 채운다.
 */
export function AllocateScreen() {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const idempotency = useIdempotencyKey();
  const lookingUp = useSerialLookupBusy();
  const presetProject = useProject(search.get("projectId") ?? "");
  const presetLoan = useLoan(search.get("loanDocumentId") ?? "");
  const [repay, setRepay] = useState(!!search.get("loanDocumentId"));
  const [loanChoice, setLoanChoice] = useState<LoanChoice | null>();
  const loan = loanChoice === undefined ? (presetLoan.data ?? null) : loanChoice;
  const presetProduct = useProduct(search.get("productId") ?? "", !!search.get("productId"));

  // undefined면 아직 고르지 않아 주소의 값을 쓴다.
  const [projectChoice, setProjectChoice] = useState<ProjectChoice | null>();
  const [productChoice, setProductChoice] = useState<ProductChoice | null>();
  const project = projectChoice === undefined ? (presetProject.data ?? null) : projectChoice;
  const product = productChoice === undefined ? (presetProduct.data ?? null) : productChoice;
  const [planned, setPlanned] = useState(false);
  const [candidate, setCandidate] = useState<PlannedCandidate | null>(null);
  const [byEquipment, setByEquipment] = useState(false);
  const [owner, setOwner] = useState("");
  const [equipment, setEquipment] = useState<AvailableEquipment | null>(null);
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  // 주소로 미리 채운 값과 하나뿐이라 저절로 고른 소유·발주 품목은 넣은 것으로 보지 않는다.
  const release = useLeaveGuard(
    !!projectChoice ||
      !!loanChoice ||
      !!productChoice ||
      !!candidate ||
      !!owner ||
      !!equipment ||
      quantity !== "" ||
      note.trim() !== "",
  );

  const available = useAvailable(product?.id);
  // 차입 상환은 자사 소유로만 갚는다(OWN_ONLY).
  const owners = (available.data?.owners ?? []).filter((o) => !repay || o.ownerType === "OWN");
  // 배정할 수 있는 소유가 하나뿐이면 그것을 고른 것으로 본다.
  const open = owners.filter((o) => (o.availableQuantity ?? 0) > 0);
  const ownerValue = owner || (open.length === 1 && open[0] ? ownerKey(open[0]) : "");
  const chosenOwner = owners.find((o) => ownerKey(o) === ownerValue);
  const equipmentMode = !planned && !!product?.serialManaged && byEquipment;
  const candidates = available.data?.plannedCandidates ?? [];
  // 예정 배정할 수 있는 발주 품목이 하나뿐이면 그것을 고른 것으로 본다.
  const openCandidates = candidates.filter((c) => plannableQuantity(c) > 0);
  const chosenCandidate =
    candidate ?? (openCandidates.length === 1 ? (openCandidates[0] ?? null) : null);
  const limit = planned
    ? chosenCandidate && plannableQuantity(chosenCandidate)
    : chosenOwner?.availableQuantity;

  const projectError = repay
    ? loan
      ? undefined
      : "차입 문서를 골라 주세요"
    : project
      ? undefined
      : "프로젝트를 골라 주세요";
  const target = repay ? { loanDocumentId: loan?.id } : { projectId: project?.id };
  const productError = product ? undefined : "제품을 골라 주세요";
  // 고를 수 있는 것이 없으면 고르라고 하지 않는다. 응답을 못 받은 배정이 이미 반영됐을 수도 있다.
  const ownerError =
    planned || equipmentMode
      ? undefined
      : open.length === 0
        ? `배정 가능 수량이 없습니다. ${CHECK_ALLOCATIONS}`
        : chosenOwner
          ? undefined
          : "소유를 골라 주세요";
  const candidateError =
    !planned || chosenCandidate
      ? undefined
      : openCandidates.length === 0
        ? `예정 배정 가능 수량이 없습니다. ${CHECK_ALLOCATIONS}`
        : "발주 품목을 골라 주세요";
  const equipmentError = !equipmentMode || equipment ? undefined : "장비를 골라 주세요";
  const quantityError = equipmentMode
    ? undefined
    : (quantityProblem(quantity) ??
      (limit != null && Number(quantity) > limit
        ? `${planned ? "예정 배정" : "배정"} 가능 수량(${formatQuantity(limit)})보다 많습니다`
        : undefined));
  const invalid =
    projectError ?? productError ?? ownerError ?? candidateError ?? equipmentError ?? quantityError;

  const allocate = useMutation({
    // sent: 보낸 대상·제품. 응답을 잃으면 그 배정 현황에서 확인하게 한다(폼을 고쳐도 보낸 것을 가리킨다).
    mutationFn: async (sent: { target: typeof target; productId: string }) =>
      planned
        ? unwrap(
            await api.POST("/api/v1/allocation/planned", {
              params: { header: { "Idempotency-Key": idempotency.key } },
              body: {
                ...sent.target,
                sourceTradeLineId: chosenCandidate!.tradeLine!.id!,
                quantity: Number(quantity),
                note: note.trim() || undefined,
              },
            }),
          )
        : unwrap(
            await api.POST("/api/v1/allocation", {
              params: { header: { "Idempotency-Key": idempotency.key } },
              body: equipmentMode
                ? {
                    ...sent.target,
                    productId: sent.productId,
                    equipmentId: equipment!.equipment!.id!,
                    note: note.trim() || undefined,
                  }
                : {
                    ...sent.target,
                    productId: sent.productId,
                    ownerType: chosenOwner!.ownerType,
                    ownerPartnerId: chosenOwner!.ownerPartner?.id,
                    quantity: Number(quantity),
                    note: note.trim() || undefined,
                  },
            }),
          ),
    onSuccess: async (created) => {
      idempotency.renew();
      await afterAllocationChange(queryClient);
      release();
      // 배정 상세가 결과와 이어서 할 일(같은 대상에 더 배정·출고)을 보인다.
      void navigate(allocationPath(created.id!), {
        replace: true,
        state: doneState(
          `${created.product?.itemCode ?? ""} ${formatQuantity(created.quantity)}개를 ${planned ? "예정 배정" : "배정"}했습니다`,
        ),
      });
    },
    onError: (error) => {
      idempotency.afterError(error);
      // 그 사이 다른 배정·출고로 수량·장비가 바뀌었다. 최신 값을 다시 보여 준다.
      if (error instanceof ApiError && product?.id) {
        void queryClient.invalidateQueries({ queryKey: allocationKeys.available(product.id) });
      }
    },
  });

  const fromProject = search.get("projectId");
  const fromLoan = search.get("loanDocumentId");
  // 배정 현황은 걸어 둔 프로젝트·대차를 채워 연다. 그때는 보던 현황으로 돌아간다.
  const fromList = useCancelTo("").split("?")[0] === ALLOCATIONS_PATH;
  const back = fromList
    ? { to: ALLOCATIONS_PATH, label: "배정 현황" }
    : fromProject
      ? { to: `${PROJECTS_PATH}/${fromProject}`, label: "프로젝트 상세" }
      : fromLoan
        ? { to: `${LOANS_PATH}/${fromLoan}`, label: "대차 상세" }
        : { to: ALLOCATIONS_PATH, label: "배정 현황" };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (invalid) onInvalid(undefined, event);
    else allocate.mutate({ target, productId: product!.id! });
  }

  function changeProduct(next: ProductChoice | null) {
    if (next?.id === product?.id) return;
    setProductChoice(next);
    setOwner("");
    setEquipment(null);
    setByEquipment(false);
    setCandidate(null);
  }

  return (
    <Box
      component="form"
      noValidate
      onSubmit={submit}
      onKeyDown={preventEnterSubmit}
      sx={{ maxWidth: 1100 }}
    >
      <PageHeader
        back={back}
        title="배정하기"
        meta="재고나 아직 받지 않은 발주 물량을 프로젝트(또는 차입 상환) 몫으로 잡아 둡니다. 배정한 만큼은 다른 프로젝트가 배정·출고할 수 없습니다."
      />
      {!!allocate.error && (
        <Box sx={{ mb: 2 }}>
          <WorkError
            error={allocate.error}
            fieldLabel={fieldLabel}
            check={allocate.variables ? allocationsOf(allocate.variables) : null}
          />
        </Box>
      )}
      <Stack spacing={2}>
        <Box sx={RULED}>
          <Stack spacing={1.5} sx={RULED_ITEM}>
            <RadioGroup
              row
              value={repay ? "repay" : "project"}
              onChange={(e) => {
                setRepay(e.target.value === "repay");
                setOwner("");
                setEquipment(null);
              }}
              aria-label="배정 대상"
            >
              <FormControlLabel value="project" control={<Radio />} label="프로젝트" />
              <FormControlLabel value="repay" control={<Radio />} label="차입 상환" />
            </RadioGroup>
            <Box sx={HALVES}>
              {repay ? (
                <LoanPicker
                  label="차입 문서"
                  required
                  direction="IN"
                  methods={["IN_KIND"]}
                  value={loan}
                  onChange={setLoanChoice}
                  error={checked && !!projectError}
                  helperText={
                    checked && projectError
                      ? projectError
                      : "현물로 갚을 진행 중인 차입. 자사 재고로만 갚습니다"
                  }
                />
              ) : (
                <ProjectPicker
                  required
                  noStock
                  value={project}
                  onChange={setProjectChoice}
                  error={checked && !!projectError}
                  helperText={
                    checked && projectError
                      ? projectError
                      : "진행 중인 프로젝트에만 배정합니다. 스탁은 고를 수 없습니다"
                  }
                />
              )}
              <ProductPicker
                required
                value={product}
                onChange={changeProduct}
                error={checked && !!productError}
                helperText={checked ? productError : undefined}
              />
            </Box>
          </Stack>

          {isLoadingNew(available) && (
            <CircularProgress size={24} aria-label="배정 가능 수량 불러오는 중" sx={{ mt: 2 }} />
          )}
          <QueryNotice query={available} />
          {available.data && (
            <Stack spacing={2} sx={RULED_ITEM}>
              <Box>
                <RadioGroup
                  row
                  value={planned ? "planned" : "stock"}
                  onChange={(e) => setPlanned(e.target.value === "planned")}
                  aria-label="배정 출처"
                  aria-describedby="allocate-source-help"
                >
                  <FormControlLabel value="stock" control={<Radio />} label="보유 재고에서" />
                  <FormControlLabel value="planned" control={<Radio />} label="발주 예정으로" />
                </RadioGroup>
                <Typography id="allocate-source-help" variant="body2" color="text.secondary">
                  {planned ? SOURCE_HELP.planned : SOURCE_HELP.stock}
                </Typography>
              </Box>
              {planned ? (
                <>
                  <TableContainer>
                    <Table
                      size="small"
                      aria-label="예정 배정할 수 있는 발주 품목"
                      sx={{ whiteSpace: "nowrap" }}
                    >
                      <TableHead>
                        <TableRow>
                          <TableCell padding="checkbox">
                            <HiddenText>고르기</HiddenText>
                          </TableCell>
                          <TableCell>발주 품목</TableCell>
                          <TableCell>공급사</TableCell>
                          <TableCell>문서 프로젝트</TableCell>
                          <TableCell align="right">발주 잔량</TableCell>
                          <TableCell align="right">예정 배정됨</TableCell>
                          <TableCell align="right">예정 배정 가능</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {candidates.map((c) => {
                          const label = tradeLineLabel(c.tradeLine);
                          return (
                            <TableRow
                              key={c.tradeLine?.id}
                              sx={chosenRow(chosenCandidate?.tradeLine?.id === c.tradeLine?.id)}
                            >
                              <TableCell padding="checkbox">
                                <Radio
                                  checked={chosenCandidate?.tradeLine?.id === c.tradeLine?.id}
                                  disabled={plannableQuantity(c) <= 0}
                                  onChange={() => setCandidate(c)}
                                  slotProps={{ input: { "aria-label": `${label} 고르기` } }}
                                />
                              </TableCell>
                              <TableCell>{label}</TableCell>
                              <LongCell wrap maxWidth={180}>
                                {c.tradeLine?.partner?.partnerName}
                              </LongCell>
                              <LongCell wrap maxWidth={220}>
                                {c.project?.projectCode} {c.project?.projectName}
                              </LongCell>
                              <TableCell align="right">
                                {formatQuantityUnit(c.remainingQuantity, product?.unit)}
                              </TableCell>
                              <TableCell align="right">
                                <Quantity value={c.plannedAllocated} unit={product?.unit} />
                              </TableCell>
                              <TableCell align="right" sx={{ fontWeight: 700 }}>
                                <Quantity value={plannableQuantity(c)} unit={product?.unit} />
                              </TableCell>
                            </TableRow>
                          );
                        })}
                        {candidates.length === 0 && (
                          <TableRow>
                            <TableCell colSpan={7}>
                              아직 받지 않은 확정 발주 품목(창고 경유)이 없습니다.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  {checked && candidateError && <Alert severity="error">{candidateError}</Alert>}
                </>
              ) : (
                <Typography>
                  배정 가능 수량 합계:{" "}
                  <strong>
                    {formatQuantityUnit(
                      repay
                        ? owners.reduce((sum, o) => sum + (o.availableQuantity ?? 0), 0)
                        : available.data.availableQuantity,
                      product?.unit,
                    )}
                  </strong>
                  {repay && " (자사 소유)"}
                </Typography>
              )}
              {!planned && product?.serialManaged && (
                <RadioGroup
                  row
                  value={byEquipment ? "equipment" : "quantity"}
                  onChange={(e) => setByEquipment(e.target.value === "equipment")}
                  aria-label="배정 방법"
                >
                  <FormControlLabel value="quantity" control={<Radio />} label="수량으로" />
                  <FormControlLabel value="equipment" control={<Radio />} label="장비로" />
                </RadioGroup>
              )}
              {equipmentMode ? (
                <AvailableEquipmentPicker
                  productId={product!.id!}
                  ownOnly={repay}
                  required
                  value={equipment}
                  onChange={setEquipment}
                  error={checked ? equipmentError : undefined}
                />
              ) : (
                <>
                  {!planned && (
                    <>
                      <TableContainer>
                        <Table
                          size="small"
                          aria-label="소유별 배정 가능 수량"
                          sx={{ whiteSpace: "nowrap" }}
                        >
                          <TableHead>
                            <TableRow>
                              <TableCell padding="checkbox">
                                <HiddenText>고르기</HiddenText>
                              </TableCell>
                              <TableCell>
                                <HintLabel label="소유" hint={OWNER_HINT} />
                              </TableCell>
                              <TableCell align="right">정상 재고</TableCell>
                              <TableCell align="right">배정됨</TableCell>
                              <TableCell align="right">배정 가능</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {owners.map((o) => {
                              const name = ownerLabel(o.ownerType, o.ownerPartner?.partnerName);
                              return (
                                <TableRow
                                  key={ownerKey(o)}
                                  sx={chosenRow(ownerValue === ownerKey(o))}
                                >
                                  <TableCell padding="checkbox">
                                    <Radio
                                      checked={ownerValue === ownerKey(o)}
                                      disabled={(o.availableQuantity ?? 0) <= 0}
                                      onChange={() => setOwner(ownerKey(o))}
                                      slotProps={{ input: { "aria-label": `${name} 고르기` } }}
                                    />
                                  </TableCell>
                                  <TableCell>{name}</TableCell>
                                  <TableCell align="right">
                                    <Quantity value={o.stockQuantity} unit={product?.unit} />
                                  </TableCell>
                                  <TableCell align="right">
                                    <Quantity value={o.allocatedQuantity} unit={product?.unit} />
                                  </TableCell>
                                  <TableCell align="right" sx={{ fontWeight: 700 }}>
                                    <Quantity value={o.availableQuantity} unit={product?.unit} />
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                            {owners.length === 0 && (
                              <TableRow>
                                <TableCell colSpan={5}>자사 창고 정상 재고가 없습니다.</TableCell>
                              </TableRow>
                            )}
                          </TableBody>
                        </Table>
                      </TableContainer>
                      {checked && ownerError && <Alert severity="error">{ownerError}</Alert>}
                    </>
                  )}
                  <NumberField
                    label="수량"
                    unit={product?.unit}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    error={checked && !!quantityError}
                    helperText={checked ? quantityError : undefined}
                    sx={{ maxWidth: 200 }}
                  />
                </>
              )}
            </Stack>
          )}
        </Box>
        <TextField label="비고" multiline value={note} onChange={(e) => setNote(e.target.value)} />
        <Box>
          <SubmitButton page busy={allocate.isPending || lookingUp}>
            배정
          </SubmitButton>
        </Box>
      </Stack>
    </Box>
  );
}

/** 배정 대상과 제품을 반씩. 태블릿까지 나란히 두고 표와 폭을 맞춘다. */
const HALVES = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" },
  "&& > *": { minWidth: 0, width: "100%" },
} as const;

/** 고른 줄의 바탕. 처리 화면에서 수량을 넣은 줄과 같다. */
const chosenRow = (chosen: boolean) => ({ bgcolor: chosen ? COLOR.openSub : undefined });
