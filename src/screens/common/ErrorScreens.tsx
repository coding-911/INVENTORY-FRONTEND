import { Alert, AlertTitle, Button, Stack } from "@mui/material";
import { Link, useLocation, useNavigate, useRouteError } from "react-router";
import type { Permission } from "../../auth/can";
import { useMe } from "../../auth/me";
import { ScreenLoadError } from "./lazyScreen";
import { PageHeader } from "./PageHeader";

/** 권한 이름(권한 매트릭스 1절). 권한 목록 API는 계정·역할 관리자만 읽으므로 권한이 없다는 안내에는 이 표를 쓴다. */
export const PERMISSION_NAMES: Record<Permission, string> = {
  PARTNER_MANAGE: "거래처 관리",
  PRODUCT_MANAGE: "제품 관리",
  MASTER_MANAGE: "기준 정보 관리",
  DOCUMENT_MANAGE: "거래 문서 관리",
  STOCK_OPERATE: "재고 처리",
  STOCK_ADJUST: "재고 조정",
  APPROVE: "승인",
  CLOSING: "마감",
  RECORD_CORRECT: "기록 정정",
  AUDIT_VIEW: "감사 조회",
  USER_MANAGE: "계정·역할 관리",
  COST_VIEW: "금액 보기",
  COST_EDIT: "금액 수정",
};

/**
 * 권한이 있어야 들어오는 화면에 권한 없이 왔을 때(U4-15). 어느 화면인지, 무슨 권한이 모자라는지, 누구에게 말하면 되는지와
 * 돌아갈 길을 보인다. 모자라는 권한만 적는다(둘 다 있어야 하는 화면에서 하나는 이미 있을 수 있다).
 */
export function NoPermission({
  screen,
  need,
}: {
  screen: string;
  need: Permission | Permission[];
}) {
  const mine = useMe().data?.permissions ?? [];
  const location = useLocation();
  const navigate = useNavigate();
  const missing = (Array.isArray(need) ? need : [need]).filter((p) => !mine.includes(p));
  const names = missing.map((p) => `"${PERMISSION_NAMES[p]}"`).join(", ");
  return (
    <>
      <PageHeader title={screen} />
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        <Alert severity="warning">
          <AlertTitle>이 화면을 볼 권한이 없습니다.</AlertTitle>
          {names && `${names} 권한이 있어야 합니다. `}관리자에게 권한을 요청하세요.
        </Alert>
        <Stack direction="row" spacing={1}>
          {/* 이 앱 안에서 넘어왔을 때만 뒤로 간다. 주소로 바로 열었으면 뒤는 다른 사이트다. */}
          {location.key !== "default" && (
            <Button variant="outlined" onClick={() => void navigate(-1)}>
              뒤로
            </Button>
          )}
          <Button component={Link} to="/" variant="outlined">
            홈으로
          </Button>
        </Stack>
      </Stack>
    </>
  );
}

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

/**
 * 화면을 그리다 난 오류. 메뉴는 남아서 다른 화면으로 갈 수 있다. 오류 내용은 라우터가 콘솔에 남긴다. 화면 파일을 받지 못한
 * 것이면(새 버전 배포·인터넷 끊김) 고장이 아니므로 새로고침하면 된다고 알린다.
 */
export function ScreenError() {
  const notLoaded = useRouteError() instanceof ScreenLoadError;
  return (
    <>
      <PageHeader title="화면을 보여 주지 못했습니다" />
      <Stack spacing={2} sx={{ alignItems: "flex-start" }}>
        {notLoaded ? (
          <Alert severity="warning">
            화면 파일을 받지 못했습니다. 새 버전이 나왔거나 인터넷이 끊겼을 수 있습니다. 새로고침해
            주세요.
          </Alert>
        ) : (
          <Alert severity="error">
            화면을 그리다 오류가 났습니다. 새로고침해도 같으면 관리자에게 이 화면의 주소를 알려
            주세요.
          </Alert>
        )}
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
