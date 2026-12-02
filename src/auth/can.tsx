import type { ReactNode } from "react";
import type { components } from "../api/schema";
import { useMe } from "./me";

/** 권한 코드 13개 (권한 매트릭스 1.8). 서버 OpenAPI의 권한 목록에서 온다. */
export type Permission = NonNullable<
  components["schemas"]["RoleCreateRequest"]["permissions"]
>[number];

/**
 * 내 정보의 permissions에 need가 모두 있는지. 배열은 "그리고"다. 역할 이름·코드로 판단하지
 * 않는다. 숨기는 것은 편의이고 서버가 요청마다 검사한다.
 */
export function useCan(need: Permission | Permission[]): boolean {
  const permissions = useMe().data?.permissions ?? [];
  return (Array.isArray(need) ? need : [need]).every((p) => permissions.includes(p));
}

/** need 권한이 있을 때만 children을 보여 준다. */
export function Can({
  need,
  children,
  otherwise = null,
}: {
  need: Permission | Permission[];
  children: ReactNode;
  otherwise?: ReactNode;
}) {
  return useCan(need) ? children : otherwise;
}
