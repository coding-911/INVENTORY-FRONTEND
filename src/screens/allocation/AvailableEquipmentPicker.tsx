import { useState } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { MIN_SERIAL_SEARCH } from "../equipment/equipment";
import { SerialPicker } from "../equipment/SerialPicker";
import { ownerLabel } from "../inventory/inventory";
import { useAvailableEquipment, type AvailableEquipment } from "./allocations";

const PAGE_SIZE = 50;
/** 시리얼 하나를 물을 때. 서버의 시리얼 검색은 부분 일치라 넉넉히 받는다. */
const LOOKUP_SIZE = 200;

function equipmentLabel(e: AvailableEquipment): string {
  const serial = e.equipment?.serialNo ?? `미확인 시리얼 · ${e.equipment?.id?.slice(-6) ?? ""}`;
  const owner = ownerLabel(e.ownerType, e.ownerPartner?.partnerName);
  return `${serial} (${e.location?.locationCode ?? ""} · ${owner})`;
}

/**
 * 배정할 장비 한 대 고르기(S-51). 서버가 위치 코드·시리얼 순으로 한 페이지(50대)씩 주고, 시리얼을 3자 이상 넣으면
 * 서버에서 찾는다. 더 있으면 몇 대 중 몇 대인지 보이며 시리얼로 좁히게 한다. ownOnly면 자사 소유만(차입 상환).
 * 시리얼을 치거나 스캔하는 동작은 SerialPicker가 한다.
 */
export function AvailableEquipmentPicker({
  productId,
  ownOnly,
  value,
  onChange,
  required,
  error,
}: {
  productId: string;
  ownOnly: boolean;
  value: AvailableEquipment | null;
  onChange: (value: AvailableEquipment | null) => void;
  required?: boolean;
  error?: string;
}) {
  const [keyword, setKeyword] = useState("");
  // 고른 장비 이름이 입력칸에 들어가 있을 때는 찾지 않는다.
  const searching =
    keyword.length >= MIN_SERIAL_SEARCH && keyword !== (value ? equipmentLabel(value) : "");
  const ownerType = ownOnly ? "OWN" : undefined;
  const list = useAvailableEquipment(productId, {
    ownerType,
    serialNo: searching ? keyword : undefined,
    page: 1,
    size: PAGE_SIZE,
  });
  const items = list.data?.items ?? [];
  const total = list.data?.totalCount ?? 0;
  const more =
    total > items.length
      ? `${total.toLocaleString("ko-KR")}대 중 ${items.length}대를 보입니다. 시리얼을 3자 이상 넣어 찾아 주세요`
      : undefined;

  return (
    <SerialPicker<AvailableEquipment>
      label="장비"
      value={value}
      onChange={onChange}
      options={items}
      list={list}
      none={searching ? "맞는 장비가 없습니다" : "배정할 수 있는 장비가 없습니다"}
      onKeyword={setKeyword}
      find={async (serialNo, lookup) => {
        const query = { productId, ownerType, serialNo, page: 1, size: LOOKUP_SIZE } as const;
        const found = await lookup.ask(query, async (signal) =>
          unwrap(
            await api.GET("/api/v1/allocation/available/equipment", { params: { query }, signal }),
          ),
        );
        return found.items ?? [];
      }}
      context={`${productId}|${ownOnly}`}
      scope={ownOnly ? "배정할 수 있는 자사 소유 장비" : "배정할 수 있는 장비"}
      idOf={(e) => e.equipment?.id ?? ""}
      serialOf={(e) => e.equipment?.serialNo}
      labelOf={equipmentLabel}
      required={required}
      error={!!error}
      helperText={error ?? more ?? "자사 창고 정상 재고 중 배정되지 않은 장비입니다"}
      sx={{ maxWidth: 480 }}
    />
  );
}
