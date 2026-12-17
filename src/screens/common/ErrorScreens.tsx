import { Alert, Button, Stack } from "@mui/material";
import { Link } from "react-router";
import { PageHeader } from "./PageHeader";

/** 없는 주소. 화면 틀(메뉴) 안에 보인다. */
export function NotFoundScreen() {
  return (
    <>
      <PageHeader title="없는 화면입니다" />
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="warning">주소가 바뀌었거나 잘못 들어왔습니다. 메뉴에서 찾아 주세요.</Alert>
        <Button component={Link} to="/" variant="outlined">
          홈으로
        </Button>
      </Stack>
    </>
  );
}

/** 화면을 그리다 난 오류. 메뉴는 남아서 다른 화면으로 갈 수 있다. 오류 내용은 라우터가 콘솔에 남긴다. */
export function ScreenError() {
  return (
    <>
      <PageHeader title="화면을 보여 주지 못했습니다" />
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="error">
          화면을 그리다 오류가 났습니다. 새로고침해도 같으면 관리자에게 이 화면의 주소를 알려
          주세요.
        </Alert>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" onClick={() => window.location.reload()}>
            새로고침
          </Button>
          {/* 오류가 난 화면 틀까지 새로 그리도록 주소로 바로 연다. */}
          <Button href="/">홈으로</Button>
        </Stack>
      </Stack>
    </>
  );
}
