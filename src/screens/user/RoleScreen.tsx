import { Box, Button, Stack, TableCell, TableRow, Typography } from "@mui/material";
import { useState } from "react";
import { ListTable } from "../common/ListTable";
import { PageHeader } from "../common/PageHeader";
import { RoleDeleteDialog, RoleFormDialog } from "./RoleDialogs";
import { ADMIN_ROLE, usePermissions } from "./roles";
import { useRoles, type Role } from "./users";

/** 권한 이름들. 이름 안에서는 줄을 바꾸지 않고 사이를 가운뎃점으로 나눈다. */
const PERMISSIONS = {
  display: "flex",
  flexWrap: "wrap",
  whiteSpace: "nowrap",
  "& > span:not(:last-child)::after": { content: '"·"', mx: 0.75, color: "text.secondary" },
} as const;

/**
 * S-97 역할 관리 (USER_MANAGE). 역할은 몇 개뿐이라 페이지 없이 모두 보여 준다. 관리자 역할은
 * 고정이라 버튼이 없다 (권한 매트릭스 1.6 R1).
 */
export function RoleScreen() {
  const roles = useRoles();
  const permissions = usePermissions();
  // 대상은 닫힌 뒤에도 남겨 둔다. 닫히는 동안 대화상자 내용이 비지 않게.
  const [target, setTarget] = useState<Role>();
  const [action, setAction] = useState<"form" | "delete">();

  function start(next: "form" | "delete", role?: Role) {
    setTarget(role);
    setAction(next);
  }

  const permissionName = (code: string) =>
    permissions.data?.find((p) => p.code === code)?.name ?? code;

  return (
    <Box>
      <PageHeader
        title="역할"
        actions={
          <Button variant="contained" onClick={() => start("form")}>
            역할 등록
          </Button>
        }
      />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        계정은 역할 하나를 갖고, 역할에 넣은 권한을 씁니다. 권한을 바꾸면 그 역할인 계정의 다음
        요청부터 적용됩니다.
      </Typography>

      <ListTable
        label="역할 목록"
        columns={[
          { label: "코드", kind: "code" },
          { label: "이름" },
          { label: "설명" },
          { label: "권한" },
          { label: "" },
        ]}
        query={roles}
        rowCount={roles.data?.length ?? 0}
        empty="역할이 없습니다."
      >
        {roles.data?.map((role) => (
          <TableRow key={role.id}>
            <TableCell sx={{ whiteSpace: "nowrap" }}>{role.code}</TableCell>
            <TableCell sx={{ whiteSpace: "nowrap" }}>{role.name}</TableCell>
            <TableCell sx={{ whiteSpace: "normal", minWidth: 160 }}>
              {role.description ?? ""}
            </TableCell>
            <TableCell>
              {role.permissions?.length ? (
                <Box sx={PERMISSIONS}>
                  {role.permissions.map((code) => (
                    <span key={code}>{permissionName(code)}</span>
                  ))}
                </Box>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  없음 (보기만)
                </Typography>
              )}
            </TableCell>
            <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
              {role.code === ADMIN_ROLE ? (
                <Typography variant="body2" color="text.secondary">
                  고정
                </Typography>
              ) : (
                <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
                  <Button
                    size="small"
                    aria-label={`${role.name} 고치기`}
                    onClick={() => start("form", role)}
                  >
                    고치기
                  </Button>
                  <Button
                    size="small"
                    color="error"
                    aria-label={`${role.name} 삭제`}
                    onClick={() => start("delete", role)}
                  >
                    삭제
                  </Button>
                </Stack>
              )}
            </TableCell>
          </TableRow>
        ))}
      </ListTable>

      <RoleFormDialog open={action === "form"} role={target} onClose={() => setAction(undefined)} />
      <RoleDeleteDialog
        open={action === "delete"}
        role={target}
        onClose={() => setAction(undefined)}
      />
    </Box>
  );
}
