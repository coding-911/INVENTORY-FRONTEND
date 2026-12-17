interface PickerList {
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}

/**
 * 고르기 칸(Autocomplete)이 목록을 기다리고, 없고, 못 읽었을 때의 공통 속성. 못 읽었으면 맞는 것이 없다고 하지 않고
 * 그렇게 알리며, 칸을 다시 열면 다시 읽는다. none은 맞는 것이 없을 때의 문구다.
 */
export function pickerList(list: PickerList, none: string) {
  return {
    loading: list.isFetching,
    loadingText: "찾는 중…",
    noOptionsText: list.isError ? "목록을 불러오지 못했습니다. 칸을 닫았다 다시 열어 주세요" : none,
    onOpen: () => {
      if (list.isError && !list.isFetching) void list.refetch();
    },
  };
}
