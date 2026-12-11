import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { dashboardKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type Home = components["schemas"]["HomeResponse"];
export type CategoryStock = components["schemas"]["CategoryStock"];

/** 홈 화면 집계: 진행 중 프로젝트 수와 품목군별 창고 재고 (#76·#96). 사용자마다 같다. */
export function useHome() {
  return useQuery({
    queryKey: dashboardKeys.home,
    queryFn: async () => unwrap(await api.GET("/api/v1/dashboard/home")),
    retry: false,
  });
}
