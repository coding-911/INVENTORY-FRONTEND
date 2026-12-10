import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  FormControlLabel,
  Paper,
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
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { api } from "../../api/client";
import { ApiError, errorMessage, unwrap } from "../../api/errors";
import { afterAllocationChange, allocationKeys } from "../../api/invalidation";
import { useIdempotencyKey, WorkError } from "../common/work";
import { ownerLabel } from "../inventory/inventory";
import { ProductPicker, type ProductChoice } from "../product/ProductPicker";
import { useProduct } from "../product/products";
import { ProjectPicker, type ProjectChoice } from "../project/ProjectPicker";
import { useProject } from "../project/projects";
import { LoanPicker, type LoanChoice } from "../loan/LoanPicker";
import { useLoan } from "../loan/loans";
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

const FIELD_LABELS: Record<string, string> = {
  projectId: "프로젝트",
  loanDocumentId: "차입 상환",
  productId: "제품",
  ownerType: "소유",
  ownerPartnerId: "소유 업체",
  quantity: "수량",
  sourceTradeLineId: "발주 품목",
  equipmentId: "장비",
  note: "비고",
};

const POSITIVE = /^[1-9]\d*$/;

function equipmentLabel(e: AvailableEquipment): string {
  const serial = e.equipment?.serialNo ?? `미확인 시리얼 · ${e.equipment?.id?.slice(-6) ?? ""}`;
  const owner = ownerLabel(e.ownerType, e.ownerPartner?.partnerName);
  return `${serial} (${e.location?.locationCode ?? ""} · ${owner})`;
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

  const available = useAvailable(product?.id);
  // 차입 상환은 자사 소유로만 갚는다(OWN_ONLY).
  const owners = (available.data?.owners ?? []).filter((o) => !repay || o.ownerType === "OWN");
  const equipmentOptions = (available.data?.equipment ?? []).filter(
    (e) => !repay || e.ownerType === "OWN",
  );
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
  const ownerError = planned || equipmentMode || chosenOwner ? undefined : "소유를 골라 주세요";
  const candidateError = !planned || chosenCandidate ? undefined : "발주 품목을 골라 주세요";
  const equipmentError = !equipmentMode || equipment ? undefined : "장비를 골라 주세요";
  const quantityError = equipmentMode
    ? undefined
    : !POSITIVE.test(quantity)
      ? "1 이상의 수량을 넣어 주세요"
      : limit != null && Number(quantity) > limit
        ? `${planned ? "예정 배정" : "배정"} 가능 수량(${limit})보다 많습니다`
        : undefined;
  const invalid =
    projectError ?? productError ?? ownerError ?? candidateError ?? equipmentError ?? quantityError;

  const allocate = useMutation({
    mutationFn: async () =>
      planned
        ? unwrap(
            await api.POST("/api/v1/allocation/planned", {
              params: { header: { "Idempotency-Key": idempotency.key } },
              body: {
                ...target,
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
                    ...target,
                    productId: product!.id!,
                    equipmentId: equipment!.equipment!.id!,
                    note: note.trim() || undefined,
                  }
                : {
                    ...target,
                    productId: product!.id!,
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
      void navigate(allocationPath(created.id!));
    },
    onError: (error) => {
      idempotency.afterError(error);
      // 그 사이 다른 배정·출고로 수량·장비가 바뀌었다. 최신 값을 다시 보여 준다.
      if (error instanceof ApiError && product?.id) {
        void queryClient.invalidateQueries({ queryKey: allocationKeys.available(product.id) });
      }
    },
  });

  function changeProduct(next: ProductChoice | null) {
    setProductChoice(next);
    setOwner("");
    setEquipment(null);
    setByEquipment(false);
    setCandidate(null);
  }

  return (
    <Box>
      <PageHeader back={{ to: ALLOCATIONS_PATH, label: "배정 현황" }} title="배정하기" />
      {!!allocate.error && (
        <Box sx={{ mb: 2 }}>
          <WorkError error={allocate.error} fieldLabel={(f) => FIELD_LABELS[f] ?? f} />
        </Box>
      )}
      <Paper sx={{ p: 2 }}>
        <Stack spacing={2}>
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
          <Stack direction="row" spacing={2} sx={{ flexWrap: "wrap" }}>
            {repay ? (
              <LoanPicker
                label="차입 문서"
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
                noStock
                value={project}
                onChange={setProjectChoice}
                error={checked && !!projectError}
                helperText={checked ? projectError : "진행 중인 프로젝트에만 배정합니다"}
              />
            )}
            <ProductPicker
              value={product}
              onChange={changeProduct}
              error={checked && !!productError}
              helperText={checked ? productError : undefined}
            />
          </Stack>

          {available.isFetching && <CircularProgress size={24} />}
          {available.isError && <Alert severity="error">{errorMessage(available.error)}</Alert>}
          {available.data && (
            <>
              <RadioGroup
                row
                value={planned ? "planned" : "stock"}
                onChange={(e) => setPlanned(e.target.value === "planned")}
                aria-label="배정 출처"
              >
                <FormControlLabel value="stock" control={<Radio />} label="보유 재고에서" />
                <FormControlLabel value="planned" control={<Radio />} label="발주 예정으로" />
              </RadioGroup>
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
                          <TableCell padding="checkbox" />
                          <TableCell>발주 품목</TableCell>
                          <TableCell>공급사</TableCell>
                          <TableCell>문서 프로젝트</TableCell>
                          <TableCell>발주 잔량</TableCell>
                          <TableCell>예정 배정됨</TableCell>
                          <TableCell>예정 배정 가능</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {candidates.map((c) => {
                          const label = tradeLineLabel(c.tradeLine);
                          return (
                            <TableRow key={c.tradeLine?.id}>
                              <TableCell padding="checkbox">
                                <Radio
                                  checked={chosenCandidate?.tradeLine?.id === c.tradeLine?.id}
                                  disabled={plannableQuantity(c) <= 0}
                                  onChange={() => setCandidate(c)}
                                  slotProps={{ input: { "aria-label": `${label} 고르기` } }}
                                />
                              </TableCell>
                              <TableCell>{label}</TableCell>
                              <TableCell>{c.tradeLine?.partner?.partnerName}</TableCell>
                              <TableCell>
                                {c.project?.projectCode} {c.project?.projectName}
                              </TableCell>
                              <TableCell>{c.remainingQuantity}</TableCell>
                              <TableCell>{c.plannedAllocated}</TableCell>
                              <TableCell>{plannableQuantity(c)}</TableCell>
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
                  {checked && candidateError && candidates.length > 0 && (
                    <Typography color="error" variant="body2">
                      {candidateError}
                    </Typography>
                  )}
                  <Typography variant="body2" color="text.secondary">
                    입고하면 보유 재고 배정(검수 대기로 받으면 검수 대기 배정)으로 바뀝니다.
                  </Typography>
                </>
              ) : (
                <Typography>
                  배정 가능 수량 합계:{" "}
                  <strong>
                    {repay
                      ? owners.reduce((sum, o) => sum + (o.availableQuantity ?? 0), 0)
                      : available.data.availableQuantity}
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
                <Autocomplete<AvailableEquipment>
                  value={equipment}
                  onChange={(_, next) => setEquipment(next)}
                  options={equipmentOptions}
                  getOptionLabel={equipmentLabel}
                  getOptionKey={(o) => o.equipment?.id ?? ""}
                  isOptionEqualToValue={(o, v) => o.equipment?.id === v.equipment?.id}
                  noOptionsText="배정할 수 있는 장비가 없습니다"
                  sx={{ maxWidth: 480 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="장비"
                      error={checked && !!equipmentError}
                      helperText={
                        checked && equipmentError
                          ? equipmentError
                          : "자사 창고 정상 재고 중 배정되지 않은 장비입니다"
                      }
                    />
                  )}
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
                              <TableCell padding="checkbox" />
                              <TableCell>소유</TableCell>
                              <TableCell>정상 재고</TableCell>
                              <TableCell>배정됨</TableCell>
                              <TableCell>배정 가능</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {owners.map((o) => {
                              const name = ownerLabel(o.ownerType, o.ownerPartner?.partnerName);
                              return (
                                <TableRow key={ownerKey(o)}>
                                  <TableCell padding="checkbox">
                                    <Radio
                                      checked={ownerValue === ownerKey(o)}
                                      disabled={(o.availableQuantity ?? 0) <= 0}
                                      onChange={() => setOwner(ownerKey(o))}
                                      slotProps={{ input: { "aria-label": `${name} 고르기` } }}
                                    />
                                  </TableCell>
                                  <TableCell>{name}</TableCell>
                                  <TableCell>{o.stockQuantity}</TableCell>
                                  <TableCell>{o.allocatedQuantity}</TableCell>
                                  <TableCell>{o.availableQuantity}</TableCell>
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
                      {checked && ownerError && owners.length > 0 && (
                        <Typography color="error" variant="body2">
                          {ownerError}
                        </Typography>
                      )}
                    </>
                  )}
                  <TextField
                    label="수량"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    error={checked && !!quantityError}
                    helperText={checked ? quantityError : undefined}
                    sx={{ maxWidth: 200 }}
                    slotProps={{ htmlInput: { inputMode: "numeric" } }}
                  />
                </>
              )}
            </>
          )}
          <TextField
            label="비고"
            multiline
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Box>
            <Button
              variant="contained"
              disabled={allocate.isPending}
              onClick={() => {
                setChecked(true);
                if (!invalid) allocate.mutate();
              }}
            >
              배정
            </Button>
          </Box>
        </Stack>
      </Paper>
    </Box>
  );
}
