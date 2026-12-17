import { Autocomplete, TextField } from "@mui/material";
import { useEffect, useState } from "react";
import { pickerList } from "../common/picker";
import { projectLabel, useProjectList } from "./projects";

export interface ProjectChoice {
  id?: string;
  projectCode?: string;
  projectName?: string;
}

const SEARCH_DELAY_MS = 300;

/**
 * 프로젝트 고르기 (공통 부품 "고르기"). 이름·코드로 검색하고, 진행 중인 프로젝트만 20개까지 보여
 * 준다(진행 중이 아닌 프로젝트에는 문서를 넣을 수 없다). 스탁 프로젝트도 고를 수 있다. 지난 일을
 * 넣을 때(기준일 전 납품 장비)는 anyStatus로 끝난 프로젝트도 보여 준다. 배정처럼 스탁 프로젝트가 대상이 아니면
 * noStock으로 뺀다.
 */
export function ProjectPicker({
  label = "프로젝트",
  value,
  onChange,
  disabled,
  anyStatus = false,
  noStock = false,
  required,
  error,
  helperText,
}: {
  label?: string;
  anyStatus?: boolean;
  noStock?: boolean;
  value: ProjectChoice | null;
  onChange: (value: ProjectChoice | null) => void;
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
  const list = useProjectList(
    {
      // 고른 값의 이름이 칸에 들어 있을 뿐이면 검색하지 않는다. 다시 열면 다른 프로젝트도 보인다.
      keyword: keyword && keyword !== projectLabel(value) ? keyword : undefined,
      status: anyStatus ? undefined : ["ACTIVE"],
      includeStock: noStock ? false : undefined,
      size: 20,
      sort: ["projectCode,asc"],
    },
    !disabled,
  );

  return (
    <Autocomplete<ProjectChoice>
      value={value}
      onChange={(_, next) => onChange(next)}
      inputValue={input}
      onInputChange={(_, next) => setInput(next)}
      options={list.data?.items ?? []}
      // 검색은 서버가 한다.
      filterOptions={(options) => options}
      getOptionLabel={projectLabel}
      isOptionEqualToValue={(option, selected) => option.id === selected.id}
      {...pickerList(
        list,
        anyStatus ? "맞는 프로젝트가 없습니다" : "맞는 진행 중 프로젝트가 없습니다",
      )}
      disabled={disabled}
      sx={{ minWidth: 300 }}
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
