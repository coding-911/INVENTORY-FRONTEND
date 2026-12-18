import { koKR } from "@mui/material/locale";
import { createTheme } from "@mui/material/styles";

/** 손가락으로 누르는 기기 중 폭이 sm(600px) 이상인 것(태블릿). 그보다 좁으면 MUI 기본이 이미 48px이다. */
const COARSE_SM_UP = "@media (pointer: coarse) and (min-width: 600px)";

/**
 * 테마 기본값 (docs/screens/components.md 1절). 지금은 구조만 정한다: 한국어 문구·시스템 글꼴·작은
 * 밀도·표 숫자 자릿수·읽을 수 있는 대비·초점 표시. 색·글자 크기 단계·움직임은 3단계 기능이 모인 뒤 여기서 한 번에
 * 정한다.
 */
export const theme = createTheme(
  {
    // MUI 기본 주황·하늘색은 흰 바탕·흰 글자와의 대비가 3.1·3.9라 4.5를 넘게 어둡게 한다.
    palette: {
      warning: { main: "#b45309", contrastText: "#fff" },
      info: { main: "#026aa2" },
    },
    typography: {
      fontFamily: [
        "system-ui",
        "-apple-system",
        '"Segoe UI"',
        '"Malgun Gothic"',
        '"Apple SD Gothic Neo"',
        '"Noto Sans KR"',
        "sans-serif",
      ].join(","),
      button: { textTransform: "none" },
    },
    components: {
      // 키보드로 옮긴 초점이 어디 있는지 보이게 한다. MUI 기본은 옅은 바탕색뿐이라 표의 링크·채운 버튼에서 안 보인다.
      MuiButtonBase: {
        styleOverrides: {
          root: ({ theme: t }) => ({
            "&.Mui-focusVisible": {
              outline: `2px solid ${t.palette.text.primary}`,
              outlineOffset: 1,
            },
          }),
        },
      },
      MuiLink: {
        styleOverrides: {
          root: ({ theme: t }) => ({
            "&:focus-visible": { outline: `2px solid ${t.palette.text.primary}`, outlineOffset: 2 },
          }),
        },
      },
      MuiCircularProgress: { defaultProps: { "aria-label": "불러오는 중" } },
      // 키보드로 올라간 줄·칸이 고정된 위 막대(48px)와 표 머리에 가리지 않게 한다.
      // 손가락으로 누르는 기기(태블릿·폰)에서만 누르는 곳을 44px 이상으로 키운다. PC 밀도는 그대로다.
      MuiCssBaseline: {
        styleOverrides: {
          html: { scrollPaddingTop: 96 },
          "@media (pointer: coarse)": {
            ".MuiButtonBase-root, .MuiInputBase-root, .MuiPaginationItem-root": {
              minHeight: 44,
            },
            ".MuiIconButton-root": { minWidth: 44 },
          },
        },
      },
      MuiButton: { defaultProps: { size: "small", disableElevation: true } },
      MuiIconButton: { defaultProps: { size: "small" } },
      MuiTextField: { defaultProps: { size: "small" } },
      MuiFormControl: { defaultProps: { size: "small" } },
      // 고르기 목록 항목·메뉴 항목(선택 칸 목록 포함)은 MUI가 sm 이상에서 높이를 auto로 되돌려 전역 규칙이 닿지 않는다.
      // 그 규칙 뒤에 오도록 부품 스타일에 둔다.
      MuiAutocomplete: {
        defaultProps: { size: "small" },
        styleOverrides: {
          listbox: { [COARSE_SM_UP]: { "& .MuiAutocomplete-option": { minHeight: 44 } } },
        },
      },
      MuiMenuItem: { styleOverrides: { root: { [COARSE_SM_UP]: { minHeight: 44 } } } },
      MuiTable: { defaultProps: { size: "small" } },
      // 숨긴 글자(HiddenText)의 자리를 표 상자 안에 묶는다. 묶지 않으면 좁은 폭에서 화면 전체가 옆으로 밀린다.
      MuiTableContainer: { styleOverrides: { root: { position: "relative" } } },
      MuiTableCell: {
        styleOverrides: {
          root: { fontVariantNumeric: "tabular-nums" },
          head: { whiteSpace: "nowrap", fontWeight: 600 },
        },
      },
      MuiChip: { defaultProps: { size: "small" } },
      // 간격을 margin 대신 gap으로 둔다. margin이면 가로로 접힌 둘째 줄 첫 항목이 들여 써진다.
      MuiStack: { defaultProps: { useFlexGap: true } },
    },
  },
  koKR,
);
