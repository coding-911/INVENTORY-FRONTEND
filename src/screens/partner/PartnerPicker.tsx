import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { partnerKeys } from "../../api/invalidation";
import { pickerList } from "../common/picker";
import { PickerEmpty, useInactiveCount } from "../common/PickerEmpty";
import { PARTNER_NEW_PATH, ROLES, usePartnerList, type PartnerRole } from "./partners";

export interface PartnerChoice {
  id?: string;
  partnerName?: string;
  roles?: PartnerRole[];
}

const SEARCH_DELAY_MS = 300;

/**
 * 거래처 고르기 (공통 부품 "고르기"). 이름·사업자등록번호로 검색하고, 사용 중인 거래처만 20개까지
 * 보여 준다. 이미 고른 거래처는 사용 중지됐어도 그대로 보인다. preferRole을 주면 그 구분의 거래처를
 * 먼저 묶어 보여 주고, 다른 거래처도 고를 수 있다(거래 문서: 매입은 공급사, 매출은 고객사).
 */
export function PartnerPicker({
  label,
  value,
  onChange,
  disabled,
  required,
  error,
  helperText,
  preferRole,
}: {
  label: string;
  value: PartnerChoice | null;
  onChange: (value: PartnerChoice | null) => void;
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  preferRole?: PartnerRole;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const query = {
    // 고른 값의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 거래처도 보인다.
    keyword: keyword && keyword !== value?.partnerName?.trim() ? keyword : undefined,
    isActive: true,
    size: 20,
    sort: ["partnerName,asc"],
  };
  const list = usePartnerList(query);
  const preferred = usePartnerList({ ...query, role: preferRole ? [preferRole] : undefined });
  const isPreferred = (option: PartnerChoice) =>
    !!preferRole && (option.roles ?? []).includes(preferRole);
  const options = preferRole
    ? [
        ...(preferred.data?.items ?? []),
        ...(list.data?.items ?? []).filter((option) => !isPreferred(option)),
      ]
    : (list.data?.items ?? []);
  const preferredLabel = ROLES.find((r) => r.value === preferRole)?.label;
  const inactiveQuery = { keyword: query.keyword, isActive: false, size: 1 };
  const inactive = useInactiveCount(
    partnerKeys.list(inactiveQuery),
    async () => unwrap(await api.GET("/api/v1/partner", { params: { query: inactiveQuery } })),
    !!query.keyword && list.data?.totalCount === 0,
  );

  return (
    <Autocomplete<PartnerChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={options}
      groupBy={preferRole ? (o) => (isPreferred(o) ? preferredLabel! : "다른 거래처") : undefined}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={(option) => option.partnerName ?? ""}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(
        {
          isError: list.isError || preferred.isError,
          isFetching: list.isFetching || preferred.isFetching,
          refetch: () =>
            [list, preferred].filter((q) => q.isError).forEach((q) => void q.refetch()),
        },
        <PickerEmpty
          searched={!!query.keyword}
          none="맞는 거래처가 없습니다"
          empty="등록된 거래처가 없습니다"
          inactiveCount={inactive}
          inactiveText="사용 중지된 거래처"
          manage={{ need: "PARTNER_MANAGE", to: PARTNER_NEW_PATH, label: "거래처 등록" }}
        />,
      )}
      disabled={disabled}
      sx={{ minWidth: 260 }}
      renderInput={(params) => (
        <TextField
          {...params}
          required={required}
          label={label}
          error={error}
          helperText={helperText}
        />
      )}
    />
  );
}
