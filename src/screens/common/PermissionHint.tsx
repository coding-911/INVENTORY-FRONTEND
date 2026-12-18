import { Typography } from "@mui/material";
import type { ReactNode } from "react";
import { useCan, type Permission } from "../../auth/can";

/**
 * 다음 단계가 다른 권한의 일일 때(공통 부품 "권한 안내"). need 권한이 있으면 children(버튼·링크)을, 없으면 그 자리에
 * 누가 하는지 회색 한 줄(text)을 보인다. 숨기기만 하면 왜 못 하는지 모른다. 판단은 `<Can>`과 같이 내 정보의 권한으로만 한다.
 */
export function PermissionHint({
  need,
  text,
  children,
}: {
  need: Permission | Permission[];
  text: string;
  children: ReactNode;
}) {
  if (useCan(need)) return children;
  // 버튼 줄·표 칸·글 안 어디에 두어도 되게 span으로 그린다.
  return (
    <Typography component="span" variant="body2" color="text.secondary">
      {text}
    </Typography>
  );
}
