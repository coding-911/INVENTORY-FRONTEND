import { Autocomplete, TextField, Typography } from "@mui/material";
import { targetLabel, useAllocationList, type Allocation } from "../allocation/allocations";
import {
  STATUS_OF_CONDITION,
  useEquipmentList,
  type Equipment,
  type EquipmentStatus,
} from "./equipment";

const MAX_OPTIONS = 200;

/** 고를 장비의 소유. 자사, 또는 그 업체 소유(타사). */
export type EquipmentOwner =
  { ownerType: "OWN" } | { ownerType: "THIRD_PARTY"; ownerPartnerId?: string };

/** 미확인 시리얼 장비끼리도 구별되게 id 끝 6자리를 붙인다. */
function optionLabel(e: Equipment): string {
  return e.serialNo ?? `미확인 시리얼 · ${e.id?.slice(-6) ?? ""}`;
}

/**
 * 옮길 장비 고르기. 그 제품·위치·상태 재고에 있는 장비를 시리얼 순으로 200대까지 보여 주고 여러 대를
 * 고른다. 제품·위치를 고르기 전에는 비어 있다. original은 정정하는 처리의 원래 장비다. 지금은 다른
 * 곳에 있어(옮겨짐·납품됨·판정됨) 목록에 나오지 않으므로 항상 앞에 더한다(서버가 원래 처리를 취소한 뒤
 * 검사한다).
 *
 * projectId(출고)를 주면 그 제품의 활성 장비 배정을 함께 읽는다. 이 프로젝트에 배정된 장비를 앞에 두고,
 * 다른 프로젝트에 배정된 장비는 어디에 배정됐는지 보이며 고를 수 없다(서버는 ALLOCATED_TO_OTHER_PROJECT).
 *
 * owner를 주면 그 소유의 장비만 보인다(대여 출고는 자사, 임시 설치는 빌려준 업체). 서버도 같은 것을 검사한다.
 *
 * status를 주면 재고 상태 대신 그 장비 상태로 찾는다(대여처의 "대여 중", 고객사 현장의 "임시 설치").
 *
 * loanLineIds를 주면 그 대차 품목들로 받거나 내보낸 장비만 찾는다(대차 정산·임시 설치). 같은 업체의 다른 대차
 * 장비가 같은 자리에 있어도 섞이지 않는다. 서버도 같은 것을 검사한다(LOAN_MISMATCH).
 */
export function EquipmentPicker({
  label,
  productId,
  locationId,
  stockCondition,
  value,
  onChange,
  error,
  helperText,
  original = [],
  projectId,
  owner,
  status: equipmentStatus,
  loanLineIds,
}: {
  label: string;
  productId?: string;
  locationId?: string;
  stockCondition: string;
  value: Equipment[];
  onChange: (value: Equipment[]) => void;
  error?: boolean;
  helperText?: string;
  original?: Equipment[];
  projectId?: string;
  owner?: EquipmentOwner;
  status?: EquipmentStatus;
  loanLineIds?: string[];
}) {
  const ready = Boolean(productId && locationId);
  const status = equipmentStatus ?? STATUS_OF_CONDITION[stockCondition];
  const list = useEquipmentList(
    {
      productId,
      locationId,
      status: status ? [status] : undefined,
      loanLineId: loanLineIds,
      size: MAX_OPTIONS,
      sort: ["serialNo,asc"],
    },
    ready,
  );
  const allocations = useAllocationList(
    { productId, status: ["ACTIVE"], sourceType: "STOCK", page: 1, size: MAX_OPTIONS },
    ready && Boolean(projectId),
  );
  const allocationOf = new Map<string, Allocation>();
  // 꺼져 있어도 캐시가 남아 있을 수 있어 projectId가 있을 때만 본다.
  for (const a of projectId ? (allocations.data?.items ?? []) : []) {
    if (a.equipment?.id) allocationOf.set(a.equipment.id, a);
  }
  const allocatedHere = (e: Equipment) =>
    allocationOf.get(e.id ?? "")?.target?.project?.id === projectId;
  const allocatedElsewhere = (e: Equipment) => allocationOf.has(e.id ?? "") && !allocatedHere(e);
  const owned = (e: Equipment) =>
    !owner ||
    (e.ownerType === owner.ownerType &&
      (owner.ownerType === "OWN" || e.ownerPartner?.id === owner.ownerPartnerId));
  const stocked = (list.data?.items ?? []).filter(
    (e) => owned(e) && !original.some((o) => o.id === e.id),
  );

  return (
    <Autocomplete<Equipment, true>
      multiple
      value={value}
      onChange={(_, next) => onChange(next)}
      options={
        ready
          ? [
              ...original,
              ...stocked.filter(allocatedHere),
              ...stocked.filter((e) => !allocatedHere(e)),
            ]
          : []
      }
      getOptionLabel={optionLabel}
      getOptionDisabled={allocatedElsewhere}
      renderOption={({ key, ...props }, option) => {
        const allocation = allocationOf.get(option.id ?? "");
        return (
          <li key={key} {...props}>
            {optionLabel(option)}
            {allocation && (
              <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                {allocatedHere(option)
                  ? "이 프로젝트 배정"
                  : `${targetLabel(allocation.target)} 배정`}
              </Typography>
            )}
          </li>
        );
      }}
      getOptionKey={(option) => option.id ?? ""}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      loading={list.isFetching}
      disabled={!ready}
      noOptionsText="이 위치·상태에 장비가 없습니다"
      loadingText="찾는 중…"
      sx={{ minWidth: 280 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          error={error}
          helperText={helperText ?? (ready ? undefined : "제품과 출발 위치를 먼저 고릅니다")}
        />
      )}
    />
  );
}
