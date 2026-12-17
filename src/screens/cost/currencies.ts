import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { currencyKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type Currency = components["schemas"]["CurrencyResponse"];

/** S-93 통화 관리 주소. */
export const CURRENCIES_PATH = "/admin/currencies";

/** 원화는 모든 금액의 기본 통화라 끌 수 없다 (API "통화 수정"). */
export const KRW = "KRW";

/**
 * 통화 목록. 코드 순, 페이지 없음. isActive가 없으면 켜진 것과 꺼진 것 모두.
 * 드물게 바뀌는 코드 표라 화면을 옮겨도 다시 부르지 않는다 (컨벤션 1절).
 */
export function useCurrencies(isActive?: boolean) {
  return useQuery({
    queryKey: currencyKeys.list(isActive),
    queryFn: async () =>
      unwrap(await api.GET("/api/v1/cost/currency", { params: { query: { isActive } } })),
    staleTime: 5 * 60_000,
  });
}

/** 통화 코드 → 소수 자릿수(formatAmount의 minorUnit). 통화 목록을 아직 못 읽었으면 undefined라 있는 자릿수대로 보인다. */
export function useMinorUnits(): (code: string | undefined) => number | undefined {
  const currencies = useCurrencies().data;
  return (code) => currencies?.find((c) => c.code === code)?.minorUnit;
}
