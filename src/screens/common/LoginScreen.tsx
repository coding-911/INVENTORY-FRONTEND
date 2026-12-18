import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography } from "@mui/material";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation } from "react-router";
import { z } from "zod";
import { api, hasCsrfToken } from "../../api/client";
import { errorMessage, unwrap } from "../../api/errors";
import { ME_KEY, signedOut, useMe } from "../../auth/me";
import { PASSWORD_PATH, type LoginNotice } from "./paths";

const schema = z.object({
  loginId: z.string().trim().min(1, "아이디를 넣어 주세요"),
  password: z.string().min(1, "비밀번호를 넣어 주세요"),
});
type LoginForm = z.infer<typeof schema>;

/** S-01 로그인. 로그아웃은 화면 틀(AppLayout)의 버튼이다. */
export function LoginScreen() {
  const me = useMe();
  const notice = (useLocation().state as LoginNotice | null)?.notice;
  const queryClient = useQueryClient();
  const form = useForm<LoginForm>({
    resolver: zodResolver(schema),
    defaultValues: { loginId: "", password: "" },
  });
  const login = useMutation({
    mutationFn: async (body: LoginForm) => {
      // 로그아웃하면 서버가 XSRF-TOKEN 쿠키도 지운다. 없이 보내면 403이라 먼저 새로 받는다(로그인 전이라 401이 정상).
      if (!hasCsrfToken()) await api.GET("/api/v1/user/me");
      return unwrap(await api.POST("/api/v1/user/login", { body }));
    },
    // 로그인 응답이 내 정보다. 넣으면 아래에서 첫 화면이나 S-02로 넘어간다.
    onSuccess: (data) => queryClient.setQueryData(ME_KEY, data),
  });

  // 비밀번호 변경·탈퇴로 서버가 세션을 끊고 안내를 담아 보냈다. 남은 캐시를 여기서 지운다.
  // 보낸 화면에서 지우면 화면 틀이 안내 없이 먼저 이 화면으로 보낸다.
  useEffect(() => {
    if (notice) {
      signedOut(queryClient);
    }
  }, [notice, queryClient]);

  // 내 정보를 먼저 읽어야 XSRF-TOKEN 쿠키가 생겨 로그인 요청을 보낼 수 있다.
  if (me.isPending) {
    return <CircularProgress sx={{ m: 4 }} />;
  }
  // 안내를 들고 왔으면 남은 내 정보는 끝난 세션의 것이다. 다시 로그인한 뒤에만 넘어간다.
  if (me.data && (!notice || login.isSuccess)) {
    return <Navigate to={me.data.mustChangePassword ? PASSWORD_PATH : "/"} replace />;
  }

  const { errors } = form.formState;
  return (
    <Box sx={{ maxWidth: 360, mx: "auto", mt: 12 }}>
      <Typography variant="h5" component="h1" gutterBottom>
        재고관리 로그인
      </Typography>
      <Stack
        component="form"
        noValidate
        spacing={2}
        onSubmit={form.handleSubmit((values) => login.mutate(values))}
      >
        {notice && !login.isError && <Alert severity="info">{notice}</Alert>}
        {login.isError && <Alert severity="error">{errorMessage(login.error)}</Alert>}
        <TextField
          label="아이디"
          autoComplete="username"
          autoFocus
          {...form.register("loginId")}
          error={!!errors.loginId}
          helperText={errors.loginId?.message}
        />
        <TextField
          label="비밀번호"
          type="password"
          autoComplete="current-password"
          {...form.register("password")}
          error={!!errors.password}
          helperText={errors.password?.message}
        />
        <Button type="submit" variant="contained" disabled={login.isPending}>
          로그인
        </Button>
        {/* 스스로 초기화하는 길은 없다. 계정 관리 권한자가 초기화한다(U4-16). */}
        <Typography variant="body2" color="text.secondary">
          비밀번호를 잊었으면 관리자에게 초기화를 요청하세요.
        </Typography>
      </Stack>
    </Box>
  );
}
