import {
  Alert,
  Box,
  Button,
  Chip,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { errorMessage } from "../../api/errors";
import { RoleDeleteDialog, RoleFormDialog } from "./RoleDialogs";
import { ADMIN_ROLE, usePermissions } from "./roles";
import { useRoles, type Role } from "./users";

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
      <Stack direction="row" sx={{ mb: 1, alignItems: "center" }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1 }}>
          역할 관리
        </Typography>
        <Button variant="contained" onClick={() => start("form")}>
          역할 만들기
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        계정은 역할 하나를 갖고, 역할에 넣은 권한을 씁니다. 권한을 바꾸면 그 역할인 계정의 다음
        요청부터 적용됩니다.
      </Typography>

      {roles.isError && <Alert severity="error">{errorMessage(roles.error)}</Alert>}
      {roles.isFetching && <LinearProgress />}

      <TableContainer>
        <Table size="small" aria-label="역할 목록">
          <TableHead>
            <TableRow>
              <TableCell>코드</TableCell>
              <TableCell>이름</TableCell>
              <TableCell>설명</TableCell>
              <TableCell>권한</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {roles.data?.map((role) => (
              <TableRow key={role.id} hover>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{role.code}</TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{role.name}</TableCell>
                <TableCell>{role.description ?? ""}</TableCell>
                <TableCell>
                  {role.permissions?.length ? (
                    <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.5 }}>
                      {role.permissions.map((code) => (
                        <Chip key={code} size="small" label={permissionName(code)} />
                      ))}
                    </Stack>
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
          </TableBody>
        </Table>
      </TableContainer>

      <RoleFormDialog open={action === "form"} role={target} onClose={() => setAction(undefined)} />
      <RoleDeleteDialog
        open={action === "delete"}
        role={target}
        onClose={() => setAction(undefined)}
      />
    </Box>
  );
}
