import { pickerList } from "../common/picker";
import { Autocomplete, TextField } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { userKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";
import { useMe } from "../../auth/me";

export type Approver = components["schemas"]["UserOptionResponse"];

/** 승인자 목록: APPROVE 권한이 있는 사용 중인 계정, 이름순. 많지 않아 한 번에 받고 화면에서 찾는다. */
function useApprovers() {
  return useQuery({
    queryKey: userKeys.approvers,
    queryFn: async () => unwrap(await api.GET("/api/v1/user/approver")),
  });
}

/**
 * 승인자 고르기. 승인·확인 요청이 생기는 처리(S-42, S-46 확인된 시리얼 수정, S-81 실사 제출)에서 고르고, 고른 사람에게
 * 요청 알림이 간다. 처리는 APPROVE 권한자 누구나 한다. 본인도 고를 수 있다.
 */
export function ApproverPicker({
  label = "승인자",
  value,
  onChange,
  error,
  helperText,
  maxWidth = 640,
}: {
  /** 사후 확인 요청이면 "확인자". */
  label?: string;
  value: Approver | null;
  onChange: (value: Approver | null) => void;
  error?: boolean;
  helperText?: string;
  maxWidth?: number;
}) {
  const approvers = useApprovers();
  const me = useMe();
  const optionLabel = (a: Approver) => (a.id === me.data?.id ? `${a.name} (나)` : (a.name ?? ""));

  return (
    <Autocomplete<Approver>
      value={value}
      onChange={(_, next) => onChange(next)}
      options={approvers.data ?? []}
      getOptionLabel={optionLabel}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(approvers, "승인 권한이 있는 계정이 없습니다")}
      sx={{ minWidth: 240, maxWidth }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required
          error={error}
          helperText={helperText ?? "고른 사람에게 요청 알림이 갑니다"}
        />
      )}
    />
  );
}
