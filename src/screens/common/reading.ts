/**
 * "불러오는 중"을 보일 때인지: 처음 읽거나 조건·쪽을 바꿔 새로 읽는 동안만 true다. 창을 다시 보거나 처리한 뒤 보이는 것을 조용히
 * 다시 읽는 동안은 false다(멈춘 화면이 불러오는 중처럼 보이지 않게).
 */
export function isLoadingNew(query: {
  isFetching: boolean;
  data: unknown;
  isPlaceholderData?: boolean;
}): boolean {
  return query.isFetching && (query.data === undefined || !!query.isPlaceholderData);
}
