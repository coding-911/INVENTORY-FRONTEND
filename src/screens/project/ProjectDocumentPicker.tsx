import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import {
  documentStatusLabel,
  tradeTypeLabel,
  useTradeDocumentList,
  type TradeDocumentStatus,
  type TradeType,
} from "./projects";

export interface ProjectDocumentChoice {
  id?: string;
  documentNo?: string;
  tradeType?: TradeType;
  status?: TradeDocumentStatus;
  partner?: { partnerName?: string };
}

const SEARCH_DELAY_MS = 300;

/** "발주서 PO-1 · 한빛전자" */
function choiceLabel(doc: ProjectDocumentChoice): string {
  // 주소로 들어와 아직 읽지 못한 문서는 빈 글자로 둔다.
  if (!doc.tradeType) return "";
  const name = `${tradeTypeLabel(doc.tradeType)} ${doc.documentNo || "(번호 없음)"}`;
  return doc.partner?.partnerName ? `${name} · ${doc.partner.partnerName}` : name;
}

/**
 * 한 프로젝트의 거래 문서 고르기 (공통 부품 "고르기"). 문서번호로 찾고 최근 20개까지 보여 준다. 스탁 프로젝트는 문서가
 * 계속 쌓이므로 모두 불러오지 않는다. 취소된 문서는 statuses에 넣지 않으면 나오지 않는다.
 */
export function ProjectDocumentPicker({
  projectId,
  tradeTypes,
  statuses = ["DRAFT", "CONFIRMED", "COMPLETED"],
  showStatus = false,
  label,
  none = "맞는 거래 문서가 없습니다",
  value,
  onChange,
  size,
  disabled,
  required,
  error,
  helperText,
}: {
  projectId: string;
  tradeTypes?: TradeType[];
  statuses?: TradeDocumentStatus[];
  /** 목록에 문서 상태도 보인다. */
  showStatus?: boolean;
  label: string;
  none?: string;
  value: ProjectDocumentChoice | null;
  onChange: (value: ProjectDocumentChoice | null) => void;
  size?: "small";
  disabled?: boolean;
  required?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setKeyword(input.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const list = useTradeDocumentList(
    {
      projectId,
      tradeType: tradeTypes,
      status: statuses,
      // 고른 값의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 문서도 보인다.
      documentNo: keyword && !(value && keyword === choiceLabel(value)) ? keyword : undefined,
      size: 20,
      sort: ["documentDate,desc"],
    },
    !disabled,
  );
  return (
    <Autocomplete<ProjectDocumentChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={choiceLabel}
      getOptionKey={(option) => option.id ?? ""}
      renderOption={({ key, ...props }, option) => (
        <li key={key} {...props}>
          {choiceLabel(option)}
          {showStatus && ` · ${documentStatusLabel(option.status)}`}
        </li>
      )}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(list, none)}
      disabled={disabled}
      size={size}
      sx={{ minWidth: 300 }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          required={required}
          error={error}
          helperText={helperText}
        />
      )}
    />
  );
}
