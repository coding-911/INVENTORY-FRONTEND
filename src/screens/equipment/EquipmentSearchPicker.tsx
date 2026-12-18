import { useState } from "react";
import { projectLabel } from "../project/projects";
import {
  equipmentStatusLabel,
  serialLabel,
  useEquipmentList,
  type Equipment,
  type EquipmentQuery,
} from "./equipment";
import { SerialPicker } from "./SerialPicker";

const MAX_OPTIONS = 20;

/** 장비 하나의 부가 설명: 납품된 장비는 프로젝트·납품처, 재고 장비는 위치. */
function whereOf(e: Equipment): string {
  if (e.status === "DELIVERED") {
    return [projectLabel(e.project), e.deliveredPartner?.partnerName].filter(Boolean).join(" · ");
  }
  return e.currentLocation
    ? `${e.currentLocation.locationCode} ${e.currentLocation.locationName}`
    : "";
}

/** 남의 소유면 "타사 · 버티브". 재고 장비를 내줄 때 누구 것인지 보이게 한다. */
function ownerOf(e: Equipment): string {
  return e.ownerType === "THIRD_PARTY"
    ? ["타사", e.ownerPartner?.partnerName].filter(Boolean).join(" · ")
    : "";
}

/** 늘 거는 조건을 말로: "같은 프로젝트의 납품 완료 장비". */
function scopeOf(query: EquipmentQuery): string {
  return [
    query.projectId && "같은 프로젝트의",
    query.productId && "같은 제품의",
    ...(query.status ?? []).map(equipmentStatusLabel),
    "장비",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * 장비 한 대를 시리얼로 찾아 고른다(S-64 반품할 장비, S-67 회수·대체 장비). query는 늘 거는 조건(상태·제품 등)이고,
 * 입력한 글자로 시리얼을 찾는다(시리얼 순 20대). 다른 줄에서 고른 장비(exclude)는 고를 수 없다.
 * 시리얼을 치거나 스캔하는 동작은 SerialPicker가 한다. 남의 소유면 목록에 소유를 보이고, note로 덧붙인 설명(배정 등)도
 * 보인다. blocked가 까닭을 주는 장비는 고를 수 없다.
 */
export function EquipmentSearchPicker({
  label,
  query,
  value,
  onChange,
  exclude,
  note,
  blocked,
  disabled,
  required,
  error,
  helperText,
}: {
  label: string;
  query: EquipmentQuery;
  value: Equipment | null;
  onChange: (value: Equipment | null) => void;
  exclude?: string[];
  /** 목록에 덧붙여 보이는 설명(예: "이 프로젝트 배정"). */
  note?: (e: Equipment) => string | undefined;
  /** 고를 수 없는 까닭. 목록에 보이고 고를 수 없다. */
  blocked?: (e: Equipment) => string | undefined;
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const [keyword, setKeyword] = useState("");
  const searching = keyword && keyword !== (value ? serialLabel(value.serialNo) : "");
  const list = useEquipmentList(
    {
      ...query,
      serialNo: searching ? keyword : undefined,
      size: MAX_OPTIONS,
      sort: ["serialNo,asc"],
    },
    !disabled,
  );

  return (
    <SerialPicker<Equipment>
      label={label}
      value={value}
      onChange={onChange}
      options={list.data?.items ?? []}
      list={list}
      none="맞는 장비가 없습니다"
      onKeyword={setKeyword}
      find={async (serialNo, lookup) =>
        (await lookup.find({ ...query, serialNo, sort: ["serialNo,asc"] }))?.items ?? []
      }
      context={JSON.stringify([query, disabled])}
      scope={scopeOf(query)}
      idOf={(e) => e.id ?? ""}
      serialOf={(e) => e.serialNo}
      labelOf={(e) => serialLabel(e.serialNo)}
      detailOf={(e) =>
        [`${e.product?.itemCode ?? ""} ${whereOf(e)}`.trim(), ownerOf(e), blocked?.(e) ?? note?.(e)]
          .filter(Boolean)
          .join(" · ")
      }
      exclude={exclude}
      blocked={blocked}
      disabled={disabled}
      required={required}
      error={error}
      helperText={helperText}
      sx={{ minWidth: 260 }}
    />
  );
}

/** 고른 장비의 제품·납품처 한 줄 요약(고른 뒤 칸 아래에 보인다). */
export function equipmentSummary(e: Equipment | null | undefined): string {
  if (!e) return "";
  const product = `${e.product?.itemCode ?? ""} ${e.product?.productName ?? ""}`.trim();
  return [product, whereOf(e), ownerOf(e)].filter(Boolean).join(" · ");
}
