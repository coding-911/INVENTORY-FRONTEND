import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { unwrap } from "../../api/errors";
import { userKeys } from "../../api/invalidation";
import type { components } from "../../api/schema";

export type Permission = components["schemas"]["PermissionResponse"];

/** S-97 역할 관리 주소. */
export const ROLES_PATH = "/admin/roles";

/** 관리자 역할은 권한 13개 전부로 고정이라 고치거나 지울 수 없다 (권한 매트릭스 1.6 R1). */
export const ADMIN_ROLE = "ADMIN";

/** 권한 목록(13개, 정해진 순서). 코드가 정하는 것이라 바뀌지 않는다. */
export function usePermissions() {
  return useQuery({
    queryKey: userKeys.permissions,
    queryFn: async () => unwrap(await api.GET("/api/v1/user/permission")),
    staleTime: Infinity,
  });
}
